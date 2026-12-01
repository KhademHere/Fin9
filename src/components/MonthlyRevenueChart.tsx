import { useCallback, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceDot,
  ReferenceLine,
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

export type RevenueAnnotationKind = 'peak' | 'surge' | 'drop';

export interface MonthlyRevenueAnnotation {
  readonly kind: RevenueAnnotationKind;
  readonly shortLabel: string;
  readonly headline: string;
  readonly detail: string;
}

export interface MonthlyRevenuePoint {
  readonly monthKey: string; // YYYY-MM
  readonly label: string; // "Jan" or "Jan '25"
  readonly fullLabel: string; // "January 2025"
  readonly revenueMinor: number;
  readonly revenue: number; // Major currency units (e.g., USD)
  readonly formattedRevenue: string;
  readonly transactionCount: number;
  readonly momDeltaPct: number | null;
  readonly vsAvgPct: number | null;
  readonly zScore: number;
  readonly isPeak: boolean;
  readonly isAnomaly: boolean;
  readonly annotation: MonthlyRevenueAnnotation | null;
}

export interface MonthlyRevenueSummary {
  readonly points: readonly MonthlyRevenuePoint[];
  readonly totalRevenueMinor: number;
  readonly averageMonthlyMinor: number;
  readonly averageMonthly: number;
  readonly peakMonth: MonthlyRevenuePoint | null;
  readonly anomalies: readonly MonthlyRevenuePoint[];
  readonly highlightedPoints: readonly MonthlyRevenuePoint[];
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
  /** Optional pre-selected hovered month key (`YYYY-MM`) for controlled inspection or testing. */
  initialHoveredMonthKey?: string | null;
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

function formatSignedPct(pct: number): string {
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

/**
 * Aggregates parsed ledger transactions into chronological monthly revenue points
 * and detects peak revenue months and statistical/MoM anomalies (excluding outflows,
 * internal transfers, and refunds).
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
      averageMonthly: 0,
      peakMonth: null,
      anomalies: [],
      highlightedPoints: [],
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

  const averageMonthlyMinor =
    rawPoints.length > 0 ? Math.round(totalRevenueMinor / rawPoints.length) : 0;
  const meanMinor = rawPoints.length > 0 ? totalRevenueMinor / rawPoints.length : 0;
  const variance =
    rawPoints.length > 1
      ? rawPoints.reduce((acc, pt) => acc + (pt.revenueMinor - meanMinor) ** 2, 0) /
        rawPoints.length
      : 0;
  const stdDevMinor = Math.sqrt(variance);

  const formattedAvg = formatMoneyMinor(averageMonthlyMinor);

  const points: MonthlyRevenuePoint[] = rawPoints.map((pt, idx) => {
    const prev = idx > 0 ? rawPoints[idx - 1]! : null;
    let momDeltaPct: number | null = null;
    if (prev && prev.revenueMinor > 0) {
      momDeltaPct =
        Math.round(((pt.revenueMinor - prev.revenueMinor) / prev.revenueMinor) * 1000) / 10;
    }

    const vsAvgPct =
      meanMinor > 0
        ? Math.round(((pt.revenueMinor - meanMinor) / meanMinor) * 1000) / 10
        : null;

    const zScore =
      stdDevMinor > 0 ? Math.round(((pt.revenueMinor - meanMinor) / stdDevMinor) * 100) / 100 : 0;

    const isPeak = idx === peakIdx && pt.revenueMinor > 0;
    const hasMultipleMonths = rawPoints.length >= 2;

    const isZeroGapDrop = hasMultipleMonths && pt.revenueMinor === 0 && meanMinor > 0;
    const isSharpDrop =
      hasMultipleMonths &&
      !isZeroGapDrop &&
      ((zScore <= -1.25 && pt.revenueMinor < meanMinor * 0.75) ||
        (momDeltaPct !== null && momDeltaPct <= -35 && pt.revenueMinor < meanMinor * 0.8));

    const isSurge =
      hasMultipleMonths &&
      ((zScore >= 1.25 && pt.revenueMinor > meanMinor * 1.25) ||
        (momDeltaPct !== null && momDeltaPct >= 50 && pt.revenueMinor > meanMinor * 1.25));

    let annotation: MonthlyRevenueAnnotation | null = null;
    let isAnomaly = false;

    if (isPeak) {
      const detailParts: string[] = [];
      if (vsAvgPct !== null && vsAvgPct > 0) {
        detailParts.push(`${formatSignedPct(vsAvgPct)} above ${formattedAvg} monthly avg`);
      }
      if (momDeltaPct !== null) {
        detailParts.push(`${formatSignedPct(momDeltaPct)} vs prior month`);
      }
      if (isSurge) {
        isAnomaly = true;
        detailParts.push('statistical surge');
      }
      annotation = {
        kind: 'peak',
        shortLabel: 'Peak',
        headline: `Peak revenue month — ${pt.fullLabel}`,
        detail:
          detailParts.length > 0
            ? detailParts.join(' · ')
            : `Highest gross inflows in ledger (${pt.formattedRevenue})`,
      };
    } else if (isZeroGapDrop) {
      isAnomaly = true;
      annotation = {
        kind: 'drop',
        shortLabel: 'Dip',
        headline: `Zero-revenue anomaly — ${pt.fullLabel}`,
        detail: `No inflows recorded · -100.0% below ${formattedAvg} monthly avg`,
      };
    } else if (isSharpDrop) {
      isAnomaly = true;
      const detailParts: string[] = [];
      if (momDeltaPct !== null) {
        detailParts.push(`${formatSignedPct(momDeltaPct)} vs prior month`);
      }
      if (vsAvgPct !== null) {
        detailParts.push(`${formatSignedPct(vsAvgPct)} vs ${formattedAvg} monthly avg`);
      }
      annotation = {
        kind: 'drop',
        shortLabel: 'Drop',
        headline: `Revenue drop anomaly — ${pt.fullLabel}`,
        detail: detailParts.join(' · '),
      };
    } else if (isSurge) {
      isAnomaly = true;
      const detailParts: string[] = [];
      if (momDeltaPct !== null) {
        detailParts.push(`${formatSignedPct(momDeltaPct)} vs prior month`);
      }
      if (vsAvgPct !== null) {
        detailParts.push(`${formatSignedPct(vsAvgPct)} above ${formattedAvg} monthly avg`);
      }
      annotation = {
        kind: 'surge',
        shortLabel: 'Surge',
        headline: `Revenue surge anomaly — ${pt.fullLabel}`,
        detail: detailParts.join(' · '),
      };
    }

    return {
      ...pt,
      momDeltaPct,
      vsAvgPct,
      zScore,
      isPeak,
      isAnomaly,
      annotation,
    };
  });

  const anomalies = points.filter((p) => p.isAnomaly);
  const highlightedPoints = points.filter((p) => p.annotation !== null);

  return {
    points,
    totalRevenueMinor,
    averageMonthlyMinor,
    averageMonthly: Math.round(averageMonthlyMinor) / 100,
    peakMonth: peakIdx >= 0 && peakMinor > 0 ? points[peakIdx]! : null,
    anomalies,
    highlightedPoints,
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
      ? `${formatSignedPct(point.momDeltaPct)} vs prior month`
      : null;
  const avgLabel =
    point.vsAvgPct !== null ? `${formatSignedPct(point.vsAvgPct)} vs monthly avg` : null;

  return (
    <div className="fs-chart-tooltip">
      <div className="fs-chart-tooltip-month">
        {point.fullLabel}
        {point.annotation ? ` · ${point.annotation.shortLabel}` : ''}
      </div>
      <div className="fs-chart-tooltip-val">{point.formattedRevenue}</div>
      <div className="fs-chart-tooltip-meta">
        {point.transactionCount.toLocaleString('en-US')}{' '}
        {point.transactionCount === 1 ? 'revenue inflow' : 'revenue inflows'}
      </div>
      {deltaLabel ? <div className="fs-chart-tooltip-meta">{deltaLabel}</div> : null}
      {avgLabel && !point.annotation ? (
        <div className="fs-chart-tooltip-meta">{avgLabel}</div>
      ) : null}
      {point.annotation ? (
        <div className="fs-chart-tooltip-callout">
          <span className="fs-chart-tooltip-callout-title">{point.annotation.headline}</span>
          <span className="fs-chart-tooltip-callout-detail">{point.annotation.detail}</span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Automatically visualizes monthly revenue trends from parsed ledger data
 * using Recharts with interactive peak and anomaly annotations on hover.
 */
export function MonthlyRevenueChart({
  transactions,
  datasetName,
  currencySymbol = '$',
  height = 280,
  initialHoveredMonthKey = null,
  className = '',
}: MonthlyRevenueChartProps) {
  const summary = useMemo(() => computeMonthlyRevenueTrends(transactions), [transactions]);
  const [hoveredMonthKey, setHoveredMonthKey] = useState<string | null>(initialHoveredMonthKey);

  const hasTransactions = transactions.length > 0;
  const hasRevenueData = summary.points.length > 0;

  const activePoint = useMemo(() => {
    if (!hoveredMonthKey) return null;
    return summary.points.find((pt) => pt.monthKey === hoveredMonthKey) ?? null;
  }, [hoveredMonthKey, summary.points]);

  const handleBarMouseEnter = useCallback((entry: unknown) => {
    const rec = entry as { monthKey?: string; payload?: { monthKey?: string } } | null;
    const key = rec?.monthKey ?? rec?.payload?.monthKey ?? null;
    if (key) {
      setHoveredMonthKey(key);
    }
  }, []);

  const handleChartMouseMove = useCallback(
    (state: unknown) => {
      const rec = state as {
        activeTooltipIndex?: number | string;
        activeLabel?: string;
      } | null;
      if (!rec) return;
      if (typeof rec.activeTooltipIndex === 'number') {
        const pt = summary.points[rec.activeTooltipIndex];
        if (pt) {
          setHoveredMonthKey(pt.monthKey);
          return;
        }
      }
      if (typeof rec.activeLabel === 'string') {
        const pt = summary.points.find((item) => item.label === rec.activeLabel);
        if (pt) {
          setHoveredMonthKey(pt.monthKey);
        }
      }
    },
    [summary.points]
  );

  const handleMouseLeave = useCallback(() => {
    setHoveredMonthKey(null);
  }, []);

  const annotationBannerStateClass = activePoint?.annotation
    ? activePoint.annotation.kind === 'peak'
      ? 'is-peak'
      : 'is-anomaly'
    : '';

  const getBarFill = (entry: MonthlyRevenuePoint): string => {
    if (entry.isPeak) return '#69306D';
    if (entry.annotation?.kind === 'drop') return '#D3BCC0';
    if (entry.annotation?.kind === 'surge') return '#0E103D';
    return '#A5668B';
  };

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
                }${datasetName ? ` from ${datasetName}` : ''}. Hover any bar to inspect peak and anomaly annotations.`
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

          {/* Interactive Hover & Focus Annotation Callout */}
          <div
            className={['fs-chart-annotation', annotationBannerStateClass]
              .filter(Boolean)
              .join(' ')}
            role="status"
            aria-live="polite"
            data-testid="monthly-revenue-annotation"
          >
            <div className="fs-chart-annotation-main">
              <span className="fs-chart-annotation-icon" aria-hidden="true">
                {activePoint?.annotation?.kind === 'drop' ? (
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                ) : (
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
                    <polyline points="17 6 23 6 23 12" />
                  </svg>
                )}
              </span>

              <div className="fs-chart-annotation-text">
                {activePoint?.annotation ? (
                  <>
                    <span
                      className="fs-chart-annotation-title"
                      data-testid="monthly-revenue-annotation-title"
                    >
                      {activePoint.annotation.headline}
                    </span>
                    <span
                      className="fs-chart-annotation-detail"
                      data-testid="monthly-revenue-annotation-detail"
                    >
                      {activePoint.formattedRevenue} · {activePoint.annotation.detail}
                    </span>
                  </>
                ) : activePoint ? (
                  <>
                    <span
                      className="fs-chart-annotation-title"
                      data-testid="monthly-revenue-annotation-title"
                    >
                      {activePoint.fullLabel} — {activePoint.formattedRevenue}
                    </span>
                    <span
                      className="fs-chart-annotation-detail"
                      data-testid="monthly-revenue-annotation-detail"
                    >
                      {activePoint.transactionCount}{' '}
                      {activePoint.transactionCount === 1 ? 'inflow' : 'inflows'}
                      {activePoint.vsAvgPct !== null
                        ? ` · ${formatSignedPct(activePoint.vsAvgPct)} vs monthly avg`
                        : ''}
                      {activePoint.momDeltaPct !== null
                        ? ` · ${formatSignedPct(activePoint.momDeltaPct)} vs prior month`
                        : ''}
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      className="fs-chart-annotation-title"
                      data-testid="monthly-revenue-annotation-title"
                    >
                      {summary.anomalies.length > 0
                        ? `${summary.highlightedPoints.length} chart ${
                            summary.highlightedPoints.length === 1
                              ? 'annotation'
                              : 'annotations'
                          } detected`
                        : 'Hover a month to inspect annotations'}
                    </span>
                    <span
                      className="fs-chart-annotation-detail"
                      data-testid="monthly-revenue-annotation-detail"
                    >
                      Hover over any bar or select a flagged month to highlight peaks and anomalies.
                    </span>
                  </>
                )}
              </div>
            </div>

            {summary.highlightedPoints.length > 0 ? (
              <div
                className="fs-chart-annotation-triggers"
                data-testid="monthly-revenue-annotation-triggers"
                aria-label="Flagged peaks and anomalies"
              >
                {summary.highlightedPoints.map((pt) => {
                  const isActive = activePoint?.monthKey === pt.monthKey;
                  return (
                    <button
                      key={pt.monthKey}
                      type="button"
                      className={`fs-chart-trigger-btn ${isActive ? 'is-active' : ''}`}
                      onMouseEnter={() => setHoveredMonthKey(pt.monthKey)}
                      onMouseLeave={handleMouseLeave}
                      onFocus={() => setHoveredMonthKey(pt.monthKey)}
                      onBlur={handleMouseLeave}
                      onClick={() =>
                        setHoveredMonthKey((cur) => (cur === pt.monthKey ? null : pt.monthKey))
                      }
                      aria-pressed={isActive}
                      data-testid={`monthly-revenue-trigger-${pt.monthKey}`}
                    >
                      {pt.annotation?.shortLabel}: {pt.label}
                    </button>
                  );
                })}
              </div>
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
                margin={{ top: 24, right: 16, left: 4, bottom: 4 }}
                onMouseMove={handleChartMouseMove}
                onMouseLeave={handleMouseLeave}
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
                {summary.averageMonthly > 0 ? (
                  <ReferenceLine
                    y={summary.averageMonthly}
                    stroke="#69306D"
                    strokeDasharray="4 4"
                    strokeOpacity={0.55}
                    label={{
                      value: `Avg ${formatCompactAxisCurrency(summary.averageMonthly, currencySymbol)}`,
                      position: 'insideTopRight',
                      fill: '#69306D',
                      fontSize: 11,
                      fontFamily: 'JetBrains Mono, monospace',
                    }}
                  />
                ) : null}
                {activePoint ? (
                  <ReferenceLine
                    x={activePoint.label}
                    stroke="#69306D"
                    strokeDasharray="2 2"
                    strokeOpacity={0.65}
                  />
                ) : null}
                <Bar
                  dataKey="revenue"
                  name="Monthly revenue"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={52}
                  onMouseEnter={handleBarMouseEnter}
                  onMouseLeave={handleMouseLeave}
                >
                  {summary.points.map((entry) => {
                    const isHovered = activePoint?.monthKey === entry.monthKey;
                    const isDrop = entry.annotation?.kind === 'drop';
                    return (
                      <Cell
                        key={entry.monthKey}
                        fill={getBarFill(entry)}
                        stroke={
                          isHovered ? '#0E103D' : isDrop ? '#69306D' : 'transparent'
                        }
                        strokeWidth={isHovered ? 2 : isDrop ? 1.5 : 0}
                        fillOpacity={activePoint && !isHovered ? 0.65 : 1}
                      />
                    );
                  })}
                </Bar>
                {activePoint?.annotation ? (
                  <ReferenceDot
                    x={activePoint.label}
                    y={activePoint.revenue}
                    r={6}
                    fill={activePoint.annotation.kind === 'drop' ? '#0E103D' : '#69306D'}
                    stroke="#FAF1F9"
                    strokeWidth={2}
                    label={{
                      value: `${activePoint.annotation.shortLabel}: ${activePoint.formattedRevenue}`,
                      position: 'top',
                      fill: '#0E103D',
                      fontSize: 11.5,
                      fontWeight: 700,
                      fontFamily: 'JetBrains Mono, monospace',
                      offset: 10,
                    }}
                  />
                ) : null}
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="fs-chart-legend">
            <div className="fs-chart-legend-items">
              <span className="fs-chart-legend-item">
                <span className="fs-chart-swatch" style={{ background: '#69306D' }} />
                <span>Peak month</span>
              </span>
              <span className="fs-chart-legend-item">
                <span className="fs-chart-swatch" style={{ background: '#A5668B' }} />
                <span>Standard month</span>
              </span>
              {summary.anomalies.length > 0 ? (
                <span className="fs-chart-legend-item">
                  <span
                    className="fs-chart-swatch"
                    style={{ background: '#D3BCC0', border: '1.5px solid #69306D' }}
                  />
                  <span>Anomaly ({summary.anomalies.length})</span>
                </span>
              ) : null}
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
