import { describe, expect, it, vi } from "vitest";
import { POST } from "../app/api/run/route";
import { MODEL_CATALOG, type ModelId } from "./models";
import { parseCaseDraft, serializeRunRequest } from "./run-request";
import { SuiteSchema, type Suite } from "./types";

const runSuite = vi.hoisted(() => vi.fn(async () => ({ totalCalls: 2 })));
vi.mock("./run", () => ({ RUN_DEADLINE_MS: 50_000, runSuite }));

const sampleCase = {
  id: "  support-新  ",
  input: " \tSynthetic ticket: 返金 🙂\n ",
  expect: "",
  checks: [" valid_json ", " must_include : 返金 "],
};

const suite: Suite = {
  name: "Synthetic support",
  promptA: ' \n Baseline "quoted" 😀 \t',
  promptB: " Revised résumé \n ",
  models: ["openai/gpt-4o-mini"],
  judge: "openai/gpt-4.1-mini",
  cases: [sampleCase],
};

describe("parseCaseDraft", () => {
  it("does not echo the malformed draft or reuse the last valid array", () => {
    expect(parseCaseDraft(JSON.stringify([sampleCase])).ok).toBe(true);
    const result = parseCaseDraft('["sensitive draft",]');
    expect(result).toEqual({ ok: false, errors: ["cases: Enter a valid JSON array of case objects."] });
  });

  it.each(["{}", "null", "123"])("rejects a non-array draft (%s)", (text) => {
    expect(parseCaseDraft(text)).toEqual({ ok: false, errors: ["cases: Expected a JSON array of case objects."] });
  });

  it.each([0, 6])("rejects %i cases", (count) => {
    const cases = Array.from({ length: count }, (_, index) => ({ ...sampleCase, id: `case-${index}` }));
    const result = parseCaseDraft(JSON.stringify(cases));
    expect(result).toMatchObject({ ok: false, errors: [expect.stringMatching(/^cases: .*5|^cases: .*1/)] });
  });

  it("points to duplicate IDs without printing the ID text", () => {
    const result = parseCaseDraft(JSON.stringify([sampleCase, { ...sampleCase, id: "other" }, sampleCase]));
    expect(result).toEqual({ ok: false, errors: ["cases[0].id, cases[2].id: Case IDs must be distinct"] });
  });

  it.each([
    ["id", " \t "],
    ["id", "a".repeat(65)],
    ["input", "x".repeat(2_001)],
    ["expect", "x".repeat(2_001)],
    ["expect", undefined],
  ] as const)("reports an invalid %s at its field path", (field, value) => {
    const result = parseCaseDraft(JSON.stringify([{ ...sampleCase, [field]: value }]));
    expect(result).toEqual({ ok: false, errors: [expect.stringMatching(`^cases\\[0\\]\\.${field}: `)] });
  });

  it("points to a malformed check without printing the check text", () => {
    const result = parseCaseDraft(JSON.stringify([sampleCase, {
      ...sampleCase,
      id: "other",
      checks: ["valid_json", "max_words:private"],
    }]));
    expect(result).toEqual({
      ok: false,
      errors: ["cases[1].checks[1]: Use valid_json, max_words:N (a nonnegative safe integer), or must_include:word"],
    });
  });

  it("rejects duplicate checks", () => {
    const result = parseCaseDraft(JSON.stringify([{ ...sampleCase, checks: ["valid_json", "valid_json"] }]));
    expect(result).toEqual({ ok: false, errors: ["cases[0].checks: Checks must be distinct"] });
  });

  it("preserves case text, order and empty expect in schema-valid drafts", () => {
    const cases = [sampleCase, { ...sampleCase, id: " next ", expect: "\t Réponse attendue \n" }];
    expect(parseCaseDraft(` \n ${JSON.stringify(cases, null, 2)} \n `)).toEqual({ ok: true, cases });
  });
});

describe("serializeRunRequest", () => {
  it("returns the exact JSON body with Unicode, whitespace and escaping", () => {
    const result = serializeRunRequest(suite);
    expect(result).toEqual({ ok: true, body: JSON.stringify(suite) });
    if (!result.ok) throw Error(result.error);
    expect(JSON.parse(result.body)).toEqual(suite);
  });

  it("matches the streaming route for valid multibyte suites at 32,768 and 32,769 bytes", async () => {
    const bulk = "返".repeat(1_300);
    const cases = Array.from({ length: 5 }, (_, index) => ({
      ...sampleCase,
      id: `case-${index}`,
      input: index === 4 ? "end" : bulk,
      expect: index === 4 ? "" : bulk,
    }));
    const request = { ...suite, cases };
    cases[4].expect = "a".repeat(32_768 - Buffer.byteLength(JSON.stringify(request), "utf8"));

    function post(body: string) {
      return POST(new Request("http://localhost/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }));
    }

    const exactBody = JSON.stringify(request);
    expect(Buffer.byteLength(exactBody, "utf8")).toBe(32_768);
    expect(serializeRunRequest(request)).toEqual({ ok: true, body: exactBody });
    expect((await post(exactBody)).status).toBe(200);
    expect(runSuite).toHaveBeenCalledExactlyOnceWith(request, expect.any(Number), false);

    cases[4].expect += "a";
    const overBody = JSON.stringify(request);
    expect(Buffer.byteLength(overBody, "utf8")).toBe(32_769);
    expect(serializeRunRequest(request)).toEqual({
      ok: false,
      error: "Request body exceeds 32 KiB. Shorten the prompts or test cases.",
    });
    expect((await post(overBody)).status).toBe(413);
    expect(runSuite).toHaveBeenCalledTimes(1);
  });
});

describe("suite models", () => {
  it("accepts all ten verified models at once and still fits the 32 KiB cap", () => {
    const ten = [...MODEL_CATALOG];
    expect(SuiteSchema.safeParse({ ...suite, models: ten }).success).toBe(true);
    const result = serializeRunRequest({ ...suite, models: ten });
    expect(result.ok).toBe(true);
    expect(result.ok ? Buffer.byteLength(result.body, "utf8") : 0).toBeLessThan(32_768);
  });

  const invalid: [string, ModelId[]][] = [
    ["eleven models", [...MODEL_CATALOG, MODEL_CATALOG[0]]],
    ["a duplicate", [suite.models[0], suite.models[0]]],
    ["an unknown model id", ["unknown/model" as ModelId]],
    ["an empty list", []],
  ];
  it.each(invalid)("rejects %s", (_reason, models) => {
    const parsed = SuiteSchema.safeParse({ ...suite, models });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(parsed.error.issues.map(({ path }) => path[0])).toContain("models");
  });
});
