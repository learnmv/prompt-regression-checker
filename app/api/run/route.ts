import { NextResponse } from "next/server";
import { saveRun } from "../../../lib/db";
import { JUDGE_MODEL, JUDGED_RUN_DEADLINE_MS } from "../../../lib/judge";
import { runSuite } from "../../../lib/run";
import { SuiteSchema } from "../../../lib/types";

export const maxDuration = 60;

const MAX_BODY_BYTES = 32 * 1024;

export async function POST(req: Request) {
  const started = performance.now();
  const flags = new URL(req.url).searchParams.getAll("judge");
  if (flags.length > 1 || (flags.length === 1 && flags[0] !== "0" && flags[0] !== "1")) {
    return NextResponse.json({ error: "Set judge once to 0 or 1" }, { status: 400 });
  }
  const withJudge = flags[0] === "1";
  if (withJudge && process.env.ENABLE_SEMANTIC_JUDGE !== "1") {
    return NextResponse.json({ error: "Semantic judging is disabled on this server" }, { status: 403 });
  }

  if (req.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }

  const reader = req.body?.getReader();
  const buffer = new Uint8Array(MAX_BODY_BYTES);
  let bytes = 0;
  let body: unknown;
  try {
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (bytes + value.byteLength > buffer.length) {
          void reader.cancel().catch(() => {});
          return NextResponse.json({ error: "Request body exceeds 32 KiB" }, { status: 413 });
        }
        buffer.set(value, bytes);
        bytes += value.byteLength;
      }
    }
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, bytes)));
  } catch {
    void reader?.cancel().catch(() => {});
    return NextResponse.json({ error: "Request body must be JSON" }, { status: 400 });
  } finally {
    reader?.releaseLock();
  }

  const parsed = SuiteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid suite",
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
      { status: 400 },
    );
  }

  if (withJudge && parsed.data.judge !== JUDGE_MODEL) {
    return NextResponse.json({
      error: "Invalid suite",
      issues: [{ path: "judge", message: `Use ${JUDGE_MODEL} for semantic judging` }],
    }, { status: 400 });
  }

  const result = await runSuite(parsed.data, withJudge ? started + JUDGED_RUN_DEADLINE_MS : undefined);
  if (result === null) {
    return NextResponse.json({ error: "Run deadline expired before generation started" }, { status: 408 });
  }
  const runId = process.env.ENABLE_RUN_HISTORY === "1" ? await saveRun(result) : null;
  return NextResponse.json(runId === null ? result : { ...result, runId });
}
