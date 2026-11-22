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
      'position:fixed;inset:0;background:rgba(1,4,9,0.72);z-index:80;visibility:hidden;opacity:0;display:flex;justify-content:flex-end;';

    this.drawerEl = document.createElement('aside');
    this.drawerEl.id = 'receipts-drawer';
    this.drawerEl.dataset.testid = 'receipts-drawer';
    this.drawerEl.setAttribute('role', 'dialog');
    this.drawerEl.setAttribute('aria-label', 'Traceable Receipts');
    this.drawerEl.style.cssText =
      'width:min(540px, 100vw);height:100%;background:#0D1117;color:#E6EDF3;border-left:1px solid #30363D;display:flex;flex-direction:column;transform:translateX(100%);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Inter Tight",sans-serif;';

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
      <div style="padding:20px 24px 18px;border-bottom:1px solid #30363D;background:#161B22;color:#E6EDF3">
        <div style="display:flex;justify-content:space-between;align-items:center;font-family:'JetBrains Mono',monospace;font-size:11px;letter-spacing:0.06em;text-transform:uppercase;color:#8B949E">
          <span>Ledger entries · traceable records</span>
          <button type="button" data-action="close-receipts" data-testid="close-receipts-btn" style="font-family:inherit;font-size:12px;font-weight:500;padding:5px 11px;border-radius:6px;border:1px solid #30363D;background:#21262D;color:#E6EDF3;cursor:pointer;">Close [Esc]</button>
        </div>
        <h2 style="font-size:24px;font-weight:600;letter-spacing:-0.02em;line-height:1.25;margin-top:10px;color:#E6EDF3">${this.escapeHtml(this.currentTitle)}</h2>
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:12px;font-family:'JetBrains Mono',monospace;font-size:12.5px;color:#8B949E">
          <span><b style="color:#E6EDF3">${summary.count}</b> transaction${summary.count === 1 ? '' : 's'}</span>
          <span style="font-size:19px;font-weight:600;color:#3FB950">${this.escapeHtml(primaryTotalStr)}</span>
        </div>
      </div>
      <div style="padding:12px 24px;border-bottom:1px solid #30363D;display:flex;gap:8px;align-items:center;background:#0D1117">
        <input type="search" id="receipts-search" placeholder="Filter merchant, category, date, ID…" value="${this.escapeHtml(this.searchQuery)}" style="flex:1;padding:7px 12px;border-radius:6px;border:1px solid #30363D;background:#010409;font-family:'JetBrains Mono',monospace;font-size:12px;color:#E6EDF3;outline:none;" />
        <button type="button" data-sort="amount" style="font-family:inherit;font-size:12px;font-weight:500;padding:7px 11px;border-radius:6px;border:1px solid ${this.sortMode === 'amount' ? '#58A6FF' : '#30363D'};background:${this.sortMode === 'amount' ? '#1F6FEB' : '#21262D'};color:${this.sortMode === 'amount' ? '#FFFFFF' : '#E6EDF3'};cursor:pointer;">Amount ↓</button>
        <button type="button" data-sort="date" style="font-family:inherit;font-size:12px;font-weight:500;padding:7px 11px;border-radius:6px;border:1px solid ${this.sortMode === 'date' ? '#58A6FF' : '#30363D'};background:${this.sortMode === 'date' ? '#1F6FEB' : '#21262D'};color:${this.sortMode === 'date' ? '#FFFFFF' : '#E6EDF3'};cursor:pointer;">Date ↓</button>
      </div>
      <div id="receipts-list" data-testid="receipts-list" style="flex:1;overflow-y:auto;padding:8px 24px 24px"></div>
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
      listEl.innerHTML = `<div style="padding:32px 0;font-family:'JetBrains Mono',monospace;font-size:13px;opacity:0.65;text-align:center">No matching transactions.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((t) => {
        const swatch = CATEGORY_COLORS[t.category] ?? '#F4F03A';
        const amtFormatted = formatMoneyMinor(t.amount_minor, { showCents: true, prefix: '' });
        const prefix = t.direction === 'in' ? '+' : '';
        const catDisplay = t.category_label ?? t.category;
        return `
          <div class="receipt-item" data-txn-id="${this.escapeHtml(t.id)}" style="display:flex;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #21262D;font-family:'JetBrains Mono',monospace;font-size:13px;">
            <span style="width:10px;height:10px;border-radius:50%;background:${swatch};flex:none"></span>
            <div style="flex:1;min-width:0">
              <div style="display:flex;gap:8px;align-items:baseline">
                <strong style="font-weight:600;color:#E6EDF3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${this.escapeHtml(t.merchant)}</strong>
                <span style="font-size:11px;color:#8B949E">${this.escapeHtml(catDisplay)}</span>
                ${t.is_refund ? '<span style="font-size:10.5px;color:#FF9BCE;font-weight:600">REFUND</span>' : ''}
              </div>
              <div style="font-size:11px;color:#8B949E;margin-top:3px;display:flex;gap:12px">
                <span>${this.escapeHtml(t.date)}</span>
                <span>·</span>
                <span>${this.escapeHtml(t.id)}</span>
              </div>
            </div>
            <div style="font-weight:600;font-size:13.5px;white-space:nowrap;color:${t.direction === 'in' ? '#3FB950' : '#E6EDF3'}">${prefix}${this.escapeHtml(this.currencySymbol)}${amtFormatted}</div>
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
