import type { RawIngestFile } from '../../contracts/index.js';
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

/**
 * GitHub-styled File Input Component for uploading CSV or Excel (.xlsx / .xls) files,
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
      processBtn.textContent = isBusy ? 'Processing…' : 'Process dataset';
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
  public async handleSelectedFiles(fileList: FileList | File[] | null): Promise<PreparedUploadPayload | null> {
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

    const selectedFilesHtml = payload
      ? `
        <div class="gh-file-staged-list" id="byo-selected-files" data-testid="selected-files-list">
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
                <div class="gh-file-row" data-testid="uploaded-file-row-${idx}">
                  <div class="gh-file-row-main">
                    <svg class="gh-file-icon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                      <path d="M2 1.75C2 .784 2.784 0 3.75 0h6.586c.464 0 .909.184 1.237.513l2.914 2.914c.329.328.513.773.513 1.237v9.586A1.75 1.75 0 0 1 13.25 16h-9.5A1.75 1.75 0 0 1 2 14.25Zm1.75-.25a.25.25 0 0 0-.25.25v12.5c0 .138.112.25.25.25h9.5a.25.25 0 0 0 .25-.25V6h-2.75A1.75 1.75 0 0 1 9 4.25V1.5Zm6.75.062V4.25c0 .138.112.25.25.25h2.688l-.011-.013-2.914-2.914-.013-.011Z"/>
                    </svg>
                    <div class="gh-file-row-text">
                      <div class="gh-file-name" ${idx === 0 ? 'id="byo-selected-filename" data-testid="uploaded-file-name"' : ''}>${escapeHtml(item.fileName)}</div>
                      <div class="gh-file-meta">${escapeHtml(detailParts)}</div>
                    </div>
                  </div>
                  <span class="gh-file-ready-label" data-testid="file-ready-status">Ready for processing</span>
                </div>
              `;
            })
            .join('')}
          <div class="gh-file-actions">
            <button type="button" class="gh-btn gh-btn-primary" id="byo-process-file-btn" data-testid="process-uploaded-file-btn" ${this.busy ? 'disabled' : ''}>
              ${this.busy ? 'Processing…' : 'Process dataset'}
            </button>
            <button type="button" class="gh-btn" id="byo-browse-file-btn" data-testid="replace-uploaded-file-btn" ${this.busy ? 'disabled' : ''}>
              Replace file
            </button>
            <button type="button" class="gh-btn gh-btn-subtle" id="byo-clear-file-btn" data-testid="clear-uploaded-file-btn" ${this.busy ? 'disabled' : ''}>
              Remove
            </button>
          </div>
        </div>
      `
      : '';

    const errorHtml = this.errorMessage
      ? `<div class="gh-flash gh-flash-error" id="byo-file-error" data-testid="file-upload-error" role="alert">${escapeHtml(this.errorMessage)}</div>`
      : '';

    const dropzoneTitle = this.preparing
      ? 'Preparing file for processing…'
      : payload
        ? `${payload.summaries.length === 1 ? payload.primaryFileName : `${payload.summaries.length} files staged`} — drop another file to replace`
        : 'Drag CSV or Excel files here to upload';

    const dropzoneSub = payload
      ? `${formatFileSizeBytes(payload.totalBytes)} staged · click to choose a different .csv, .xlsx, or .xls file`
      : 'Or choose a file from your computer (.csv, .xlsx, .xls)';

    this.containerEl.innerHTML = `
      <div class="gh-upload-box" data-testid="file-upload-component">
        <div
          id="byo-file-dropzone"
          data-testid="byo-file-dropzone"
          class="gh-dropzone ${payload ? 'is-staged' : ''}"
          role="button"
          tabindex="0"
          aria-label="Upload a CSV or Excel file"
        >
          <svg class="gh-dropzone-icon" width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M4.75 17.25a.75.75 0 0 1 .75.75v2.25c0 .138.112.25.25.25h12.5a.25.25 0 0 0 .25-.25V18a.75.75 0 0 1 1.5 0v2.25A1.75 1.75 0 0 1 18.25 22H5.75A1.75 1.75 0 0 1 4 20.25V18a.75.75 0 0 1 .75-.75Zm7.78-14.53a.75.75 0 0 0-1.06 0l-5.25 5.25a.749.749 0 0 0 .326 1.275.749.749 0 0 0 .734-.215l3.97-3.97v11.19a.75.75 0 0 0 1.5 0V5.06l3.97 3.97a.749.749 0 0 0 1.275-.326.749.749 0 0 0-.215-.734l-5.25-5.25Z"/>
          </svg>
          <div class="gh-dropzone-title">${escapeHtml(dropzoneTitle)}</div>
          <div class="gh-dropzone-sub">${escapeHtml(dropzoneSub)}</div>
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
