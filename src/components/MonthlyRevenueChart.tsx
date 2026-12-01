import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatMoneyMinor, type Transaction } from '../../contracts/data.js';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export interface MonthlyRevenuePoint {
  readonly monthKey: string; // YYYY-MM
  readonly label: string; // "Jan" or "Jan 25"
  readonly fullLabel: string; // "January 2025"
  readonly revenueMinor: number;
  readonly revenue: number; // Major currency units (e.g., USD)
  readonly formattedRevenue: string;
  readonly transactionCount: number;
  readonly momDeltaPct: number | null;
  readonly isPeak: boolean;
}

export interface MonthlyRevenueSummary {
  readonly points: readonly MonthlyRevenuePoint[];
  readonly totalRevenueMinor: number;
  readonly averageMonthlyMinor: number;
  readonly peakMonth: MonthlyRevenuePoint | null;
  readonly totalInflowCount: number;
}

export interface MonthlyRevenueChartProps {
  /** Parsed ledger transactions to visualize monthly revenue trends from. */
  transactions: readonly Transaction[];
  /** Optional display name for the active uploaded ledger. */
  datasetName?: string;
  /** Optional currency symbol prefix for compact axis ticks. Defaults to "$". */
  currencySymbol?: string;
  /** Chart height in pixels. Defaults to 280. */
  height?: number;
  /** Optional extra class name on the outer `.fs-chart-card` container. */
  className?: string;
}

function enumerateMonthRange(startYm: string, endYm: string): string[] {
  const startY = Number.parseInt(startYm.slice(0, 4), 10);
  const startM = Number.parseInt(startYm.slice(5, 7), 10);
  const endY = Number.parseInt(endYm.slice(0, 4), 10);
  const endM = Number.parseInt(endYm.slice(5, 7), 10);

  if (
    !Number.isFinite(startY) ||
    !Number.isFinite(startM) ||
    !Number.isFinite(endY) ||
    !Number.isFinite(endM)
  ) {
    return [startYm];
  }

  const totalMonths = (endY - startY) * 12 + (endM - startM) + 1;
  if (totalMonths <= 0 || totalMonths > 24) {
    return [];
  }

  const result: string[] = [];
  let y = startY;
  let m = startM;
  for (let i = 0; i < totalMonths; i++) {
    result.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return result;
}

/**
 * Aggregates parsed ledger transactions into chronological monthly revenue points
 * (excluding outflows, internal transfers, and refunds).
 */
export function computeMonthlyRevenueTrends(
  transactions: readonly Transaction[]
): MonthlyRevenueSummary {
  const revenueByMonth = new Map<string, { minor: number; count: number }>();
  const allMonthKeys = new Set<string>();

  for (const txn of transactions) {
    const ym = txn.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    allMonthKeys.add(ym);

    if (txn.direction !== 'in' || txn.is_transfer || txn.is_refund) {
      continue;
    }
    const existing = revenueByMonth.get(ym) ?? { minor: 0, count: 0 };
    existing.minor += Math.max(0, txn.amount_minor);
    existing.count += 1;
    revenueByMonth.set(ym, existing);
  }

  if (revenueByMonth.size === 0) {
    return {
      points: [],
      totalRevenueMinor: 0,
      averageMonthlyMinor: 0,
      peakMonth: null,
      totalInflowCount: 0,
    };
  }

  const sortedLedgerMonths = Array.from(allMonthKeys).sort();
  const contiguousMonths =
    sortedLedgerMonths.length >= 2
      ? enumerateMonthRange(
          sortedLedgerMonths[0]!,
          sortedLedgerMonths[sortedLedgerMonths.length - 1]!
        )
      : [];

  const monthKeys =
    contiguousMonths.length > 0
      ? contiguousMonths
      : Array.from(revenueByMonth.keys()).sort();

  const distinctYears = new Set(monthKeys.map((ym) => ym.slice(0, 4)));
  const isMultiYear = distinctYears.size > 1;

  let peakMinor = -1;
  let peakIdx = -1;
  let totalRevenueMinor = 0;
  let totalInflowCount = 0;

  const rawPoints = monthKeys.map((ym, idx) => {
    const bucket = revenueByMonth.get(ym) ?? { minor: 0, count: 0 };
    totalRevenueMinor += bucket.minor;
    totalInflowCount += bucket.count;
    if (bucket.minor > peakMinor) {
      peakMinor = bucket.minor;
      peakIdx = idx;
    }
    const yearStr = ym.slice(0, 4);
    const monthIdx = Math.max(0, Math.min(11, Number.parseInt(ym.slice(5, 7), 10) - 1));
    const shortName = SHORT_MONTHS[monthIdx] ?? ym;
    const fullName = FULL_MONTHS[monthIdx] ?? ym;

    return {
      monthKey: ym,
      label: isMultiYear ? `${shortName} '${yearStr.slice(2)}` : shortName,
      fullLabel: `${fullName} ${yearStr}`,
      revenueMinor: bucket.minor,
      revenue: Math.round(bucket.minor) / 100,
      formattedRevenue: formatMoneyMinor(bucket.minor),
      transactionCount: bucket.count,
    };
  });

  const points: MonthlyRevenuePoint[] = rawPoints.map((pt, idx) => {
    const prev = idx > 0 ? rawPoints[idx - 1]! : null;
    let momDeltaPct: number | null = null;
    if (prev && prev.revenueMinor > 0) {
      momDeltaPct = Math.round(((pt.revenueMinor - prev.revenueMinor) / prev.revenueMinor) * 1000) / 10;
    }
    return {
      ...pt,
      momDeltaPct,
      isPeak: idx === peakIdx && pt.revenueMinor > 0,
    };
  });

  const averageMonthlyMinor =
    points.length > 0 ? Math.round(totalRevenueMinor / points.length) : 0;

  return {
    points,
    totalRevenueMinor,
    averageMonthlyMinor,
    peakMonth: peakIdx >= 0 && peakMinor > 0 ? points[peakIdx]! : null,
    totalInflowCount,
  };
}

function formatCompactAxisCurrency(value: number, symbol: string): string {
  if (!Number.isFinite(value) || value === 0) return `${symbol}0`;
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    const scaled = value / 1_000_000;
    return `${symbol}${Number.isInteger(scaled) ? scaled : scaled.toFixed(1)}M`;
  }
  if (abs >= 1_000) {
    const scaled = value / 1_000;
    return `${symbol}${Number.isInteger(scaled) ? scaled : scaled.toFixed(1)}k`;
  }
  return `${symbol}${Math.round(value).toLocaleString('en-US')}`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: MonthlyRevenuePoint }>;
}

function RevenueTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const deltaLabel =
    point.momDeltaPct !== null
      ? `${point.momDeltaPct >= 0 ? '+' : ''}${point.momDeltaPct.toFixed(1)}% vs prior month`
      : null;

  return (
    <div className="fs-chart-tooltip">
      <div className="fs-chart-tooltip-month">
        {point.fullLabel}
        {point.isPeak ? ' · Peak' : ''}
      </div>
      <div className="fs-chart-tooltip-val">{point.formattedRevenue}</div>
      <div className="fs-chart-tooltip-meta">
        {point.transactionCount.toLocaleString('en-US')}{' '}
        {point.transactionCount === 1 ? 'revenue inflow' : 'revenue inflows'}
      </div>
      {deltaLabel ? <div className="fs-chart-tooltip-meta">{deltaLabel}</div> : null}
    </div>
  );
}

/**
 * Automatically visualizes monthly revenue trends from parsed ledger data
 * using Recharts styled strictly within the 5-color brand palette.
 */
export function MonthlyRevenueChart({
  transactions,
  datasetName,
  currencySymbol = '$',
  height = 280,
  className = '',
}: MonthlyRevenueChartProps) {
  const summary = useMemo(() => computeMonthlyRevenueTrends(transactions), [transactions]);
  const hasTransactions = transactions.length > 0;
  const hasRevenueData = summary.points.length > 0;

  return (
    <section
      className={['fs-chart-card', className].filter(Boolean).join(' ')}
      data-testid="monthly-revenue-chart"
      aria-label="Monthly revenue trends chart"
    >
      <div className="fs-chart-header">
        <div>
          <h2 className="fs-chart-title">Monthly revenue trends</h2>
          <p className="fs-chart-subtitle">
            {hasRevenueData
              ? `Gross inflows across ${summary.points.length} ${
                  summary.points.length === 1 ? 'month' : 'months'
                }${datasetName ? ` from ${datasetName}` : ''}.`
              : 'Automatically generated from revenue inflows in your uploaded ledger.'}
          </p>
        </div>
      </div>

      {hasRevenueData ? (
        <>
          <div className="fs-chart-stats" data-testid="monthly-revenue-summary">
            <div className="fs-chart-stat">
              <span className="fs-chart-stat-label">Total revenue</span>
              <span className="fs-chart-stat-value" data-testid="monthly-revenue-total">
                {formatMoneyMinor(summary.totalRevenueMinor)}
              </span>
            </div>
            <span className="fs-chart-stat-sep" aria-hidden="true">
              ·
            </span>
            <div className="fs-chart-stat">
              <span className="fs-chart-stat-label">Monthly avg</span>
              <span className="fs-chart-stat-value" data-testid="monthly-revenue-avg">
                {formatMoneyMinor(summary.averageMonthlyMinor)}
              </span>
            </div>
            {summary.peakMonth ? (
              <>
                <span className="fs-chart-stat-sep" aria-hidden="true">
                  ·
                </span>
                <div className="fs-chart-stat">
                  <span className="fs-chart-stat-label">Peak month</span>
                  <span className="fs-chart-stat-value" data-testid="monthly-revenue-peak">
                    {summary.peakMonth.label} ({summary.peakMonth.formattedRevenue})
                  </span>
                </div>
              </>
            ) : null}
          </div>

          <div
            className="fs-chart-stage"
            style={{ height: `${height}px` }}
            data-testid="monthly-revenue-bar-container"
          >
            <ResponsiveContainer width="100%" height={height}>
              <BarChart
                data={[...summary.points]}
                margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
              >
                <CartesianGrid stroke="#D3BCC0" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{
                    fill: '#0E103D',
                    fontSize: 12,
                    fontFamily: 'JetBrains Mono, monospace',
                  }}
                  dy={6}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  width={64}
                  tickFormatter={(val: number) =>
                    formatCompactAxisCurrency(val, currencySymbol)
                  }
                  tick={{
                    fill: '#0E103D',
                    fontSize: 12,
                    fontFamily: 'JetBrains Mono, monospace',
                  }}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(242, 215, 238, 0.55)' }}
                  content={<RevenueTooltip />}
                />
                <Bar dataKey="revenue" name="Monthly revenue" radius={[6, 6, 0, 0]} maxBarSize={52}>
                  {summary.points.map((entry) => (
                    <Cell
                      key={entry.monthKey}
                      fill={entry.isPeak ? '#69306D' : '#A5668B'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="fs-chart-legend">
            <div className="fs-chart-legend-items">
              <span className="fs-chart-legend-item">
                <span className="fs-chart-swatch" style={{ background: '#69306D' }} />
                <span>Peak revenue month</span>
              </span>
              <span className="fs-chart-legend-item">
                <span className="fs-chart-swatch" style={{ background: '#A5668B' }} />
                <span>Monthly revenue</span>
              </span>
            </div>
            <span className="fs-query-context">
              {summary.totalInflowCount.toLocaleString('en-US')}{' '}
              {summary.totalInflowCount === 1 ? 'inflow' : 'inflows'} · transfers &amp; refunds excluded
            </span>
          </div>
        </>
      ) : (
        <div className="fs-chart-empty" data-testid="monthly-revenue-empty">
          {hasTransactions
            ? 'No positive revenue inflows were detected in the uploaded ledger (outflows, transfers, and refunds are excluded from revenue trends).'
            : 'Upload a CSV or Excel (.xlsx) ledger above to automatically visualize your monthly revenue trends.'}
        </div>
      )}
    </section>
  );
}

export default MonthlyRevenueChart;
