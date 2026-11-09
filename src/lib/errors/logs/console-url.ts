// design §8.9 step 5 (CWL-7): deep link to the log events around an event.
// The console expects its own double encoding: encodeURIComponent, then
// every "%" becomes "$25"; the fragment's "?", "=", "&" are "$3F", "$3D", "$26".

export function consoleEncode(value: string): string {
  return encodeURIComponent(value).replace(/%/g, "$25");
}

export function logsConsoleUrl(input: {
  region: string;
  logGroup: string;
  logStream: string;
  timestamp: number;
}): string {
  const { region } = input;
  const start = input.timestamp - 60_000;
  const end = input.timestamp + 60_000;
  return (
    `https://${region}.console.aws.amazon.com/cloudwatch/home?region=${region}` +
    `#logsV2:log-groups/log-group/${consoleEncode(input.logGroup)}` +
    `/log-events/${consoleEncode(input.logStream)}` +
    `$3Fstart$3D${start}$26end$3D${end}`
  );
}
