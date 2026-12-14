import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { RunResponse } from "./types";

const SAVE_TIMEOUT_MS = 3_000;

// Fails fast if this module ever loads in a browser bundle. The secret key
// itself cannot leak that way: it is only readable from server env vars,
// which are never NEXT_PUBLIC_.
if (typeof window !== "undefined") {
  throw new Error("lib/db.ts is server-only; never import it from a client component");
}

export type SavedRun = { id: string; createdAt: string; report: unknown };

let cachedClient: { url: string; key: string; client: SupabaseClient } | null = null;

function getClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const missing = [
      url ? null : "SUPABASE_URL",
      key ? null : "SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY)",
    ].filter((name): name is string => name !== null).join(", ");
    console.warn(`Run history is enabled but Supabase config is incomplete (missing: ${missing}); skipping.`);
    return null;
  }
  if (cachedClient?.url === url && cachedClient.key === key) return cachedClient.client;
  const client = createClient(url, key, {
    global: {
      // supabase-js queries expose no abort option at 2.x, so every request is
      // bounded here instead; the signal is fresh per request.
      fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(SAVE_TIMEOUT_MS) }),
    },
  });
  cachedClient = { url, key, client };
  return client;
}

function withDeadline<T>(thenable: PromiseLike<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Supabase request timed out after ${SAVE_TIMEOUT_MS} ms`)),
      SAVE_TIMEOUT_MS,
    );
    Promise.resolve(thenable).then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

function errorMessage(error: unknown): unknown {
  if (error instanceof Error) return error.message;
  // supabase-js resolves transport/API failures as plain objects carrying a
  // message (PostgrestError, { status: 0 }), not Error instances.
  if (typeof error === "object" && error !== null) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return error;
}

function logFailure(action: string, error: unknown) {
  // Error details only: request diagnostics, never the key or env values.
  console.error(`Run history: ${action} failed`, errorMessage(error));
}

function stripPrompts(report: RunResponse): RunResponse {
  const copy: Record<string, unknown> = { ...report };
  delete copy.promptA;
  delete copy.promptB;
  return copy as RunResponse;
}

export async function saveRun(report: RunResponse): Promise<string | null> {
  if (process.env.ENABLE_RUN_HISTORY !== "1") return null;
  const client = getClient();
  if (!client) return null;
  const payload = stripPrompts(report);
  try {
    const { data, error } = await withDeadline(
      client.from("runs").insert({
        suite_name: payload.suiteName,
        models: [...new Set(payload.rows.map((row) => row.model))],
        total_calls: payload.totalCalls,
        failed_calls: payload.failedCalls,
        regressions: payload.regressions,
        judged: payload.judge !== undefined,
        duration_ms: Math.round(payload.durationMs),
        report: payload,
      }).select("id").single(),
    );
    if (error || !data) {
      logFailure("save", error ?? "no row was returned");
      return null;
    }
    return data.id;
  } catch (error) {
    logFailure("save", error);
    return null;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getRun(id: string): Promise<SavedRun | null> {
  if (process.env.ENABLE_RUN_HISTORY !== "1") return null;
  if (!UUID.test(id)) return null;
  const client = getClient();
  if (!client) return null;
  try {
    const { data, error } = await withDeadline(
      client.from("runs").select("id, created_at, report").eq("id", id).maybeSingle(),
    );
    if (error || !data) {
      if (error) logFailure("load", error);
      return null;
    }
    return { id: data.id, createdAt: data.created_at, report: data.report };
  } catch (error) {
    logFailure("load", error);
    return null;
  }
}

const checkResultSchema = z.object({ check: z.string(), pass: z.boolean(), reason: z.string() });
const promptResultSchema = z.union([
  z.object({ output: z.string(), pass: z.boolean(), checks: z.array(checkResultSchema), latencyMs: z.number() }),
  z.object({ pass: z.null(), checks: z.array(z.unknown()), error: z.string(), latencyMs: z.number() }),
]);
const storedRowSchema = z.object({
  caseId: z.string(),
  model: z.string(),
  a: promptResultSchema,
  b: promptResultSchema,
  regressed: z.boolean(),
  judge: z.object({ status: z.enum(["scored", "skipped", "error"]) }).optional(),
});
const storedReportSchema = z.object({
  suiteName: z.string(),
  totalCalls: z.number().min(0),
  failedCalls: z.number().min(0),
  regressions: z.number().min(0),
  durationMs: z.number().min(0),
  rows: z.array(storedRowSchema).max(10),
  judge: z.object({ model: z.string() }).optional(),
});

export function parseSavedReport(report: unknown): RunResponse | null {
  // The schema only gates the shape; the original object is returned as-is so
  // no field is dropped. Only this server writes rows, so this guards against
  // corruption, not forgery.
  return storedReportSchema.safeParse(report).success ? (report as RunResponse) : null;
}
