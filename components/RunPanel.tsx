"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import RegressionReport from "@/components/RegressionReport";
import TestCaseEditor from "@/components/TestCaseEditor";
import { DEFAULT_MODELS, MODEL_CATALOG } from "@/lib/models";
import { parseCaseDraft, serializeRunRequest } from "@/lib/run-request";
import type { SampleSuite } from "@/lib/sample-suites";
import { EXAMPLE_REPORT } from "@/lib/example-report";
import type { RunResponse } from "@/lib/types";

type ErrorBody = { error?: string; issues?: { path: string; message: string }[] };
type Report = { data: RunResponse; source: "run" | "example"; runId?: string };
type CatalogModel = (typeof MODEL_CATALOG)[number];
const MAX_PROMPT_LENGTH = 1_000;
const JUDGE_PAIR_CAP = 10;

const MODEL_GROUPS: [provider: string, models: CatalogModel[]][] = (() => {
  const groups = new Map<string, CatalogModel[]>();
  for (const model of MODEL_CATALOG) {
    const provider = model.split("/")[0];
    const group = groups.get(provider);
    if (group) group.push(model);
    else groups.set(provider, [model]);
  }
  return [...groups.entries()];
})();

export default function RunPanel({ suites }: { suites: [SampleSuite, ...SampleSuite[]] }) {
  const [suiteId, setSuiteId] = useState(suites[0].id);
  const [caseDrafts, setCaseDrafts] = useState<Record<string, string>>({});
  const [prompts, setPrompts] = useState({ promptA: "", promptB: "" });
  const [selectedModels, setSelectedModels] = useState<CatalogModel[]>([...DEFAULT_MODELS]);
  const [includeJudge, setIncludeJudge] = useState(false);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [clipboardFailed, setClipboardFailed] = useState(false);
  const copyReset = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestInFlight = useRef(false);
  const suite = suites.find(({ id }) => id === suiteId) ?? suites[0];
  const { name, cases } = suite.metadata;
  const sampleCases = JSON.stringify(cases, null, 2);
  const caseDraft = caseDrafts[suite.id] ?? sampleCases;
  const parsedCases = parseCaseDraft(caseDraft);
  const caseCount = parsedCases.ok ? parsedCases.cases.length : null;
  const judgePairs = caseCount !== null && selectedModels.length > 0
    ? Math.min(caseCount * selectedModels.length, JUDGE_PAIR_CAP)
    : null;
  const promptsValid = Object.values(prompts).every(
    (prompt) => prompt.trim().length > 0 && prompt.length <= MAX_PROMPT_LENGTH,
  );

  const request = promptsValid && parsedCases.ok && selectedModels.length > 0
    ? serializeRunRequest({ ...suite.metadata, models: selectedModels, ...prompts, cases: parsedCases.cases })
    : null;

  function clearRunReport() {
    setError(null);
    setReport((current) => current?.source === "run" ? null : current);
  }

  function editPrompt(field: keyof typeof prompts, value: string) {
    setPrompts((current) => ({ ...current, [field]: value }));
    clearRunReport();
  }

  function selectSuite(id: string) {
    setSuiteId(id);
    setReport(null);
    setError(null);
  }

  function editCases(value: string) {
    setCaseDrafts((current) => ({ ...current, [suite.id]: value }));
    clearRunReport();
  }

  function applyModels(next: readonly CatalogModel[]) {
    setSelectedModels([...next]);
    clearRunReport();
  }

  function toggleModel(model: CatalogModel) {
    const selection = new Set(selectedModels);
    if (selection.has(model)) selection.delete(model);
    else selection.add(model);
    applyModels(MODEL_CATALOG.filter((candidate) => selection.has(candidate)));
  }

  function loadSamplePrompts() {
    setPrompts(suite.examples);
    clearRunReport();
  }

  function showExample() {
    if (requestInFlight.current) return;
    setReport({ data: EXAMPLE_REPORT, source: "example" });
    setError(null);
  }

  useEffect(() => () => {
    if (copyReset.current) clearTimeout(copyReset.current);
  }, []);

  async function copyShareLink(runId: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/runs/${runId}`);
      setClipboardFailed(false);
      setCopied(true);
      if (copyReset.current) clearTimeout(copyReset.current);
      copyReset.current = setTimeout(() => setCopied(false), 2_000);
    } catch {
      setCopied(false);
      setClipboardFailed(true);
    }
  }

  async function runComparison(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestInFlight.current || !request?.ok) return;

    requestInFlight.current = true;
    setRunning(true);
    setReport(null);
    setError(null);
    try {
      const response = await fetch(includeJudge ? "/api/run?judge=1" : "/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: request.body,
      });
      if (!response.ok) {
        const body: ErrorBody | null = await response.json().catch(() => null);
        const issues = body?.issues?.map(({ path, message }) => `${path}: ${message}`) ?? [];
        setError([body?.error ?? `Request failed (${response.status}).`, ...issues].join("\n"));
        return;
      }
      const body = await response.json() as RunResponse & { runId?: string };
      const { runId, ...data } = body;
      setCopied(false);
      setClipboardFailed(false);
      setReport({ data, source: "run", runId: typeof runId === "string" ? runId : undefined });
    } catch {
      setError("Could not complete the comparison. Your prompts are still here; try again.");
    } finally {
      requestInFlight.current = false;
      setRunning(false);
    }
  }

  return (
    <div className="demo-stack">
      <section className="editor-card" aria-labelledby="editor-title">
        <div className="editor-heading">
          <div>
            <h2 id="editor-title">Compare two prompts</h2>
            <p>{name}</p>
          </div>
          <span className="suite-tag">
            {parsedCases.ok
              ? `${parsedCases.cases.length} ${parsedCases.cases.length === 1 ? "case" : "cases"}`
              : "Invalid case draft"} · {selectedModels.length} {selectedModels.length === 1 ? "model" : "models"}
          </span>
        </div>
        <form onSubmit={runComparison}>
          <div className="suite-controls">
            <label>
              Sample suite
              <select value={suiteId} onChange={(event) => selectSuite(event.target.value)} disabled={running}>
                {suites.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <button className="demo-button secondary-button" type="button" onClick={loadSamplePrompts} disabled={running} aria-describedby="sample-prompts-help">
              Load sample prompts
            </button>
          </div>
          <p className="editor-note" id="sample-prompts-help">Loading samples replaces both prompt fields.</p>
          <fieldset className="model-picker" aria-describedby="cost-note">
            <legend>Models</legend>
            <div className="model-presets">
              <button className="demo-button secondary-button" type="button" disabled={running} onClick={() => applyModels(DEFAULT_MODELS)}>
                Cheap 3
              </button>
              <button className="demo-button secondary-button" type="button" disabled={running} onClick={() => applyModels(MODEL_CATALOG)}>
                Select all
              </button>
            </div>
            <div className="model-groups">
              {MODEL_GROUPS.map(([provider, providerModels]) => (
                <div className="model-group" key={provider}>
                  <h3 className="model-provider" translate="no">{provider}</h3>
                  <ul>
                    {providerModels.map((model) => (
                      <li key={model}>
                        <label>
                          <input
                            type="checkbox"
                            checked={selectedModels.includes(model)}
                            disabled={running}
                            onChange={() => toggleModel(model)}
                          />
                          <code translate="no">{model}</code>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </fieldset>
          <p className="editor-help" id="prompt-help">
            Both prompts are required, up to 1,000 characters each. Don’t enter secrets or customer data.
          </p>
          <div className="prompt-fields">
            <label>
              <span className="prompt-label">Prompt A (baseline)</span>
              <textarea
                name="promptA"
                value={prompts.promptA}
                placeholder="Enter your current prompt"
                required
                maxLength={MAX_PROMPT_LENGTH}
                rows={5}
                disabled={running}
                aria-describedby="prompt-help"
                onChange={(event) => editPrompt("promptA", event.target.value)}
              />
            </label>
            <label>
              <span className="prompt-label">Prompt B (revision)</span>
              <textarea
                name="promptB"
                value={prompts.promptB}
                placeholder="Enter your revised prompt"
                required
                maxLength={MAX_PROMPT_LENGTH}
                rows={5}
                disabled={running}
                aria-describedby="prompt-help"
                onChange={(event) => editPrompt("promptB", event.target.value)}
              />
            </label>
          </div>
          <TestCaseEditor
            value={caseDraft}
            onChange={editCases}
            onReset={() => editCases(sampleCases)}
            errors={parsedCases.ok ? [] : parsedCases.errors}
            disabled={running}
          />
          <p className="judge-option">
            <label>
              <input
                type="checkbox"
                checked={includeJudge}
                disabled={running}
                aria-describedby="judge-help"
                onChange={(event) => { setIncludeJudge(event.target.checked); clearRunReport(); }}
              />{" "}Include semantic judge
            </label>{" "}
            <span id="judge-help">{judgePairs === null ? "(if enabled on the server)" : `(if enabled on the server; up to ${judgePairs} extra calls)`}</span>
          </p>
          <div className="prompt-actions">
            <button className="demo-button primary-button" type="submit" disabled={running || !request?.ok}>
              {running ? "Running…" : "Run comparison"}
            </button>
            <button className="demo-button secondary-button" type="button" disabled={running} onClick={showExample}>
              View example report
            </button>
          </div>
          <p className="editor-note" id="cost-note">
            {caseCount === null
              ? "Fix the test cases to see the model call count."
              : selectedModels.length === 0
                ? "Select at least one model to run a comparison."
                : `This run uses ${caseCount * selectedModels.length * 2} model calls and may incur charges.`}{" "}
            The example uses no model calls.
          </p>
          {request && !request.ok && <p className="run-error" role="status">{request.error}</p>}
          {error && <p className="run-error" role="alert">{error}</p>}
        </form>
      </section>

      <p className="run-status" role="status">
        {running ? "Comparing both prompts across the sample cases…" : report?.source === "run" ? "Comparison report ready." : report ? "Example report ready." : ""}
      </p>
      {report?.source === "run" && typeof report.runId === "string" ? (
        <div className="share-row">
          <button
            className="demo-button secondary-button"
            type="button"
            onClick={() => {
              if (typeof report.runId === "string") copyShareLink(report.runId);
            }}
          >
            {copied ? "Copied" : "Copy share link"}
          </button>
          {clipboardFailed ? (
            <span className="share-link">Copy failed. Open or select this link manually: /runs/{report.runId}</span>
          ) : null}
        </div>
      ) : null}
      {report && <RegressionReport key={report.source} data={report.data} source={report.source} />}
    </div>
  );
}
