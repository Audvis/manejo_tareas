// The AWS SDK v3 ships with the nodejs22.x Lambda runtime and is marked
// external in the esbuild bundle (template.yaml), so it is not a dependency.
// This declares the small surface config.ts uses so the project typechecks
// without installing the SDK.
declare module "@aws-sdk/client-secrets-manager" {
  export class GetSecretValueCommand {
    constructor(input: { SecretId: string });
  }
  export class SecretsManagerClient {
    constructor(config: Record<string, unknown>);
    send(command: GetSecretValueCommand): Promise<{ SecretString?: string }>;
  }
}
