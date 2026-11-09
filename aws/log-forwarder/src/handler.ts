import type { CloudWatchLogsEvent } from "aws-lambda";
import { chunkEvents } from "./chunk";
import { getConfig } from "./config";
import { decodeLogsEvent } from "./decode";
import { groupLogEvents } from "./group";
import { sendChunk } from "./send";

// design §9: decode → drop control → group → chunk → sign → send.

export async function handler(event: CloudWatchLogsEvent): Promise<void> {
  const data = decodeLogsEvent(event);
  if (!data) {
    console.log(
      JSON.stringify({ level: "INFO", msg: "control message dropped" }),
    );
    return;
  }
  const config = await getConfig();
  const groups = groupLogEvents(data.logEvents);
  const chunks = chunkEvents(
    {
      owner: data.owner,
      region: process.env.AWS_REGION ?? "us-east-1",
      logGroup: data.logGroup,
      logStream: data.logStream,
      subscriptionFilters: data.subscriptionFilters,
    },
    groups,
    { maxBytes: config.maxBodyBytes, maxEvents: config.maxEvents },
  );
  const statuses: string[] = [];
  for (const chunk of chunks) {
    const res = await sendChunk(
      config.ingestUrl,
      config.secret,
      JSON.stringify(chunk.body),
      chunk.body.batchId,
    );
    statuses.push(res.result ?? String(res.status));
  }
  console.log(
    JSON.stringify({
      level: "INFO",
      logGroup: data.logGroup,
      events: data.logEvents.length,
      groups: groups.length,
      chunks: chunks.length,
      status: statuses,
    }),
  );
}
