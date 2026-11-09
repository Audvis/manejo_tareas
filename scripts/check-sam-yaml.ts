// design §15 step 11 (AC 48 fallback when the SAM CLI is not installed):
// parse aws/log-forwarder/template.yaml with the CloudFormation short-form
// tags registered, then check the structure required by design §9.
// Usage: npm run check:sam-yaml. Exits 1 on any problem.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse, type ScalarTag, type CollectionTag } from "yaml";

const TEMPLATE = resolve(
  import.meta.dirname,
  "..",
  "aws",
  "log-forwarder",
  "template.yaml",
);

/** Short form → long form (`!Ref X` → `{ Ref: X }`, `!Sub` → `Fn::Sub`, …). */
const SHORT_TAGS: Record<string, string> = {
  Ref: "Ref",
  Condition: "Condition",
  Sub: "Fn::Sub",
  GetAtt: "Fn::GetAtt",
  If: "Fn::If",
  Not: "Fn::Not",
  Equals: "Fn::Equals",
  And: "Fn::And",
  Or: "Fn::Or",
  Join: "Fn::Join",
  Select: "Fn::Select",
  Split: "Fn::Split",
  FindInMap: "Fn::FindInMap",
  Base64: "Fn::Base64",
  ImportValue: "Fn::ImportValue",
  GetAZs: "Fn::GetAZs",
  Cidr: "Fn::Cidr",
  ToJsonString: "Fn::ToJsonString",
  Length: "Fn::Length",
};

function customTags(): (ScalarTag | CollectionTag)[] {
  const tags: (ScalarTag | CollectionTag)[] = [];
  for (const [short, long] of Object.entries(SHORT_TAGS)) {
    const tag = `!${short}`;
    tags.push({
      tag,
      resolve: (value: string) =>
        long === "Fn::GetAtt"
          ? { [long]: value.split(".") }
          : { [long]: value },
    });
    for (const collection of ["seq", "map"] as const) {
      tags.push({
        tag,
        collection,
        resolve: (node) => ({ [long]: node.toJSON() }),
      } as CollectionTag);
    }
  }
  return tags;
}

type Template = {
  AWSTemplateFormatVersion?: string;
  Transform?: string | string[];
  Parameters?: Record<string, { Type?: string; Default?: unknown }>;
  Conditions?: Record<string, unknown>;
  Resources?: Record<string, { Type?: string } | unknown[]>;
  Outputs?: Record<string, unknown>;
};

const problems: string[] = [];
function expect(ok: boolean, message: string): void {
  if (!ok) problems.push(message);
}

let template: Template;
try {
  template = parse(readFileSync(TEMPLATE, "utf8"), {
    customTags: customTags(),
    prettyErrors: true,
    strict: true,
    uniqueKeys: true,
  }) as Template;
} catch (err) {
  console.error(`template.yaml does not parse:\n${String(err)}`);
  process.exit(1);
}

expect(
  template.AWSTemplateFormatVersion === "2010-09-09",
  "AWSTemplateFormatVersion must be 2010-09-09",
);
const transforms = ([] as string[]).concat(template.Transform ?? []);
expect(
  transforms[0] === "AWS::LanguageExtensions" &&
    transforms.includes("AWS::Serverless-2016-10-31"),
  "Transform must be [AWS::LanguageExtensions, AWS::Serverless-2016-10-31]",
);

const params = template.Parameters ?? {};
const expectedParams: Record<string, string> = {
  IngestUrl: "String",
  SigningSecretArn: "String",
  LogGroupNames: "CommaDelimitedList",
  FilterPattern: "String",
  AlarmsEndpointUrl: "String",
  CreateAlarmTopic: "String",
  LogRetentionDays: "Number",
  ReservedConcurrency: "Number",
};
for (const [name, type] of Object.entries(expectedParams)) {
  expect(params[name]?.Type === type, `Parameter ${name} must be ${type}`);
}

for (const name of [
  "HasReservedConcurrency",
  "CreateTopic",
  "HasAlarmsEndpoint",
]) {
  expect(Boolean(template.Conditions?.[name]), `Condition ${name} missing`);
}

const resources = template.Resources ?? {};
const expectedResources: Record<string, string> = {
  ForwarderFunction: "AWS::Serverless::Function",
  ForwarderLogGroup: "AWS::Logs::LogGroup",
  ForwarderInvokePermission: "AWS::Lambda::Permission",
  AlarmTopic: "AWS::SNS::Topic",
  AlarmTopicPolicy: "AWS::SNS::TopicPolicy",
  AlarmSubscription: "AWS::SNS::Subscription",
};
for (const [name, type] of Object.entries(expectedResources)) {
  const resource = resources[name] as { Type?: string } | undefined;
  expect(resource?.Type === type, `Resource ${name} must be ${type}`);
}
const forEach = resources["Fn::ForEach::SubscriptionFilters"];
expect(
  Array.isArray(forEach) &&
    forEach.length === 3 &&
    JSON.stringify(forEach[2]).includes("AWS::Logs::SubscriptionFilter"),
  "Fn::ForEach::SubscriptionFilters must create AWS::Logs::SubscriptionFilter",
);

const fn = resources.ForwarderFunction as
  { Properties?: { Policies?: unknown[]; Runtime?: string } } | undefined;
const policies = JSON.stringify(fn?.Properties?.Policies ?? []);
expect(
  policies.includes("secretsmanager:GetSecretValue") &&
    policies.includes('"Ref":"SigningSecretArn"') &&
    !policies.includes('"*"'),
  "ForwarderFunction policy must allow only secretsmanager:GetSecretValue on SigningSecretArn",
);
expect(fn?.Properties?.Runtime === "nodejs22.x", "Runtime must be nodejs22.x");

for (const name of ["ForwarderFunctionArn", "AlarmTopicArn"]) {
  expect(Boolean(template.Outputs?.[name]), `Output ${name} missing`);
}

if (problems.length > 0) {
  console.error(`template.yaml: ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `template.yaml OK: ${Object.keys(params).length} parameters, ${Object.keys(resources).length} resources, ${Object.keys(template.Outputs ?? {}).length} outputs.`,
);
