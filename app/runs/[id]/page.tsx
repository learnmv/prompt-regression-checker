import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SavedRunView from "../../../components/SavedRunView";
import { getRun, parseSavedReport } from "../../../lib/db";

export const dynamic = "force-dynamic";

// Links are unguessable but anyone holding one can view the report; keep
// saved reports out of search indexes. (notFound() already injects noindex.)
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const run = await getRun(id);
  const report = run === null ? null : parseSavedReport(run.report);
  if (run === null || report === null) notFound();
  return <SavedRunView run={{ ...run, report }} />;
}
