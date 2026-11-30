import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  SUPPORTED_FILE_TYPES,
  UPLOAD_DATA_ACCEPT,
  UploadData,
  detectSupportedFormat,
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
});
