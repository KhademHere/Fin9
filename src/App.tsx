/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatMoneyMinor, type Transaction } from '../contracts/index.js';
import { ingestFilesDeterministically } from '../pipeline/ingest-business.js';
import { Button } from './components/Button';
import { ConfirmDialog } from './components/ConfirmDialog';
import {
  MonthlyRevenueChart,
  type RevenueChartCsvExport,
  type RevenueChartViewMode,
  type RevenueMetricMode,
} from './components/MonthlyRevenueChart';
import { NaturalLanguageQueryBar } from './components/NaturalLanguageQueryBar';
import { ThemeToggle } from './components/ThemeToggle';
import { UploadData } from './components/UploadData';
import './design/styles.css';
import { initTheme } from './design/theme.js';
import type { PreparedUploadPayload } from './ingest/file-upload-input.js';

type WorkspaceSectionId = 'upload' | 'revenue' | 'ask';

interface ToastNotice {
  id: number;
  message: string;
  tone: 'success' | 'info' | 'error';
}

const NAV_ITEMS: readonly { id: WorkspaceSectionId; label: string }[] = [
  { id: 'upload', label: 'Upload' },
  { id: 'revenue', label: 'Revenue' },
  { id: 'ask', label: 'Ask Ledger' },
];

export default function App() {
  const [transactions, setTransactions] = useState<readonly Transaction[]>([]);
  const [datasetName, setDatasetName] = useState<string | undefined>(undefined);
  const [processed, setProcessed] = useState(false);
  const [chartViewMode, setChartViewMode] = useState<RevenueChartViewMode>('monthly');
  const [chartMetricMode, setChartMetricMode] = useState<RevenueMetricMode>('absolute');
  const [priorYearOverlay, setPriorYearOverlay] = useState(false);
  const [selectedPriorYear, setSelectedPriorYear] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<WorkspaceSectionId>('upload');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [toasts, setToasts] = useState<readonly ToastNotice[]>([]);
  const toastCounterRef = useRef(0);

  useEffect(() => {
    initTheme();
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileMenuOpen]);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback((message: string, tone: ToastNotice['tone'] = 'info') => {
    toastCounterRef.current += 1;
    const id = toastCounterRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    }
  }, []);

  const scrollToSection = useCallback((sectionId: WorkspaceSectionId) => {
    setActiveSection(sectionId);
    setMobileMenuOpen(false);
    if (typeof document === 'undefined') return;
    const el = document.getElementById(`section-${sectionId}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const hydrateLedgerFromPayload = useCallback(
    (payload: PreparedUploadPayload) => {
      const bundle = ingestFilesDeterministically(payload.rawFiles);
      setTransactions(bundle.transactions);
      setDatasetName(payload.primaryFileName);
      setProcessed(true);
      setSelectedPriorYear(null);
      setActiveSection('revenue');
      pushToast(
        `Loaded ${bundle.transactions.length.toLocaleString('en-US')} transactions from ${payload.primaryFileName}.`,
        'success'
      );
    },
    [pushToast]
  );

  const handleProcessFiles = useCallback(
    (_files: File[], payload: PreparedUploadPayload | null) => {
      if (!payload) return;
      hydrateLedgerFromPayload(payload);
    },
    [hydrateLedgerFromPayload]
  );

  const clearLedgerState = useCallback(
    (showNotice = true) => {
      setTransactions([]);
      setDatasetName(undefined);
      setProcessed(false);
      setChartMetricMode('absolute');
      setPriorYearOverlay(false);
      setSelectedPriorYear(null);
      setConfirmClearOpen(false);
      setActiveSection('upload');
      if (showNotice) {
        pushToast('Ledger data cleared.', 'info');
      }
    },
    [pushToast]
  );

  const handleClearFromUpload = useCallback(() => {
    clearLedgerState(false);
  }, [clearLedgerState]);

  const handleChartExportCsv = useCallback(
    (exported: RevenueChartCsvExport) => {
      pushToast(
        `Exported ${exported.filename} (${exported.rowCount.toLocaleString('en-US')} ${
          exported.rowCount === 1 ? 'row' : 'rows'
        }).`,
        'success'
      );
    },
    [pushToast]
  );

  const kpiSummary = useMemo(() => {
    if (transactions.length === 0) return null;
    let inflowMinor = 0;
    let outflowMinor = 0;
    let minDate = transactions[0]!.date;
    let maxDate = transactions[0]!.date;

    for (const txn of transactions) {
      if (txn.direction === 'in') {
        inflowMinor += txn.amount_minor;
      } else {
        outflowMinor += txn.amount_minor;
      }
      if (txn.date < minDate) minDate = txn.date;
      if (txn.date > maxDate) maxDate = txn.date;
    }

    const netMinor = inflowMinor - outflowMinor;
    return {
      inflowLabel: formatMoneyMinor(inflowMinor, { showCents: false }),
      outflowLabel: formatMoneyMinor(outflowMinor, { showCents: false }),
      netLabel:
        netMinor < 0
          ? `-${formatMoneyMinor(Math.abs(netMinor), { showCents: false })}`
          : formatMoneyMinor(netMinor, { showCents: false }),
      netMinor,
      countLabel: transactions.length.toLocaleString('en-US'),
      dateRangeLabel: minDate === maxDate ? minDate : `${minDate} to ${maxDate}`,
    };
  }, [transactions]);

  return (
    <div className="fs-workspace">
      <header className="fs-workspace-header">
        <div className="fs-workspace-header-inner">
          <a
            href="#section-upload"
            className="fs-brand"
            onClick={(event) => {
              event.preventDefault();
              scrollToSection('upload');
            }}
          >
            <span className="fs-brand-mark" aria-hidden="true">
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
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
            </span>
            <span className="fs-brand-title">Finance Story</span>
          </a>

          <nav className="fs-workspace-nav" aria-label="Workspace sections">
            {NAV_ITEMS.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <a
                  key={item.id}
                  href={`#section-${item.id}`}
                  className={`fs-workspace-nav-link${isActive ? ' is-active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    scrollToSection(item.id);
                  }}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="fs-workspace-header-actions">
            <ThemeToggle />
            <button
              type="button"
              className="fs-mobile-menu-btn"
              aria-label="Open navigation menu"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="4" y1="6" x2="20" y2="6" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="18" x2="20" y2="18" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      {mobileMenuOpen && (
        <div
          className="fs-mobile-drawer-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setMobileMenuOpen(false);
            }
          }}
        >
          <aside className="fs-mobile-drawer" role="dialog" aria-modal="true" aria-label="Navigation menu">
            <div className="fs-mobile-drawer-header">
              <span className="fs-brand-title">Finance Story</span>
              <Button
                variant="ghost"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
              >
                <svg
                  width="18"
                  height="18"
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
              </Button>
            </div>
            <nav className="fs-mobile-drawer-nav" aria-label="Mobile navigation">
              {NAV_ITEMS.map((item) => {
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`fs-mobile-drawer-link${isActive ? ' is-active' : ''}`}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => scrollToSection(item.id)}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      <main className="fs-workspace-main">
        <header className="fs-page-header">
          <div className="fs-page-header-copy">
            <h1 className="fs-workspace-title">Financial Ledger</h1>
            <p className="fs-workspace-subtitle">
              Upload a CSV or Excel workbook to preview records, inspect monthly revenue trends,
              and ask questions in plain English.
            </p>
            {datasetName && (
              <div className="fs-page-header-meta">
                <span>Active file: {datasetName}</span>
                <span aria-hidden="true">·</span>
                <span>{transactions.length.toLocaleString('en-US')} transactions</span>
              </div>
            )}
          </div>

          <div className="fs-page-header-actions">
            {transactions.length > 0 ? (
              <>
                <Button
                  variant="destructive"
                  onClick={() => setConfirmClearOpen(true)}
                  data-testid="workspace-clear-ledger-btn"
                >
                  Clear ledger
                </Button>
                <Button
                  variant="primary"
                  onClick={() => scrollToSection('ask')}
                >
                  Ask a question
                </Button>
              </>
            ) : (
              <Button
                variant="primary"
                onClick={() => scrollToSection('upload')}
              >
                Upload ledger
              </Button>
            )}
          </div>
        </header>

        {kpiSummary && (
          <section className="fs-kpi-strip" aria-label="Ledger summary metrics">
            <div className="fs-kpi-cell">
              <span className="fs-kpi-label">Total revenue</span>
              <span className="fs-kpi-value">{kpiSummary.inflowLabel}</span>
              <span className="fs-kpi-sub">Recorded inflows</span>
            </div>
            <div className="fs-kpi-cell">
              <span className="fs-kpi-label">Total outflow</span>
              <span className="fs-kpi-value">{kpiSummary.outflowLabel}</span>
              <span className="fs-kpi-sub">Recorded expenses</span>
            </div>
            <div className="fs-kpi-cell">
              <span className="fs-kpi-label">Net cash flow</span>
              <span className="fs-kpi-value">{kpiSummary.netLabel}</span>
              <span className="fs-kpi-sub">
                {kpiSummary.netMinor >= 0 ? 'Net surplus' : 'Net deficit'}
              </span>
            </div>
            <div className="fs-kpi-cell">
              <span className="fs-kpi-label">Transactions</span>
              <span className="fs-kpi-value">{kpiSummary.countLabel}</span>
              <span className="fs-kpi-sub">{kpiSummary.dateRangeLabel}</span>
            </div>
          </section>
        )}

        <section id="section-upload" className="fs-workspace-section" aria-label="Upload ledger">
          <UploadData
            processed={processed}
            onFilesPrepared={hydrateLedgerFromPayload}
            onProcessFiles={handleProcessFiles}
            onClear={handleClearFromUpload}
          />
        </section>

        <section id="section-revenue" className="fs-workspace-section" aria-label="Revenue trends">
          <MonthlyRevenueChart
            transactions={transactions}
            datasetName={datasetName}
            viewMode={chartViewMode}
            onViewModeChange={setChartViewMode}
            metricMode={chartMetricMode}
            onMetricModeChange={setChartMetricMode}
            priorYearOverlay={priorYearOverlay}
            onPriorYearOverlayChange={setPriorYearOverlay}
            selectedPriorYear={selectedPriorYear}
            onSelectedPriorYearChange={setSelectedPriorYear}
            onExportCsv={handleChartExportCsv}
          />
        </section>

        <section id="section-ask" className="fs-workspace-section" aria-label="Ask ledger">
          <NaturalLanguageQueryBar
            transactions={transactions}
            datasetName={datasetName}
          />
        </section>
      </main>

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear loaded ledger?"
        description={`This removes ${datasetName ?? 'the current ledger'} and resets the revenue chart and query results. You can upload another file anytime.`}
        confirmLabel="Clear ledger"
        cancelLabel="Keep ledger"
        destructive
        onConfirm={() => clearLedgerState(true)}
        onCancel={() => setConfirmClearOpen(false)}
      />

      {toasts.length > 0 && (
        <div className="fs-toast-stack" role="region" aria-label="Notifications" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className={`fs-toast is-${toast.tone}`} role="status">
              <span className="fs-toast-main">
                <span className="fs-toast-icon" aria-hidden="true">
                  {toast.tone === 'success' ? (
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  ) : toast.tone === 'error' ? (
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                  ) : (
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="16" x2="12" y2="12" />
                      <line x1="12" y1="8" x2="12.01" y2="8" />
                    </svg>
                  )}
                </span>
                <span>{toast.message}</span>
              </span>
              <button
                type="button"
                className="fs-toast-dismiss"
                aria-label="Dismiss notification"
                onClick={() => dismissToast(toast.id)}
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
