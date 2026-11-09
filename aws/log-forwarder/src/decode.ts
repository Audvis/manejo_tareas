import { gunzipSync } from "node:zlib";
import type {
  CloudWatchLogsDecodedData,
  CloudWatchLogsEvent,
} from "aws-lambda";

// design §9: the subscription filter payload is base64(gzip(JSON)).
// CONTROL_MESSAGE health checks carry no log data and are dropped.

export function decodeLogsEvent(
  event: CloudWatchLogsEvent,
): CloudWatchLogsDecodedData | null {
  const json = gunzipSync(Buffer.from(event.awslogs.data, "base64")).toString(
    "utf8",
  );
  const data = JSON.parse(json) as CloudWatchLogsDecodedData;
  if (data.messageType === "CONTROL_MESSAGE") return null;
  return data;
}
