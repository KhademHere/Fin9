/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import type { Transaction } from '../contracts/data.js';
import { ingestFilesDeterministically } from '../pipeline/ingest-business.js';
import {
  MonthlyRevenueChart,
  type RevenueChartViewMode,
} from './components/MonthlyRevenueChart';
import { NaturalLanguageQueryBar } from './components/NaturalLanguageQueryBar';
import { ThemeToggle } from './components/ThemeToggle';
import { UploadData } from './components/UploadData';
import './design/styles.css';
import { initTheme } from './design/theme.js';
import type { PreparedUploadPayload } from './ingest/file-upload-input.js';

export default function App() {
  const [transactions, setTransactions] = useState<readonly Transaction[]>([]);
  const [datasetName, setDatasetName] = useState<string | undefined>(undefined);
  const [processed, setProcessed] = useState(false);
  const [chartViewMode, setChartViewMode] = useState<RevenueChartViewMode>('monthly');
  const [priorYearOverlay, setPriorYearOverlay] = useState(false);
  const [selectedPriorYear, setSelectedPriorYear] = useState<string | null>(null);

  useEffect(() => {
    initTheme();
  }, []);

  const hydrateLedgerFromPayload = useCallback((payload: PreparedUploadPayload) => {
    const bundle = ingestFilesDeterministically(payload.rawFiles);
    setTransactions(bundle.transactions);
    setDatasetName(payload.primaryFileName);
    setProcessed(true);
    setSelectedPriorYear(null);
  }, []);

  const handleProcessFiles = useCallback(
    (_files: File[], payload: PreparedUploadPayload | null) => {
      if (!payload) return;
      hydrateLedgerFromPayload(payload);
    },
    [hydrateLedgerFromPayload]
  );

  const handleClear = useCallback(() => {
    setTransactions([]);
    setDatasetName(undefined);
    setProcessed(false);
    setPriorYearOverlay(false);
    setSelectedPriorYear(null);
  }, []);

  return (
    <div className="fs-workspace">
      <header className="fs-workspace-header">
        <div className="fs-workspace-header-inner">
          <div className="fs-brand">
            <span className="fs-brand-mark" aria-hidden="true">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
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
          </div>

          <ThemeToggle />
        </div>
      </header>

      <main className="fs-workspace-main">
        <section className="fs-workspace-intro">
          <h1 className="fs-workspace-title">Financial Ledger Workspace</h1>
          <p className="fs-workspace-subtitle">
            Upload a CSV or Excel workbook to preview records, inspect interactive revenue trends,
            compare prior-year performance, and ask natural-language questions.
          </p>
        </section>

        <UploadData
          processed={processed}
          onFilesPrepared={hydrateLedgerFromPayload}
          onProcessFiles={handleProcessFiles}
          onClear={handleClear}
        />

        <MonthlyRevenueChart
          transactions={transactions}
          datasetName={datasetName}
          viewMode={chartViewMode}
          onViewModeChange={setChartViewMode}
          priorYearOverlay={priorYearOverlay}
          onPriorYearOverlayChange={setPriorYearOverlay}
          selectedPriorYear={selectedPriorYear}
          onSelectedPriorYearChange={setSelectedPriorYear}
        />

        <NaturalLanguageQueryBar
          transactions={transactions}
          datasetName={datasetName}
        />
      </main>
    </div>
  );
}
