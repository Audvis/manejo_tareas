// Round 2 finding #1 reproduction (not part of the repo): warm-up POST, an
// 8 x 256 KiB chunked POST, then 4 small POSTs on the same undici pool.
// Usage: node chunked-repro.mjs [url]
const url = process.argv[2] ?? "http://localhost:3000/api/mcp";
const small = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
const headers = {
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
};
let failures = 0;

async function smallPost(label) {
  try {
    const res = await fetch(url, { method: "POST", headers, body: small });
    await res.text();
    console.log(`${label}: ${res.status} connection: ${res.headers.get("connection")}`);
  } catch (err) {
    failures++;
    console.log(`${label}: FAIL ${err.cause?.code ?? err.message}`);
  }
}

await smallPost("warm-up");
const chunk = new TextEncoder().encode("x".repeat(256 * 1024));
let sent = 0;
const stream = new ReadableStream({
  pull(controller) {
    if (sent >= 8) return controller.close();
    sent++;
    controller.enqueue(chunk);
  },
});
try {
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: stream,
    duplex: "half",
  });
  const text = await res.text();
  console.log(
    `chunked: ${res.status} connection: ${res.headers.get("connection")} (client pushed ${sent} chunks) body: ${text.slice(0, 120)}`,
  );
  if (res.status !== 413) failures++;
} catch (err) {
  failures++;
  console.log(`chunked: FAIL ${err.cause?.code ?? err.message} (pushed ${sent})`);
}
for (let i = 0; i < 4; i++) await smallPost(`next #${i}`);
console.log(failures === 0 ? "RESULT PASS" : `RESULT FAIL (${failures})`);
process.exit(failures === 0 ? 0 : 1);
