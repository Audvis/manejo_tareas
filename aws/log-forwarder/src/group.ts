// design §9 (AC 45): rebuild multi-line stack traces that CloudWatch split
// into one log event per line.

export type RawLogEvent = { id: string; timestamp: number; message: string };

export type GroupedEvent = {
  id: string;
  timestamp: number;
  message: string;
  groupedIds: string[];
};

const CONTINUATION = [
  /^\s+at\s/,
  /^\s+File ".*", line \d+/,
  /^\s{2,}\S/,
  /^Caused by:/,
  /^\s*\.\.\. \d+ (more|common frames omitted)/,
  /^During handling of the above exception/,
];
const TRACEBACK_START = /^Traceback \(most recent call last\):/;
const PYTHON_TERMINAL = /^[\w.]+(?:Error|Exception|Exit|Interrupt|Warning)?: ?/;
const MAX_GAP_MS = 1000;
export const MAX_GROUPED_IDS = 1000;

type Open = GroupedEvent & {
  lines: string[];
  last: number;
  inTraceback: boolean;
};

function stripNewline(message: string): string {
  return message.replace(/\r?\n$/, "");
}

export function groupLogEvents(events: RawLogEvent[]): GroupedEvent[] {
  const sorted = [...events].sort(
    (a, b) =>
      a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const out: GroupedEvent[] = [];
  let current: Open | null = null;

  const close = () => {
    if (!current) return;
    out.push({
      id: current.id,
      timestamp: current.timestamp,
      message: current.lines.join("\n"),
      groupedIds: current.groupedIds,
    });
    current = null;
  };

  for (const event of sorted) {
    const line = stripNewline(event.message);
    const open = current as Open | null;
    const withinGap =
      open !== null && event.timestamp - open.last <= MAX_GAP_MS;
    const isContinuation =
      open !== null &&
      withinGap &&
      (CONTINUATION.some((re) => re.test(line)) ||
        (open.inTraceback && !TRACEBACK_START.test(line)));

    if (open && isContinuation) {
      open.lines.push(line);
      if (open.groupedIds.length < MAX_GROUPED_IDS)
        open.groupedIds.push(event.id);
      open.last = event.timestamp;
      if (open.inTraceback && !/^\s/.test(line) && PYTHON_TERMINAL.test(line)) {
        open.inTraceback = false;
      }
      continue;
    }
    close();
    current = {
      id: event.id,
      timestamp: event.timestamp,
      message: "",
      groupedIds: [event.id],
      lines: [line],
      last: event.timestamp,
      inTraceback: TRACEBACK_START.test(line),
    };
  }
  close();
  return out;
}
