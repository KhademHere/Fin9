import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../contracts/data.js';
import { ingestFilesDeterministically } from '../pipeline/ingest-business.js';
import {
  MonthlyRevenueChart,
  computeMonthlyRevenueTrends,
} from '../src/components/MonthlyRevenueChart';

function makeTxn(
  id: string,
  date: string,
  amountMinor: number,
  direction: 'in' | 'out',
  merchant: string,
  opts: { isTransfer?: boolean; isRefund?: boolean } = {}
): Transaction {
  return {
    id,
    date,
    amount_minor: amountMinor,
    currency: 'USD',
    direction,
    merchant,
    merchant_confidence: 1,
    raw_description: merchant.toUpperCase(),
    category: direction === 'in' ? 'income' : 'subscriptions',
    category_confidence: 1,
    is_transfer: Boolean(opts.isTransfer),
    is_refund: Boolean(opts.isRefund),
    is_recurring: false,
    source_row: {
      id,
      date,
      posted_date: date,
      account: 'Operating',
      tran_type: direction === 'in' ? 'CREDIT' : 'DEBIT',
      description: merchant.toUpperCase(),
      amount: (direction === 'out' ? -amountMinor / 100 : amountMinor / 100).toFixed(2),
      currency: 'USD',
    },
  };
}

describe('MonthlyRevenueChart & monthly revenue aggregation', () => {
  it('aggregates monthly revenue chronologically, fills zero-revenue gap months, and excludes outflows/transfers/refunds', () => {
    const txns: Transaction[] = [
      makeTxn('t1', '2025-01-15', 1000000, 'in', 'Acme ARR'),
      makeTxn('t2', '2025-01-22', 500000, 'in', 'Stripe Payout'),
      makeTxn('t3', '2025-01-25', 250000, 'in', 'Internal Sweep', { isTransfer: true }),
      makeTxn('t4', '2025-02-10', 80000, 'out', 'AWS Cloud'),
      makeTxn('t5', '2025-02-14', 15000, 'in', 'Vendor Refund', { isRefund: true }),
      makeTxn('t6', '2025-03-05', 2250000, 'in', 'Enterprise Renewal'),
    ];

    const summary = computeMonthlyRevenueTrends(txns);

    expect(summary.points).toHaveLength(3);
    expect(summary.points.map((p) => p.monthKey)).toEqual(['2025-01', '2025-02', '2025-03']);
    expect(summary.points[0]?.revenue).toBe(15000);
    expect(summary.points[0]?.transactionCount).toBe(2);
    expect(summary.points[1]?.revenue).toBe(0);
    expect(summary.points[1]?.momDeltaPct).toBe(-100);
    expect(summary.points[2]?.revenue).toBe(22500);
    expect(summary.points[2]?.isPeak).toBe(true);
    expect(summary.totalRevenueMinor).toBe(3750000);
    expect(summary.averageMonthlyMinor).toBe(1250000);
    expect(summary.peakMonth?.label).toBe('Mar');
    expect(summary.peakMonth?.annotation?.kind).toBe('peak');
    expect(summary.points[1]?.isAnomaly).toBe(true);
    expect(summary.points[1]?.annotation?.kind).toBe('drop');
    expect(summary.points[1]?.annotation?.headline).toContain('Zero-revenue anomaly');
    expect(summary.anomalies.map((a) => a.monthKey)).toContain('2025-02');
    expect(summary.totalInflowCount).toBe(3);
  });

  it('automatically derives monthly revenue trends from raw CSV ledger data via ingestFilesDeterministically', () => {
    const csv = [
      'date,description,amount',
      '2025-10-03,Stripe Customer Settlement,18400.00',
      '2025-10-12,AWS Cloud,-1420.50',
      '2025-11-04,Stripe Customer Settlement,24600.00',
      '2025-12-02,Enterprise Annual Contract,41200.00',
    ].join('\n');

    const bundle = ingestFilesDeterministically([
      {
        name: 'q4_revenue.csv',
        mimeType: 'text/csv',
        content: csv,
        encoding: 'utf8',
      },
    ]);

    const summary = computeMonthlyRevenueTrends(bundle.transactions);
    expect(summary.points.map((p) => p.monthKey)).toEqual(['2025-10', '2025-11', '2025-12']);
    expect(summary.points.map((p) => p.revenue)).toEqual([18400, 24600, 41200]);
    expect(summary.peakMonth?.monthKey).toBe('2025-12');
    expect(summary.totalRevenueMinor).toBe(8420000);
  });

  it('renders populated MonthlyRevenueChart markup with summary stats, annotation triggers, and Recharts container', () => {
    const txns = [
      makeTxn('t1', '2025-10-10', 1800000, 'in', 'Client A'),
      makeTxn('t2', '2025-11-10', 2500000, 'in', 'Client B'),
      makeTxn('t3', '2025-12-10', 3100000, 'in', 'Client C'),
    ];

    const html = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: txns,
        datasetName: 'q4_revenue.csv',
      })
    );

    expect(html).toContain('data-testid="monthly-revenue-chart"');
    expect(html).toContain('Monthly revenue trends');
    expect(html).toContain('from q4_revenue.csv');
    expect(html).toContain('data-testid="monthly-revenue-total"');
    expect(html).toContain('$74,000');
    expect(html).toContain('Dec ($31,000)');
    expect(html).toContain('data-testid="monthly-revenue-annotation"');
    expect(html).toContain('data-testid="monthly-revenue-trigger-2025-12"');
    expect(html).toContain('recharts-responsive-container');
  });

  it('highlights peak revenue and anomaly annotations when hovering a flagged data point', () => {
    const txns = [
      makeTxn('t1', '2025-01-10', 2000000, 'in', 'Client A'),
      makeTxn('t2', '2025-02-10', 50000, 'out', 'Hosting'),
      makeTxn('t3', '2025-03-10', 4800000, 'in', 'Enterprise Deal'),
      makeTxn('t4', '2025-04-10', 2100000, 'in', 'Client B'),
    ];

    const peakHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: txns,
        initialHoveredMonthKey: '2025-03',
      })
    );
    expect(peakHtml).toContain('class="fs-chart-annotation is-peak"');
    expect(peakHtml).toContain('Peak revenue month — March 2025');
    expect(peakHtml).toContain('$48,000');

    const anomalyHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: txns,
        initialHoveredMonthKey: '2025-02',
      })
    );
    expect(anomalyHtml).toContain('class="fs-chart-annotation is-anomaly"');
    expect(anomalyHtml).toContain('Zero-revenue anomaly — February 2025');
    expect(anomalyHtml).toContain('data-testid="monthly-revenue-trigger-2025-02"');
  });

  it('renders clear empty state when no ledger transactions are uploaded', () => {
    const html = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, { transactions: [] })
    );

    expect(html).toContain('data-testid="monthly-revenue-empty"');
    expect(html).toContain('Upload a CSV or Excel (.xlsx) ledger');
  });
});
