import { NextResponse } from "next/server";
import { runSuite } from "../../../lib/run";
import { SuiteSchema } from "../../../lib/types";

export const maxDuration = 60;

const MAX_BODY_BYTES = 32 * 1024;

export async function POST(req: Request) {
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

  return NextResponse.json(await runSuite(parsed.data));
}
