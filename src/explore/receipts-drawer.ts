import gsap from 'gsap';
import type { Transaction } from '../../contracts/index.js';
import { formatMoneyMinor } from '../../contracts/index.js';
import { CATEGORY_COLORS } from '../grid/interactive-grid.js';

export interface ReceiptsSummary {
  transactions: Transaction[];
  count: number;
  totalOutMinor: number;
  totalInMinor: number;
  formattedTotalOut: string;
  formattedTotalIn: string;
}

/**
 * Pure deterministic filter returning transactions matching `txnIds` in deterministic order.
 */
export function filterTransactionsByIds(
  allTransactions: readonly Transaction[],
  txnIds: readonly string[]
): Transaction[] {
  if (txnIds.length === 0) return [];
  const byId = new Map<string, Transaction>();
  for (const t of allTransactions) {
    byId.set(t.id, t);
  }
  const seen = new Set<string>();
  const matched: Transaction[] = [];
  for (const id of txnIds) {
    if (seen.has(id)) continue;
    const t = byId.get(id);
    if (t) {
      seen.add(id);
      matched.push(t);
    }
  }
  return matched;
}

/**
 * Pure deterministic summary of a receipt transaction list.
 */
export function summarizeReceipts(transactions: readonly Transaction[]): ReceiptsSummary {
  let totalOutMinor = 0;
  let totalInMinor = 0;
  for (const t of transactions) {
    if (t.direction === 'out') {
      totalOutMinor += t.amount_minor;
    } else {
      totalInMinor += t.amount_minor;
    }
  }
  return {
    transactions: [...transactions],
    count: transactions.length,
    totalOutMinor,
    totalInMinor,
    formattedTotalOut: formatMoneyMinor(totalOutMinor, { showCents: true }),
    formattedTotalIn: formatMoneyMinor(totalInMinor, { showCents: true }),
  };
}

export class ReceiptsDrawer {
  public readonly backdropEl: HTMLElement;
  public readonly drawerEl: HTMLElement;
  private allTransactions: readonly Transaction[];
  public currencySymbol = 'US$';
  private currentTitle = '';
  private currentTxns: Transaction[] = [];
  private sortMode: 'date' | 'amount' = 'amount';
  private searchQuery = '';
  private openState = false;
  public reducedMotion = false;
  private readonly onLogEvent?: (
    type: string,
    value?: Record<string, unknown> | string | number
  ) => void;

  constructor(
    parentContainer: HTMLElement,
    allTransactions: readonly Transaction[],
    onLogEvent?: (type: string, value?: Record<string, unknown> | string | number) => void
  ) {
    this.allTransactions = allTransactions;
    this.onLogEvent = onLogEvent;

    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'receipts-backdrop';
    this.backdropEl.dataset.testid = 'receipts-backdrop';
    this.backdropEl.style.cssText =
      'position:fixed;inset:0;background:rgba(15,23,42,0.48);z-index:80;visibility:hidden;opacity:0;display:flex;justify-content:flex-end;';

    this.drawerEl = document.createElement('aside');
    this.drawerEl.id = 'receipts-drawer';
    this.drawerEl.dataset.testid = 'receipts-drawer';
    this.drawerEl.setAttribute('role', 'dialog');
    this.drawerEl.setAttribute('aria-modal', 'true');
    this.drawerEl.setAttribute('aria-label', 'Traceable Receipts');
    this.drawerEl.style.cssText =
      'width:min(540px, 100vw);height:100%;background:var(--bg-surface, #FFFFFF);color:var(--text-primary, #0F172A);border-left:1px solid var(--border-subtle, #E2E8F0);display:flex;flex-direction:column;transform:translateX(100%);font-family:var(--font-display, "Plus Jakarta Sans", system-ui, sans-serif);box-shadow:var(--shadow-drawer, -12px 0 32px rgba(15,23,42,0.16));';

    this.backdropEl.appendChild(this.drawerEl);
    parentContainer.appendChild(this.backdropEl);

    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) {
        this.close();
      }
    });
  }

  public setTransactions(transactions: readonly Transaction[], currencySymbol?: string): void {
    this.allTransactions = transactions;
    this.currencySymbol = currencySymbol ?? 'US$';
    if (this.openState) {
      this.currentTxns = filterTransactionsByIds(
        this.allTransactions,
        this.currentTxns.map((t) => t.id)
      );
      this.render();
    }
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public open(title: string, txnIds: readonly string[]): void {
    this.currentTitle = title;
    this.currentTxns = filterTransactionsByIds(this.allTransactions, txnIds);
    this.searchQuery = '';
    this.openState = true;
    this.render();

    gsap.killTweensOf([this.backdropEl, this.drawerEl]);
    if (this.reducedMotion) {
      gsap.set(this.backdropEl, { autoAlpha: 1 });
      gsap.set(this.drawerEl, { xPercent: 0, x: 0 });
    } else {
      gsap.to(this.backdropEl, { autoAlpha: 1, duration: 0.2, ease: 'power2.out' });
      gsap.fromTo(this.drawerEl, { x: '100%' }, { x: '0%', duration: 0.36, ease: 'power3.out' });
    }

    this.onLogEvent?.('receipts.open', {
      title,
      count: this.currentTxns.length,
    });
  }

  public close(): void {
    if (!this.openState) return;
    this.openState = false;
    gsap.killTweensOf([this.backdropEl, this.drawerEl]);
    if (this.reducedMotion) {
      gsap.set(this.backdropEl, { autoAlpha: 0 });
    } else {
      gsap.to(this.drawerEl, { x: '100%', duration: 0.26, ease: 'power3.in' });
      gsap.to(this.backdropEl, { autoAlpha: 0, duration: 0.26, ease: 'power2.in' });
    }
    this.onLogEvent?.('receipts.close', this.currentTitle);
  }

  private render(): void {
    const summary = summarizeReceipts(this.currentTxns);
    const outAmount = summary.formattedTotalOut.replace(/^\$/, '');
    const inAmount = summary.formattedTotalIn.replace(/^\$/, '');
    const primaryTotalStr =
      summary.totalOutMinor > 0 || summary.totalInMinor === 0
        ? `${this.currencySymbol}${outAmount}`
        : `+${this.currencySymbol}${inAmount}`;

    this.drawerEl.innerHTML = `
      <div style="padding:20px 24px 18px;border-bottom:1px solid var(--border-subtle, #E2E8F0);background:var(--bg-surface, #FFFFFF);color:var(--text-primary, #0F172A)">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;color:var(--text-secondary, #475569);font-weight:500">
          <span>Ledger entries</span>
          <button type="button" data-action="close-receipts" data-testid="close-receipts-btn" class="fs-btn fs-btn-secondary" style="font-size:13px;min-height:36px;padding:6px 12px;">Close</button>
        </div>
        <h2 style="font-size:22px;font-weight:700;letter-spacing:-0.02em;line-height:1.25;margin-top:8px;color:var(--text-primary, #0F172A)">${this.escapeHtml(this.currentTitle)}</h2>
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:12px;font-family:var(--font-mono, 'JetBrains Mono', monospace);font-size:13px;color:var(--text-secondary, #475569)">
          <span><b style="color:var(--text-primary, #0F172A)">${summary.count}</b> transaction${summary.count === 1 ? '' : 's'}</span>
          <span style="font-size:20px;font-weight:700;color:var(--text-primary, #0F172A);font-variant-numeric:tabular-nums">${this.escapeHtml(primaryTotalStr)}</span>
        </div>
      </div>
      <div style="padding:14px 24px;border-bottom:1px solid var(--border-subtle, #E2E8F0);display:flex;flex-direction:column;gap:8px;background:var(--bg-surface-subtle, #F1F5F9)">
        <label for="receipts-search" style="font-size:13px;font-weight:600;color:var(--text-primary, #0F172A)">Filter and sort transactions</label>
        <div style="display:flex;gap:8px;align-items:center">
          <input type="search" id="receipts-search" class="fs-input" placeholder="Search merchant, category, date, or ID" value="${this.escapeHtml(this.searchQuery)}" style="flex:1;min-height:38px;padding:8px 12px;font-size:13.5px;" />
          <button type="button" data-sort="amount" aria-pressed="${this.sortMode === 'amount' ? 'true' : 'false'}" class="fs-btn ${this.sortMode === 'amount' ? 'fs-btn-primary' : 'fs-btn-secondary'}" style="font-size:13px;min-height:38px;padding:6px 12px;">Amount ↓</button>
          <button type="button" data-sort="date" aria-pressed="${this.sortMode === 'date' ? 'true' : 'false'}" class="fs-btn ${this.sortMode === 'date' ? 'fs-btn-primary' : 'fs-btn-secondary'}" style="font-size:13px;min-height:38px;padding:6px 12px;">Date ↓</button>
        </div>
      </div>
      <div id="receipts-list" data-testid="receipts-list" style="flex:1;overflow-y:auto;padding:8px 16px 24px;background:var(--bg-surface, #FFFFFF)"></div>
    `;

    const closeBtn = this.drawerEl.querySelector('[data-action="close-receipts"]');
    closeBtn?.addEventListener('click', () => this.close());

    const searchInput = this.drawerEl.querySelector<HTMLInputElement>('#receipts-search');
    searchInput?.addEventListener('input', () => {
      this.searchQuery = searchInput.value;
      this.renderListOnly();
    });

    const sortBtns = this.drawerEl.querySelectorAll<HTMLButtonElement>('[data-sort]');
    sortBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sortMode = (btn.dataset.sort as 'date' | 'amount') || 'amount';
        this.render();
      });
    });

    this.renderListOnly();
  }

  private renderListOnly(): void {
    const listEl = this.drawerEl.querySelector<HTMLElement>('#receipts-list');
    if (!listEl) return;

    const q = this.searchQuery.trim().toLowerCase();
    const filtered = this.currentTxns.filter((t) => {
      if (!q) return true;
      return (
        t.merchant.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.category_label?.toLowerCase().includes(q) ?? false) ||
        t.date.includes(q) ||
        t.id.toLowerCase().includes(q)
      );
    });

    filtered.sort((a, b) => {
      if (this.sortMode === 'amount') {
        return b.amount_minor - a.amount_minor || a.date.localeCompare(b.date);
      }
      return b.date.localeCompare(a.date) || b.amount_minor - a.amount_minor;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `<div style="padding:36px 12px;font-size:14px;color:var(--text-secondary, #475569);font-weight:500;text-align:center">No matching transactions found. Try a different search term.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((t) => {
        const swatch = CATEGORY_COLORS[t.category] ?? '#69306D';
        const amtFormatted = formatMoneyMinor(t.amount_minor, { showCents: true, prefix: '' });
        const prefix = t.direction === 'in' ? '+' : '';
        const catDisplay = t.category_label ?? t.category;
        return `
          <div class="receipt-item fs-receipt-row" data-txn-id="${this.escapeHtml(t.id)}" style="display:flex;align-items:center;gap:12px;padding:12px 8px;border-bottom:1px solid var(--border-table-row, #EEF2F6);font-family:var(--font-mono, 'JetBrains Mono', monospace);font-size:13px;border-radius:6px;">
            <span style="width:10px;height:10px;border-radius:3px;background:${swatch};flex:none"></span>
            <div style="flex:1;min-width:0">
              <div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap">
                <strong style="font-family:var(--font-display, 'Plus Jakarta Sans', sans-serif);font-weight:600;font-size:14px;color:var(--text-primary, #0F172A);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.escapeHtml(t.merchant)}</strong>
                <span style="font-size:12px;color:var(--text-secondary, #475569);font-weight:500">${this.escapeHtml(catDisplay)}</span>
                ${t.is_refund ? '<span style="font-size:11.5px;color:var(--status-info-fg, #1D4ED8);font-weight:600">· Refund</span>' : ''}
                ${t.direction === 'in' ? '<span style="font-size:11.5px;color:var(--status-success-fg, #15803D);font-weight:600">· Inflow</span>' : ''}
              </div>
              <div style="font-size:11.5px;color:var(--text-secondary, #475569);margin-top:3px;display:flex;gap:8px">
                <span>${this.escapeHtml(t.date)}</span>
                <span aria-hidden="true">·</span>
                <span>${this.escapeHtml(t.id)}</span>
              </div>
            </div>
            <div style="font-weight:600;font-size:14px;white-space:nowrap;font-variant-numeric:tabular-nums;color:${t.direction === 'in' ? 'var(--status-success-fg, #15803D)' : 'var(--text-primary, #0F172A)'}">${prefix}${this.escapeHtml(this.currencySymbol)}${amtFormatted}</div>
          </div>
        `;
      })
      .join('');
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
