import type { CheckResult } from "./types";

const ok = (check: string, reason: string): CheckResult => ({ check, pass: true, reason });
const fail = (check: string, reason: string): CheckResult => ({ check, pass: false, reason });

// Models often wrap JSON in a single ```json fence even when told not to.
function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```[\w-]*\s*\n([\s\S]*?)\n?```$/);
  return match ? match[1].trim() : trimmed;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function parseCheck(check: string):
  | { name: "valid_json" }
  | { name: "max_words"; limit: number }
  | { name: "must_include"; word: string }
  | { reason: string } {
  const sep = check.indexOf(":");
  const name = (sep === -1 ? check : check.slice(0, sep)).trim();
  const arg = sep === -1 ? "" : check.slice(sep + 1).trim();

  switch (name) {
    case "valid_json":
      return sep === -1 ? { name } : { reason: "valid_json takes no argument" };
    case "max_words": {
      const limit = Number(arg);
      return /^\d+$/.test(arg) && Number.isSafeInteger(limit)
        ? { name, limit }
        : { reason: "max_words needs a nonnegative safe integer" };
    }
    case "must_include":
      return arg ? { name, word: arg } : { reason: "must_include needs a word" };
    default:
      return { reason: `unknown check "${name}"` };
  }
}

export function runCheck(output: string, check: string): CheckResult {
  const rule = parseCheck(check);
  if ("reason" in rule) return fail(check, rule.reason);

  switch (rule.name) {
    case "valid_json": {
      try {
        JSON.parse(stripCodeFence(output));
        return ok(check, "parsed as JSON");
      } catch {
        return fail(check, "not valid JSON");
      }
    }
    case "max_words": {
      const { limit } = rule;
      const words = countWords(output);
      return words <= limit
        ? ok(check, `${words} words <= ${limit}`)
        : fail(check, `${words} words > ${limit}`);
    }
    case "must_include": {
      const { word } = rule;
      return output.toLowerCase().includes(word.toLowerCase())
        ? ok(check, `contains "${word}"`)
        : fail(check, `missing "${word}"`);
    }
  }
}

export function runChecks(output: string, checks: string[]): { pass: boolean; results: CheckResult[] } {
  const results = checks.map((check) => runCheck(output, check));
  return { pass: results.every((r) => r.pass), results };
}
