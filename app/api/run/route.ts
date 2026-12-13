import { NextResponse } from "next/server";
import { runSuite } from "@/lib/run";
import { SuiteSchema } from "@/lib/types";

export const maxDuration = 60;

// Keeps a single request from fanning out into an unbounded number of paid model calls.
const MAX_CALLS = 200;

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON" }, { status: 400 });
  }

  const parsed = SuiteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid suite",
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      },
      { status: 400 },
    );
  }

  const suite = parsed.data;
  const calls = suite.cases.length * suite.models.length * 2;
  if (calls > MAX_CALLS) {
    return NextResponse.json(
      { error: `Suite needs ${calls} model calls; the limit is ${MAX_CALLS}` },
      { status: 400 },
    );
  }

  return NextResponse.json(await runSuite(suite));
}
