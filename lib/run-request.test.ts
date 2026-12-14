import { describe, expect, it, vi } from "vitest";
import { POST } from "../app/api/run/route";
import { MODEL_CATALOG } from "./models";
import { parseCaseDraft, serializeRunRequest } from "./run-request";
import type { Suite } from "./types";

const runSuite = vi.hoisted(() => vi.fn(async () => ({ totalCalls: 2 })));
// The route also imports RUN_DEADLINE_MS from lib/run; mirror the shipped 50 s value.
vi.mock("./run", () => ({ runSuite, RUN_DEADLINE_MS: 50_000 }));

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
  const tenModels: Suite["models"] = [...MODEL_CATALOG];

  function postSuite(body: unknown) {
    return POST(new Request("http://localhost/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }));
  }

  it("accepts all ten verified models at once", async () => {
    const response = await postSuite({ ...suite, models: tenModels });
    expect(response.status).toBe(200);
    expect(runSuite).toHaveBeenLastCalledWith({ ...suite, models: tenModels }, expect.any(Number), false);
  });

  it("accepts a single model with five cases", async () => {
    const cases = Array.from({ length: 5 }, (_, index) => ({ ...sampleCase, id: `case-${index}` }));
    const response = await postSuite({ ...suite, models: [MODEL_CATALOG[0]], cases });
    expect(response.status).toBe(200);
  });

  it.each([
    ["eleven models", { models: [...tenModels, "openai/gpt-4.1-nano"] }, "models"],
    ["zero models", { models: [] }, "models"],
    ["duplicate models", { models: [MODEL_CATALOG[0], MODEL_CATALOG[0]] }, "models"],
    ["an unknown model id", { models: ["unsupported/model"] }, "models.0"],
  ])("rejects %s without starting a run", async (_label, fields, path) => {
    const callsBefore = runSuite.mock.calls.length;
    const response = await postSuite({ ...suite, ...fields });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      issues: expect.arrayContaining([expect.objectContaining({ path })]),
    });
    expect(runSuite.mock.calls.length).toBe(callsBefore);
  });

  it("rejects six cases even with ten models", async () => {
    const callsBefore = runSuite.mock.calls.length;
    const cases = Array.from({ length: 6 }, (_, index) => ({ ...sampleCase, id: `case-${index}` }));
    const response = await postSuite({ ...suite, models: tenModels, cases });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      issues: expect.arrayContaining([expect.objectContaining({ path: "cases" })]),
    });
    expect(runSuite.mock.calls.length).toBe(callsBefore);
  });

  it("serializes a ten-model, five-case suite within the 32 KiB body limit", () => {
    const cases = Array.from({ length: 5 }, (_, index) => ({ ...sampleCase, id: `case-${index}` }));
    const request: Suite = { ...suite, models: tenModels, cases };
    const result = serializeRunRequest(request);
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error(result.error);
    expect(Buffer.byteLength(result.body, "utf8")).toBeLessThanOrEqual(32 * 1024);
    expect(JSON.parse(result.body)).toEqual(request);
  });
});
