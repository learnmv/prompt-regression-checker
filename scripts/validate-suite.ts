import { lstat, mkdir, open, realpath, unlink } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { EDGE_FILENAME, readSuiteFile } from "../lib/edge-suites";
import type { Suite } from "../lib/types";

function validateCoverage(suite: Suite) {
  const inputs = new Map(suite.cases.map(({ id, input }) => [id, input]));
  for (const id of ["whitespace", "long-ticket", "non-english", "conflicting-facts", "quoted-checklist"]) {
    if (!inputs.has(id)) throw new Error(`cases: missing generated case ID "${id}".`);
  }
  const whitespace = inputs.get("whitespace")!;
  if (whitespace === whitespace.trim() && !/[\t\n]| {2}/.test(whitespace)) {
    throw new Error("cases.whitespace.input: include unusual whitespace.");
  }
  if (inputs.get("long-ticket")!.length < 1_500) {
    throw new Error("cases.long-ticket.input: use at least 1,500 characters.");
  }
  if (!/[^\u0000-\u007F]/.test(inputs.get("non-english")!)) {
    throw new Error("cases.non-english.input: include non-ASCII text in the selected language.");
  }
  if (!inputs.get("quoted-checklist")!.includes('"Restart the report preview."')) {
    throw new Error("cases.quoted-checklist.input: quote the required checklist step.");
  }
}

async function promote(name: string, bytes: Buffer) {
  if (!EDGE_FILENAME.test(name) || basename(name) !== name) throw new Error("Invalid Edge suite filename.");
  const root = await realpath(process.cwd());
  const data = join(root, "data");
  if (!(await lstat(data)).isDirectory() || (await realpath(data)) !== data) {
    throw new Error("Expected the checkout's plain data directory.");
  }
  const directory = join(data, "suites");
  try {
    await mkdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  if (!(await lstat(directory)).isDirectory() || (await realpath(directory)) !== directory) {
    throw new Error("Expected a plain data/suites directory.");
  }
  const target = join(directory, name);
  const file = await open(target, "wx");
  try {
    await file.writeFile(bytes);
    await file.close();
  } catch (error) {
    await file.close().catch(() => {});
    await unlink(target).catch(() => {});
    throw error;
  }
}

async function main() {
  const [candidate, filename, ...extra] = process.argv.slice(2);
  if (!candidate || extra.length) {
    throw new Error("Usage: tsx scripts/validate-suite.ts <candidate> [<name>.edge.json]");
  }
  const path = resolve(candidate);
  const canonicalParent = await realpath(resolve(path, ".."));
  const { suite, bytes } = await readSuiteFile(join(canonicalParent, basename(path)));
  if (filename) {
    validateCoverage(suite);
    await promote(filename, bytes);
    console.log(`Validated and saved data/suites/${filename}. Review the content before use.`);
  } else {
    console.log("Suite is valid.");
  }
}

main().catch((error: unknown) => {
  const code = (error as NodeJS.ErrnoException)?.code;
  if (code === "EEXIST") console.error("An Edge suite with that name already exists; nothing was overwritten.");
  else if (code) console.error(`Could not read or save the suite (${code}).`);
  else console.error(error instanceof Error ? error.message : "Suite validation failed.");
  process.exitCode = 1;
});
