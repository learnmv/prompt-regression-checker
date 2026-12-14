import type { Metadata } from "next";
import { notFound } from "next/navigation";
import RegressionReport from "../../../components/RegressionReport";
import { getRun, parseSavedReport, type SavedRun } from "../../../lib/db";
import type { RunResponse } from "../../../lib/types";

export const dynamic = "force-dynamic";

// Links are unguessable but anyone holding one can view the report; keep
// saved reports out of search indexes. (notFound() already injects noindex.)
export const metadata: Metadata = { robots: { index: false, follow: false } };

export type ShareableRun = SavedRun & { report: RunResponse };

const pad = (value: number) => String(value).padStart(2, "0");

function formatUtc(timestamp: string): string {
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} `
    + `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

export function SavedRunView({ run }: { run: ShareableRun }) {
  return (
    <main className="demo-shell">
      <header className="demo-header">
        <p className="demo-eyebrow">Saved run</p>
        <h1>{run.report.suiteName}</h1>
        <p className="lead">Saved on <time dateTime={run.createdAt}>{formatUtc(run.createdAt)}</time>.</p>
        <p className="editor-note">Saved report: prompts are not stored.</p>
      </header>
      <RegressionReport data={run.report} source="run" />
    </main>
  );
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const run = await getRun(id);
  const report = run === null ? null : parseSavedReport(run.report);
  if (run === null || report === null) notFound();
  return <SavedRunView run={{ ...run, report }} />;
}
