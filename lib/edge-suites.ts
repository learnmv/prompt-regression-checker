import { constants } from "node:fs";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { JUDGE_MODEL } from "./judge";
import { SuiteSchema, type Suite } from "./types";

export const MAX_SUITE_BYTES = 32 * 1024;
export const EDGE_FILENAME = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?\.edge\.json(?![\s\S])/;

const MAX_DIRECTORY_ENTRIES = 128;
const DISCOVERY_TIMEOUT_MS = 1_000;

export async function readSuiteFile(path: string): Promise<{ suite: Suite; bytes: Buffer }> {
  const details = await lstat(path);
  if (!details.isFile() || details.nlink !== 1 || (await realpath(path)) !== path) {
    throw new Error("Expected a regular suite file, not a link.");
  }
  if (details.size > MAX_SUITE_BYTES) throw new Error("Suite exceeds 32 KiB.");

  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  let bytes: Buffer;
  try {
    const opened = await file.stat();
    if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== details.dev || opened.ino !== details.ino) {
      throw new Error("Suite file changed before reading.");
    }
    const buffer = Buffer.alloc(MAX_SUITE_BYTES + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset > MAX_SUITE_BYTES) throw new Error("Suite exceeds 32 KiB.");
    bytes = buffer.subarray(0, offset);
  } finally {
    await file.close();
  }

  let json: unknown;
  try {
    const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    json = JSON.parse(content);
  } catch {
    throw new Error("Expected valid UTF-8 JSON without a BOM.");
  }
  const result = SuiteSchema.safeParse(json);
  if (!result.success) {
    throw new Error(result.error.issues.map(({ path, message }) =>
      `${path.join(".") || "suite"}: ${message}`).join("\n"));
  }
  if (result.data.judge !== JUDGE_MODEL) throw new Error(`judge: use ${JUDGE_MODEL}.`);
  return { suite: result.data, bytes };
}

async function discover(signal: AbortSignal): Promise<Suite | undefined> {
  const root = await realpath(process.cwd());
  const path = join(root, "data", "suites");
  if ((await realpath(path)) !== path) return;
  const dir = await opendir(path);
  const names = [];
  let count = 0;
  for await (const entry of dir) {
    if (signal.aborted || ++count > MAX_DIRECTORY_ENTRIES) return;
    if (entry.isFile() && EDGE_FILENAME.test(entry.name)) names.push(entry.name);
  }
  for (const name of names.sort()) {
    if (signal.aborted) return;
    try {
      return (await readSuiteFile(join(path, name))).suite;
    } catch {
      // Invalid optional files must not prevent a later valid fixture or the built-in fallback.
    }
  }
}

export async function loadEdgeSuite(): Promise<Suite | undefined> {
  const abort = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      discover(abort.signal).catch(() => undefined),
      new Promise<undefined>((resolve) => {
        timeout = setTimeout(() => {
          abort.abort();
          resolve(undefined);
        }, DISCOVERY_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}
