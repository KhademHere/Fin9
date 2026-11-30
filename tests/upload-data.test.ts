import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  SUPPORTED_FILE_TYPES,
  UPLOAD_DATA_ACCEPT,
  UploadData,
  detectSupportedFormat,
  extractPreviewTableFromCsv,
  extractPreviewTablesFromRawFiles,
  validateUploadFiles,
} from '../src/components/UploadData';

function createMockFile(name: string, content: string, type = ''): File {
  const bytes = new TextEncoder().encode(content);
  return {
    name,
    size: bytes.byteLength,
    type,
    text: async () => content,
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  } as unknown as File;
}

describe('UploadData component & CSV/XLSX validation', () => {
  it('detects and validates supported CSV and XLSX files (case-insensitive)', () => {
    expect(detectSupportedFormat('q4_ledger.csv')).toBe('csv');
    expect(detectSupportedFormat('Q4_LEDGER.CSV')).toBe('csv');
    expect(detectSupportedFormat('fy2025_audit.xlsx')).toBe('xlsx');
    expect(detectSupportedFormat('FY2025_AUDIT.XLSX')).toBe('xlsx');
    expect(detectSupportedFormat('legacy.xls')).toBeNull();
    expect(detectSupportedFormat('statement.pdf')).toBeNull();
    expect(detectSupportedFormat('screenshot.png')).toBeNull();

    const csvFile = createMockFile(
      'transactions.csv',
      'date,merchant,amount\n2025-01-01,AWS,-120.00\n',
      'text/csv'
    );
    const xlsxFile = createMockFile(
      'workbook.xlsx',
      'PK\x03\x04mock-xlsx-payload',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );

    const result = validateUploadFiles([csvFile, xlsxFile]);
    expect(result.valid).toBe(true);
    expect(result.validFiles).toHaveLength(2);
    expect(result.invalidEntries).toHaveLength(0);
    expect(result.matchedFormats).toEqual(['csv', 'xlsx']);
  });

  it('rejects unsupported extensions, mismatched MIME types, empty files, and oversized files', () => {
    const pngFile = createMockFile('chart.png', 'binary', 'image/png');
    const emptyCsv = createMockFile('empty.csv', '', 'text/csv');
    const badMimeCsv = createMockFile('fake.csv', 'a,b\n1,2', 'application/pdf');
    const hugeCsv = createMockFile('huge.csv', 'x'.repeat(200), 'text/csv');

    const res = validateUploadFiles([pngFile, emptyCsv, badMimeCsv, hugeCsv], 100);
    expect(res.valid).toBe(false);
    expect(res.validFiles).toHaveLength(0);
    expect(res.invalidEntries).toHaveLength(4);
    expect(res.invalidEntries[0]?.reason).toContain('Only CSV (.csv) and Excel (.xlsx)');
    expect(res.invalidEntries[1]?.reason).toContain('empty');
    expect(res.invalidEntries[2]?.reason).toContain('MIME type');
    expect(res.invalidEntries[3]?.reason).toContain('size limit');
  });

  it('handles mixed batches by preserving valid files while reporting rejected ones', () => {
    const validCsv = createMockFile('ledger.csv', 'date,amount\n2025-01-01,100', 'text/csv');
    const badPdf = createMockFile('receipt.pdf', '%PDF-1.4', 'application/pdf');

    const res = validateUploadFiles([validCsv, badPdf]);
    expect(res.valid).toBe(false);
    expect(res.validFiles).toHaveLength(1);
    expect(res.validFiles[0]?.name).toBe('ledger.csv');
    expect(res.invalidEntries).toHaveLength(1);
    expect(res.invalidEntries[0]?.fileName).toBe('receipt.pdf');
    expect(res.matchedFormats).toEqual(['csv']);
  });

  it('renders UploadData markup with .fs-dropzone classes, CSV/XLSX accept attr, and supported types validation panel', () => {
    const html = renderToStaticMarkup(createElement(UploadData));

    expect(html).toContain('class="fs-upload-box"');
    expect(html).toContain('class="fs-dropzone"');
    expect(html).toContain('data-testid="upload-data-dropzone"');
    expect(html).toContain('data-testid="upload-data-upload-icon"');
    expect(html).not.toContain('data-testid="upload-data-success-icon"');
    expect(html).toContain(`accept="${UPLOAD_DATA_ACCEPT}"`);
    expect(html).toContain('Supported file types');
    expect(html).toContain('data-testid="upload-data-supported-types"');
    for (const spec of SUPPORTED_FILE_TYPES) {
      expect(html).toContain(spec.extension);
      expect(html).toContain(spec.label);
    }
  });

  it('replaces the dropzone upload icon with the animated success checkmark when processed', () => {
    const html = renderToStaticMarkup(createElement(UploadData, { processed: true }));

    expect(html).toContain('class="fs-dropzone-icon is-success"');
    expect(html).toContain('data-testid="upload-data-success-icon"');
    expect(html).toContain('class="fs-checkmark-path"');
    expect(html).not.toContain('data-testid="upload-data-upload-icon"');
  });

  it('extracts the first 3 rows from CSV and unpacked Excel tables while handling quoted values and numeric columns', () => {
    const csv = [
      '\uFEFFDate,Merchant,Category,Amount',
      '2025-01-05,"Blue Bottle, Inc.",Coffee,-6.75',
      '2025-01-06,AWS Cloud,Infrastructure,-420.50',
      '2025-01-07,Stripe Payout,Revenue,9500.00',
      '2025-01-08,Figma,Software,-45.00',
      '2025-01-09,Delta Air,Travel,-610.00',
    ].join('\n');

    const table = extractPreviewTableFromCsv(csv, 'fy2025.csv', 3);
    expect(table).not.toBeNull();
    expect(table?.headers).toEqual(['Date', 'Merchant', 'Category', 'Amount']);
    expect(table?.rows).toHaveLength(3);
    expect(table?.totalRows).toBe(5);
    expect(table?.columnCount).toBe(4);
    expect(table?.rows[0]).toEqual(['2025-01-05', 'Blue Bottle, Inc.', 'Coffee', '-6.75']);
    expect(table?.rows[2]).toEqual(['2025-01-07', 'Stripe Payout', 'Revenue', '9500.00']);
    expect(table?.numericColumns).toEqual([false, false, false, true]);

    const rawTables = extractPreviewTablesFromRawFiles(
      [
        {
          name: 'workbook.xlsx [Ledger]',
          mimeType: 'text/csv',
          content: csv,
          encoding: 'utf8',
        },
      ],
      3
    );
    expect(rawTables).toHaveLength(1);
    expect(rawTables[0]?.sourceName).toBe('workbook.xlsx [Ledger]');
  });

  it('renders the mini-preview table showing headers and the first 3 rows of processed data', () => {
    const table = extractPreviewTableFromCsv(
      [
        'Date,Merchant,Amount',
        '2025-01-05,AWS Cloud,-420.50',
        '2025-01-06,Stripe Payout,9500.00',
        '2025-01-07,Vercel,-120.00',
        '2025-01-08,Linear,-80.00',
      ].join('\n'),
      'q1_ledger.csv',
      3
    )!;

    const html = renderToStaticMarkup(
      createElement(UploadData, { processed: true, previewTables: [table] })
    );

    expect(html).toContain('data-testid="upload-data-preview-section"');
    expect(html).toContain('data-testid="upload-data-preview-table"');
    expect(html).toContain('Showing first 3 of 4 rows · 3 columns');
    expect(html).toContain('data-testid="upload-data-preview-row-0"');
    expect(html).toContain('data-testid="upload-data-preview-row-1"');
    expect(html).toContain('data-testid="upload-data-preview-row-2"');
    expect(html).not.toContain('data-testid="upload-data-preview-row-3"');
    expect(html).toContain('AWS Cloud');
    expect(html).toContain('Vercel');
    expect(html).not.toContain('Linear');
    expect(html).toContain('class="fs-preview-num"');
  });
});
