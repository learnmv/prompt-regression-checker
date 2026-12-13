import { describe, expect, it } from "vitest";
import { countWords, runCheck, runChecks } from "./checks";

describe("valid_json", () => {
  it("passes plain JSON", () => {
    expect(runCheck('{"summary":"x","urgency":"low"}', "valid_json").pass).toBe(true);
  });
  it("passes JSON wrapped in a code fence", () => {
    expect(runCheck('```json\n{"a":1}\n```', "valid_json").pass).toBe(true);
  });
  it.each(["null", "42", ' [1] ', '"text"'])("passes any valid JSON value: %s", (output) => {
    expect(runCheck(output, "valid_json").pass).toBe(true);
  });
  it("rejects even an empty argument", () => {
    expect(runCheck("{}", "valid_json:")).toMatchObject({ pass: false, reason: "valid_json takes no argument" });
  });
  it("does not echo invalid output in the reason", () => {
    expect(runCheck("sensitive model output", "valid_json").reason).toBe("not valid JSON");
  });
  it("fails prose with a reason", () => {
    const r = runCheck("The customer was charged twice.", "valid_json");
    expect(r.pass).toBe(false);
    expect(r.reason).toMatch(/^not valid JSON/);
  });
  it("fails JSON followed by extra text", () => {
    expect(runCheck('{"a":1} hope this helps', "valid_json").pass).toBe(false);
  });
});

describe("max_words", () => {
  it("passes at the limit", () => {
    expect(runCheck("one two three", "max_words:3").pass).toBe(true);
  });
  it("fails over the limit with counts in the reason", () => {
    const r = runCheck("one two\nthree", "max_words:2");
    expect(r).toEqual({ check: "max_words:2", pass: false, reason: "3 words > 2" });
  });
  it("fails on a bad argument", () => {
    expect(runCheck("hi", "max_words:abc").pass).toBe(false);
    expect(runCheck("hi", "max_words").pass).toBe(false);
  });
  it("counts empty output as zero words", () => {
    expect(countWords("   ")).toBe(0);
    expect(runCheck(" \t\n", "max_words:0")).toMatchObject({ pass: true, reason: "0 words <= 0" });
    expect(runCheck("one", "max_words:0").pass).toBe(false);
  });
  it.each(["-1", "1.5", "1e2", "9007199254740992"])("rejects invalid limit %s", (limit) => {
    expect(runCheck("one", `max_words:${limit}`)).toMatchObject({
      pass: false, reason: "max_words needs a nonnegative safe integer",
    });
  });
});

describe("must_include", () => {
  it("matches case-insensitively", () => {
    expect(runCheck("Customer wants a REFUND now", "must_include:refund").pass).toBe(true);
    expect(runCheck("CHARGED twice", "must_include:charge").pass).toBe(true);
  });
  it("preserves a literal colon and punctuation in a trimmed argument", () => {
    expect(runCheck("Total: $49", " must_include : total: $49 ").pass).toBe(true);
    expect(runCheck("Total:  49", "must_include:total: $49").pass).toBe(false);
  });
  it("fails with the missing word in the reason", () => {
    expect(runCheck("Customer is upset", "must_include:refund").reason).toBe('missing "refund"');
  });
  it("fails without a word", () => {
    expect(runCheck("anything", "must_include:").pass).toBe(false);
  });
});

describe("runChecks", () => {
  it("fails unknown checks instead of ignoring them", () => {
    const r = runChecks("{}", ["valid_json", "valid_jsno"]);
    expect(r.pass).toBe(false);
    expect(r.results[1].reason).toBe('unknown check "valid_jsno"');
  });
  it("passes only when every check passes", () => {
    expect(runChecks('{"summary":"refund"}', ["valid_json", "max_words:5", "must_include:refund"]).pass).toBe(true);
    expect(runChecks('{"summary":"refund"}', ["valid_json", "must_include:login"]).pass).toBe(false);
  });
});
