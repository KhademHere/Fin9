import { describe, expect, it, vi } from 'vitest';
import {
  FileUploadInput,
  formatFileSizeBytes,
  getFileExtension,
  isSupportedUploadFile,
  type PreparedUploadPayload,
} from '../src/ingest/file-upload-input.js';

class MockUploadElement {
  public tagName: string;
  public id = '';
  public dataset: Record<string, string> = {};
  public disabled = false;
  public files: File[] | null = null;
  public parentElement: MockUploadElement | null = null;
  public children: MockUploadElement[] = [];
  private _className = '';
  private _rawHtml = '';
  private _text = '';
  private attributes = new Map<string, string>();
  private listeners = new Map<string, Array<(e: unknown) => void>>();

  public classList = {
    add: (...tokens: string[]) => {
      const set = new Set(this._className.split(/\s+/).filter(Boolean));
      tokens.forEach((t) => set.add(t));
      this._className = Array.from(set).join(' ');
    },
    remove: (...tokens: string[]) => {
      const set = new Set(this._className.split(/\s+/).filter(Boolean));
      tokens.forEach((t) => set.delete(t));
      this._className = Array.from(set).join(' ');
    },
    contains: (token: string) => this._className.split(/\s+/).filter(Boolean).includes(token),
  };

  constructor(tagName = 'div') {
    this.tagName = tagName.toUpperCase();
  }

  public setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === 'id') this.id = value;
    else if (name === 'class') this._className = value;
    else if (name.startsWith('data-')) {
      const camel = name.slice(5).replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
      this.dataset[camel] = value;
    }
  }

  public getAttribute(name: string): string | null {
    if (name === 'id' && this.id) return this.id;
    if (name === 'class' && this._className) return this._className;
    return this.attributes.get(name) ?? null;
  }

  public get innerHTML(): string {
    return this._rawHtml;
  }

  public set innerHTML(html: string) {
    this._rawHtml = html;
    this._text = html.replace(/<[^>]+>/g, '');
    this.children = [];
    parseHtml(this, html);
  }

  public get textContent(): string {
    return this._text
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }

  public set textContent(val: string) {
    this._text = val;
    this._rawHtml = val;
    this.children = [];
  }

  public addEventListener(type: string, fn: (e: unknown) => void): void {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }

  public click(): void {
    const ev = { stopPropagation: () => {}, preventDefault: () => {}, target: this };
    (this.listeners.get('click') ?? []).forEach((fn) => fn(ev));
  }

  public querySelector<T = MockUploadElement>(selector: string): T | null {
    return (this.querySelectorAll<T>(selector)[0] ?? null) as T | null;
  }

  public querySelectorAll<T = MockUploadElement>(selector: string): T[] {
    const out: MockUploadElement[] = [];
    const visit = (node: MockUploadElement) => {
      for (const child of node.children) {
        if (matches(child, selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out as unknown as T[];
  }
}

const VOID_TAGS = new Set(['input', 'path', 'br', 'hr', 'img']);

function parseHtml(root: MockUploadElement, html: string): void {
  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>/g;
  const stack: MockUploadElement[] = [root];
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html)) !== null) {
    const full = m[0];
    const isClosing = full.startsWith('</');
    const tag = m[1]!;
    const attrStr = m[2] ?? '';
    const selfClosing =
      m[3] === '/' || VOID_TAGS.has(tag.toLowerCase()) || attrStr.trim().endsWith('/');
    const parent = stack[stack.length - 1] ?? root;
    if (!isClosing) {
      const el = new MockUploadElement(tag);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      let am: RegExpExecArray | null;
      while ((am = attrRe.exec(attrStr)) !== null) {
        el.setAttribute(am[1]!, am[2] ?? am[3] ?? am[4] ?? '');
      }
      el.parentElement = parent;
      parent.children.push(el);
      if (!selfClosing) {
        (el as unknown as { _start?: number })._start = tagRe.lastIndex;
        stack.push(el);
      }
    } else if (stack.length > 1) {
      const closed = stack.pop()!;
      const start = (closed as unknown as { _start?: number })._start;
      if (start !== undefined) {
        const slice = html.slice(start, m.index);
        (closed as unknown as { _rawHtml: string })._rawHtml = slice;
        (closed as unknown as { _text: string })._text = slice.replace(/<[^>]+>/g, '');
      }
    }
  }
}

function matches(el: MockUploadElement, selector: string): boolean {
  if (selector.startsWith('#')) return el.id === selector.slice(1);
  if (selector.startsWith('.')) return el.classList.contains(selector.slice(1));
  const attrMatch = /^\[([a-zA-Z0-9_-]+)=["']?([^"'\]]+)["']?\]$/.exec(selector);
  if (attrMatch) return el.getAttribute(attrMatch[1]!) === attrMatch[2]!;
  return el.tagName.toLowerCase() === selector.toLowerCase();
}

function createMockFile(name: string, content: string, type = 'text/csv'): File {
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

describe('FileUploadInput component', () => {
  it('validates supported CSV and Excel extensions and formats file sizes', () => {
    expect(getFileExtension('Q4_Ledger.CSV')).toBe('.csv');
    expect(getFileExtension('FY2025_Workbook.xlsx')).toBe('.xlsx');
    expect(isSupportedUploadFile('ledger.csv')).toBe(true);
    expect(isSupportedUploadFile('workbook.xlsx')).toBe(true);
    expect(isSupportedUploadFile('legacy.xls')).toBe(true);
    expect(isSupportedUploadFile('photo.png')).toBe(false);
    expect(formatFileSizeBytes(512)).toBe('512 B');
    expect(formatFileSizeBytes(2048)).toBe('2.0 KB');
    expect(formatFileSizeBytes(2 * 1024 * 1024)).toBe('2.00 MB');
  });

  it('uploads a CSV file, displays its file name, prepares RawIngestFile payload, and triggers processing on click', async () => {
    const host = new MockUploadElement('div');
    let prepared: PreparedUploadPayload | null = null;
    const onProcessRequested = vi.fn();

    const upload = new FileUploadInput(host as unknown as HTMLElement, {
      onFilesPrepared: (p) => {
        prepared = p;
      },
      onProcessRequested,
    });

    const fileInput = host.querySelector('#byo-file-input');
    expect(fileInput).not.toBeNull();
    expect(fileInput?.getAttribute('accept')).toContain('.csv');
    expect(fileInput?.getAttribute('accept')).toContain('.xlsx');
    expect(host.querySelector('[data-testid="dropzone-upload-icon"]')).not.toBeNull();
    expect(host.querySelector('[data-testid="dropzone-success-icon"]')).toBeNull();

    const csvFile = createMockFile(
      'acme_q4_ledger.csv',
      [
        'date,merchant,amount',
        '2025-01-05,AWS Cloud,-420.50',
        '2025-01-10,Stripe Payout,9500.00',
        '2025-01-14,Figma,-45.00',
        '2025-01-20,Delta Air,-610.00',
      ].join('\n')
    );

    const result = await upload.handleSelectedFiles([csvFile]);
    expect(result).not.toBeNull();
    expect(prepared).not.toBeNull();
    expect(upload.hasPreparedFiles()).toBe(true);
    expect(upload.getSelectedFileNames()).toEqual(['acme_q4_ledger.csv']);
    expect(upload.getPreparedFiles().length).toBe(1);
    expect(upload.getPreparedFiles()[0]?.name).toBe('acme_q4_ledger.csv');

    const successIcon = host.querySelector('[data-testid="dropzone-success-icon"]');
    expect(successIcon).not.toBeNull();
    expect(successIcon?.classList.contains('is-success')).toBe(true);
    expect(host.querySelector('[data-testid="dropzone-upload-icon"]')).toBeNull();

    const previewTable = host.querySelector('[data-testid="file-preview-table"]');
    expect(previewTable).not.toBeNull();
    expect(host.querySelector('[data-testid="file-preview-row-0"]')?.textContent).toContain(
      'AWS Cloud'
    );
    expect(host.querySelector('[data-testid="file-preview-row-2"]')?.textContent).toContain(
      'Figma'
    );
    expect(host.querySelector('[data-testid="file-preview-row-3"]')).toBeNull();

    const fileNameEl = host.querySelector('#byo-selected-filename');
    expect(fileNameEl?.textContent?.trim()).toBe('acme_q4_ledger.csv');

    const statusEl = host.querySelector('[data-testid="file-ready-status"]');
    expect(statusEl?.textContent?.trim()).toBe('Ready for processing');

    const processBtn = host.querySelector('#byo-process-file-btn');
    expect(processBtn).not.toBeNull();
    processBtn?.click();
    expect(onProcessRequested).toHaveBeenCalledTimes(1);
    expect(onProcessRequested.mock.calls[0]?.[0]?.primaryFileName).toBe('acme_q4_ledger.csv');
  });

  it('rejects unsupported file types with an accessible error message and clears cleanly', async () => {
    const host = new MockUploadElement('div');
    const onError = vi.fn();
    const onCleared = vi.fn();

    const upload = new FileUploadInput(host as unknown as HTMLElement, {
      onError,
      onCleared,
    });

    const badFile = createMockFile('screenshot.png', 'binary', 'image/png');
    const res = await upload.handleSelectedFiles([badFile]);

    expect(res).toBeNull();
    expect(upload.hasPreparedFiles()).toBe(false);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(host.querySelector('#byo-file-error')?.textContent).toContain('Unsupported file type');
    expect(host.querySelector('[data-testid="dropzone-success-icon"]')).toBeNull();

    upload.clear();
    expect(onCleared).toHaveBeenCalledTimes(1);
    expect(host.querySelector('#byo-file-error')).toBeNull();
    expect(host.querySelector('[data-testid="dropzone-upload-icon"]')).not.toBeNull();
  });
});
