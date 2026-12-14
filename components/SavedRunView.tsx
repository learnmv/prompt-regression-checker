import RegressionReport from "./RegressionReport";
import type { SavedRun } from "../lib/db";
import type { RunResponse } from "../lib/types";

export type ShareableRun = SavedRun & { report: RunResponse };

const pad = (value: number) => String(value).padStart(2, "0");

function formatUtc(timestamp: string): string {
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} `
    + `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
}

// Lives in components/, not the page module: Next's generated webpack
// per-page type validator rejects any extra value export from an
// app-router page file, so the page keeps only default/metadata/dynamic.
export default function SavedRunView({ run }: { run: ShareableRun }) {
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
