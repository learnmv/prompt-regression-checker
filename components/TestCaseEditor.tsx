import { useId } from "react";
import styles from "./TestCaseEditor.module.css";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onReset: () => void;
  errors: readonly string[];
  disabled: boolean;
};

export default function TestCaseEditor({ value, onChange, onReset, errors, disabled }: Props) {
  const id = useId();
  const hasErrors = errors.length > 0;

  return (
    <div className={styles.editor}>
      <details>
        <summary className={styles.summary}>Test cases (JSON)</summary>
        <div className={styles.fields}>
          <label htmlFor={id}>Case array (JSON)</label>
          <p id={`${id}-help`}>Enter 1 to 5 cases with distinct IDs. Use synthetic data only.</p>
          <textarea
            id={id}
            rows={10}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            disabled={disabled}
            aria-invalid={hasErrors}
            aria-describedby={`${id}-help${hasErrors ? ` ${id}-errors` : ""}`}
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
          />
          <button className="demo-button secondary-button" type="button" disabled={disabled} onClick={onReset}>
            Reset to sample
          </button>
        </div>
      </details>
      <div id={`${id}-errors`} aria-live="polite">
        {hasErrors ? (
          <div className="run-error">
            <strong>Fix the test cases before running.</strong>
            <ul className={styles.errors}>
              {errors.map((error, index) => <li key={index}>{error}</li>)}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
