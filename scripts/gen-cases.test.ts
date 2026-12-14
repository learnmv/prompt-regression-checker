import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Suite } from "../lib/types";

const source = `
using System;
using System.IO;
using System.Linq;
using System.Threading;

public class FakeDroid {
    public static int Main(string[] args) {
        if (args.Length != 10 || args[0] != "exec" || args[1] != "--require-folder-trust" ||
            args[2] != "--auto" || args[3] != "low" ||
            args[4] != "--only-tools" || args[5] != "create-cli" ||
            args[6] != "--cwd" || args[7] != Directory.GetCurrentDirectory() ||
            args[8] != "--file") return 72;
        var path = Path.Combine(args[7], "edge-cases.json");
        if (!File.ReadAllText(args[9]).EndsWith("Candidate path: " + path + "\\n"))
            return 73;
        var mode = Environment.GetEnvironmentVariable("TEST_FAKE_DROID_MODE");
        if (mode == "timeout") Thread.Sleep(15000);
        if (mode == "error") return 21;
        if (mode == "missing") return 0;
        if (mode == "directory") {
            Directory.CreateDirectory(path);
            return 0;
        }
        var candidate = File.ReadAllBytes(Environment.GetEnvironmentVariable("TEST_FAKE_DROID_CANDIDATE"));
        if (mode == "bom") candidate = new byte[] { 0xef, 0xbb, 0xbf }.Concat(candidate).ToArray();
        if (mode == "bad-utf8") candidate = new byte[] { 0xc3, 0x28 };
        if (mode == "large") candidate = new byte[32769];
        File.WriteAllBytes(path, candidate);
        if (mode == "extra") File.WriteAllText(Path.Combine(args[7], "unexpected.txt"), "unexpected");
        return 0;
    }
}
`;

const candidate: Suite = {
  name: "Synthetic edge test",
  promptA: "Summarize the ticket.",
  promptB: "Summarize the request as JSON.",
  models: ["openai/gpt-4o-mini"],
  judge: "openai/gpt-4.1-mini",
  cases: [
    ["whitespace", "  The report preview freezes.\t\n"],
    ["long-ticket", "The report preview does not load. ".repeat(46)],
    ["non-english", "Le rapport est affiché partiellement."],
    ["conflicting-facts", "One note says the preview works; a later note says it does not."],
    ["quoted-checklist", 'The checklist says "Restart the report preview." The report remains blank.'],
  ].map(([id, input]) => ({ id, input, expect: "Summarize the observations without guessing.", checks: ["valid_json"] })),
};

const windows = process.platform === "win32";
const executeFlags = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass"];

describe.skipIf(!windows)("gen-cases.ps1 with fake Droid", () => {
  let root: string;
  let droid: string;
  let fixture: string;
  const repo = process.cwd();
  const literal = (path: string) => `'${path.replaceAll("'", "''")}'`;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "generator checkout with spaces "));
    for (const dir of ["scripts", "lib", "data"]) mkdirSync(join(root, dir));
    for (const file of ["scripts/gen-cases.ps1", "scripts/validate-suite.ts", "lib/edge-suites.ts", "lib/judge.ts", "lib/models.ts", "lib/types.ts", "lib/checks.ts"]) {
      copyFileSync(join(repo, file), join(root, file));
    }
    symlinkSync(join(repo, "node_modules"), join(root, "node_modules"), "junction");
    fixture = join(root, "fake candidate.json");
    droid = join(root, "fake droid.exe");
    const cs = join(root, "fake droid.cs");
    writeFileSync(cs, source);
    execFileSync("powershell.exe", [...executeFlags, "-Command",
      `Add-Type -Path ${literal(cs)} -OutputAssembly ${literal(droid)} -OutputType ConsoleApplication`],
    { timeout: 15_000, windowsHide: true });
  }, 20_000);

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  function run(mode: string, name: string, input: unknown = candidate) {
    writeFileSync(fixture, typeof input === "string" ? input : JSON.stringify(input));
    const child = spawnSync("powershell.exe", [...executeFlags, "-File", join(root, "scripts", "gen-cases.ps1"),
      "-Name", name, "-DroidPath", droid, "-TimeoutSeconds", mode === "timeout" ? "1" : "10"], {
      cwd: tmpdir(),
      env: { ...process.env, TEST_FAKE_DROID_MODE: mode, TEST_FAKE_DROID_CANDIDATE: fixture },
      encoding: "utf8",
      timeout: 15_000,
      windowsHide: true,
    });
    if (child.error) throw child.error;
    return { status: child.status, text: child.stdout + child.stderr };
  }

  const installed = (name: string) => join(root, "data", "suites", `${name}.edge.json`);

  it("validates and saves one UTF-8 file from a path with spaces and never overwrites it", () => {
    const first = run("valid", "checked");
    expect(first.text).toContain("Validated and saved data/suites/checked.edge.json");
    expect(first.status).toBe(0);
    expect(JSON.parse(readFileSync(installed("checked"), "utf8"))).toEqual(candidate);
    expect(run("valid", "checked", { ...candidate, name: "Changed" }).status).toBe(1);
    expect(JSON.parse(readFileSync(installed("checked"), "utf8"))).toEqual(candidate);
  }, 15_000);

  it.each([
    ["missing", "exactly one regular"],
    ["directory", "exactly one regular"],
    ["extra", "exactly one regular"],
    ["bom", "without a BOM"],
    ["bad-utf8", "valid UTF-8 JSON"],
    ["large", "exceeds 32 KiB"],
    ["error", "exited with code 21"],
    ["timeout", "timed out"],
  ])("rejects %s output without promotion", (mode, message) => {
    const result = run(mode, mode);
    expect(result.status).toBe(1);
    expect(result.text).toContain(message);
    expect(existsSync(installed(mode))).toBe(false);
  }, 15_000);

  it("reports useful errors for malformed JSON, bad checks, and missing category coverage", () => {
    const options = [
      ["malformed", "not JSON", "valid UTF-8 JSON"],
      ["bad-check", { ...candidate, cases: [{ ...candidate.cases[0], checks: ["invalid"] }] }, "cases.0.checks.0"],
      ["incomplete", { ...candidate, cases: [candidate.cases[0]] }, "missing generated case ID"],
    ] as const;
    for (const [name, input, message] of options) {
      const result = run("valid", name, input);
      expect(result.status).toBe(1);
      expect(result.text).toContain(message);
      expect(existsSync(installed(name))).toBe(false);
    }
  }, 20_000);
});
