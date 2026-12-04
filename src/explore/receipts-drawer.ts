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
      'position:fixed;inset:0;background:rgba(14,16,61,0.58);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);z-index:80;visibility:hidden;opacity:0;display:flex;justify-content:flex-end;';

    this.drawerEl = document.createElement('aside');
    this.drawerEl.id = 'receipts-drawer';
    this.drawerEl.dataset.testid = 'receipts-drawer';
    this.drawerEl.setAttribute('role', 'dialog');
    this.drawerEl.setAttribute('aria-label', 'Traceable Receipts');
    this.drawerEl.style.cssText =
      'width:min(540px, 100vw);height:100%;background:var(--bg-surface, #FFFFFF);color:var(--text-primary, #0E103D);border-left:1px solid var(--border-subtle, #D3BCC0);display:flex;flex-direction:column;transform:translateX(100%);font-family:var(--font-display, "Plus Jakarta Sans", system-ui, sans-serif);box-shadow:var(--shadow-drawer, -16px 0 40px rgba(14,16,61,0.28));';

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
      <div style="padding:24px 24px 20px;border-bottom:1px solid var(--border-subtle, #D3BCC0);background:var(--bg-surface, #FFFFFF);color:var(--text-primary, #0E103D)">
        <div style="display:flex;justify-content:space-between;align-items:center;font-family:var(--font-mono, 'JetBrains Mono', monospace);font-size:11.5px;letter-spacing:0.06em;text-transform:uppercase;color:var(--text-secondary, #433E5E);font-weight:600">
          <span>Ledger entries · traceable records</span>
          <button type="button" data-action="close-receipts" data-testid="close-receipts-btn" class="fs-btn fs-btn-secondary" style="font-size:13px;min-height:40px;padding:8px 14px;">Close</button>
        </div>
        <h2 style="font-size:24px;font-weight:700;letter-spacing:-0.02em;line-height:1.25;margin-top:12px;color:var(--text-primary, #0E103D)">${this.escapeHtml(this.currentTitle)}</h2>
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:14px;font-family:var(--font-mono, 'JetBrains Mono', monospace);font-size:13px;color:var(--text-secondary, #433E5E)">
          <span><b style="color:var(--text-primary, #0E103D)">${summary.count}</b> transaction${summary.count === 1 ? '' : 's'}</span>
          <span style="font-size:22px;font-weight:700;color:var(--text-accent, #69306D);font-variant-numeric:tabular-nums">${this.escapeHtml(primaryTotalStr)}</span>
        </div>
      </div>
      <div style="padding:16px 24px;border-bottom:1px solid var(--border-subtle, #D3BCC0);display:flex;flex-direction:column;gap:8px;background:var(--bg-surface-subtle, #F5EEF5)">
        <label for="receipts-search" style="font-size:12.5px;font-weight:700;color:var(--text-primary, #0E103D)">Filter and sort receipts</label>
        <div style="display:flex;gap:10px;align-items:center">
          <input type="search" id="receipts-search" class="fs-input" placeholder="Search merchant, category, date, ID…" value="${this.escapeHtml(this.searchQuery)}" style="flex:1;min-height:42px;padding:8px 14px;font-family:var(--font-mono, 'JetBrains Mono', monospace);font-size:12.5px;" />
          <button type="button" data-sort="amount" aria-pressed="${this.sortMode === 'amount' ? 'true' : 'false'}" class="fs-btn ${this.sortMode === 'amount' ? 'fs-btn-primary' : 'fs-btn-secondary'}" style="font-size:13px;min-height:42px;padding:8px 14px;">Amount ↓</button>
          <button type="button" data-sort="date" aria-pressed="${this.sortMode === 'date' ? 'true' : 'false'}" class="fs-btn ${this.sortMode === 'date' ? 'fs-btn-primary' : 'fs-btn-secondary'}" style="font-size:13px;min-height:42px;padding:8px 14px;">Date ↓</button>
        </div>
      </div>
      <div id="receipts-list" data-testid="receipts-list" style="flex:1;overflow-y:auto;padding:8px 24px 28px;background:var(--bg-surface, #FFFFFF)"></div>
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
      listEl.innerHTML = `<div style="padding:36px 0;font-size:14px;color:var(--text-secondary, #433E5E);font-weight:500;text-align:center">No matching transactions found.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((t) => {
        const swatch = CATEGORY_COLORS[t.category] ?? '#A5668B';
        const amtFormatted = formatMoneyMinor(t.amount_minor, { showCents: true, prefix: '' });
        const prefix = t.direction === 'in' ? '+' : '';
        const catDisplay = t.category_label ?? t.category;
        return `
          <div class="receipt-item" data-txn-id="${this.escapeHtml(t.id)}" style="display:flex;align-items:center;gap:12px;padding:14px 0;border-bottom:1px solid var(--border-subtle, #D3BCC0);font-family:var(--font-mono, 'JetBrains Mono', monospace);font-size:13px;">
            <span style="width:11px;height:11px;border-radius:3px;border:1px solid var(--border-strong, #A5668B);background:${swatch};flex:none"></span>
            <div style="flex:1;min-width:0">
              <div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap">
                <strong style="font-family:var(--font-display, 'Plus Jakarta Sans', sans-serif);font-weight:700;font-size:14px;color:var(--text-primary, #0E103D);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.escapeHtml(t.merchant)}</strong>
                <span style="font-size:11.5px;color:var(--text-secondary, #433E5E);font-weight:600">${this.escapeHtml(catDisplay)}</span>
                ${t.is_refund ? '<span style="font-size:10.5px;color:var(--text-accent, #69306D);font-weight:700">· REFUND</span>' : ''}
                ${t.direction === 'in' ? '<span style="font-size:10.5px;color:var(--text-accent, #69306D);font-weight:700">· INFLOW</span>' : ''}
              </div>
              <div style="font-size:11.5px;color:var(--text-secondary, #433E5E);margin-top:4px;display:flex;gap:10px">
                <span>${this.escapeHtml(t.date)}</span>
                <span>·</span>
                <span>${this.escapeHtml(t.id)}</span>
              </div>
            </div>
            <div style="font-weight:700;font-size:14px;white-space:nowrap;font-variant-numeric:tabular-nums;color:${t.direction === 'in' ? 'var(--text-accent, #69306D)' : 'var(--text-primary, #0E103D)'}">${prefix}${this.escapeHtml(this.currencySymbol)}${amtFormatted}</div>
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
