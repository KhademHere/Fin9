import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import type { RawIngestFile } from '../../contracts/index.js';
import { parseCsvLine } from '../../pipeline/parse.js';
import {
  formatFileSizeBytes,
  getFileExtension,
  type PreparedFileSummary,
  type PreparedUploadPayload,
} from '../ingest/file-upload-input.js';
import { readBrowserFiles } from '../ingest/ingest-controller.js';

export type SupportedUploadFormat = 'csv' | 'xlsx';

export interface SupportedFileTypeSpec {
  readonly id: SupportedUploadFormat;
  readonly label: string;
  readonly extension: `.${SupportedUploadFormat}`;
  readonly mimeTypes: readonly string[];
  readonly description: string;
}

export const SUPPORTED_FILE_TYPES: readonly SupportedFileTypeSpec[] = [
  {
    id: 'csv',
    label: 'CSV',
    extension: '.csv',
    mimeTypes: ['text/csv', 'application/csv', 'application/vnd.ms-excel', 'text/plain'],
    description: 'Comma-separated ledger table',
  },
  {
    id: 'xlsx',
    label: 'Excel Workbook',
    extension: '.xlsx',
    mimeTypes: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/octet-stream',
    ],
    description: 'OpenXML spreadsheet workbook',
  },
] as const;

export const SUPPORTED_UPLOAD_EXTENSIONS = new Set<string>(
  SUPPORTED_FILE_TYPES.map((spec) => spec.extension)
);

export const UPLOAD_DATA_ACCEPT =
  '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface UploadValidationEntry {
  readonly file: File;
  readonly fileName: string;
  readonly extension: string;
  readonly sizeBytes: number;
  readonly formattedSize: string;
  readonly format: SupportedUploadFormat | null;
  readonly valid: boolean;
  readonly reason: string | null;
}

export interface UploadValidationResult {
  readonly valid: boolean;
  readonly entries: readonly UploadValidationEntry[];
  readonly validFiles: readonly File[];
  readonly invalidEntries: readonly UploadValidationEntry[];
  readonly matchedFormats: readonly SupportedUploadFormat[];
}

export interface DataPreviewTable {
  readonly sourceName: string;
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly totalRows: number;
  readonly columnCount: number;
  readonly numericColumns: readonly boolean[];
}

export interface UploadDataProps {
  /** Label shown persistently above the dropzone. */
  label?: string;
  /** Supporting helper copy shown under the label. */
  hint?: string;
  /** Allow selecting or dropping multiple CSV/XLSX files at once. Defaults to true. */
  multiple?: boolean;
  /** Disable all upload and action controls. */
  disabled?: boolean;
  /** External busy/processing state (e.g. while backend ingestion runs). */
  busy?: boolean;
  /** Optional maximum file size in bytes per file. Defaults to 25 MB. */
  maxFileSizeBytes?: number;
  /** Maximum number of sample data rows to display in the mini-preview table. Defaults to 3. */
  previewRowLimit?: number;
  /** Optional pre-parsed preview tables (useful for controlled usage or testing). */
  previewTables?: readonly DataPreviewTable[];
  /** Whether to unpack CSV/XLSX files into RawIngestFile tables locally. Defaults to true. */
  preparePayload?: boolean;
  /** Optional extra CSS class on the outer .fs-upload-box container. */
  className?: string;
  /** Fires whenever files pass CSV/XLSX validation. */
  onFilesValidated?: (validFiles: File[], validation: UploadValidationResult) => void;
  /** Fires after validated files are locally unpacked into a PreparedUploadPayload. */
  onFilesPrepared?: (payload: PreparedUploadPayload) => void;
  /** Fires when the user clicks "Process dataset". */
  onProcessFiles?: (
    files: File[],
    payload: PreparedUploadPayload | null
  ) => void | Promise<void>;
  /** Optional external indicator that staged files have been processed and validated. */
  processed?: boolean;
  /** Fires when one or more files fail validation. */
  onValidationError?: (invalidEntries: readonly UploadValidationEntry[]) => void;
  /** Fires when staged files and validation state are cleared. */
  onClear?: () => void;
}

const DEFAULT_MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;

export function detectSupportedFormat(fileName: string): SupportedUploadFormat | null {
  const ext = getFileExtension(fileName);
  if (ext === '.csv') return 'csv';
  if (ext === '.xlsx') return 'xlsx';
  return null;
}

export function validateUploadFiles(
  fileList: FileList | readonly File[],
  maxFileSizeBytes = DEFAULT_MAX_FILE_SIZE_BYTES
): UploadValidationResult {
  const files = Array.from(fileList);
  const entries: UploadValidationEntry[] = [];
  const validFiles: File[] = [];
  const invalidEntries: UploadValidationEntry[] = [];
  const matchedSet = new Set<SupportedUploadFormat>();

  for (const file of files) {
    const extension = getFileExtension(file.name);
    const format = detectSupportedFormat(file.name);
    const formattedSize = formatFileSizeBytes(file.size);

    let reason: string | null = null;
    if (!format) {
      const detected = extension ? `"${extension}"` : 'unknown file type';
      reason = `Unsupported type (${detected}). Only CSV (.csv) and Excel (.xlsx) files are supported.`;
    } else if (file.size === 0) {
      reason = 'File is empty (0 B). Upload a CSV or XLSX file containing data.';
    } else if (maxFileSizeBytes > 0 && file.size > maxFileSizeBytes) {
      reason = `File exceeds the ${formatFileSizeBytes(maxFileSizeBytes)} size limit (${formattedSize}).`;
    } else if (file.type) {
      const spec = SUPPORTED_FILE_TYPES.find((item) => item.id === format);
      const normalizedMime = file.type.toLowerCase();
      if (spec && !spec.mimeTypes.includes(normalizedMime)) {
        reason = `MIME type "${file.type}" does not match ${spec.label} (${spec.extension}).`;
      }
    }

    const valid = reason === null;
    const entry: UploadValidationEntry = {
      file,
      fileName: file.name,
      extension,
      sizeBytes: file.size,
      formattedSize,
      format,
      valid,
      reason,
    };

    entries.push(entry);
    if (valid && format) {
      validFiles.push(file);
      matchedSet.add(format);
    } else {
      invalidEntries.push(entry);
    }
  }

  return {
    valid: entries.length > 0 && invalidEntries.length === 0,
    entries,
    validFiles,
    invalidEntries,
    matchedFormats: Array.from(matchedSet),
  };
}

function detectDelimiter(headerLine: string): string {
  const candidates = [',', '\t', ';'] as const;
  let best: string = ',';
  let bestCount = parseCsvLine(headerLine, ',').length;
  for (const delim of candidates.slice(1)) {
    const count = parseCsvLine(headerLine, delim).length;
    if (count > bestCount) {
      best = delim;
      bestCount = count;
    }
  }
  return best;
}

function isNumericDisplayValue(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return /^[+-]?(?:[$€£¥]|US\$)?\s*\d{1,3}(?:,\d{3})*(?:\.\d+)?%?$|^[+-]?(?:[$€£¥]|US\$)?\s*\d+(?:\.\d+)?%?$/.test(
    trimmed
  );
}

/**
 * Extracts header columns and the first `maxRows` (default 3) data rows from a UTF-8 CSV/TSV string
 * (including XLSX workbooks unpacked to CSV by `readBrowserFiles`).
 */
export function extractPreviewTableFromCsv(
  csvContent: string,
  sourceName: string,
  maxRows = 3
): DataPreviewTable | null {
  const normalized = csvContent.replace(/^\uFEFF/, '');
  const lines = normalized.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return null;

  const delimiter = detectDelimiter(lines[0]!);
  const rawHeaders = parseCsvLine(lines[0]!, delimiter).map((cell) => cell.trim());
  const dataLines = lines.slice(1);
  const previewLines = dataLines.slice(0, Math.max(0, maxRows));
  const parsedRows = previewLines.map((line) =>
    parseCsvLine(line, delimiter).map((cell) => cell.trim())
  );

  const columnCount = Math.max(
    rawHeaders.length,
    ...parsedRows.map((row) => row.length)
  );
  if (columnCount === 0) return null;

  const headers: string[] = [];
  for (let col = 0; col < columnCount; col++) {
    const label = rawHeaders[col];
    headers.push(label && label.length > 0 ? label : `Column ${col + 1}`);
  }

  const rows: string[][] = parsedRows.map((row) => {
    const padded: string[] = [];
    for (let col = 0; col < columnCount; col++) {
      padded.push(row[col] ?? '');
    }
    return padded;
  });

  const numericColumns = headers.map((_, colIdx) => {
    const nonEmpty = rows.map((row) => row[colIdx] ?? '').filter((val) => val.length > 0);
    return nonEmpty.length > 0 && nonEmpty.every((val) => isNumericDisplayValue(val));
  });

  return {
    sourceName,
    headers,
    rows,
    totalRows: dataLines.length,
    columnCount,
    numericColumns,
  };
}

export function extractPreviewTablesFromRawFiles(
  rawFiles: readonly RawIngestFile[],
  maxRows = 3
): DataPreviewTable[] {
  const tables: DataPreviewTable[] = [];
  for (const rf of rawFiles) {
    if (rf.encoding === 'base64' || !rf.content) continue;
    const table = extractPreviewTableFromCsv(rf.content, rf.name, maxRows);
    if (table) {
      tables.push(table);
    }
  }
  return tables;
}

function estimateRowsFromRawFiles(rawFiles: readonly RawIngestFile[]): number {
  let total = 0;
  for (const rf of rawFiles) {
    if (rf.encoding === 'base64' || !rf.content) continue;
    const trimmed = rf.content.trim();
    if (!trimmed) continue;
    const lineCount = trimmed.split(/\r?\n/).filter((line) => line.trim().length > 0).length;
    total += Math.max(0, lineCount - 1);
  }
  return total;
}

async function buildPreparedPayload(files: readonly File[]): Promise<PreparedUploadPayload> {
  const summaries: PreparedFileSummary[] = [];
  const allRawFiles: RawIngestFile[] = [];

  for (const file of files) {
    const extracted = await readBrowserFiles([file]);
    allRawFiles.push(...extracted);
    const ext = getFileExtension(file.name).replace(/^\./, '').toUpperCase() || 'FILE';
    summaries.push({
      fileName: file.name,
      extension: ext,
      sizeBytes: file.size,
      formattedSize: formatFileSizeBytes(file.size),
      sheetCount: Math.max(1, extracted.length),
      estimatedRows: estimateRowsFromRawFiles(extracted),
    });
  }

  return {
    sourceFiles: files,
    rawFiles: allRawFiles,
    summaries,
    primaryFileName: summaries[0]?.fileName ?? files[0]?.name ?? '',
    totalBytes: summaries.reduce((sum, item) => sum + item.sizeBytes, 0),
    totalEstimatedRows: summaries.reduce((sum, item) => sum + item.estimatedRows, 0),
  };
}

/**
 * Accessible drag-and-drop UploadData component for CSV (.csv) and Excel (.xlsx) files.
 * Styled with the shared `.fs-dropzone` design system classes and live supported-type validation.
 */
export function UploadData({
  label = 'Upload financial data (CSV or XLSX)',
  hint = 'Drop a .csv or .xlsx file below or browse your computer. Files are validated before processing.',
  multiple = true,
  disabled = false,
  busy = false,
  maxFileSizeBytes = DEFAULT_MAX_FILE_SIZE_BYTES,
  previewRowLimit = 3,
  previewTables: externalPreviewTables,
  preparePayload = true,
  className = '',
  onFilesValidated,
  onFilesPrepared,
  onProcessFiles,
  processed = false,
  onValidationError,
  onClear,
}: UploadDataProps) {
  const inputId = useId();
  const validationId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const [isDragOver, setIsDragOver] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isProcessed, setIsProcessed] = useState(false);
  const [successAnimKey, setSuccessAnimKey] = useState(0);
  const [activePreviewIdx, setActivePreviewIdx] = useState(0);
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [preparedPayload, setPreparedPayload] = useState<PreparedUploadPayload | null>(null);
  const [validation, setValidation] = useState<UploadValidationResult | null>(null);
  const [readError, setReadError] = useState<string | null>(null);

  const isLocked = disabled || busy || isPreparing;

  const matchedFormats = useMemo(() => {
    const formats = new Set<SupportedUploadFormat>();
    for (const file of stagedFiles) {
      const fmt = detectSupportedFormat(file.name);
      if (fmt) formats.add(fmt);
    }
    return formats;
  }, [stagedFiles]);

  const totalBytes = useMemo(
    () => stagedFiles.reduce((sum, file) => sum + file.size, 0),
    [stagedFiles]
  );

  const openFilePicker = useCallback(() => {
    if (isLocked) return;
    inputRef.current?.click();
  }, [isLocked]);

  const handleIncomingFiles = useCallback(
    async (incoming: FileList | readonly File[] | null) => {
      if (!incoming || incoming.length === 0 || isLocked) return;

      const selected = multiple ? Array.from(incoming) : [Array.from(incoming)[0]!];
      const result = validateUploadFiles(selected, maxFileSizeBytes);
      setValidation(result);
      setReadError(null);

      if (result.invalidEntries.length > 0) {
        onValidationError?.(result.invalidEntries);
      }

      if (result.validFiles.length === 0) {
        setStagedFiles([]);
        setPreparedPayload(null);
        return;
      }

      const validList = [...result.validFiles];
      setStagedFiles(validList);
      setIsProcessed(false);
      setActivePreviewIdx(0);
      onFilesValidated?.(validList, result);

      if (!preparePayload) {
        setPreparedPayload(null);
        if (result.valid) {
          setSuccessAnimKey((count) => count + 1);
        }
        return;
      }

      setIsPreparing(true);
      try {
        const payload = await buildPreparedPayload(validList);
        setPreparedPayload(payload);
        if (result.valid) {
          setSuccessAnimKey((count) => count + 1);
        }
        onFilesPrepared?.(payload);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to read the selected CSV or XLSX file.';
        setReadError(message);
        setPreparedPayload(null);
      } finally {
        setIsPreparing(false);
      }
    },
    [
      isLocked,
      maxFileSizeBytes,
      multiple,
      onFilesPrepared,
      onFilesValidated,
      onValidationError,
      preparePayload,
    ]
  );

  const handleInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = event.target.files;
      if (files && files.length > 0) {
        void handleIncomingFiles(files);
      }
      event.target.value = '';
    },
    [handleIncomingFiles]
  );

  const handleDragEnter = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (isLocked) return;
      dragDepthRef.current += 1;
      setIsDragOver(true);
    },
    [isLocked]
  );

  const handleDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (isLocked) return;
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy';
      }
      if (!isDragOver) {
        setIsDragOver(true);
      }
    },
    [isDragOver, isLocked]
  );

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      dragDepthRef.current = 0;
      setIsDragOver(false);
      if (isLocked) return;
      const files = event.dataTransfer?.files;
      if (files && files.length > 0) {
        void handleIncomingFiles(files);
      }
    },
    [handleIncomingFiles, isLocked]
  );

  const handleDropzoneKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openFilePicker();
      }
    },
    [openFilePicker]
  );

  const handleClear = useCallback(() => {
    if (isLocked) return;
    setStagedFiles([]);
    setPreparedPayload(null);
    setValidation(null);
    setReadError(null);
    setIsProcessed(false);
    setActivePreviewIdx(0);
    if (inputRef.current) {
      inputRef.current.value = '';
    }
    onClear?.();
  }, [isLocked, onClear]);

  const handleRemoveSingleFile = useCallback(
    async (indexToRemove: number) => {
      if (isLocked) return;
      const remaining = stagedFiles.filter((_, idx) => idx !== indexToRemove);
      if (remaining.length === 0) {
        handleClear();
        return;
      }
      const nextValidation = validateUploadFiles(remaining, maxFileSizeBytes);
      setStagedFiles(remaining);
      setValidation(nextValidation);
      setReadError(null);
      onFilesValidated?.(remaining, nextValidation);

      if (preparePayload) {
        setIsPreparing(true);
        try {
          const nextPayload = await buildPreparedPayload(remaining);
          setPreparedPayload(nextPayload);
          onFilesPrepared?.(nextPayload);
        } catch (err) {
          setReadError(
            err instanceof Error ? err.message : 'Unable to prepare the remaining files.'
          );
          setPreparedPayload(null);
        } finally {
          setIsPreparing(false);
        }
      }
    },
    [
      handleClear,
      isLocked,
      maxFileSizeBytes,
      onFilesPrepared,
      onFilesValidated,
      preparePayload,
      stagedFiles,
    ]
  );

  const handleProcessClick = useCallback(async () => {
    if (isLocked || stagedFiles.length === 0) return;
    try {
      await onProcessFiles?.(stagedFiles, preparedPayload);
      setIsProcessed(true);
      setSuccessAnimKey((count) => count + 1);
    } catch (err) {
      setReadError(
        err instanceof Error ? err.message : 'Unable to process the selected dataset.'
      );
    }
  }, [isLocked, onProcessFiles, preparedPayload, stagedFiles]);

  const previewTables = useMemo<readonly DataPreviewTable[]>(() => {
    if (externalPreviewTables && externalPreviewTables.length > 0) {
      return externalPreviewTables;
    }
    if (!preparedPayload || preparedPayload.rawFiles.length === 0) {
      return [];
    }
    return extractPreviewTablesFromRawFiles(preparedPayload.rawFiles, previewRowLimit);
  }, [externalPreviewTables, preparedPayload, previewRowLimit]);

  const safePreviewIdx =
    previewTables.length > 0 ? Math.min(activePreviewIdx, previewTables.length - 1) : 0;
  const activePreview = previewTables[safePreviewIdx] ?? null;

  const hasStagedFiles = stagedFiles.length > 0;
  const hasInvalidFiles = Boolean(validation && validation.invalidEntries.length > 0);
  const showSuccessCheckmark =
    processed ||
    isProcessed ||
    (hasStagedFiles &&
      !isPreparing &&
      !readError &&
      !hasInvalidFiles &&
      (!preparePayload || preparedPayload !== null));
  const validationStateClass = hasInvalidFiles || readError
    ? 'is-error'
    : hasStagedFiles
      ? 'is-valid'
      : '';

  const dropzoneClassName = [
    'fs-dropzone',
    isDragOver ? 'is-dragover' : '',
    hasStagedFiles ? 'is-staged' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const dropzoneTitle = isPreparing
    ? 'Validating and preparing files…'
    : isDragOver
      ? 'Drop your CSV or XLSX file here'
      : hasStagedFiles
        ? `${stagedFiles.length === 1 ? stagedFiles[0]!.name : `${stagedFiles.length} files staged`} — drop another file to replace`
        : 'Drag and drop CSV or XLSX files here';

  const dropzoneSubtitle = hasStagedFiles
    ? `${formatFileSizeBytes(totalBytes)} validated · click or press Enter to choose a different .csv or .xlsx file`
    : 'Or click to browse from your computer · accepts .csv and .xlsx files';

  const validationStatusText = isPreparing
    ? 'Checking structure…'
    : readError
      ? 'Read error'
      : hasInvalidFiles && hasStagedFiles
        ? `${stagedFiles.length} valid · ${validation!.invalidEntries.length} rejected`
        : hasInvalidFiles
          ? `${validation!.invalidEntries.length} unsupported ${validation!.invalidEntries.length === 1 ? 'file' : 'files'}`
          : hasStagedFiles
            ? `${stagedFiles.length} ${stagedFiles.length === 1 ? 'file' : 'files'} validated`
            : `Max ${formatFileSizeBytes(maxFileSizeBytes)} per file`;

  return (
    <div
      className={['fs-upload-box', className].filter(Boolean).join(' ')}
      data-testid="upload-data-component"
    >
      <div>
        <label className="fs-field-label" htmlFor={inputId}>
          {label}
        </label>
        <p className="fs-field-hint">{hint}</p>
      </div>

      <div
        role="button"
        tabIndex={isLocked ? -1 : 0}
        aria-label="Upload CSV or XLSX files by dragging and dropping or browsing"
        aria-describedby={validationId}
        aria-disabled={isLocked}
        className={dropzoneClassName}
        data-testid="upload-data-dropzone"
        onClick={openFilePicker}
        onKeyDown={handleDropzoneKeyDown}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <span
          key={showSuccessCheckmark ? `success-${successAnimKey}` : 'upload-icon'}
          className={['fs-dropzone-icon', showSuccessCheckmark ? 'is-success' : '']
            .filter(Boolean)
            .join(' ')}
          data-testid={
            showSuccessCheckmark ? 'upload-data-success-icon' : 'upload-data-upload-icon'
          }
          aria-hidden="true"
        >
          {showSuccessCheckmark ? (
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path className="fs-checkmark-path" d="M5 13l4 4L19 7" />
            </svg>
          ) : (
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          )}
        </span>
        <div className="fs-dropzone-title">{dropzoneTitle}</div>
        <div className="fs-dropzone-sub">{dropzoneSubtitle}</div>
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={UPLOAD_DATA_ACCEPT}
        multiple={multiple}
        disabled={isLocked}
        onChange={handleInputChange}
        data-testid="upload-data-input"
        style={{ display: 'none' }}
      />

      {/* Supported File Types & Live Validation Display */}
      <div
        id={validationId}
        className={['fs-validation-panel', validationStateClass].filter(Boolean).join(' ')}
        data-testid="upload-data-validation"
        role="status"
        aria-live="polite"
      >
        <div className="fs-validation-header">
          <span className="fs-validation-title">
            {hasInvalidFiles || readError ? (
              <svg
                width="16"
                height="16"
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
            ) : hasStagedFiles ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
            )}
            <span>Supported file types</span>
          </span>
          <span className="fs-validation-status" data-testid="upload-data-validation-status">
            {validationStatusText}
          </span>
        </div>

        <div className="fs-validation-formats" data-testid="upload-data-supported-types">
          {SUPPORTED_FILE_TYPES.map((spec, index) => {
            const isMatched = matchedFormats.has(spec.id);
            return (
              <span key={spec.id} className="fs-validation-format-item">
                {index > 0 ? (
                  <span className="fs-validation-sep" aria-hidden="true">
                    ·
                  </span>
                ) : null}
                {isMatched ? (
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                ) : null}
                <strong>{spec.extension}</strong>
                <span>
                  {spec.label}
                  {isMatched ? ' (validated)' : ''}
                </span>
              </span>
            );
          })}
        </div>

        {hasInvalidFiles && validation ? (
          <ul
            className="fs-validation-details"
            role="alert"
            data-testid="upload-data-validation-errors"
          >
            {validation.invalidEntries.map((entry) => (
              <li key={`${entry.fileName}-${entry.sizeBytes}`}>
                <code>{entry.fileName}</code>
                <span>{entry.reason}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {readError ? (
        <div className="fs-alert" role="alert" data-testid="upload-data-read-error">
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
          <span>{readError}</span>
        </div>
      ) : null}

      {hasStagedFiles ? (
        <div className="fs-file-staged-list" data-testid="upload-data-staged-list">
          {stagedFiles.map((file, idx) => {
            const summary = preparedPayload?.summaries[idx];
            const format = detectSupportedFormat(file.name);
            const formatLabel = format === 'xlsx' ? 'Excel (XLSX)' : 'CSV';
            const metaParts = [
              formatLabel,
              formatFileSizeBytes(file.size),
              summary && summary.sheetCount > 1 ? `${summary.sheetCount} sheets` : null,
              summary && summary.estimatedRows > 0
                ? `${summary.estimatedRows.toLocaleString('en-US')} rows detected`
                : isPreparing
                  ? 'Reading…'
                  : 'Validated',
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <div
                key={`${file.name}-${file.size}-${idx}`}
                className="fs-file-row"
                data-testid={`upload-data-file-row-${idx}`}
              >
                <div className="fs-file-row-main">
                  <svg
                    className="fs-file-icon"
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                    <line x1="8" y1="13" x2="16" y2="13" />
                    <line x1="8" y1="17" x2="13" y2="17" />
                  </svg>
                  <div className="fs-file-row-text">
                    <div className="fs-file-name">{file.name}</div>
                    <div className="fs-file-meta">{metaParts}</div>
                  </div>
                </div>
                <div className="fs-file-row-trailing">
                  <span className="fs-file-ready-label">
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>Ready for processing</span>
                  </span>
                  {stagedFiles.length > 1 ? (
                    <button
                      type="button"
                      className="fs-file-remove-btn"
                      disabled={isLocked}
                      onClick={() => void handleRemoveSingleFile(idx)}
                      aria-label={`Remove ${file.name}`}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}

          {activePreview ? (
            <div
              className="fs-preview-section"
              data-testid="upload-data-preview-section"
              aria-label="Preview of first rows in uploaded dataset"
            >
              <div className="fs-preview-header">
                <span className="fs-preview-title">
                  Data preview{previewTables.length > 1 ? ` — ${activePreview.sourceName}` : ''}
                </span>
                <span className="fs-preview-meta" data-testid="upload-data-preview-meta">
                  Showing first {activePreview.rows.length} of{' '}
                  {activePreview.totalRows.toLocaleString('en-US')}{' '}
                  {activePreview.totalRows === 1 ? 'row' : 'rows'} · {activePreview.columnCount}{' '}
                  {activePreview.columnCount === 1 ? 'column' : 'columns'}
                </span>
              </div>

              {previewTables.length > 1 ? (
                <div className="fs-preview-tabs" role="tablist" aria-label="Preview sheets">
                  {previewTables.map((tbl, tblIdx) => (
                    <button
                      key={`${tbl.sourceName}-${tblIdx}`}
                      type="button"
                      role="tab"
                      aria-selected={tblIdx === safePreviewIdx}
                      className={`fs-preview-tab ${tblIdx === safePreviewIdx ? 'is-active' : ''}`}
                      onClick={() => setActivePreviewIdx(tblIdx)}
                    >
                      {tbl.sourceName}
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="fs-preview-scroll">
                <table className="fs-preview-table" data-testid="upload-data-preview-table">
                  <thead>
                    <tr>
                      <th scope="col" className="fs-preview-row-idx" aria-label="Row number">
                        #
                      </th>
                      {activePreview.headers.map((header, colIdx) => (
                        <th
                          key={`${header}-${colIdx}`}
                          scope="col"
                          className={
                            activePreview.numericColumns[colIdx] ? 'fs-preview-num' : undefined
                          }
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activePreview.rows.length > 0 ? (
                      activePreview.rows.map((row, rowIdx) => (
                        <tr key={`preview-row-${rowIdx}`} data-testid={`upload-data-preview-row-${rowIdx}`}>
                          <td className="fs-preview-row-idx">{rowIdx + 1}</td>
                          {row.map((cell, colIdx) => (
                            <td
                              key={`cell-${rowIdx}-${colIdx}`}
                              title={cell || undefined}
                              className={
                                activePreview.numericColumns[colIdx] ? 'fs-preview-num' : undefined
                              }
                            >
                              {cell ? (
                                cell
                              ) : (
                                <span className="fs-preview-empty" aria-label="empty">
                                  —
                                </span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td
                          colSpan={activePreview.headers.length + 1}
                          className="fs-preview-empty"
                        >
                          Header row detected, but no data rows found yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          <div className="fs-file-actions">
            {onProcessFiles ? (
              <button
                type="button"
                className={`fs-btn fs-btn-primary${busy ? ' is-loading' : ''}`}
                disabled={isLocked}
                aria-busy={busy || undefined}
                onClick={() => void handleProcessClick()}
                data-testid="upload-data-process-btn"
              >
                {busy ? <span className="fs-spinner" aria-hidden="true" /> : null}
                <span>{busy ? 'Processing…' : 'Process dataset'}</span>
              </button>
            ) : null}
            <button
              type="button"
              className="fs-btn fs-btn-secondary"
              disabled={isLocked}
              onClick={openFilePicker}
              data-testid="upload-data-replace-btn"
            >
              Replace file
            </button>
            <button
              type="button"
              className="fs-btn fs-btn-destructive"
              disabled={isLocked}
              onClick={handleClear}
              data-testid="upload-data-clear-btn"
            >
              Remove
            </button>
          </div>
        </div>
      ) : activePreview ? (
        <div className="fs-file-staged-list" data-testid="upload-data-preview-only-card">
          <div
            className="fs-preview-section"
            data-testid="upload-data-preview-section"
            aria-label="Preview of first rows in uploaded dataset"
          >
            <div className="fs-preview-header">
              <span className="fs-preview-title">
                Data preview — {activePreview.sourceName}
              </span>
              <span className="fs-preview-meta" data-testid="upload-data-preview-meta">
                Showing first {activePreview.rows.length} of{' '}
                {activePreview.totalRows.toLocaleString('en-US')}{' '}
                {activePreview.totalRows === 1 ? 'row' : 'rows'} · {activePreview.columnCount}{' '}
                {activePreview.columnCount === 1 ? 'column' : 'columns'}
              </span>
            </div>
            <div className="fs-preview-scroll">
              <table className="fs-preview-table" data-testid="upload-data-preview-table">
                <thead>
                  <tr>
                    <th scope="col" className="fs-preview-row-idx" aria-label="Row number">
                      #
                    </th>
                    {activePreview.headers.map((header, colIdx) => (
                      <th
                        key={`${header}-${colIdx}`}
                        scope="col"
                        className={
                          activePreview.numericColumns[colIdx] ? 'fs-preview-num' : undefined
                        }
                      >
                        {header}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {activePreview.rows.map((row, rowIdx) => (
                    <tr key={`preview-row-${rowIdx}`} data-testid={`upload-data-preview-row-${rowIdx}`}>
                      <td className="fs-preview-row-idx">{rowIdx + 1}</td>
                      {row.map((cell, colIdx) => (
                        <td
                          key={`cell-${rowIdx}-${colIdx}`}
                          title={cell || undefined}
                          className={
                            activePreview.numericColumns[colIdx] ? 'fs-preview-num' : undefined
                          }
                        >
                          {cell ? (
                            cell
                          ) : (
                            <span className="fs-preview-empty" aria-label="empty">
                              —
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default UploadData;
