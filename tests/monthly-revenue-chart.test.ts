import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../contracts/data.js';
import { ingestFilesDeterministically } from '../pipeline/ingest-business.js';
import {
  CHART_METRIC_OPTIONS,
  CHART_VIEW_OPTIONS,
  MonthlyRevenueChart,
  buildRevenueChartCsv,
  computeCategoryRevenueBreakdown,
  computeCategoryYoYOverlay,
  computeHighestGrowthMonthInsight,
  computeMonthlyRevenueTrends,
  computeQuarterlyGrowthTrends,
  computeQuarterlyYoYOverlay,
  computeYearOverYearComparison,
} from '../src/components/MonthlyRevenueChart';

function makeTxn(
  id: string,
  date: string,
  amountMinor: number,
  direction: 'in' | 'out',
  merchant: string,
  opts: { isTransfer?: boolean; isRefund?: boolean; categoryLabel?: string } = {}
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
    category_label: opts.categoryLabel,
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

  it('renders populated MonthlyRevenueChart markup with summary stats, view toggles, annotation triggers, and Recharts container', () => {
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
    expect(html).toContain('data-testid="chart-view-toolbar"');
    expect(html).toContain('Year-over-Year');
    expect(html).toContain('Quarterly Growth');
    expect(html).toContain('Category Breakdown');
    expect(html).toContain('Monthly revenue trends');
    expect(html).toContain('from q4_revenue.csv');
    expect(html).toContain('data-testid="monthly-revenue-total"');
    expect(html).toContain('$74,000');
    expect(html).toContain('Dec ($31,000)');
    expect(html).toContain('data-testid="monthly-revenue-annotation"');
    expect(html).toContain('data-testid="monthly-revenue-trigger-2025-12"');
    expect(html).toContain('recharts-responsive-container');
    expect(CHART_VIEW_OPTIONS.map((o) => o.label)).toEqual([
      'Monthly Trends',
      'Year-over-Year',
      'Quarterly Growth',
      'Category Breakdown',
    ]);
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
    expect(html).toContain('data-testid="chart-view-toggles"');
  });

  it('computes and renders Year-over-Year comparisons for multi-year and single-year ledgers', () => {
    const multiYearTxns: Transaction[] = [
      makeTxn('y24-1', '2024-01-12', 1000000, 'in', 'Enterprise ARR'),
      makeTxn('y24-2', '2024-02-12', 2000000, 'in', 'Enterprise ARR'),
      makeTxn('y24-3', '2024-03-12', 1500000, 'in', 'Enterprise ARR'),
      makeTxn('y25-1', '2025-01-12', 1600000, 'in', 'Enterprise ARR'),
      makeTxn('y25-2', '2025-02-12', 1400000, 'in', 'Enterprise ARR'),
      makeTxn('y25-3', '2025-03-12', 2700000, 'in', 'Enterprise ARR'),
    ];

    const yoy = computeYearOverYearComparison(multiYearTxns);
    expect(yoy.hasComparisonYear).toBe(true);
    expect(yoy.currentYear).toBe('2025');
    expect(yoy.previousYear).toBe('2024');
    expect(yoy.currentYearTotalMinor).toBe(5700000);
    expect(yoy.previousYearTotalMinor).toBe(4500000);
    expect(yoy.overallYoYDeltaPct).toBe(26.7);
    expect(yoy.points.map((p) => p.label)).toEqual(['Jan', 'Feb', 'Mar']);
    expect(yoy.points[1]?.yoyDeltaPct).toBe(-30);
    expect(yoy.points[1]?.annotation?.kind).toBe('drop');
    expect(yoy.peakPoint?.label).toBe('Mar');

    const yoyHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: multiYearTxns,
        viewMode: 'yoy',
        initialHoveredKey: '02',
      })
    );
    expect(yoyHtml).toContain('data-view="yoy"');
    expect(yoyHtml).toContain('Year-over-Year revenue comparison');
    expect(yoyHtml).toContain('2025 total');
    expect(yoyHtml).toContain('2024 total');
    expect(yoyHtml).toContain('$57,000');
    expect(yoyHtml).toContain('$45,000');
    expect(yoyHtml).toContain('Year-over-year decline — February');

    const singleYear = computeYearOverYearComparison([
      makeTxn('s1', '2025-01-10', 1200000, 'in', 'Stripe'),
      makeTxn('s2', '2025-02-10', 1500000, 'in', 'Stripe'),
    ]);
    expect(singleYear.hasComparisonYear).toBe(false);
    expect(singleYear.currentYear).toBe('2025');
    expect(singleYear.previousYear).toBeNull();
  });

  it('computes and renders Quarterly Growth with QoQ velocity and acceleration annotations', () => {
    const txns: Transaction[] = [
      makeTxn('q1', '2025-02-15', 2000000, 'in', 'Stripe'),
      makeTxn('q2', '2025-05-15', 3000000, 'in', 'Stripe'),
      makeTxn('q3', '2025-08-15', 2100000, 'in', 'Stripe'),
      makeTxn('q4', '2025-11-15', 4200000, 'in', 'Enterprise ARR'),
    ];

    const quarterly = computeQuarterlyGrowthTrends(txns);
    expect(quarterly.points.map((p) => p.quarterKey)).toEqual([
      '2025-Q1',
      '2025-Q2',
      '2025-Q3',
      '2025-Q4',
    ]);
    expect(quarterly.points[1]?.qoqDeltaPct).toBe(50);
    expect(quarterly.points[1]?.annotation?.kind).toBe('surge');
    expect(quarterly.points[2]?.qoqDeltaPct).toBe(-30);
    expect(quarterly.points[2]?.annotation?.kind).toBe('drop');
    expect(quarterly.peakQuarter?.quarterKey).toBe('2025-Q4');
    expect(quarterly.latestQoQDeltaPct).toBe(100);

    const html = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: txns,
        viewMode: 'quarterly',
        initialHoveredKey: '2025-Q4',
      })
    );
    expect(html).toContain('data-view="quarterly"');
    expect(html).toContain('Quarterly revenue growth');
    expect(html).toContain('data-testid="quarterly-latest-qoq"');
    expect(html).toContain('+100.0%');
    expect(html).toContain('Peak revenue quarter — Q4 2025 (Oct–Dec)');
  });

  it('computes and renders Category Breakdown across explicit categories and single-category revenue streams', () => {
    const categorizedTxns: Transaction[] = [
      makeTxn('c1', '2025-01-10', 5000000, 'in', 'Enterprise Wire', {
        categoryLabel: 'Enterprise ARR',
      }),
      makeTxn('c2', '2025-02-10', 2200000, 'in', 'Stripe Billing', {
        categoryLabel: 'Self-Serve SaaS',
      }),
      makeTxn('c3', '2025-03-10', 800000, 'in', 'Advisory Retainer', {
        categoryLabel: 'Professional Services',
      }),
    ];

    const catBreakdown = computeCategoryRevenueBreakdown(categorizedTxns);
    expect(catBreakdown.groupingBasis).toBe('category');
    expect(catBreakdown.points.map((p) => p.fullLabel)).toEqual([
      'Enterprise ARR',
      'Self-Serve SaaS',
      'Professional Services',
    ]);
    expect(catBreakdown.points[0]?.sharePct).toBe(62.5);
    expect(catBreakdown.topCategory?.fullLabel).toBe('Enterprise ARR');

    const catHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: categorizedTxns,
        viewMode: 'category',
      })
    );
    expect(catHtml).toContain('data-view="category"');
    expect(catHtml).toContain('Revenue category breakdown');
    expect(catHtml).toContain('Enterprise ARR (62.5%)');

    // When all inflows share one generic category ("Revenue & ARR"), group by stream
    const singleCategoryTxns: Transaction[] = [
      makeTxn('s1', '2025-01-03', 3000000, 'in', 'Stripe Settlement', {
        categoryLabel: 'Revenue & ARR',
      }),
      makeTxn('s2', '2025-01-18', 1000000, 'in', 'Enterprise ARR', {
        categoryLabel: 'Revenue & ARR',
      }),
    ];
    const streamBreakdown = computeCategoryRevenueBreakdown(singleCategoryTxns);
    expect(streamBreakdown.groupingBasis).toBe('stream');
    expect(streamBreakdown.sourceCategoryName).toBe('Revenue & ARR');
    expect(streamBreakdown.points.map((p) => p.fullLabel)).toEqual([
      'Stripe Settlement',
      'Enterprise ARR',
    ]);
    expect(streamBreakdown.points[0]?.sharePct).toBe(75);
  });

  it('allows selecting a specific previous year to overlay a Prior Year vs Current Year comparison in Monthly Trends', () => {
    const threeYearTxns: Transaction[] = [
      makeTxn('y23-1', '2023-01-10', 800000, 'in', 'Enterprise ARR', {
        categoryLabel: 'Enterprise ARR',
      }),
      makeTxn('y23-2', '2023-02-10', 900000, 'in', 'Self-Serve', {
        categoryLabel: 'Self-Serve SaaS',
      }),
      makeTxn('y24-1', '2024-01-10', 1100000, 'in', 'Enterprise ARR', {
        categoryLabel: 'Enterprise ARR',
      }),
      makeTxn('y24-2', '2024-02-10', 1300000, 'in', 'Self-Serve', {
        categoryLabel: 'Self-Serve SaaS',
      }),
      makeTxn('y25-1', '2025-01-10', 1600000, 'in', 'Enterprise ARR', {
        categoryLabel: 'Enterprise ARR',
      }),
      makeTxn('y25-2', '2025-02-10', 1800000, 'in', 'Self-Serve', {
        categoryLabel: 'Self-Serve SaaS',
      }),
    ];

    const vs2023 = computeYearOverYearComparison(threeYearTxns, '2023');
    expect(vs2023.currentYear).toBe('2025');
    expect(vs2023.previousYear).toBe('2023');
    expect(vs2023.previousYearOptions).toEqual(['2024', '2023']);
    expect(vs2023.currentYearTotalMinor).toBe(3400000);
    expect(vs2023.previousYearTotalMinor).toBe(1700000);
    expect(vs2023.overallYoYDeltaPct).toBe(100);

    const monthlyOverlayHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: threeYearTxns,
        viewMode: 'monthly',
        priorYearOverlay: true,
        selectedPriorYear: '2023',
      })
    );
    expect(monthlyOverlayHtml).toContain('data-overlay="prior-year"');
    expect(monthlyOverlayHtml).toContain('data-prior-year="2023"');
    expect(monthlyOverlayHtml).toContain('data-testid="prior-year-overlay-toggle"');
    expect(monthlyOverlayHtml).toContain('data-testid="prior-year-select"');
    expect(monthlyOverlayHtml).toContain('Monthly revenue — Prior Year (2023) vs Current Year (2025)');
    expect(monthlyOverlayHtml).toContain('Current Year (2025)');
    expect(monthlyOverlayHtml).toContain('Prior Year (2023)');
    expect(monthlyOverlayHtml).toContain('+100.0%');

    // Quarterly overlay against selected prior year 2023
    const qOverlay = computeQuarterlyYoYOverlay(threeYearTxns, '2023');
    expect(qOverlay.previousYear).toBe('2023');
    expect(qOverlay.points).toHaveLength(1);
    expect(qOverlay.points[0]?.quarterKey).toBe('Q1');
    expect(qOverlay.points[0]?.yoyDeltaPct).toBe(100);

    const quarterlyOverlayHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: threeYearTxns,
        viewMode: 'quarterly',
        priorYearOverlay: true,
        selectedPriorYear: '2023',
      })
    );
    expect(quarterlyOverlayHtml).toContain('Quarterly revenue — Prior Year (2023) vs Current Year (2025)');
    expect(quarterlyOverlayHtml).toContain('data-testid="quarterly-yoy-summary"');

    // Category overlay against selected prior year 2023
    const catOverlay = computeCategoryYoYOverlay(threeYearTxns, '2023');
    expect(catOverlay.previousYear).toBe('2023');
    expect(catOverlay.points.map((p) => p.fullLabel)).toEqual([
      'Self-Serve SaaS',
      'Enterprise ARR',
    ]);
    expect(catOverlay.points[0]?.yoyDeltaPct).toBe(100);
    expect(catOverlay.points[1]?.yoyDeltaPct).toBe(100);

    const categoryOverlayHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: threeYearTxns,
        viewMode: 'category',
        priorYearOverlay: true,
        selectedPriorYear: '2023',
      })
    );
    expect(categoryOverlayHtml).toContain('Category revenue — Prior Year (2023) vs Current Year (2025)');
    expect(categoryOverlayHtml).toContain('data-testid="category-yoy-summary"');

    // Single-year ledger cleanly disables overlay with explanatory note
    const singleYearHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: [makeTxn('s1', '2025-01-10', 1200000, 'in', 'Stripe')],
      })
    );
    expect(singleYearHtml).toContain('data-testid="prior-year-unavailable-note"');
    expect(singleYearHtml).toContain('Single-year ledger (2025)');
  });

  it('renders an Export CSV button in the header and builds accurate CSV exports for every filtered view and overlay', () => {
    const multiYearTxns: Transaction[] = [
      makeTxn('y24-1', '2024-01-10', 1000000, 'in', 'Enterprise Wire', {
        categoryLabel: 'Enterprise, ARR',
      }),
      makeTxn('y24-2', '2024-04-10', 1200000, 'in', 'Self-Serve', {
        categoryLabel: 'Self-Serve SaaS',
      }),
      makeTxn('y25-1', '2025-01-10', 1500000, 'in', 'Enterprise Wire', {
        categoryLabel: 'Enterprise, ARR',
      }),
      makeTxn('y25-2', '2025-04-10', 2400000, 'in', 'Self-Serve', {
        categoryLabel: 'Self-Serve SaaS',
      }),
    ];

    // Header button is enabled when revenue data exists and disabled when empty
    const populatedHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: multiYearTxns,
        datasetName: 'nimbus_fy25.csv',
      })
    );
    expect(populatedHtml).toContain('data-testid="monthly-revenue-export-csv"');
    expect(populatedHtml).toContain('Export CSV');
    expect(populatedHtml).not.toMatch(/data-testid="monthly-revenue-export-csv"[^>]*disabled/);

    const emptyHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, { transactions: [] })
    );
    expect(emptyHtml).toContain('data-testid="monthly-revenue-export-csv"');
    expect(emptyHtml).toMatch(/disabled=""[^>]*data-testid="monthly-revenue-export-csv"|data-testid="monthly-revenue-export-csv"[^>]*disabled/);

    // 1. Monthly Trends CSV
    const monthlyCsv = buildRevenueChartCsv({
      transactions: multiYearTxns.slice(2),
      viewMode: 'monthly',
      datasetName: 'nimbus_fy25.csv',
    });
    expect(monthlyCsv.filename).toBe('nimbus-fy25-monthly-revenue.csv');
    expect(monthlyCsv.rowCount).toBe(4);
    expect(monthlyCsv.csv.split('\n')[0]).toBe(
      'Month Key,Month,Revenue,Inflow Count,MoM Change (%),Vs Monthly Avg (%),Annotation'
    );
    expect(monthlyCsv.csv).toContain('2025-01,January 2025,15000.00,1');
    expect(monthlyCsv.csv).toContain('2025-04,April 2025,24000.00,1');

    // 2. Prior Year vs Current Year Monthly Overlay CSV
    const yoyOverlayCsv = buildRevenueChartCsv({
      transactions: multiYearTxns,
      viewMode: 'monthly',
      priorYearOverlay: true,
      selectedPriorYear: '2024',
      datasetName: 'nimbus_fy25.csv',
    });
    expect(yoyOverlayCsv.filename).toBe('nimbus-fy25-monthly-2025-vs-2024.csv');
    expect(yoyOverlayCsv.csv.split('\n')[0]).toBe(
      'Month,Current Year (2025) Revenue,Current Year Inflows,Prior Year (2024) Revenue,Prior Year Inflows,YoY Change,YoY Change (%),Annotation'
    );
    expect(yoyOverlayCsv.csv).toContain('January,15000.00,1,10000.00,1,5000.00,50.0');
    expect(yoyOverlayCsv.csv).toContain('April,24000.00,1,12000.00,1,12000.00,100.0');

    // 3. Quarterly Growth CSV (with and without prior-year overlay)
    const quarterlyCsv = buildRevenueChartCsv({
      transactions: multiYearTxns.slice(2),
      viewMode: 'quarterly',
      datasetName: 'nimbus_fy25.csv',
    });
    expect(quarterlyCsv.filename).toBe('nimbus-fy25-quarterly-growth.csv');
    expect(quarterlyCsv.rowCount).toBe(2);
    expect(quarterlyCsv.csv).toContain('2025-Q2,Q2 2025 (Apr–Jun),24000.00,1,9000.00,60.0');

    const quarterlyOverlayCsv = buildRevenueChartCsv({
      transactions: multiYearTxns,
      viewMode: 'quarterly',
      priorYearOverlay: true,
      selectedPriorYear: '2024',
      datasetName: 'nimbus_fy25.csv',
    });
    expect(quarterlyOverlayCsv.filename).toBe('nimbus-fy25-quarterly-2025-vs-2024.csv');
    expect(quarterlyOverlayCsv.csv).toContain('Q2,Q2 (Apr–Jun) — 2025 vs 2024,24000.00,1,12000.00,1,12000.00,100.0');

    // 4. Category Breakdown CSV with proper RFC-4180 comma quoting & overlay support
    const categoryCsv = buildRevenueChartCsv({
      transactions: multiYearTxns.slice(2),
      viewMode: 'category',
      datasetName: 'nimbus_fy25.csv',
    });
    expect(categoryCsv.filename).toBe('nimbus-fy25-category-breakdown.csv');
    expect(categoryCsv.csv).toContain('"Enterprise, ARR",15000.00,38.5,1');
    expect(categoryCsv.csv).toContain('Self-Serve SaaS,24000.00,61.5,1');

    const categoryOverlayCsv = buildRevenueChartCsv({
      transactions: multiYearTxns,
      viewMode: 'category',
      priorYearOverlay: true,
      selectedPriorYear: '2024',
      datasetName: 'nimbus_fy25.csv',
    });
    expect(categoryOverlayCsv.filename).toBe('nimbus-fy25-category-2025-vs-2024.csv');
    expect(categoryOverlayCsv.csv).toContain('"Enterprise, ARR",15000.00,38.5,1,10000.00,1,5000.00,50.0');
  });

  it('toggles between absolute revenue and month-over-month percentage growth rates across monthly and YoY views', () => {
    const txns: Transaction[] = [
      makeTxn('m1', '2024-01-10', 1000000, 'in', 'Client A'),
      makeTxn('m2', '2024-02-10', 1200000, 'in', 'Client A'),
      makeTxn('m3', '2024-03-10', 900000, 'in', 'Client A'),
      makeTxn('m4', '2025-01-10', 2000000, 'in', 'Client A'),
      makeTxn('m5', '2025-02-10', 3000000, 'in', 'Client A'),
      makeTxn('m6', '2025-03-10', 2400000, 'in', 'Client A'),
    ];

    expect(CHART_METRIC_OPTIONS.map((o) => o.id)).toEqual(['absolute', 'mom_growth']);

    // Monthly MoM growth aggregation
    const monthly = computeMonthlyRevenueTrends(txns.slice(3));
    expect(monthly.hasMomGrowthData).toBe(true);
    expect(monthly.points.map((p) => p.momDeltaPct)).toEqual([null, 50, -20]);
    expect(monthly.avgMomGrowthPct).toBe(15);
    expect(monthly.latestMomGrowthPct).toBe(-20);
    expect(monthly.bestGrowthMonth?.monthKey).toBe('2025-02');
    expect(monthly.worstGrowthMonth?.monthKey).toBe('2025-03');

    // Rendered Monthly Trends in MoM growth mode
    const monthlyMomHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: txns.slice(3),
        metricMode: 'mom_growth',
        initialHoveredMonthKey: '2025-02',
      })
    );
    expect(monthlyMomHtml).toContain('data-metric-mode="mom_growth"');
    expect(monthlyMomHtml).toContain('data-testid="metric-mode-toggle"');
    expect(monthlyMomHtml).toContain('data-testid="metric-mode-absolute"');
    expect(monthlyMomHtml).toContain('data-testid="metric-mode-mom-growth"');
    expect(monthlyMomHtml).toContain('Month-over-month revenue growth (%)');
    expect(monthlyMomHtml).toContain('data-testid="monthly-mom-avg"');
    expect(monthlyMomHtml).toContain('+15.0%');
    expect(monthlyMomHtml).toContain('-20.0%');
    expect(monthlyMomHtml).toContain('Feb (+50.0%)');
    expect(monthlyMomHtml).toContain('data-testid="monthly-mom-legend"');
    expect(monthlyMomHtml).toContain('Positive MoM growth');
    expect(monthlyMomHtml).toContain('Negative MoM growth');

    // Year-over-Year MoM growth comparison
    const yoy = computeYearOverYearComparison(txns);
    expect(yoy.hasMomGrowthData).toBe(true);
    expect(yoy.points.map((p) => p.currentMomDeltaPct)).toEqual([null, 50, -20]);
    expect(yoy.points.map((p) => p.previousMomDeltaPct)).toEqual([null, 20, -25]);
    expect(yoy.avgCurrentMomPct).toBe(15);
    expect(yoy.avgPreviousMomPct).toBe(-2.5);

    const yoyMomHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: txns,
        viewMode: 'yoy',
        metricMode: 'mom_growth',
      })
    );
    expect(yoyMomHtml).toContain('data-view="yoy"');
    expect(yoyMomHtml).toContain('data-metric-mode="mom_growth"');
    expect(yoyMomHtml).toContain('Year-over-Year MoM growth rate (%)');
    expect(yoyMomHtml).toContain('data-testid="yoy-current-mom-avg"');
    expect(yoyMomHtml).toContain('data-testid="yoy-previous-mom-avg"');

    // Single-month ledger gracefully falls back to explanatory MoM empty state
    const singleMonthMomHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: [makeTxn('only-1', '2025-01-10', 1000000, 'in', 'Client A')],
        metricMode: 'mom_growth',
      })
    );
    expect(singleMonthMomHtml).toContain('data-testid="monthly-mom-empty"');
    expect(singleMonthMomHtml).toContain('Switch to Absolute');

    // CSV export in MoM growth mode
    const monthlyMomCsv = buildRevenueChartCsv({
      transactions: txns.slice(3),
      viewMode: 'monthly',
      metricMode: 'mom_growth',
      datasetName: 'growth_q1.csv',
    });
    expect(monthlyMomCsv.filename).toBe('growth-q1-monthly-mom-growth.csv');
    expect(monthlyMomCsv.metricMode).toBe('mom_growth');
    expect(monthlyMomCsv.csv.split('\n')[0]).toBe(
      'Month Key,Month,MoM Growth (%),Revenue,Inflow Count,Vs Monthly Avg (%),Annotation'
    );
    expect(monthlyMomCsv.csv).toContain('2025-02,February 2025,50.0,30000.00,1');
    expect(monthlyMomCsv.csv).toContain('2025-03,March 2025,-20.0,24000.00,1');

    const yoyMomCsv = buildRevenueChartCsv({
      transactions: txns,
      viewMode: 'yoy',
      metricMode: 'mom_growth',
      datasetName: 'growth_q1.csv',
    });
    expect(yoyMomCsv.filename).toBe('growth-q1-yoy-mom-growth-2025-vs-2024.csv');
    expect(yoyMomCsv.csv).toContain('February,50.0,30000.00,20.0,12000.00,150.0');
  });

  it('renders a summary annotation card identifying and highlighting the month with the highest revenue growth percentage', () => {
    const txns: Transaction[] = [
      makeTxn('y24-1', '2024-01-10', 1000000, 'in', 'Client A'),
      makeTxn('y24-2', '2024-02-10', 1200000, 'in', 'Client A'),
      makeTxn('y24-3', '2024-03-10', 1000000, 'in', 'Client A'),
      makeTxn('y25-1', '2025-01-10', 2000000, 'in', 'Client A'),
      makeTxn('y25-2', '2025-02-10', 3000000, 'in', 'Client A'),
      makeTxn('y25-3', '2025-03-10', 3300000, 'in', 'Client A'),
    ];

    // 1. Chronological MoM insight (2025-02 jumped +50.0% from $20k to $30k vs 2025-03 +10.0%)
    const monthly2025 = computeMonthlyRevenueTrends(txns.slice(3));
    const momInsight = computeHighestGrowthMonthInsight(monthly2025);
    expect(momInsight).not.toBeNull();
    expect(momInsight?.basis).toBe('mom');
    expect(momInsight?.targetKey).toBe('2025-02');
    expect(momInsight?.monthLabel).toBe('February 2025');
    expect(momInsight?.growthPct).toBe(50);
    expect(momInsight?.formattedGrowthPct).toBe('+50.0%');
    expect(momInsight?.formattedRevenue).toBe('$30,000');
    expect(momInsight?.formattedDelta).toBe('+$10,000');
    expect(momInsight?.direction).toBe('up');
    expect(momInsight?.narrative).toContain('+$10,000');
    expect(momInsight?.narrative).toContain('$20,000 in January 2025');
    expect(momInsight?.narrative).toContain('$30,000 in February 2025');

    // Rendered Monthly view shows summary annotation card and highlighted button state when active
    const monthlyHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: txns.slice(3),
        initialHoveredMonthKey: '2025-02',
      })
    );
    expect(monthlyHtml).toContain('data-testid="highest-growth-month-card"');
    expect(monthlyHtml).toContain('data-basis="mom"');
    expect(monthlyHtml).toContain('data-month-key="2025-02"');
    expect(monthlyHtml).toContain('Highest revenue growth month');
    expect(monthlyHtml).toContain('February 2025');
    expect(monthlyHtml).toContain('+50.0%');
    expect(monthlyHtml).toContain('$30,000');
    expect(monthlyHtml).toContain('data-testid="highest-growth-month-action"');
    expect(monthlyHtml).toContain('Highlighted');

    // 2. Year-over-Year view highlights highest YoY calendar month (March: $10k -> $33k = +230.0%)
    const yoySummary = computeYearOverYearComparison(txns);
    const yoyInsight = computeHighestGrowthMonthInsight(
      computeMonthlyRevenueTrends(txns),
      yoySummary,
      { useYoYBasis: true, metricMode: 'absolute' }
    );
    expect(yoyInsight?.basis).toBe('yoy');
    expect(yoyInsight?.targetKey).toBe('03');
    expect(yoyInsight?.monthLabel).toBe('March 2025');
    expect(yoyInsight?.growthPct).toBe(230);
    expect(yoyInsight?.formattedGrowthPct).toBe('+230.0%');

    const yoyHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: txns,
        viewMode: 'yoy',
      })
    );
    expect(yoyHtml).toContain('data-testid="highest-growth-month-card"');
    expect(yoyHtml).toContain('data-basis="yoy"');
    expect(yoyHtml).toContain('data-month-key="03"');
    expect(yoyHtml).toContain('March 2025');
    expect(yoyHtml).toContain('+230.0%');
    expect(yoyHtml).toContain('YoY growth');
    expect(yoyHtml).toContain('Highlight month');

    // 3. Quarterly view keeps the monthly growth insight accessible with "Inspect in Monthly" CTA
    const quarterlyHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: txns.slice(3),
        viewMode: 'quarterly',
      })
    );
    expect(quarterlyHtml).toContain('data-testid="highest-growth-month-card"');
    expect(quarterlyHtml).toContain('Inspect in Monthly');

    // 4. All-negative sequence labels accurately as smallest decline rather than "rose"
    const decliningTxns = [
      makeTxn('d1', '2025-01-10', 2000000, 'in', 'Client A'),
      makeTxn('d2', '2025-02-10', 1800000, 'in', 'Client A'),
      makeTxn('d3', '2025-03-10', 1200000, 'in', 'Client A'),
    ];
    const decliningInsight = computeHighestGrowthMonthInsight(
      computeMonthlyRevenueTrends(decliningTxns)
    );
    expect(decliningInsight?.monthLabel).toBe('February 2025');
    expect(decliningInsight?.formattedGrowthPct).toBe('-10.0%');
    expect(decliningInsight?.direction).toBe('down');
    expect(decliningInsight?.narrative).toContain('Smallest monthly decline');

    // 5. Single-month ledger renders calm baseline-needed fallback card; empty ledger omits card
    const singleMonthHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, {
        transactions: [makeTxn('s1', '2025-01-10', 1000000, 'in', 'Client A')],
      })
    );
    expect(singleMonthHtml).toContain('data-testid="highest-growth-month-empty"');
    expect(singleMonthHtml).toContain('Needs baseline');

    const emptyHtml = renderToStaticMarkup(
      createElement(MonthlyRevenueChart, { transactions: [] })
    );
    expect(emptyHtml).not.toContain('data-testid="highest-growth-month-card"');
    expect(emptyHtml).not.toContain('data-testid="highest-growth-month-empty"');
  });
});
