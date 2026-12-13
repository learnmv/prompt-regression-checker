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

export function runCheck(output: string, check: string): CheckResult {
  const sep = check.indexOf(":");
  const name = (sep === -1 ? check : check.slice(0, sep)).trim();
  const arg = sep === -1 ? "" : check.slice(sep + 1).trim();

  switch (name) {
    case "valid_json": {
      if (arg) return fail(check, "valid_json takes no argument");
      try {
        JSON.parse(stripCodeFence(output));
        return ok(check, "parsed as JSON");
      } catch (err) {
        return fail(check, `not valid JSON: ${(err as Error).message}`);
      }
    }
    case "max_words": {
      if (!/^\d+$/.test(arg)) return fail(check, `max_words needs a whole number, got "${arg}"`);
      const limit = Number(arg);
      const words = countWords(output);
      return words <= limit
        ? ok(check, `${words} words <= ${limit}`)
        : fail(check, `${words} words > ${limit}`);
    }
    case "must_include": {
      if (!arg) return fail(check, "must_include needs a word");
      return output.toLowerCase().includes(arg.toLowerCase())
        ? ok(check, `contains "${arg}"`)
        : fail(check, `missing "${arg}"`);
    }
    default:
      return fail(check, `unknown check "${name}"`);
  }
}

export function runChecks(output: string, checks: string[]): { pass: boolean; results: CheckResult[] } {
  const results = checks.map((check) => runCheck(output, check));
  return { pass: results.every((r) => r.pass), results };
}
