import type { RawIngestFile } from '../../contracts/index.js';
import { parseCsvLine } from '../../pipeline/parse.js';
import { readBrowserFiles } from './ingest-controller.js';

export interface PreparedFileSummary {
  readonly fileName: string;
  readonly extension: string;
  readonly sizeBytes: number;
  readonly formattedSize: string;
  readonly sheetCount: number;
  readonly estimatedRows: number;
}

export interface PreparedUploadPayload {
  readonly sourceFiles: readonly File[];
  readonly rawFiles: RawIngestFile[];
  readonly summaries: readonly PreparedFileSummary[];
  readonly primaryFileName: string;
  readonly totalBytes: number;
  readonly totalEstimatedRows: number;
}

export interface FileUploadInputCallbacks {
  onFilesPrepared?: (payload: PreparedUploadPayload) => void;
  onProcessRequested?: (payload: PreparedUploadPayload) => void;
  onCleared?: () => void;
  onError?: (message: string) => void;
}

const ACCEPTED_EXTENSIONS = new Set(['.csv', '.xlsx', '.xls', '.tsv', '.json', '.txt', '.pdf']);

const ACCEPT_ATTR =
  '.csv,.xlsx,.xls,.tsv,.json,.txt,.pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel';

export function formatFileSizeBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getFileExtension(fileName: string): string {
  const idx = fileName.lastIndexOf('.');
  if (idx < 0) return '';
  return fileName.slice(idx).toLowerCase();
}

export function isSupportedUploadFile(fileName: string): boolean {
  const ext = getFileExtension(fileName);
  return ACCEPTED_EXTENSIONS.has(ext);
}

function estimateRowCountFromRawFiles(rawFiles: readonly RawIngestFile[]): number {
  let total = 0;
  for (const rf of rawFiles) {
    if (rf.encoding === 'base64' || !rf.content) continue;
    const trimmed = rf.content.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          total += parsed.length;
          continue;
        }
        if (typeof parsed === 'object' && parsed !== null) {
          const rec = parsed as Record<string, unknown>;
          const arr = rec.transactions ?? rec.rows ?? rec.data;
          if (Array.isArray(arr)) {
            total += arr.length;
            continue;
          }
        }
      } catch {
        // Fallback to line counting
      }
    }
    const lineCount = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0).length;
    total += Math.max(0, lineCount - 1);
  }
  return total;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface InlinePreviewTable {
  sourceName: string;
  headers: string[];
  rows: string[][];
  totalRows: number;
  numericColumns: boolean[];
}

function buildInlinePreviewTable(
  rawFiles: readonly RawIngestFile[],
  maxRows = 3
): InlinePreviewTable | null {
  for (const rf of rawFiles) {
    if (rf.encoding === 'base64' || !rf.content) continue;
    const normalized = rf.content.replace(/^\uFEFF/, '');
    const lines = normalized.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;
    const firstLine = lines[0]!;
    if (firstLine.trim().startsWith('{') || firstLine.trim().startsWith('[')) continue;

    let delimiter = ',';
    let bestCount = parseCsvLine(firstLine, ',').length;
    for (const candidate of ['\t', ';']) {
      const count = parseCsvLine(firstLine, candidate).length;
      if (count > bestCount) {
        delimiter = candidate;
        bestCount = count;
      }
    }

    const rawHeaders = parseCsvLine(firstLine, delimiter).map((c) => c.trim());
    const dataLines = lines.slice(1);
    const parsedRows = dataLines
      .slice(0, maxRows)
      .map((line) => parseCsvLine(line, delimiter).map((c) => c.trim()));
    const colCount = Math.max(rawHeaders.length, ...parsedRows.map((r) => r.length));
    if (colCount === 0) continue;

    const headers = Array.from({ length: colCount }, (_, i) =>
      rawHeaders[i] && rawHeaders[i]!.length > 0 ? rawHeaders[i]! : `Column ${i + 1}`
    );
    const rows = parsedRows.map((row) =>
      Array.from({ length: colCount }, (_, i) => row[i] ?? '')
    );
    const numRe =
      /^[+-]?(?:[$€£¥]|US\$)?\s*\d{1,3}(?:,\d{3})*(?:\.\d+)?%?$|^[+-]?(?:[$€£¥]|US\$)?\s*\d+(?:\.\d+)?%?$/;
    const numericColumns = headers.map((_, colIdx) => {
      const nonEmpty = rows.map((r) => r[colIdx] ?? '').filter((v) => v.length > 0);
      return nonEmpty.length > 0 && nonEmpty.every((v) => numRe.test(v.trim()));
    });

    return {
      sourceName: rf.name,
      headers,
      rows,
      totalRows: dataLines.length,
      numericColumns,
    };
  }
  return null;
}

/**
 * Accessible File Input Component for uploading CSV or Excel (.xlsx / .xls) files,
 * displaying the uploaded file name(s) & metadata, and preparing them for data processing.
 */
export class FileUploadInput {
  public readonly containerEl: HTMLElement;
  private readonly callbacks: FileUploadInputCallbacks;
  private preparedPayload: PreparedUploadPayload | null = null;
  private busy = false;
  private errorMessage: string | null = null;
  private preparing = false;

  constructor(containerEl: HTMLElement, callbacks: FileUploadInputCallbacks = {}) {
    this.containerEl = containerEl;
    this.callbacks = callbacks;
    this.render();
  }

  public getPreparedPayload(): PreparedUploadPayload | null {
    return this.preparedPayload;
  }

  public getPreparedFiles(): RawIngestFile[] {
    return this.preparedPayload ? [...this.preparedPayload.rawFiles] : [];
  }

  public getSelectedFileNames(): string[] {
    return this.preparedPayload
      ? this.preparedPayload.summaries.map((s) => s.fileName)
      : [];
  }

  public hasPreparedFiles(): boolean {
    return Boolean(this.preparedPayload && this.preparedPayload.rawFiles.length > 0);
  }

  public setBusy(isBusy: boolean): void {
    this.busy = isBusy;
    const processBtn = this.containerEl.querySelector<HTMLButtonElement>('#byo-process-file-btn');
    const clearBtn = this.containerEl.querySelector<HTMLButtonElement>('#byo-clear-file-btn');
    const browseBtn = this.containerEl.querySelector<HTMLButtonElement>('#byo-browse-file-btn');
    if (processBtn) {
      processBtn.disabled = isBusy;
      processBtn.classList.toggle('is-loading', isBusy);
      processBtn.innerHTML = isBusy
        ? '<span class="fs-spinner" aria-hidden="true"></span><span>Processing…</span>'
        : 'Process dataset';
    }
    if (clearBtn) clearBtn.disabled = isBusy;
    if (browseBtn) browseBtn.disabled = isBusy;
  }

  public openFilePicker(): void {
    if (this.busy) return;
    const input = this.containerEl.querySelector<HTMLInputElement>('#byo-file-input');
    input?.click();
  }

  public clear(): void {
    this.preparedPayload = null;
    this.errorMessage = null;
    this.preparing = false;
    this.render();
    this.callbacks.onCleared?.();
  }

  /**
   * Accepts a `FileList` or `File[]`, validates extensions, reads & unpacks CSV/Excel sheets
   * via `readBrowserFiles`, displays the selected file name(s), and prepares the payload for processing.
   */
  public async handleSelectedFiles(
    fileList: FileList | File[] | null
  ): Promise<PreparedUploadPayload | null> {
    if (!fileList || fileList.length === 0 || this.busy) return null;

    const files = Array.from(fileList);
    const unsupported = files.filter((f) => !isSupportedUploadFile(f.name));
    if (unsupported.length > 0) {
      const badNames = unsupported.map((f) => f.name).join(', ');
      this.errorMessage = `Unsupported file type: ${badNames}. Please upload a CSV (.csv) or Excel (.xlsx, .xls) file.`;
      this.preparedPayload = null;
      this.preparing = false;
      this.render();
      this.callbacks.onError?.(this.errorMessage);
      return null;
    }

    this.errorMessage = null;
    this.preparing = true;
    this.render();

    try {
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
          estimatedRows: estimateRowCountFromRawFiles(extracted),
        });
      }

      const payload: PreparedUploadPayload = {
        sourceFiles: files,
        rawFiles: allRawFiles,
        summaries,
        primaryFileName: summaries[0]?.fileName ?? files[0]!.name,
        totalBytes: summaries.reduce((acc, s) => acc + s.sizeBytes, 0),
        totalEstimatedRows: summaries.reduce((acc, s) => acc + s.estimatedRows, 0),
      };

      this.preparedPayload = payload;
      this.preparing = false;
      this.render();
      this.callbacks.onFilesPrepared?.(payload);
      return payload;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to read the selected CSV or Excel file.';
      this.errorMessage = msg;
      this.preparedPayload = null;
      this.preparing = false;
      this.render();
      this.callbacks.onError?.(msg);
      return null;
    }
  }

  private render(): void {
    const payload = this.preparedPayload;

    const previewTable = payload ? buildInlinePreviewTable(payload.rawFiles, 3) : null;
    const previewHtml = previewTable
      ? `
        <div class="fs-preview-section" data-testid="file-preview-section">
          <div class="fs-preview-header">
            <span class="fs-preview-title">Data preview</span>
            <span class="fs-preview-meta" data-testid="file-preview-meta">
              Showing first ${previewTable.rows.length} of ${previewTable.totalRows.toLocaleString('en-US')} ${previewTable.totalRows === 1 ? 'row' : 'rows'} · ${previewTable.headers.length} ${previewTable.headers.length === 1 ? 'column' : 'columns'}
            </span>
          </div>
          <div class="fs-preview-scroll">
            <table class="fs-preview-table" data-testid="file-preview-table">
              <thead>
                <tr>
                  <th scope="col" class="fs-preview-row-idx">#</th>
                  ${previewTable.headers
                    .map(
                      (h, idx) =>
                        `<th scope="col"${previewTable.numericColumns[idx] ? ' class="fs-preview-num"' : ''}>${escapeHtml(h)}</th>`
                    )
                    .join('')}
                </tr>
              </thead>
              <tbody>
                ${previewTable.rows
                  .map(
                    (row, rIdx) => `
                  <tr data-testid="file-preview-row-${rIdx}">
                    <td class="fs-preview-row-idx">${rIdx + 1}</td>
                    ${row
                      .map(
                        (cell, cIdx) =>
                          `<td${previewTable.numericColumns[cIdx] ? ' class="fs-preview-num"' : ''}${cell ? ` title="${escapeHtml(cell)}"` : ''}>${cell ? escapeHtml(cell) : '<span class="fs-preview-empty">—</span>'}</td>`
                      )
                      .join('')}
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      `
      : '';

    const selectedFilesHtml = payload
      ? `
        <div class="fs-file-staged-list" id="byo-selected-files" data-testid="selected-files-list">
          ${payload.summaries
            .map((item, idx) => {
              const formatLabel =
                item.extension === 'XLSX' || item.extension === 'XLS'
                  ? `Excel (${item.extension})`
                  : item.extension;
              const detailParts = [
                formatLabel,
                item.formattedSize,
                item.sheetCount > 1 ? `${item.sheetCount} sheets` : null,
                item.estimatedRows > 0
                  ? `${item.estimatedRows.toLocaleString('en-US')} rows detected`
                  : 'Ready to parse',
              ]
                .filter(Boolean)
                .join(' · ');

              return `
                <div class="fs-file-row" data-testid="uploaded-file-row-${idx}">
                  <div class="fs-file-row-main">
                    <svg class="fs-file-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                      <polyline points="14 2 14 8 20 8" />
                      <line x1="8" y1="13" x2="16" y2="13" />
                      <line x1="8" y1="17" x2="13" y2="17" />
                    </svg>
                    <div class="fs-file-row-text">
                      <div class="fs-file-name" ${idx === 0 ? 'id="byo-selected-filename" data-testid="uploaded-file-name"' : ''}>${escapeHtml(item.fileName)}</div>
                      <div class="fs-file-meta">${escapeHtml(detailParts)}</div>
                    </div>
                  </div>
                  <span class="fs-file-ready-label" data-testid="file-ready-status">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>Ready for processing</span>
                  </span>
                </div>
              `;
            })
            .join('')}
          ${previewHtml}
          <div class="fs-file-actions">
            <button type="button" class="fs-btn fs-btn-primary${this.busy ? ' is-loading' : ''}" id="byo-process-file-btn" data-testid="process-uploaded-file-btn" ${this.busy ? 'disabled' : ''}>
              ${this.busy ? '<span class="fs-spinner" aria-hidden="true"></span><span>Processing…</span>' : 'Process dataset'}
            </button>
            <button type="button" class="fs-btn fs-btn-secondary" id="byo-browse-file-btn" data-testid="replace-uploaded-file-btn" ${this.busy ? 'disabled' : ''}>
              Replace file
            </button>
            <button type="button" class="fs-btn fs-btn-destructive" id="byo-clear-file-btn" data-testid="clear-uploaded-file-btn" ${this.busy ? 'disabled' : ''}>
              Remove
            </button>
          </div>
        </div>
      `
      : '';

    const errorHtml = this.errorMessage
      ? `
        <div class="fs-alert" id="byo-file-error" data-testid="file-upload-error" role="alert">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>${escapeHtml(this.errorMessage)}</span>
        </div>
      `
      : '';

    const dropzoneTitle = this.preparing
      ? 'Preparing file for processing…'
      : payload
        ? `${payload.summaries.length === 1 ? payload.primaryFileName : `${payload.summaries.length} files staged`} — drop another file to replace`
        : 'Drag and drop a CSV or Excel file here';

    const dropzoneSub = payload
      ? `${formatFileSizeBytes(payload.totalBytes)} staged · click or press Enter to choose another .csv, .xlsx, or .xls file`
      : 'Or click to browse from your computer · supports .csv, .xlsx, and .xls';

    const showSuccessIcon = Boolean(payload && !this.preparing && !this.errorMessage);
    const dropzoneIconHtml = showSuccessIcon
      ? `
          <span class="fs-dropzone-icon is-success" data-testid="dropzone-success-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path class="fs-checkmark-path" d="M5 13l4 4L19 7" />
            </svg>
          </span>
        `
      : `
          <span class="fs-dropzone-icon" data-testid="dropzone-upload-icon" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          </span>
        `;

    this.containerEl.innerHTML = `
      <div class="fs-upload-box" data-testid="file-upload-component">
        <div>
          <label class="fs-field-label" for="byo-file-input">Upload financial ledger (CSV or Excel)</label>
          <p class="fs-field-hint">Your file is staged and validated locally before generating your interactive summary.</p>
        </div>
        <div
          id="byo-file-dropzone"
          data-testid="byo-file-dropzone"
          class="fs-dropzone ${payload ? 'is-staged' : ''}"
          role="button"
          tabindex="0"
          aria-label="Upload a CSV or Excel file"
        >
          ${dropzoneIconHtml}
          <div class="fs-dropzone-title">${escapeHtml(dropzoneTitle)}</div>
          <div class="fs-dropzone-sub">${escapeHtml(dropzoneSub)}</div>
        </div>
        <input
          type="file"
          id="byo-file-input"
          data-testid="byo-file-input"
          multiple
          accept="${ACCEPT_ATTR}"
          style="display:none"
        />
        ${errorHtml}
        ${selectedFilesHtml}
      </div>
    `;

    this.bindDomEvents();
  }

  private bindDomEvents(): void {
    const dropzone = this.containerEl.querySelector<HTMLElement>('#byo-file-dropzone');
    const fileInput = this.containerEl.querySelector<HTMLInputElement>('#byo-file-input');
    const processBtn = this.containerEl.querySelector<HTMLButtonElement>('#byo-process-file-btn');
    const browseBtn = this.containerEl.querySelector<HTMLButtonElement>('#byo-browse-file-btn');
    const clearBtn = this.containerEl.querySelector<HTMLButtonElement>('#byo-clear-file-btn');

    dropzone?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.busy) fileInput?.click();
    });

    dropzone?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (!this.busy) fileInput?.click();
      }
    });

    dropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.add('is-dragover');
    });

    dropzone?.addEventListener('dragleave', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove('is-dragover');
    });

    dropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove('is-dragover');
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        void this.handleSelectedFiles(e.dataTransfer.files);
      }
    });

    fileInput?.addEventListener('change', () => {
      if (fileInput.files && fileInput.files.length > 0) {
        void this.handleSelectedFiles(fileInput.files);
      }
    });

    browseBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.busy) fileInput?.click();
    });

    clearBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.busy) this.clear();
    });

    processBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.busy && this.preparedPayload) {
        this.callbacks.onProcessRequested?.(this.preparedPayload);
      }
    });
  }
}
