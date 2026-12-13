import { SuiteSchema, type Suite } from "./types";

const MAX_BODY_BYTES = 32 * 1024;

function casePath(path: readonly PropertyKey[]): string {
  return path.reduce<string>(
    (prefix, part) => typeof part === "number" ? `${prefix}[${part}]` : `${prefix}.${String(part)}`,
    "cases",
  );
}

function duplicateIdPaths(cases: unknown[]): string[] {
  const byId = new Map<string, number[]>();
  cases.forEach((entry, index) => {
    if (entry === null || typeof entry !== "object" || !("id" in entry) || typeof entry.id !== "string") return;
    const indexes = byId.get(entry.id);
    if (indexes) indexes.push(index);
    else byId.set(entry.id, [index]);
  });
  return Array.from(byId.values())
    .filter((indexes) => indexes.length > 1)
    .map((indexes) => `${indexes.map((index) => `cases[${index}].id`).join(", ")}: Case IDs must be distinct`);
}

export function parseCaseDraft(text: string): { ok: true; cases: Suite["cases"] } | { ok: false; errors: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["cases: Enter a valid JSON array of case objects."] };
  }

  const parsed = SuiteSchema.shape.cases.safeParse(raw);
  if (parsed.success) return { ok: true, cases: parsed.data };

  const errors = parsed.error.issues.flatMap((issue) => {
    if (issue.code === "custom" && issue.path.length === 0 && Array.isArray(raw)) {
      const duplicates = duplicateIdPaths(raw);
      if (duplicates.length > 0) return duplicates;
    }
    if (issue.code === "invalid_type" && issue.path.length === 0) {
      return ["cases: Expected a JSON array of case objects."];
    }
    return [`${casePath(issue.path)}: ${issue.message}`];
  });
  return { ok: false, errors };
}

export function serializeRunRequest(suite: Suite): { ok: true; body: string } | { ok: false; error: string } {
  const body = JSON.stringify(suite);
  if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) {
    return { ok: false, error: "Request body exceeds 32 KiB. Shorten the prompts or test cases." };
  }
  return { ok: true, body };
}
