import { describe, expect, it } from "vitest";
import { regionFromArn, validateCertUrl, validateSnsUrl } from "./cert-url";

const topic = "arn:aws:sns:us-east-1:123456789012:demo-alarms";
const cnTopic = "arn:aws-cn:sns:cn-north-1:123456789012:demo-alarms";

describe("validateCertUrl (§8.8, AC 42)", () => {
  it.each([
    "https://sns.us-east-1.amazonaws.com/SimpleNotificationService-abc.pem",
    "https://sns.us-east-1.amazonaws.com/x.pem",
  ])("accepts %s", (url) => {
    expect(validateCertUrl(url, topic)).not.toBeNull();
  });

  it("accepts the China partition host", () => {
    expect(
      validateCertUrl("https://sns.cn-north-1.amazonaws.com.cn/x.pem", cnTopic),
    ).not.toBeNull();
  });

  it.each([
    ["http", "http://sns.us-east-1.amazonaws.com/x.pem"],
    ["suffix host", "https://sns.us-east-1.amazonaws.com.evil.com/x.pem"],
    ["path trick", "https://evil.com/sns.us-east-1.amazonaws.com/x.pem"],
    ["other AWS host", "https://s3.us-east-1.amazonaws.com/x.pem"],
    ["port", "https://sns.us-east-1.amazonaws.com:8443/x.pem"],
    ["userinfo", "https://user:pass@sns.us-east-1.amazonaws.com/x.pem"],
    ["not .pem", "https://sns.us-east-1.amazonaws.com/x.txt"],
    ["region mismatch", "https://sns.eu-west-1.amazonaws.com/x.pem"],
    ["garbage", "not a url"],
  ])("rejects %s", (_name, url) => {
    expect(validateCertUrl(url, topic)).toBeNull();
  });
});

describe("validateSnsUrl (SubscribeURL)", () => {
  it("does not require .pem but keeps host and region rules", () => {
    expect(
      validateSnsUrl(
        "https://sns.us-east-1.amazonaws.com/?Action=ConfirmSubscription&Token=x",
        topic,
      ),
    ).not.toBeNull();
    expect(
      validateSnsUrl("https://example.com/?Action=ConfirmSubscription", topic),
    ).toBeNull();
  });

  it("regionFromArn reads the fourth ARN field", () => {
    expect(regionFromArn(topic)).toBe("us-east-1");
    expect(regionFromArn("arn:aws:cloudwatch:eu-west-1:1:alarm:x")).toBe(
      "eu-west-1",
    );
    expect(regionFromArn("nope")).toBeNull();
  });
});
