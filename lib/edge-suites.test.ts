import { link, mkdtemp, mkdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadEdgeSuite, MAX_SUITE_BYTES, readSuiteFile } from "./edge-suites";
import type { Suite } from "./types";

const sample: Suite = {
  name: "Synthetic summaries",
  promptA: "Summarize in JSON.",
  promptB: "Summarize the issue and request in JSON.",
  models: ["openai/gpt-4o-mini"],
  judge: "openai/gpt-4.1-mini",
  cases: [{ id: "preview", input: "Le rapport s’affiche à moitié.", expect: "", checks: ["valid_json"] }],
};

describe("optional Edge suite discovery", () => {
  let root: string;
  let dir: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "edge suites ")));
    dir = join(root, "data", "suites");
    vi.spyOn(process, "cwd").mockReturnValue(root);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it("fails closed for a missing or excessively populated suite directory", async () => {
    expect(await loadEdgeSuite()).toBeUndefined();
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "a.edge.json"), JSON.stringify(sample));
    await Promise.all(Array.from({ length: 128 }, (_, index) =>
      writeFile(join(dir, `ignored-${index}.txt`), "")));
    expect(await loadEdgeSuite()).toBeUndefined();
  });

  it("returns the lexically first valid file and ignores names outside the slug policy", async () => {
    await mkdir(dir, { recursive: true });
    const candidates = [
      ["-leading.edge.json", JSON.stringify({ ...sample, name: "Unsafe" })],
      ["UPPER.edge.json", JSON.stringify({ ...sample, name: "Unsafe" })],
      ["a.edge.json", "bad JSON"],
      ["b.edge.json", JSON.stringify({ ...sample, judge: "outside-judge" })],
      ["z.edge.json", JSON.stringify({ ...sample, name: "Later" })],
      ["m.edge.json", JSON.stringify(sample)],
    ];
    await Promise.all(candidates.map(([filename, contents]) => writeFile(join(dir, filename), contents)));
    expect(await loadEdgeSuite()).toEqual(sample);
  });

  it("rejects an escaped suite directory", async () => {
    await mkdir(join(root, "data"));
    const other = join(root, "outside");
    await mkdir(other);
    await writeFile(join(other, "a.edge.json"), JSON.stringify(sample));
    await symlink(other, dir, "junction");
    expect(await loadEdgeSuite()).toBeUndefined();
  });

  it("ignores linked files in an otherwise regular suite directory", async () => {
    await mkdir(dir, { recursive: true });
    const source = join(root, "source.json");
    const hardlink = join(dir, "linked.edge.json");
    await writeFile(source, JSON.stringify(sample));
    await link(source, hardlink);
    await expect(readSuiteFile(hardlink)).rejects.toThrow("not a link");
    expect(await loadEdgeSuite()).toBeUndefined();
  });

  it("enforces the exact byte limit and rejects invalid UTF-8, BOM, and schema contents", async () => {
    await mkdir(dir, { recursive: true });
    const path = join(dir, "a.edge.json");
    const json = JSON.stringify(sample);
    const content = json + " ".repeat(MAX_SUITE_BYTES - Buffer.byteLength(json));
    await writeFile(path, content);
    expect((await readSuiteFile(path)).suite).toEqual(sample);
    await writeFile(path, `${content} `);
    await expect(readSuiteFile(path)).rejects.toThrow("exceeds 32 KiB");
    await writeFile(path, Buffer.from([0xff, 0xfe]));
    await expect(readSuiteFile(path)).rejects.toThrow("valid UTF-8 JSON");
    await writeFile(path, "\uFEFF" + json);
    await expect(readSuiteFile(path)).rejects.toThrow("without a BOM");
    await writeFile(path, JSON.stringify({ ...sample, cases: [{ ...sample.cases[0], checks: ["unknown"] }] }));
    await expect(readSuiteFile(path)).rejects.toThrow("cases.0.checks.0");
    expect(await loadEdgeSuite()).toBeUndefined();
  });
});
