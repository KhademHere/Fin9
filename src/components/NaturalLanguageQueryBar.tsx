import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { formatMoneyMinor, type Transaction } from '../../contracts/data.js';
import type { AskQueryResult } from '../../contracts/query.js';
import { answerQuestionDeterministically } from '../ask/index.js';
import { CATEGORY_LABELS } from '../design/palette.js';
import { Button } from './Button';
import { Input } from './Input';

export const DEFAULT_LEDGER_SAMPLE_QUESTIONS: readonly string[] = [
  'What was our total revenue last month?',
  'Total spending by category',
  'Top vendors by spend',
  'Biggest single transaction?',
] as const;

export type LedgerQueryExecutor = (
  question: string,
  transactions: readonly Transaction[]
) => Promise<AskQueryResult> | AskQueryResult;

export interface NaturalLanguageQueryBarProps {
  /** Uploaded or active ledger transactions to run natural-language queries against. */
  transactions: readonly Transaction[];
  /** Optional display name for the active ledger file (e.g. "acme_q4_ledger.csv"). */
  datasetName?: string;
  /** Visible persistent label above the query input. */
  label?: string;
  /** Supporting helper copy below the label. */
  hint?: string;
  /** Input placeholder example question. */
  placeholder?: string;
  /** Clickable starter questions tailored to the ledger. */
  sampleQuestions?: readonly string[];
  /** Optional initial query text (controlled/seeded). */
  initialQuery?: string;
  /** Optional precomputed result (useful for controlled usage or testing). */
  initialResult?: AskQueryResult | null;
  /** Optional custom query executor (defaults to deterministic local execution). */
  queryExecutor?: LedgerQueryExecutor;
  /** Fires whenever a query completes with an AskQueryResult. */
  onQueryResult?: (result: AskQueryResult) => void;
  /** Disable query input and submission controls. */
  disabled?: boolean;
  /** Optional extra class on the outer `.fs-query-card` container. */
  className?: string;
}

/**
 * Natural-language query bar built with the design system `Input` and `Button`
 * components, allowing users to ask plain-English questions against their
 * uploaded financial ledger data.
 */
export function NaturalLanguageQueryBar({
  transactions,
  datasetName,
  label = 'Ask your ledger',
  hint = 'Ask plain-English questions about revenue, expenses, vendors, categories, or months.',
  placeholder = 'What was our total revenue last month?',
  sampleQuestions = DEFAULT_LEDGER_SAMPLE_QUESTIONS,
  initialQuery = '',
  initialResult = null,
  queryExecutor,
  onQueryResult,
  disabled = false,
  className = '',
}: NaturalLanguageQueryBarProps) {
  const inputId = useId();
  const hintId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [queryText, setQueryText] = useState(initialQuery);
  const [result, setResult] = useState<AskQueryResult | null>(initialResult);
  const [isRunning, setIsRunning] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showAllReceipts, setShowAllReceipts] = useState(false);

  const hasLedgerData = transactions.length > 0;
  const isLocked = disabled || isRunning || !hasLedgerData;

  const ledgerContextText = useMemo(() => {
    if (!hasLedgerData) {
      return 'No ledger uploaded yet';
    }
    const countText = `${transactions.length.toLocaleString('en-US')} ${
      transactions.length === 1 ? 'transaction' : 'transactions'
    }`;
    return datasetName ? `${datasetName} · ${countText}` : countText;
  }, [datasetName, hasLedgerData, transactions.length]);

  const runQuery = useCallback(
    async (rawQuestion: string) => {
      const trimmed = rawQuestion.trim();
      if (!trimmed) {
        setErrorMessage('Type a question about your uploaded ledger first.');
        inputRef.current?.focus();
        return;
      }
      if (!hasLedgerData) {
        setErrorMessage('Upload a CSV or Excel ledger file first to run questions against your data.');
        return;
      }

      setErrorMessage(null);
      setIsRunning(true);
      setShowAllReceipts(false);
      try {
        const computed = queryExecutor
          ? await queryExecutor(trimmed, transactions)
          : answerQuestionDeterministically(trimmed, transactions);
        setResult(computed);
        onQueryResult?.(computed);
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to evaluate that ledger question.'
        );
      } finally {
        setIsRunning(false);
      }
    },
    [hasLedgerData, onQueryResult, queryExecutor, transactions]
  );

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (isLocked) return;
      void runQuery(queryText);
    },
    [isLocked, queryText, runQuery]
  );

  const handleSampleClick = useCallback(
    (question: string) => {
      if (isLocked) return;
      setQueryText(question);
      void runQuery(question);
    },
    [isLocked, runQuery]
  );

  const handleClearQuery = useCallback(() => {
    setQueryText('');
    setResult(null);
    setErrorMessage(null);
    setShowAllReceipts(false);
    inputRef.current?.focus();
  }, []);

  const visibleReceipts = useMemo(() => {
    if (!result) return [];
    return showAllReceipts ? result.receipts : result.receipts.slice(0, 5);
  }, [result, showAllReceipts]);

  const maxBreakdownMinor = useMemo(() => {
    if (!result || result.breakdown.length === 0) return 1;
    return Math.max(1, ...result.breakdown.map((b) => Math.abs(b.value_minor)));
  }, [result]);

  return (
    <section
      className={['fs-query-card', className].filter(Boolean).join(' ')}
      data-testid="nl-query-bar"
      aria-label="Natural-language ledger query"
    >
      <div className="fs-query-header">
        <div>
          <label className="fs-field-label" htmlFor={inputId}>
            {label}
          </label>
          <p className="fs-field-hint" id={hintId}>
            {hint}
          </p>
        </div>
        <span className="fs-query-context" data-testid="nl-query-context">
          {ledgerContextText}
        </span>
      </div>

      <form className="fs-query-form" onSubmit={handleSubmit} noValidate>
        <Input
          ref={inputRef}
          id={inputId}
          type="search"
          value={queryText}
          onChange={(e) => {
            setQueryText(e.target.value);
            if (errorMessage) setErrorMessage(null);
          }}
          placeholder={placeholder}
          disabled={isLocked}
          autoComplete="off"
          spellCheck={false}
          aria-describedby={hintId}
          data-testid="nl-query-input"
          leadingIcon={
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          }
          trailingAction={
            queryText.length > 0 && !isRunning ? (
              <button
                type="button"
                className="fs-input-clear"
                onClick={handleClearQuery}
                aria-label="Clear question"
                data-testid="nl-query-clear-btn"
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            ) : null
          }
        />

        <Button
          type="submit"
          variant="primary"
          disabled={isLocked}
          loading={isRunning}
          className="fs-query-submit"
          data-testid="nl-query-submit-btn"
        >
          {isRunning ? 'Analyzing…' : 'Ask'}
        </Button>
      </form>

      {sampleQuestions.length > 0 ? (
        <div
          className="fs-query-suggestions"
          data-testid="nl-query-suggestions"
          aria-label="Example ledger questions"
        >
          {sampleQuestions.map((question) => (
            <Button
              key={question}
              type="button"
              variant="secondary"
              disabled={isLocked}
              className="fs-query-suggestion-btn"
              onClick={() => handleSampleClick(question)}
            >
              {question}
            </Button>
          ))}
        </div>
      ) : null}

      {!hasLedgerData ? (
        <div className="fs-query-empty" data-testid="nl-query-empty-state">
          <span className="fs-empty-icon" aria-hidden="true">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </span>
          <span className="fs-empty-title">Ask anything once your ledger is uploaded</span>
          <span className="fs-empty-copy">
            Upload a CSV or Excel (.xlsx) file above to ask questions like &ldquo;{placeholder}
            &rdquo;.
          </span>
        </div>
      ) : null}

      {errorMessage ? (
        <div className="fs-alert" role="alert" data-testid="nl-query-error">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {result ? (
        <div
          className="fs-query-answer"
          role="region"
          aria-live="polite"
          aria-label="Query answer"
          data-testid="nl-query-result"
        >
          {result.answerable ? (
            <>
              <div className="fs-query-answer-hero">
                <span className="fs-query-answer-kicker">Ledger answer</span>
                <div className="fs-query-answer-value" data-testid="nl-query-answer-value">
                  {result.formatted_answer}
                  {result.unit_label && result.query.measure === 'count' ? (
                    <span className="fs-query-answer-unit">{result.unit_label}</span>
                  ) : null}
                </div>
                <p className="fs-query-answer-interp" data-testid="nl-query-answer-interpretation">
                  {result.interpretation}
                </p>
                <span className="fs-query-answer-meta" data-testid="nl-query-answer-meta">
                  {result.receipts.length.toLocaleString('en-US')}{' '}
                  {result.receipts.length === 1 ? 'matching transaction' : 'matching transactions'} ·{' '}
                  {result.matching_dates.length.toLocaleString('en-US')}{' '}
                  {result.matching_dates.length === 1 ? 'date' : 'dates'}
                </span>
              </div>

              {result.breakdown.length > 0 ? (
                <div className="fs-query-breakdown" data-testid="nl-query-breakdown">
                  {result.breakdown.slice(0, 6).map((bucket) => {
                    const widthPct = Math.max(
                      4,
                      Math.round((Math.abs(bucket.value_minor) / maxBreakdownMinor) * 100)
                    );
                    return (
                      <div key={bucket.key} className="fs-query-breakdown-row">
                        <span className="fs-query-breakdown-label" title={bucket.label}>
                          {bucket.label}
                        </span>
                        <div className="fs-query-breakdown-track" aria-hidden="true">
                          <div
                            className="fs-query-breakdown-fill"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <span className="fs-query-breakdown-val">{bucket.formatted_value}</span>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {visibleReceipts.length > 0 ? (
                <div className="fs-preview-scroll" data-testid="nl-query-receipts">
                  <table className="fs-preview-table">
                    <thead>
                      <tr>
                        <th scope="col">Date</th>
                        <th scope="col">Counterparty</th>
                        <th scope="col">Category</th>
                        <th scope="col" className="fs-preview-num">
                          Amount
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleReceipts.map((txn) => (
                        <tr key={txn.id}>
                          <td>{txn.date}</td>
                          <td title={txn.merchant}>{txn.merchant}</td>
                          <td>{txn.category_label ?? CATEGORY_LABELS[txn.category] ?? txn.category}</td>
                          <td className="fs-preview-num">
                            {formatMoneyMinor(txn.amount_minor, { showCents: true })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {result.receipts.length > 5 ? (
                <div>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setShowAllReceipts((prev) => !prev)}
                    data-testid="nl-query-toggle-receipts"
                  >
                    {showAllReceipts
                      ? 'Show fewer transactions'
                      : `Show all ${result.receipts.length.toLocaleString('en-US')} matching transactions`}
                  </Button>
                </div>
              ) : null}
            </>
          ) : (
            <div className="fs-alert" role="alert" data-testid="nl-query-unanswerable">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <div>
                <div>{result.reason_if_not ?? result.interpretation}</div>
                {result.suggested_question ? (
                  <div style={{ marginTop: '10px' }}>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => handleSampleClick(result.suggested_question!)}
                    >
                      Try: {result.suggested_question}
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

export default NaturalLanguageQueryBar;
