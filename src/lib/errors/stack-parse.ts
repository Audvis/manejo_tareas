import type { ErrorLevel } from "@/lib/domain/enums";
import type { Frame } from "./normalized";

// design §8.9 step 2: text parsers for Node.js, Python and Java stack traces
// plus level detection. Every parser returns frames innermost first, so
// frames[0] is always the raising function.

export type ParsedStack = {
  language: "node" | "python" | "java";
  errorType: string;
  message: string;
  frames: Frame[];
  raw: string;
};

const LEVEL_ORDER: ErrorLevel[] = [
  "debug",
  "info",
  "warning",
  "error",
  "fatal",
];

export function levelRank(level: ErrorLevel): number {
  return LEVEL_ORDER.indexOf(level);
}

export function maxLevel(a: ErrorLevel, b: ErrorLevel): ErrorLevel {
  return levelRank(a) >= levelRank(b) ? a : b;
}

// --- AWS Lambda line prefix -------------------------------------------------

const LAMBDA_PREFIX =
  /^\d{4}-\d\d-\d\dT[\d:.]+Z\t([0-9a-f-]{36})\t(ERROR|WARN|INFO)\t/;

export function stripLambdaPrefix(text: string): {
  text: string;
  requestId?: string;
  level?: ErrorLevel;
} {
  const match = LAMBDA_PREFIX.exec(text);
  if (!match) return { text };
  const level: ErrorLevel =
    match[2] === "ERROR" ? "error" : match[2] === "WARN" ? "warning" : "info";
  return { text: text.slice(match[0].length), requestId: match[1], level };
}

// --- Level detection --------------------------------------------------------

export function detectLevel(text: string, hasStack: boolean): ErrorLevel {
  let level: ErrorLevel | null = null;
  if (/\b(?:FATAL|CRITICAL)\b/.test(text)) level = "fatal";
  else if (/ERROR|Error|Exception|Traceback/.test(text)) level = "error";
  else if (/\bWARN(?:ING)?\b/.test(text)) level = "warning";
  else if (/\bINFO\b/.test(text)) level = "info";
  else if (/\b(?:DEBUG|TRACE)\b/.test(text)) level = "debug";
  if (hasStack) return maxLevel(level ?? "error", "error");
  return level ?? "info";
}

// --- Node.js ----------------------------------------------------------------

const NODE_HEADER = /^(?:\S+\s+)*?(\w*(?:Error|Exception))(?: \[\w+\])?: (.*)$/;
const NODE_FRAME = /^\s+at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/;

function nodeInApp(file: string): boolean {
  return !/node_modules|node:internal|^internal\//.test(file);
}

function parseNode(lines: string[]): ParsedStack | null {
  for (let i = 0; i < lines.length; i++) {
    const header = NODE_HEADER.exec(lines[i]!);
    if (!header) continue;
    const frames: Frame[] = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const m = NODE_FRAME.exec(lines[j]!);
      if (!m) break;
      const file = m[2]!;
      frames.push({
        function: m[1] ?? null,
        filename: file,
        abs_path: file,
        lineno: Number(m[3]),
        colno: Number(m[4]),
        in_app: nodeInApp(file),
      });
    }
    if (frames.length === 0) continue;
    return {
      language: "node",
      errorType: header[1]!,
      message: header[2]!.trim(),
      frames,
      raw: lines.slice(i, j).join("\n"),
    };
  }
  return null;
}

// --- Python -----------------------------------------------------------------

const PY_TRACEBACK = /^\s*Traceback \(most recent call last\):\s*$/;
const PY_FRAME = /^\s*File "(.+)", line (\d+), in (.+)$/;
const PY_FINAL = /^([\w.]+(?:Error|Exception|Exit|Interrupt|Warning)?): ?(.*)$/;

function pythonInApp(file: string): boolean {
  return !/site-packages|dist-packages|\/lib\/python/.test(file);
}

function parsePython(lines: string[]): ParsedStack | null {
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (PY_TRACEBACK.test(lines[i]!)) start = i; // the last traceback wins
  }
  if (start === -1) return null;
  const frames: Frame[] = [];
  let errorType: string | null = null;
  let message = "";
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!;
    const frame = PY_FRAME.exec(line);
    if (frame) {
      const next = lines[i + 1];
      const hasContext =
        next !== undefined && /^\s{2,}\S/.test(next) && !PY_FRAME.test(next);
      frames.push({
        filename: frame[1]!,
        abs_path: frame[1]!,
        function: frame[3]!.trim(),
        lineno: Number(frame[2]),
        in_app: pythonInApp(frame[1]!),
        context_line: hasContext ? next.trim() : null,
      });
      if (hasContext) i++;
      continue;
    }
    if (!/^\s/.test(line)) {
      const final = PY_FINAL.exec(line.trim());
      if (final) {
        errorType = final[1]!;
        message = final[2]!.trim();
        end = i + 1;
        break;
      }
    }
  }
  if (!errorType) return null;
  return {
    language: "python",
    errorType,
    message,
    frames: frames.reverse(), // Python prints most recent call last
    raw: lines.slice(start, end).join("\n"),
  };
}

// --- Java / JVM -------------------------------------------------------------

const JAVA_HEADER =
  /^(?:Exception in thread "[^"]*" )?([\w$.]+(?:Exception|Error|Throwable))(?:: (.*))?$/;
const JAVA_CAUSED_BY =
  /^Caused by: ([\w$.]+(?:Exception|Error|Throwable))(?:: (.*))?$/;
const JAVA_FRAME =
  /^\s+at (?:[\w.$-]+(?:@[\w.-]+)?\/)?([\w$.<>]+)\.([\w$<>]+)\(([^:)]+)(?::(\d+))?\)$/;
const JAVA_LIBRARY =
  /^(?:java\.|javax\.|jdk\.|sun\.|org\.springframework\.|kotlin\.)/;

function parseJava(lines: string[]): ParsedStack | null {
  for (let i = 0; i < lines.length; i++) {
    const header = JAVA_HEADER.exec(lines[i]!.trim());
    if (!header) continue;
    type Section = { type: string; message: string; frames: Frame[] };
    const sections: Section[] = [
      { type: header[1]!, message: (header[2] ?? "").trim(), frames: [] },
    ];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const line = lines[j]!;
      const frame = JAVA_FRAME.exec(line);
      if (frame) {
        const cls = frame[1]!;
        sections[sections.length - 1]!.frames.push({
          module: cls,
          function: frame[2]!,
          filename: frame[3]!,
          lineno: frame[4] ? Number(frame[4]) : null,
          in_app: !JAVA_LIBRARY.test(cls),
        });
        continue;
      }
      const cause = JAVA_CAUSED_BY.exec(line.trim());
      if (cause) {
        sections.push({
          type: cause[1]!,
          message: (cause[2] ?? "").trim(),
          frames: [],
        });
        continue;
      }
      if (/^\s*\.\.\. \d+ (?:more|common frames omitted)/.test(line)) continue;
      break;
    }
    if (sections.every((s) => s.frames.length === 0)) continue;
    // The root cause names the error; its frames are where it was thrown.
    const root = sections[sections.length - 1]!;
    const withFrames = [...sections].reverse().find((s) => s.frames.length);
    return {
      language: "java",
      errorType: root.type,
      message: root.message,
      frames: root.frames.length ? root.frames : (withFrames?.frames ?? []),
      raw: lines.slice(i, j).join("\n"),
    };
  }
  return null;
}

/** Tries Python, Java and Node parsers, in that order. */
export function parseStack(text: string): ParsedStack | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  return parsePython(lines) ?? parseJava(lines) ?? parseNode(lines);
}

export type ParsedLogLine = {
  message: string;
  level: ErrorLevel;
  errorType?: string;
  frames: Frame[];
  stackRaw?: string;
  tags: Record<string, string>;
};

/** One (possibly multi-line) plain-text log event → normalized parts. */
export function parseTextLog(text: string): ParsedLogLine {
  const prefix = stripLambdaPrefix(text.replace(/\s+$/, ""));
  const body = prefix.text;
  const stack = parseStack(body);
  const tags: Record<string, string> = {};
  if (prefix.requestId) tags.awsRequestId = prefix.requestId;
  let level = detectLevel(body, stack !== null);
  if (prefix.level) level = maxLevel(level, prefix.level);
  if (!stack) {
    return { message: body, level, frames: [], tags };
  }
  return {
    message: stack.message,
    level,
    errorType: stack.errorType,
    frames: stack.frames,
    stackRaw: stack.raw,
    tags,
  };
}
