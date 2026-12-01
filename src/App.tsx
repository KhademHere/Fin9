/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useState } from 'react';
import type { Transaction } from '../contracts/data.js';
import { ingestFilesDeterministically } from '../pipeline/ingest-business.js';
import { MonthlyRevenueChart } from './components/MonthlyRevenueChart';
import { NaturalLanguageQueryBar } from './components/NaturalLanguageQueryBar';
import { UploadData } from './components/UploadData';
import './design/styles.css';
import type { PreparedUploadPayload } from './ingest/file-upload-input.js';

export default function App() {
  const [transactions, setTransactions] = useState<readonly Transaction[]>([]);
  const [datasetName, setDatasetName] = useState<string | undefined>(undefined);
  const [processed, setProcessed] = useState(false);

  const hydrateLedgerFromPayload = useCallback((payload: PreparedUploadPayload) => {
    const bundle = ingestFilesDeterministically(payload.rawFiles);
    setTransactions(bundle.transactions);
    setDatasetName(payload.primaryFileName);
    setProcessed(true);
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
  }, []);

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'flex-start',
        padding: '48px 24px',
        background: 'var(--surface-canvas)',
        color: 'var(--text-primary)',
        overflowY: 'auto',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '820px',
          display: 'flex',
          flexDirection: 'column',
          gap: '28px',
        }}
      >
        <UploadData
          processed={processed}
          onFilesPrepared={hydrateLedgerFromPayload}
          onProcessFiles={handleProcessFiles}
          onClear={handleClear}
        />

        <MonthlyRevenueChart
          transactions={transactions}
          datasetName={datasetName}
        />

        <NaturalLanguageQueryBar
          transactions={transactions}
          datasetName={datasetName}
        />
      </div>
    </main>
  );
}
