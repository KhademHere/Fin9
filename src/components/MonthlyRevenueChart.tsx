import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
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
import { CATEGORY_LABELS } from '../design/palette.js';
import { Button } from './Button';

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

const QUARTER_MONTH_SPANS = {
  1: 'Jan–Mar',
  2: 'Apr–Jun',
  3: 'Jul–Sep',
  4: 'Oct–Dec',
} as const;

export type RevenueChartViewMode = 'monthly' | 'yoy' | 'quarterly' | 'category';

export type RevenueMetricMode = 'absolute' | 'mom_growth';

export interface ChartMetricToggleOption {
  readonly id: RevenueMetricMode;
  readonly label: string;
  readonly description: string;
}

export const CHART_METRIC_OPTIONS: readonly ChartMetricToggleOption[] = [
  {
    id: 'absolute',
    label: 'Absolute',
    description: 'Display monthly revenue inflows in currency units',
  },
  {
    id: 'mom_growth',
    label: 'MoM growth (%)',
    description: 'Display month-over-previous-month percentage growth rate',
  },
] as const;

export interface ChartViewToggleOption {
  readonly id: RevenueChartViewMode;
  readonly label: string;
  readonly description: string;
}

export const CHART_VIEW_OPTIONS: readonly ChartViewToggleOption[] = [
  {
    id: 'monthly',
    label: 'Monthly Trends',
    description: 'Chronological monthly gross revenue inflows with peak and anomaly detection',
  },
  {
    id: 'yoy',
    label: 'Year-over-Year',
    description: 'Side-by-side calendar-month comparison across consecutive fiscal years',
  },
  {
    id: 'quarterly',
    label: 'Quarterly Growth',
    description: 'Quarter-over-quarter revenue totals, growth velocity, and acceleration',
  },
  {
    id: 'category',
    label: 'Category Breakdown',
    description: 'Revenue distribution ranked by category or inflow source stream',
  },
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
  readonly avgMomGrowthPct: number | null;
  readonly latestMomGrowthPct: number | null;
  readonly bestGrowthMonth: MonthlyRevenuePoint | null;
  readonly worstGrowthMonth: MonthlyRevenuePoint | null;
  readonly hasMomGrowthData: boolean;
  readonly anomalies: readonly MonthlyRevenuePoint[];
  readonly highlightedPoints: readonly MonthlyRevenuePoint[];
  readonly totalInflowCount: number;
}

export interface HighestGrowthMonthInsight {
  readonly basis: 'mom' | 'yoy';
  readonly targetKey: string;
  readonly monthLabel: string;
  readonly shortLabel: string;
  readonly growthPct: number;
  readonly formattedGrowthPct: string;
  readonly revenueMinor: number;
  readonly formattedRevenue: string;
  readonly baselineLabel: string;
  readonly baselineRevenueMinor: number;
  readonly formattedBaselineRevenue: string;
  readonly deltaMinor: number;
  readonly formattedDelta: string;
  readonly direction: 'up' | 'flat' | 'down';
  readonly basisLabel: string;
  readonly narrative: string;
}

export interface YearOverYearPoint {
  readonly monthIndex: number; // 1..12
  readonly monthKey: string; // "01".."12"
  readonly label: string; // "Jan"
  readonly fullLabel: string; // "January (2025 vs 2024)" or "January 2025"
  readonly currentRevenueMinor: number;
  readonly currentRevenue: number;
  readonly formattedCurrent: string;
  readonly currentCount: number;
  readonly currentMomDeltaPct: number | null;
  readonly previousRevenueMinor: number;
  readonly previousRevenue: number;
  readonly formattedPrevious: string;
  readonly previousCount: number;
  readonly previousMomDeltaPct: number | null;
  readonly yoyDeltaMinor: number | null;
  readonly yoyDeltaPct: number | null;
  readonly isPeak: boolean;
  readonly isAnomaly: boolean;
  readonly annotation: MonthlyRevenueAnnotation | null;
}

export interface YearOverYearSummary {
  readonly points: readonly YearOverYearPoint[];
  readonly currentYear: string | null;
  readonly previousYear: string | null;
  readonly availableYears: readonly string[];
  /** All distinct prior years strictly earlier than `currentYear` (sorted descending). */
  readonly previousYearOptions: readonly string[];
  readonly hasComparisonYear: boolean;
  readonly currentYearTotalMinor: number;
  readonly previousYearTotalMinor: number;
  readonly overallYoYDeltaMinor: number | null;
  readonly overallYoYDeltaPct: number | null;
  readonly avgCurrentMomPct: number | null;
  readonly avgPreviousMomPct: number | null;
  readonly hasMomGrowthData: boolean;
  readonly peakPoint: YearOverYearPoint | null;
  readonly anomalies: readonly YearOverYearPoint[];
  readonly highlightedPoints: readonly YearOverYearPoint[];
  readonly totalInflowCount: number;
}

export interface QuarterlyGrowthPoint {
  readonly quarterKey: string; // "2025-Q1"
  readonly label: string; // "Q1 2025" or "Q1 '25"
  readonly fullLabel: string; // "Q1 2025 (Jan–Mar)"
  readonly revenueMinor: number;
  readonly revenue: number;
  readonly formattedRevenue: string;
  readonly transactionCount: number;
  readonly qoqDeltaMinor: number | null;
  readonly qoqDeltaPct: number | null;
  readonly vsAvgPct: number | null;
  readonly isPeak: boolean;
  readonly isAnomaly: boolean;
  readonly annotation: MonthlyRevenueAnnotation | null;
}

export interface QuarterlyGrowthSummary {
  readonly points: readonly QuarterlyGrowthPoint[];
  readonly totalRevenueMinor: number;
  readonly averageQuarterlyMinor: number;
  readonly averageQuarterly: number;
  readonly latestQoQDeltaPct: number | null;
  readonly peakQuarter: QuarterlyGrowthPoint | null;
  readonly anomalies: readonly QuarterlyGrowthPoint[];
  readonly highlightedPoints: readonly QuarterlyGrowthPoint[];
  readonly totalInflowCount: number;
}

export interface QuarterlyYoYPoint {
  readonly quarterKey: string; // "Q1".."Q4"
  readonly label: string; // "Q1".."Q4"
  readonly fullLabel: string; // "Q1 (2025 vs 2024)"
  readonly currentRevenueMinor: number;
  readonly currentRevenue: number;
  readonly formattedCurrent: string;
  readonly currentCount: number;
  readonly previousRevenueMinor: number;
  readonly previousRevenue: number;
  readonly formattedPrevious: string;
  readonly previousCount: number;
  readonly yoyDeltaMinor: number | null;
  readonly yoyDeltaPct: number | null;
  readonly isPeak: boolean;
  readonly isAnomaly: boolean;
  readonly annotation: MonthlyRevenueAnnotation | null;
}

export interface QuarterlyYoYSummary {
  readonly points: readonly QuarterlyYoYPoint[];
  readonly currentYear: string | null;
  readonly previousYear: string | null;
  readonly hasComparisonYear: boolean;
  readonly currentYearTotalMinor: number;
  readonly previousYearTotalMinor: number;
  readonly overallYoYDeltaMinor: number | null;
  readonly overallYoYDeltaPct: number | null;
  readonly peakQuarter: QuarterlyYoYPoint | null;
  readonly anomalies: readonly QuarterlyYoYPoint[];
  readonly highlightedPoints: readonly QuarterlyYoYPoint[];
  readonly totalInflowCount: number;
}

export interface CategoryBreakdownPoint {
  readonly categoryKey: string;
  readonly label: string; // Compact axis label
  readonly fullLabel: string; // Full category or revenue stream name
  readonly revenueMinor: number;
  readonly revenue: number;
  readonly formattedRevenue: string;
  readonly transactionCount: number;
  readonly sharePct: number;
  readonly isPeak: boolean;
  readonly isAnomaly: boolean;
  readonly annotation: MonthlyRevenueAnnotation | null;
}

export interface CategoryBreakdownSummary {
  readonly points: readonly CategoryBreakdownPoint[];
  readonly totalRevenueMinor: number;
  readonly groupingBasis: 'category' | 'stream';
  readonly sourceCategoryName: string | null;
  readonly topCategory: CategoryBreakdownPoint | null;
  readonly totalCategoryCount: number;
  readonly anomalies: readonly CategoryBreakdownPoint[];
  readonly highlightedPoints: readonly CategoryBreakdownPoint[];
  readonly totalInflowCount: number;
}

export interface CategoryYoYPoint {
  readonly categoryKey: string;
  readonly label: string;
  readonly fullLabel: string;
  readonly currentRevenueMinor: number;
  readonly currentRevenue: number;
  readonly formattedCurrent: string;
  readonly currentCount: number;
  readonly previousRevenueMinor: number;
  readonly previousRevenue: number;
  readonly formattedPrevious: string;
  readonly previousCount: number;
  readonly sharePct: number;
  readonly yoyDeltaMinor: number | null;
  readonly yoyDeltaPct: number | null;
  readonly isPeak: boolean;
  readonly isAnomaly: boolean;
  readonly annotation: MonthlyRevenueAnnotation | null;
}

export interface CategoryYoYSummary {
  readonly points: readonly CategoryYoYPoint[];
  readonly currentYear: string | null;
  readonly previousYear: string | null;
  readonly hasComparisonYear: boolean;
  readonly groupingBasis: 'category' | 'stream';
  readonly sourceCategoryName: string | null;
  readonly currentYearTotalMinor: number;
  readonly previousYearTotalMinor: number;
  readonly overallYoYDeltaMinor: number | null;
  readonly overallYoYDeltaPct: number | null;
  readonly topCategory: CategoryYoYPoint | null;
  readonly totalCategoryCount: number;
  readonly anomalies: readonly CategoryYoYPoint[];
  readonly highlightedPoints: readonly CategoryYoYPoint[];
  readonly totalInflowCount: number;
}

export interface RevenueChartCsvExport {
  readonly filename: string;
  readonly csv: string;
  readonly rowCount: number;
  readonly viewMode: RevenueChartViewMode;
  readonly metricMode: RevenueMetricMode;
  readonly priorYearOverlay: boolean;
  readonly selectedPriorYear: string | null;
}

export interface MonthlyRevenueChartProps {
  /** Parsed ledger transactions to visualize revenue trends from. */
  transactions: readonly Transaction[];
  /** Optional display name for the active uploaded ledger. */
  datasetName?: string;
  /** Optional currency symbol prefix for compact axis ticks. Defaults to "$". */
  currencySymbol?: string;
  /** Chart height in pixels. Defaults to 280. */
  height?: number;
  /** Controlled active chart view mode. */
  viewMode?: RevenueChartViewMode;
  /** Initial uncontrolled chart view mode. Defaults to 'monthly'. */
  defaultViewMode?: RevenueChartViewMode;
  /** Callback fired when the user switches the chart view toggle. */
  onViewModeChange?: (mode: RevenueChartViewMode) => void;
  /** Controlled display metric ('absolute' revenue vs 'mom_growth' percentage-over-previous-month). */
  metricMode?: RevenueMetricMode;
  /** Initial uncontrolled display metric. Defaults to 'absolute'. */
  defaultMetricMode?: RevenueMetricMode;
  /** Callback fired when the user toggles between absolute revenue and MoM growth rate. */
  onMetricModeChange?: (mode: RevenueMetricMode) => void;
  /** Controlled toggle for overlaying a selected previous year on the bar chart. */
  priorYearOverlay?: boolean;
  /** Initial uncontrolled state for the prior-year overlay toggle. Defaults to false. */
  defaultPriorYearOverlay?: boolean;
  /** Callback fired when the user toggles the prior-year overlay on or off. */
  onPriorYearOverlayChange?: (enabled: boolean) => void;
  /** Controlled previous year (`YYYY`) to overlay against the current year. */
  selectedPriorYear?: string | null;
  /** Initial uncontrolled previous year (`YYYY`) to overlay. Defaults to the latest prior year. */
  defaultSelectedPriorYear?: string | null;
  /** Callback fired when the user chooses a different previous year to overlay. */
  onSelectedPriorYearChange?: (year: string) => void;
  /** Optional callback fired whenever the user exports the currently viewed revenue data as CSV. */
  onExportCsv?: (exported: RevenueChartCsvExport) => void;
  /** Optional pre-selected hovered month key (`YYYY-MM`) for controlled inspection or testing. */
  initialHoveredMonthKey?: string | null;
  /** Optional pre-selected hovered key for any view mode (`YYYY-MM`, `01`..`12`, `YYYY-Q#`, `Q1`..`Q4`, or categoryKey). */
  initialHoveredKey?: string | null;
  /** Optional extra class name on the outer `.fs-chart-section` container. */
  className?: string;
}

function isRevenueInflow(txn: Transaction): boolean {
  return txn.direction === 'in' && !txn.is_transfer && !txn.is_refund;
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

function enumerateQuarterRange(startQKey: string, endQKey: string): string[] {
  const startMatch = /^(\d{4})-Q([1-4])$/.exec(startQKey);
  const endMatch = /^(\d{4})-Q([1-4])$/.exec(endQKey);
  if (!startMatch || !endMatch) return [];

  const startY = Number.parseInt(startMatch[1]!, 10);
  const startQ = Number.parseInt(startMatch[2]!, 10);
  const endY = Number.parseInt(endMatch[1]!, 10);
  const endQ = Number.parseInt(endMatch[2]!, 10);

  const totalQuarters = (endY - startY) * 4 + (endQ - startQ) + 1;
  if (totalQuarters <= 0 || totalQuarters > 16) {
    return [];
  }

  const result: string[] = [];
  let y = startY;
  let q = startQ;
  for (let i = 0; i < totalQuarters; i++) {
    result.push(`${y}-Q${q}`);
    q += 1;
    if (q > 4) {
      q = 1;
      y += 1;
    }
  }
  return result;
}

function formatSignedPct(pct: number): string {
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

function formatSignedMoneyMinor(deltaMinor: number): string {
  const formatted = formatMoneyMinor(Math.abs(deltaMinor));
  if (deltaMinor > 0) return `+${formatted}`;
  if (deltaMinor < 0) return `-${formatted}`;
  return formatted;
}

function truncateAxisLabel(label: string, maxLen = 16): string {
  if (label.length <= maxLen) return label;
  return `${label.slice(0, maxLen - 1).trimEnd()}…`;
}

function resolveAvailableRevenueYears(transactions: readonly Transaction[]): {
  availableYears: readonly string[];
  currentYear: string | null;
  previousYearOptions: readonly string[];
} {
  const yearSet = new Set<string>();
  for (const txn of transactions) {
    const ym = txn.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym) || !isRevenueInflow(txn)) continue;
    yearSet.add(ym.slice(0, 4));
  }
  const availableYears = Array.from(yearSet).sort();
  if (availableYears.length === 0) {
    return { availableYears: [], currentYear: null, previousYearOptions: [] };
  }
  const currentYear = availableYears[availableYears.length - 1]!;
  const previousYearOptions = availableYears.slice(0, -1).reverse();
  return { availableYears, currentYear, previousYearOptions };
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

    if (!isRevenueInflow(txn)) {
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
      avgMomGrowthPct: null,
      latestMomGrowthPct: null,
      bestGrowthMonth: null,
      worstGrowthMonth: null,
      hasMomGrowthData: false,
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
  const growthPoints = points.filter((p) => p.momDeltaPct !== null);
  const avgMomGrowthPct =
    growthPoints.length > 0
      ? Math.round(
          (growthPoints.reduce((acc, p) => acc + (p.momDeltaPct ?? 0), 0) / growthPoints.length) *
            10
        ) / 10
      : null;
  const latestMomGrowthPct =
    growthPoints.length > 0 ? growthPoints[growthPoints.length - 1]!.momDeltaPct : null;
  let bestGrowthMonth: MonthlyRevenuePoint | null = null;
  let worstGrowthMonth: MonthlyRevenuePoint | null = null;
  for (const pt of growthPoints) {
    if (
      bestGrowthMonth === null ||
      (pt.momDeltaPct ?? -Infinity) > (bestGrowthMonth.momDeltaPct ?? -Infinity)
    ) {
      bestGrowthMonth = pt;
    }
    if (
      worstGrowthMonth === null ||
      (pt.momDeltaPct ?? Infinity) < (worstGrowthMonth.momDeltaPct ?? Infinity)
    ) {
      worstGrowthMonth = pt;
    }
  }

  return {
    points,
    totalRevenueMinor,
    averageMonthlyMinor,
    averageMonthly: Math.round(averageMonthlyMinor) / 100,
    peakMonth: peakIdx >= 0 && peakMinor > 0 ? points[peakIdx]! : null,
    avgMomGrowthPct,
    latestMomGrowthPct,
    bestGrowthMonth,
    worstGrowthMonth,
    hasMomGrowthData: growthPoints.length > 0,
    anomalies,
    highlightedPoints,
    totalInflowCount,
  };
}

/**
 * Identifies the month with the highest revenue growth percentage from the
 * active monthly or year-over-year series, returning structured context
 * (growth rate, dollar delta, prior baseline, and plain-language summary).
 */
export function computeHighestGrowthMonthInsight(
  monthlySummary: MonthlyRevenueSummary,
  yoySummary?: YearOverYearSummary,
  options?: {
    useYoYBasis?: boolean;
    metricMode?: RevenueMetricMode;
  }
): HighestGrowthMonthInsight | null {
  const useYoYBasis = Boolean(options?.useYoYBasis);
  const metricMode = options?.metricMode ?? 'absolute';

  const makeDirection = (pct: number): 'up' | 'flat' | 'down' =>
    pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';

  // 1. Year-over-Year comparison (absolute mode) -> highest YoY monthly growth %
  if (
    useYoYBasis &&
    metricMode !== 'mom_growth' &&
    yoySummary &&
    yoySummary.hasComparisonYear &&
    yoySummary.currentYear &&
    yoySummary.previousYear
  ) {
    let bestPt: YearOverYearPoint | null = null;
    for (const pt of yoySummary.points) {
      if (pt.yoyDeltaPct === null) continue;
      if (bestPt === null || pt.yoyDeltaPct > (bestPt.yoyDeltaPct ?? -Infinity)) {
        bestPt = pt;
      }
    }

    if (bestPt && bestPt.yoyDeltaPct !== null) {
      const monthName = FULL_MONTHS[bestPt.monthIndex - 1] ?? bestPt.label;
      const monthLabel = `${monthName} ${yoySummary.currentYear}`;
      const baselineLabel = `${monthName} ${yoySummary.previousYear}`;
      const deltaMinor = bestPt.currentRevenueMinor - bestPt.previousRevenueMinor;
      const formattedDelta = formatSignedMoneyMinor(deltaMinor);
      const direction = makeDirection(bestPt.yoyDeltaPct);
      const narrative =
        direction === 'up'
          ? `Revenue rose ${formattedDelta} year over year, from ${bestPt.formattedPrevious} in ${baselineLabel} to ${bestPt.formattedCurrent} in ${monthLabel}.`
          : direction === 'flat'
            ? `Revenue held steady at ${bestPt.formattedCurrent} compared with ${baselineLabel}.`
            : `Smallest year-over-year decline at ${formattedDelta}, moving from ${bestPt.formattedPrevious} in ${baselineLabel} to ${bestPt.formattedCurrent} in ${monthLabel}.`;

      return {
        basis: 'yoy',
        targetKey: bestPt.monthKey,
        monthLabel,
        shortLabel: bestPt.label,
        growthPct: bestPt.yoyDeltaPct,
        formattedGrowthPct: formatSignedPct(bestPt.yoyDeltaPct),
        revenueMinor: bestPt.currentRevenueMinor,
        formattedRevenue: bestPt.formattedCurrent,
        baselineLabel,
        baselineRevenueMinor: bestPt.previousRevenueMinor,
        formattedBaselineRevenue: bestPt.formattedPrevious,
        deltaMinor,
        formattedDelta,
        direction,
        basisLabel: `${yoySummary.currentYear} vs ${yoySummary.previousYear} YoY`,
        narrative,
      };
    }
  }

  // 2. Year-over-Year view in MoM growth mode -> highest MoM growth % in current year
  if (useYoYBasis && metricMode === 'mom_growth' && yoySummary && yoySummary.currentYear) {
    let bestIdx = -1;
    for (let i = 0; i < yoySummary.points.length; i++) {
      const pct = yoySummary.points[i]!.currentMomDeltaPct;
      if (pct === null) continue;
      if (
        bestIdx === -1 ||
        pct > (yoySummary.points[bestIdx]!.currentMomDeltaPct ?? -Infinity)
      ) {
        bestIdx = i;
      }
    }

    if (bestIdx > 0) {
      const bestPt = yoySummary.points[bestIdx]!;
      const prevPt = yoySummary.points[bestIdx - 1]!;
      if (bestPt.currentMomDeltaPct !== null) {
        const monthName = FULL_MONTHS[bestPt.monthIndex - 1] ?? bestPt.label;
        const prevMonthName = FULL_MONTHS[prevPt.monthIndex - 1] ?? prevPt.label;
        const monthLabel = `${monthName} ${yoySummary.currentYear}`;
        const baselineLabel = `${prevMonthName} ${yoySummary.currentYear}`;
        const deltaMinor = bestPt.currentRevenueMinor - prevPt.currentRevenueMinor;
        const formattedDelta = formatSignedMoneyMinor(deltaMinor);
        const direction = makeDirection(bestPt.currentMomDeltaPct);
        const narrative =
          direction === 'up'
            ? `Revenue rose ${formattedDelta} from ${prevPt.formattedCurrent} in ${baselineLabel} to ${bestPt.formattedCurrent} in ${monthLabel}.`
            : direction === 'flat'
              ? `Revenue held steady at ${bestPt.formattedCurrent} from ${baselineLabel} to ${monthLabel}.`
              : `Smallest monthly decline at ${formattedDelta}, moving from ${prevPt.formattedCurrent} in ${baselineLabel} to ${bestPt.formattedCurrent} in ${monthLabel}.`;

        return {
          basis: 'mom',
          targetKey: bestPt.monthKey,
          monthLabel,
          shortLabel: bestPt.label,
          growthPct: bestPt.currentMomDeltaPct,
          formattedGrowthPct: formatSignedPct(bestPt.currentMomDeltaPct),
          revenueMinor: bestPt.currentRevenueMinor,
          formattedRevenue: bestPt.formattedCurrent,
          baselineLabel,
          baselineRevenueMinor: prevPt.currentRevenueMinor,
          formattedBaselineRevenue: prevPt.formattedCurrent,
          deltaMinor,
          formattedDelta,
          direction,
          basisLabel: `${yoySummary.currentYear} month-over-month`,
          narrative,
        };
      }
    }
  }

  // 3. Default chronological monthly series -> highest MoM growth % across the ledger
  const bestMonth = monthlySummary.bestGrowthMonth;
  if (!bestMonth || bestMonth.momDeltaPct === null) {
    return null;
  }

  const bestIdx = monthlySummary.points.findIndex((pt) => pt.monthKey === bestMonth.monthKey);
  const prevMonth = bestIdx > 0 ? monthlySummary.points[bestIdx - 1]! : null;
  if (!prevMonth) {
    return null;
  }

  const deltaMinor = bestMonth.revenueMinor - prevMonth.revenueMinor;
  const formattedDelta = formatSignedMoneyMinor(deltaMinor);
  const direction = makeDirection(bestMonth.momDeltaPct);
  const narrative =
    direction === 'up'
      ? `Revenue rose ${formattedDelta} from ${prevMonth.formattedRevenue} in ${prevMonth.fullLabel} to ${bestMonth.formattedRevenue} in ${bestMonth.fullLabel}.`
      : direction === 'flat'
        ? `Revenue held steady at ${bestMonth.formattedRevenue} from ${prevMonth.fullLabel} to ${bestMonth.fullLabel}.`
        : `Smallest monthly decline at ${formattedDelta}, moving from ${prevMonth.formattedRevenue} in ${prevMonth.fullLabel} to ${bestMonth.formattedRevenue} in ${bestMonth.fullLabel}.`;

  return {
    basis: 'mom',
    targetKey: bestMonth.monthKey,
    monthLabel: bestMonth.fullLabel,
    shortLabel: bestMonth.label,
    growthPct: bestMonth.momDeltaPct,
    formattedGrowthPct: formatSignedPct(bestMonth.momDeltaPct),
    revenueMinor: bestMonth.revenueMinor,
    formattedRevenue: bestMonth.formattedRevenue,
    baselineLabel: prevMonth.fullLabel,
    baselineRevenueMinor: prevMonth.revenueMinor,
    formattedBaselineRevenue: prevMonth.formattedRevenue,
    deltaMinor,
    formattedDelta,
    direction,
    basisLabel: 'Month-over-month',
    narrative,
  };
}

/**
 * Compares calendar-month revenue side-by-side between the current (latest) fiscal year
 * and a user-selected previous year (defaulting to the most recent prior year in the ledger).
 */
export function computeYearOverYearComparison(
  transactions: readonly Transaction[],
  selectedPreviousYear?: string | null
): YearOverYearSummary {
  const byYearMonth = new Map<string, { minor: number; count: number }>();
  const { availableYears, currentYear, previousYearOptions } =
    resolveAvailableRevenueYears(transactions);

  if (!currentYear) {
    return {
      points: [],
      currentYear: null,
      previousYear: null,
      availableYears: [],
      previousYearOptions: [],
      hasComparisonYear: false,
      currentYearTotalMinor: 0,
      previousYearTotalMinor: 0,
      overallYoYDeltaMinor: null,
      overallYoYDeltaPct: null,
      avgCurrentMomPct: null,
      avgPreviousMomPct: null,
      hasMomGrowthData: false,
      peakPoint: null,
      anomalies: [],
      highlightedPoints: [],
      totalInflowCount: 0,
    };
  }

  const previousYear =
    selectedPreviousYear && previousYearOptions.includes(selectedPreviousYear)
      ? selectedPreviousYear
      : (previousYearOptions[0] ?? null);
  const hasComparisonYear = previousYear !== null;

  let totalInflowCount = 0;
  for (const txn of transactions) {
    const ym = txn.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym) || !isRevenueInflow(txn)) continue;

    const year = ym.slice(0, 4);
    if (year !== currentYear && year !== previousYear) continue;

    const existing = byYearMonth.get(ym) ?? { minor: 0, count: 0 };
    existing.minor += Math.max(0, txn.amount_minor);
    existing.count += 1;
    totalInflowCount += 1;
    byYearMonth.set(ym, existing);
  }

  let minMonth = 12;
  let maxMonth = 1;
  for (const ym of byYearMonth.keys()) {
    const m = Number.parseInt(ym.slice(5, 7), 10);
    if (m >= 1 && m <= 12) {
      if (m < minMonth) minMonth = m;
      if (m > maxMonth) maxMonth = m;
    }
  }

  let currentYearTotalMinor = 0;
  let previousYearTotalMinor = 0;
  let peakMinor = -1;
  let peakIdx = -1;
  let bestGainPct = -Infinity;
  let bestGainIdx = -1;

  const rawPoints: Array<{
    monthIndex: number;
    monthKey: string;
    label: string;
    fullLabel: string;
    currentRevenueMinor: number;
    currentRevenue: number;
    formattedCurrent: string;
    currentCount: number;
    previousRevenueMinor: number;
    previousRevenue: number;
    formattedPrevious: string;
    previousCount: number;
    yoyDeltaMinor: number | null;
    yoyDeltaPct: number | null;
  }> = [];

  for (let m = minMonth; m <= maxMonth; m++) {
    const mm = String(m).padStart(2, '0');
    const curBucket = byYearMonth.get(`${currentYear}-${mm}`) ?? { minor: 0, count: 0 };
    const prevBucket = previousYear
      ? (byYearMonth.get(`${previousYear}-${mm}`) ?? { minor: 0, count: 0 })
      : { minor: 0, count: 0 };

    currentYearTotalMinor += curBucket.minor;
    previousYearTotalMinor += prevBucket.minor;

    const yoyDeltaMinor = hasComparisonYear ? curBucket.minor - prevBucket.minor : null;
    const yoyDeltaPct =
      hasComparisonYear && prevBucket.minor > 0
        ? Math.round(((curBucket.minor - prevBucket.minor) / prevBucket.minor) * 1000) / 10
        : null;

    const idx = rawPoints.length;
    if (curBucket.minor > peakMinor) {
      peakMinor = curBucket.minor;
      peakIdx = idx;
    }
    if (yoyDeltaPct !== null && yoyDeltaPct > bestGainPct && yoyDeltaPct >= 20) {
      bestGainPct = yoyDeltaPct;
      bestGainIdx = idx;
    }

    const shortName = SHORT_MONTHS[m - 1] ?? mm;
    const fullName = FULL_MONTHS[m - 1] ?? mm;

    rawPoints.push({
      monthIndex: m,
      monthKey: mm,
      label: shortName,
      fullLabel: hasComparisonYear
        ? `${fullName} (${currentYear} vs ${previousYear})`
        : `${fullName} ${currentYear}`,
      currentRevenueMinor: curBucket.minor,
      currentRevenue: Math.round(curBucket.minor) / 100,
      formattedCurrent: formatMoneyMinor(curBucket.minor),
      currentCount: curBucket.count,
      previousRevenueMinor: prevBucket.minor,
      previousRevenue: Math.round(prevBucket.minor) / 100,
      formattedPrevious: formatMoneyMinor(prevBucket.minor),
      previousCount: prevBucket.count,
      yoyDeltaMinor,
      yoyDeltaPct,
    });
  }

  const points: YearOverYearPoint[] = rawPoints.map((pt, idx) => {
    const prevPoint = idx > 0 ? rawPoints[idx - 1]! : null;
    const currentMomDeltaPct =
      prevPoint && prevPoint.currentRevenueMinor > 0
        ? Math.round(
            ((pt.currentRevenueMinor - prevPoint.currentRevenueMinor) /
              prevPoint.currentRevenueMinor) *
              1000
          ) / 10
        : null;
    const previousMomDeltaPct =
      hasComparisonYear && prevPoint && prevPoint.previousRevenueMinor > 0
        ? Math.round(
            ((pt.previousRevenueMinor - prevPoint.previousRevenueMinor) /
              prevPoint.previousRevenueMinor) *
              1000
          ) / 10
        : null;

    const isPeak = idx === peakIdx && pt.currentRevenueMinor > 0;
    const isDecline =
      hasComparisonYear &&
      pt.previousRevenueMinor > 0 &&
      pt.yoyDeltaPct !== null &&
      pt.yoyDeltaPct <= -20;
    const isBestGain = hasComparisonYear && idx === bestGainIdx && !isPeak;

    let annotation: MonthlyRevenueAnnotation | null = null;
    let isAnomaly = false;

    if (isPeak) {
      const detailParts: string[] = [];
      if (hasComparisonYear && pt.yoyDeltaPct !== null && pt.yoyDeltaMinor !== null) {
        detailParts.push(
          `${formatSignedPct(pt.yoyDeltaPct)} (${formatSignedMoneyMinor(pt.yoyDeltaMinor)}) vs ${previousYear}`
        );
      } else if (hasComparisonYear && pt.previousRevenueMinor === 0) {
        detailParts.push(`New revenue month vs $0 in ${previousYear}`);
      } else {
        detailParts.push(`Highest calendar month in ${currentYear}`);
      }
      annotation = {
        kind: 'peak',
        shortLabel: 'Peak',
        headline: `Peak ${currentYear} month — ${FULL_MONTHS[pt.monthIndex - 1]}`,
        detail: detailParts.join(' · '),
      };
    } else if (isDecline && pt.yoyDeltaPct !== null && pt.yoyDeltaMinor !== null) {
      isAnomaly = true;
      annotation = {
        kind: 'drop',
        shortLabel: 'YoY Dip',
        headline: `Year-over-year decline — ${FULL_MONTHS[pt.monthIndex - 1]}`,
        detail: `${formatSignedPct(pt.yoyDeltaPct)} (${formatSignedMoneyMinor(pt.yoyDeltaMinor)}) vs ${pt.formattedPrevious} in ${previousYear}`,
      };
    } else if (isBestGain && pt.yoyDeltaPct !== null && pt.yoyDeltaMinor !== null) {
      isAnomaly = true;
      annotation = {
        kind: 'surge',
        shortLabel: 'YoY Surge',
        headline: `Fastest YoY growth — ${FULL_MONTHS[pt.monthIndex - 1]}`,
        detail: `${formatSignedPct(pt.yoyDeltaPct)} (${formatSignedMoneyMinor(pt.yoyDeltaMinor)}) vs ${pt.formattedPrevious} in ${previousYear}`,
      };
    }

    return {
      ...pt,
      currentMomDeltaPct,
      previousMomDeltaPct,
      isPeak,
      isAnomaly,
      annotation,
    };
  });

  const currentMomValues = points
    .map((p) => p.currentMomDeltaPct)
    .filter((v): v is number => v !== null);
  const previousMomValues = points
    .map((p) => p.previousMomDeltaPct)
    .filter((v): v is number => v !== null);
  const avgCurrentMomPct =
    currentMomValues.length > 0
      ? Math.round(
          (currentMomValues.reduce((acc, v) => acc + v, 0) / currentMomValues.length) * 10
        ) / 10
      : null;
  const avgPreviousMomPct =
    previousMomValues.length > 0
      ? Math.round(
          (previousMomValues.reduce((acc, v) => acc + v, 0) / previousMomValues.length) * 10
        ) / 10
      : null;

  const overallYoYDeltaMinor = hasComparisonYear
    ? currentYearTotalMinor - previousYearTotalMinor
    : null;
  const overallYoYDeltaPct =
    hasComparisonYear && previousYearTotalMinor > 0
      ? Math.round(((currentYearTotalMinor - previousYearTotalMinor) / previousYearTotalMinor) * 1000) /
        10
      : null;

  return {
    points,
    currentYear,
    previousYear,
    availableYears,
    previousYearOptions,
    hasComparisonYear,
    currentYearTotalMinor,
    previousYearTotalMinor,
    overallYoYDeltaMinor,
    overallYoYDeltaPct,
    avgCurrentMomPct,
    avgPreviousMomPct,
    hasMomGrowthData: currentMomValues.length > 0 || previousMomValues.length > 0,
    peakPoint: peakIdx >= 0 && peakMinor > 0 ? points[peakIdx]! : null,
    anomalies: points.filter((p) => p.isAnomaly),
    highlightedPoints: points.filter((p) => p.annotation !== null),
    totalInflowCount,
  };
}

/**
 * Aggregates positive revenue inflows by calendar quarter (`YYYY-Q1`..`YYYY-Q4`)
 * and calculates quarter-over-quarter growth percentages and velocity annotations.
 */
export function computeQuarterlyGrowthTrends(
  transactions: readonly Transaction[]
): QuarterlyGrowthSummary {
  const revenueByQuarter = new Map<string, { minor: number; count: number }>();
  const allQuarterKeys = new Set<string>();

  for (const txn of transactions) {
    const ym = txn.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) continue;
    const year = ym.slice(0, 4);
    const month = Number.parseInt(ym.slice(5, 7), 10);
    if (month < 1 || month > 12) continue;
    const q = Math.floor((month - 1) / 3) + 1;
    const qKey = `${year}-Q${q}`;
    allQuarterKeys.add(qKey);

    if (!isRevenueInflow(txn)) continue;
    const existing = revenueByQuarter.get(qKey) ?? { minor: 0, count: 0 };
    existing.minor += Math.max(0, txn.amount_minor);
    existing.count += 1;
    revenueByQuarter.set(qKey, existing);
  }

  if (revenueByQuarter.size === 0) {
    return {
      points: [],
      totalRevenueMinor: 0,
      averageQuarterlyMinor: 0,
      averageQuarterly: 0,
      latestQoQDeltaPct: null,
      peakQuarter: null,
      anomalies: [],
      highlightedPoints: [],
      totalInflowCount: 0,
    };
  }

  const sortedLedgerQuarters = Array.from(allQuarterKeys).sort();
  const contiguousQuarters =
    sortedLedgerQuarters.length >= 2
      ? enumerateQuarterRange(
          sortedLedgerQuarters[0]!,
          sortedLedgerQuarters[sortedLedgerQuarters.length - 1]!
        )
      : [];

  const quarterKeys =
    contiguousQuarters.length > 0
      ? contiguousQuarters
      : Array.from(revenueByQuarter.keys()).sort();

  const compactLabelMode = quarterKeys.length > 6;

  let peakMinor = -1;
  let peakIdx = -1;
  let totalRevenueMinor = 0;
  let totalInflowCount = 0;

  const rawPoints = quarterKeys.map((qKey, idx) => {
    const bucket = revenueByQuarter.get(qKey) ?? { minor: 0, count: 0 };
    totalRevenueMinor += bucket.minor;
    totalInflowCount += bucket.count;
    if (bucket.minor > peakMinor) {
      peakMinor = bucket.minor;
      peakIdx = idx;
    }

    const yearStr = qKey.slice(0, 4);
    const qNum = Number.parseInt(qKey.slice(6, 7), 10) as 1 | 2 | 3 | 4;
    const span = QUARTER_MONTH_SPANS[qNum] ?? '';

    return {
      quarterKey: qKey,
      label: compactLabelMode ? `Q${qNum} '${yearStr.slice(2)}` : `Q${qNum} ${yearStr}`,
      fullLabel: `Q${qNum} ${yearStr} (${span})`,
      revenueMinor: bucket.minor,
      revenue: Math.round(bucket.minor) / 100,
      formattedRevenue: formatMoneyMinor(bucket.minor),
      transactionCount: bucket.count,
    };
  });

  const averageQuarterlyMinor =
    rawPoints.length > 0 ? Math.round(totalRevenueMinor / rawPoints.length) : 0;
  const meanMinor = rawPoints.length > 0 ? totalRevenueMinor / rawPoints.length : 0;
  const formattedAvg = formatMoneyMinor(averageQuarterlyMinor);

  const points: QuarterlyGrowthPoint[] = rawPoints.map((pt, idx) => {
    const prev = idx > 0 ? rawPoints[idx - 1]! : null;
    const qoqDeltaMinor = prev ? pt.revenueMinor - prev.revenueMinor : null;
    const qoqDeltaPct =
      prev && prev.revenueMinor > 0
        ? Math.round(((pt.revenueMinor - prev.revenueMinor) / prev.revenueMinor) * 1000) / 10
        : null;
    const vsAvgPct =
      meanMinor > 0
        ? Math.round(((pt.revenueMinor - meanMinor) / meanMinor) * 1000) / 10
        : null;

    const isPeak = idx === peakIdx && pt.revenueMinor > 0;
    const hasMultiple = rawPoints.length >= 2;
    const isZeroGap = hasMultiple && pt.revenueMinor === 0 && meanMinor > 0;
    const isContraction =
      hasMultiple && !isZeroGap && qoqDeltaPct !== null && qoqDeltaPct <= -15;
    const isAcceleration =
      hasMultiple && qoqDeltaPct !== null && qoqDeltaPct >= 25 && pt.revenueMinor > 0;

    let annotation: MonthlyRevenueAnnotation | null = null;
    let isAnomaly = false;

    if (isPeak) {
      const detailParts: string[] = [];
      if (qoqDeltaPct !== null) {
        detailParts.push(`${formatSignedPct(qoqDeltaPct)} QoQ`);
      }
      if (vsAvgPct !== null && vsAvgPct > 0) {
        detailParts.push(`${formatSignedPct(vsAvgPct)} above ${formattedAvg} quarterly avg`);
      }
      if (isAcceleration) {
        isAnomaly = true;
      }
      annotation = {
        kind: 'peak',
        shortLabel: 'Peak',
        headline: `Peak revenue quarter — ${pt.fullLabel}`,
        detail:
          detailParts.length > 0
            ? detailParts.join(' · ')
            : `Highest quarterly revenue in ledger (${pt.formattedRevenue})`,
      };
    } else if (isZeroGap) {
      isAnomaly = true;
      annotation = {
        kind: 'drop',
        shortLabel: 'Dip',
        headline: `Zero-revenue quarter — ${pt.fullLabel}`,
        detail: `No inflows recorded · -100.0% below ${formattedAvg} quarterly avg`,
      };
    } else if (isContraction && qoqDeltaPct !== null && qoqDeltaMinor !== null) {
      isAnomaly = true;
      annotation = {
        kind: 'drop',
        shortLabel: 'Slowdown',
        headline: `Quarterly contraction — ${pt.fullLabel}`,
        detail: `${formatSignedPct(qoqDeltaPct)} (${formatSignedMoneyMinor(qoqDeltaMinor)}) vs prior quarter`,
      };
    } else if (isAcceleration && qoqDeltaPct !== null && qoqDeltaMinor !== null) {
      isAnomaly = true;
      annotation = {
        kind: 'surge',
        shortLabel: 'Surge',
        headline: `Quarterly acceleration — ${pt.fullLabel}`,
        detail: `${formatSignedPct(qoqDeltaPct)} (${formatSignedMoneyMinor(qoqDeltaMinor)}) vs prior quarter`,
      };
    }

    return {
      ...pt,
      qoqDeltaMinor,
      qoqDeltaPct,
      vsAvgPct,
      isPeak,
      isAnomaly,
      annotation,
    };
  });

  let latestQoQDeltaPct: number | null = null;
  for (let i = points.length - 1; i >= 0; i--) {
    if (points[i]!.qoqDeltaPct !== null) {
      latestQoQDeltaPct = points[i]!.qoqDeltaPct;
      break;
    }
  }

  return {
    points,
    totalRevenueMinor,
    averageQuarterlyMinor,
    averageQuarterly: Math.round(averageQuarterlyMinor) / 100,
    latestQoQDeltaPct,
    peakQuarter: peakIdx >= 0 && peakMinor > 0 ? points[peakIdx]! : null,
    anomalies: points.filter((p) => p.isAnomaly),
    highlightedPoints: points.filter((p) => p.annotation !== null),
    totalInflowCount,
  };
}

/**
 * Overlays calendar quarters (`Q1`..`Q4`) of the current fiscal year against a
 * selected previous year for a Prior Year vs Current Year quarterly comparison.
 */
export function computeQuarterlyYoYOverlay(
  transactions: readonly Transaction[],
  selectedPreviousYear?: string | null
): QuarterlyYoYSummary {
  const { currentYear, previousYearOptions } = resolveAvailableRevenueYears(transactions);
  if (!currentYear) {
    return {
      points: [],
      currentYear: null,
      previousYear: null,
      hasComparisonYear: false,
      currentYearTotalMinor: 0,
      previousYearTotalMinor: 0,
      overallYoYDeltaMinor: null,
      overallYoYDeltaPct: null,
      peakQuarter: null,
      anomalies: [],
      highlightedPoints: [],
      totalInflowCount: 0,
    };
  }

  const previousYear =
    selectedPreviousYear && previousYearOptions.includes(selectedPreviousYear)
      ? selectedPreviousYear
      : (previousYearOptions[0] ?? null);
  const hasComparisonYear = previousYear !== null;

  const byYearQuarter = new Map<string, { minor: number; count: number }>();
  let totalInflowCount = 0;

  for (const txn of transactions) {
    const ym = txn.date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym) || !isRevenueInflow(txn)) continue;
    const year = ym.slice(0, 4);
    if (year !== currentYear && year !== previousYear) continue;
    const month = Number.parseInt(ym.slice(5, 7), 10);
    if (month < 1 || month > 12) continue;
    const q = Math.floor((month - 1) / 3) + 1;
    const key = `${year}-Q${q}`;
    const existing = byYearQuarter.get(key) ?? { minor: 0, count: 0 };
    existing.minor += Math.max(0, txn.amount_minor);
    existing.count += 1;
    totalInflowCount += 1;
    byYearQuarter.set(key, existing);
  }

  let minQ = 4;
  let maxQ = 1;
  for (const key of byYearQuarter.keys()) {
    const q = Number.parseInt(key.slice(6, 7), 10);
    if (q >= 1 && q <= 4) {
      if (q < minQ) minQ = q;
      if (q > maxQ) maxQ = q;
    }
  }

  let currentYearTotalMinor = 0;
  let previousYearTotalMinor = 0;
  let peakMinor = -1;
  let peakIdx = -1;

  const rawPoints: Array<{
    quarterKey: string;
    label: string;
    fullLabel: string;
    currentRevenueMinor: number;
    currentRevenue: number;
    formattedCurrent: string;
    currentCount: number;
    previousRevenueMinor: number;
    previousRevenue: number;
    formattedPrevious: string;
    previousCount: number;
    yoyDeltaMinor: number | null;
    yoyDeltaPct: number | null;
  }> = [];

  for (let q = minQ; q <= maxQ; q++) {
    const qNum = q as 1 | 2 | 3 | 4;
    const curBucket = byYearQuarter.get(`${currentYear}-Q${qNum}`) ?? { minor: 0, count: 0 };
    const prevBucket = previousYear
      ? (byYearQuarter.get(`${previousYear}-Q${qNum}`) ?? { minor: 0, count: 0 })
      : { minor: 0, count: 0 };

    currentYearTotalMinor += curBucket.minor;
    previousYearTotalMinor += prevBucket.minor;

    const yoyDeltaMinor = hasComparisonYear ? curBucket.minor - prevBucket.minor : null;
    const yoyDeltaPct =
      hasComparisonYear && prevBucket.minor > 0
        ? Math.round(((curBucket.minor - prevBucket.minor) / prevBucket.minor) * 1000) / 10
        : null;

    const idx = rawPoints.length;
    if (curBucket.minor > peakMinor) {
      peakMinor = curBucket.minor;
      peakIdx = idx;
    }

    rawPoints.push({
      quarterKey: `Q${qNum}`,
      label: `Q${qNum}`,
      fullLabel: hasComparisonYear
        ? `Q${qNum} (${QUARTER_MONTH_SPANS[qNum]}) — ${currentYear} vs ${previousYear}`
        : `Q${qNum} ${currentYear} (${QUARTER_MONTH_SPANS[qNum]})`,
      currentRevenueMinor: curBucket.minor,
      currentRevenue: Math.round(curBucket.minor) / 100,
      formattedCurrent: formatMoneyMinor(curBucket.minor),
      currentCount: curBucket.count,
      previousRevenueMinor: prevBucket.minor,
      previousRevenue: Math.round(prevBucket.minor) / 100,
      formattedPrevious: formatMoneyMinor(prevBucket.minor),
      previousCount: prevBucket.count,
      yoyDeltaMinor,
      yoyDeltaPct,
    });
  }

  const points: QuarterlyYoYPoint[] = rawPoints.map((pt, idx) => {
    const isPeak = idx === peakIdx && pt.currentRevenueMinor > 0;
    const isDecline =
      hasComparisonYear &&
      pt.previousRevenueMinor > 0 &&
      pt.yoyDeltaPct !== null &&
      pt.yoyDeltaPct <= -15;
    const isSurge =
      hasComparisonYear && pt.yoyDeltaPct !== null && pt.yoyDeltaPct >= 25 && !isPeak;

    let annotation: MonthlyRevenueAnnotation | null = null;
    let isAnomaly = false;

    if (isPeak) {
      annotation = {
        kind: 'peak',
        shortLabel: 'Peak',
        headline: `Peak ${currentYear} quarter — ${pt.label}`,
        detail:
          hasComparisonYear && pt.yoyDeltaPct !== null && pt.yoyDeltaMinor !== null
            ? `${formatSignedPct(pt.yoyDeltaPct)} (${formatSignedMoneyMinor(pt.yoyDeltaMinor)}) vs ${previousYear}`
            : `Highest quarterly revenue in ${currentYear}`,
      };
    } else if (isDecline && pt.yoyDeltaPct !== null && pt.yoyDeltaMinor !== null) {
      isAnomaly = true;
      annotation = {
        kind: 'drop',
        shortLabel: 'YoY Dip',
        headline: `Quarterly YoY decline — ${pt.label}`,
        detail: `${formatSignedPct(pt.yoyDeltaPct)} (${formatSignedMoneyMinor(pt.yoyDeltaMinor)}) vs ${pt.formattedPrevious} in ${previousYear}`,
      };
    } else if (isSurge && pt.yoyDeltaPct !== null && pt.yoyDeltaMinor !== null) {
      isAnomaly = true;
      annotation = {
        kind: 'surge',
        shortLabel: 'YoY Surge',
        headline: `Quarterly YoY surge — ${pt.label}`,
        detail: `${formatSignedPct(pt.yoyDeltaPct)} (${formatSignedMoneyMinor(pt.yoyDeltaMinor)}) vs ${pt.formattedPrevious} in ${previousYear}`,
      };
    }

    return {
      ...pt,
      isPeak,
      isAnomaly,
      annotation,
    };
  });

  const overallYoYDeltaMinor = hasComparisonYear
    ? currentYearTotalMinor - previousYearTotalMinor
    : null;
  const overallYoYDeltaPct =
    hasComparisonYear && previousYearTotalMinor > 0
      ? Math.round(((currentYearTotalMinor - previousYearTotalMinor) / previousYearTotalMinor) * 1000) /
        10
      : null;

  return {
    points,
    currentYear,
    previousYear,
    hasComparisonYear,
    currentYearTotalMinor,
    previousYearTotalMinor,
    overallYoYDeltaMinor,
    overallYoYDeltaPct,
    peakQuarter: peakIdx >= 0 && peakMinor > 0 ? points[peakIdx]! : null,
    anomalies: points.filter((p) => p.isAnomaly),
    highlightedPoints: points.filter((p) => p.annotation !== null),
    totalInflowCount,
  };
}

/**
 * Breaks down positive revenue inflows by category (`category_label` or canonical
 * category). When all revenue inflows share a single generic category (e.g. "Income"
 * or "Revenue & ARR") and multiple revenue counterparties exist, transparently breaks
 * down inflows by revenue stream (`merchant`) so the breakdown stays informative.
 */
export function computeCategoryRevenueBreakdown(
  transactions: readonly Transaction[]
): CategoryBreakdownSummary {
  const inflows = transactions.filter(isRevenueInflow);
  if (inflows.length === 0) {
    return {
      points: [],
      totalRevenueMinor: 0,
      groupingBasis: 'category',
      sourceCategoryName: null,
      topCategory: null,
      totalCategoryCount: 0,
      anomalies: [],
      highlightedPoints: [],
      totalInflowCount: 0,
    };
  }

  const categoryBuckets = new Map<string, { label: string; minor: number; count: number }>();
  let totalRevenueMinor = 0;

  for (const txn of inflows) {
    const label =
      txn.category_label?.trim() || CATEGORY_LABELS[txn.category] || txn.category || 'Income';
    const key = label.toLowerCase();
    const existing = categoryBuckets.get(key) ?? { label, minor: 0, count: 0 };
    const amt = Math.max(0, txn.amount_minor);
    existing.minor += amt;
    existing.count += 1;
    totalRevenueMinor += amt;
    categoryBuckets.set(key, existing);
  }

  let groupingBasis: 'category' | 'stream' = 'category';
  let sourceCategoryName: string | null = null;
  let activeBuckets = categoryBuckets;

  if (categoryBuckets.size === 1) {
    const onlyCategory = Array.from(categoryBuckets.values())[0]!;
    const streamBuckets = new Map<string, { label: string; minor: number; count: number }>();
    for (const txn of inflows) {
      const label = txn.merchant?.trim() || onlyCategory.label;
      const key = label.toLowerCase();
      const existing = streamBuckets.get(key) ?? { label, minor: 0, count: 0 };
      existing.minor += Math.max(0, txn.amount_minor);
      existing.count += 1;
      streamBuckets.set(key, existing);
    }

    if (streamBuckets.size >= 2) {
      groupingBasis = 'stream';
      sourceCategoryName = onlyCategory.label;
      activeBuckets = streamBuckets;
    }
  }

  const sorted = Array.from(activeBuckets.entries())
    .map(([key, bucket]) => ({ key, ...bucket }))
    .sort((a, b) => b.minor - a.minor || a.label.localeCompare(b.label));

  const totalCategoryCount = sorted.length;
  const maxVisibleBars = 8;
  const collapsed =
    sorted.length > maxVisibleBars
      ? [
          ...sorted.slice(0, maxVisibleBars - 1),
          sorted.slice(maxVisibleBars - 1).reduce(
            (acc, item) => ({
              key: '__other__',
              label: 'Other',
              minor: acc.minor + item.minor,
              count: acc.count + item.count,
            }),
            { key: '__other__', label: 'Other', minor: 0, count: 0 }
          ),
        ]
      : sorted;

  const points: CategoryBreakdownPoint[] = collapsed.map((bucket, idx) => {
    const sharePct =
      totalRevenueMinor > 0 ? Math.round((bucket.minor / totalRevenueMinor) * 1000) / 10 : 0;
    const isPeak = idx === 0 && bucket.minor > 0;
    const isConcentrationAnomaly = isPeak && collapsed.length >= 2 && sharePct >= 65;
    const isSmallTail =
      !isPeak && bucket.key !== '__other__' && collapsed.length >= 3 && sharePct < 5;

    let annotation: MonthlyRevenueAnnotation | null = null;
    let isAnomaly = false;

    if (isPeak) {
      isAnomaly = isConcentrationAnomaly;
      annotation = {
        kind: 'peak',
        shortLabel: isConcentrationAnomaly ? 'Top · High Share' : 'Top',
        headline:
          groupingBasis === 'stream'
            ? `Top revenue stream — ${bucket.label}`
            : `Top revenue category — ${bucket.label}`,
        detail: `${sharePct.toFixed(1)}% of total revenue · ${bucket.count.toLocaleString('en-US')} ${
          bucket.count === 1 ? 'inflow' : 'inflows'
        }${isConcentrationAnomaly ? ' · high concentration' : ''}`,
      };
    } else if (isSmallTail) {
      isAnomaly = true;
      annotation = {
        kind: 'drop',
        shortLabel: 'Small Share',
        headline: `Minor revenue contributor — ${bucket.label}`,
        detail: `${sharePct.toFixed(1)}% of total revenue · ${bucket.count.toLocaleString('en-US')} ${
          bucket.count === 1 ? 'inflow' : 'inflows'
        }`,
      };
    }

    return {
      categoryKey: bucket.key,
      label: truncateAxisLabel(bucket.label, 16),
      fullLabel: bucket.label,
      revenueMinor: bucket.minor,
      revenue: Math.round(bucket.minor) / 100,
      formattedRevenue: formatMoneyMinor(bucket.minor),
      transactionCount: bucket.count,
      sharePct,
      isPeak,
      isAnomaly,
      annotation,
    };
  });

  return {
    points,
    totalRevenueMinor,
    groupingBasis,
    sourceCategoryName,
    topCategory: points[0] ?? null,
    totalCategoryCount,
    anomalies: points.filter((p) => p.isAnomaly),
    highlightedPoints: points.filter((p) => p.annotation !== null),
    totalInflowCount: inflows.length,
  };
}

/**
 * Overlays category (or revenue stream) revenue totals for the current year against
 * a selected previous year.
 */
export function computeCategoryYoYOverlay(
  transactions: readonly Transaction[],
  selectedPreviousYear?: string | null
): CategoryYoYSummary {
  const { currentYear, previousYearOptions } = resolveAvailableRevenueYears(transactions);
  if (!currentYear) {
    return {
      points: [],
      currentYear: null,
      previousYear: null,
      hasComparisonYear: false,
      groupingBasis: 'category',
      sourceCategoryName: null,
      currentYearTotalMinor: 0,
      previousYearTotalMinor: 0,
      overallYoYDeltaMinor: null,
      overallYoYDeltaPct: null,
      topCategory: null,
      totalCategoryCount: 0,
      anomalies: [],
      highlightedPoints: [],
      totalInflowCount: 0,
    };
  }

  const previousYear =
    selectedPreviousYear && previousYearOptions.includes(selectedPreviousYear)
      ? selectedPreviousYear
      : (previousYearOptions[0] ?? null);
  const hasComparisonYear = previousYear !== null;

  const relevantInflows = transactions.filter((txn) => {
    if (!isRevenueInflow(txn)) return false;
    const year = txn.date.slice(0, 4);
    return year === currentYear || year === previousYear;
  });

  const distinctCatLabels = new Set<string>();
  for (const txn of relevantInflows) {
    distinctCatLabels.add(
      txn.category_label?.trim() || CATEGORY_LABELS[txn.category] || txn.category || 'Income'
    );
  }

  let groupingBasis: 'category' | 'stream' = 'category';
  let sourceCategoryName: string | null = null;
  if (distinctCatLabels.size === 1) {
    const onlyCategory = Array.from(distinctCatLabels)[0]!;
    const distinctMerchants = new Set(
      relevantInflows.map((t) => t.merchant?.trim() || onlyCategory)
    );
    if (distinctMerchants.size >= 2) {
      groupingBasis = 'stream';
      sourceCategoryName = onlyCategory;
    }
  }

  const buckets = new Map<
    string,
    {
      label: string;
      curMinor: number;
      curCount: number;
      prevMinor: number;
      prevCount: number;
    }
  >();

  let currentYearTotalMinor = 0;
  let previousYearTotalMinor = 0;

  for (const txn of relevantInflows) {
    const label =
      groupingBasis === 'stream'
        ? txn.merchant?.trim() || sourceCategoryName || 'Income'
        : txn.category_label?.trim() || CATEGORY_LABELS[txn.category] || txn.category || 'Income';
    const key = label.toLowerCase();
    const bucket = buckets.get(key) ?? {
      label,
      curMinor: 0,
      curCount: 0,
      prevMinor: 0,
      prevCount: 0,
    };
    const amt = Math.max(0, txn.amount_minor);
    if (txn.date.slice(0, 4) === currentYear) {
      bucket.curMinor += amt;
      bucket.curCount += 1;
      currentYearTotalMinor += amt;
    } else if (txn.date.slice(0, 4) === previousYear) {
      bucket.prevMinor += amt;
      bucket.prevCount += 1;
      previousYearTotalMinor += amt;
    }
    buckets.set(key, bucket);
  }

  const sorted = Array.from(buckets.entries())
    .map(([key, b]) => ({ key, ...b }))
    .sort((a, b) => b.curMinor - a.curMinor || b.prevMinor - a.prevMinor || a.label.localeCompare(b.label));

  const totalCategoryCount = sorted.length;
  const maxVisibleBars = 8;
  const collapsed =
    sorted.length > maxVisibleBars
      ? [
          ...sorted.slice(0, maxVisibleBars - 1),
          sorted.slice(maxVisibleBars - 1).reduce(
            (acc, item) => ({
              key: '__other__',
              label: 'Other',
              curMinor: acc.curMinor + item.curMinor,
              curCount: acc.curCount + item.curCount,
              prevMinor: acc.prevMinor + item.prevMinor,
              prevCount: acc.prevCount + item.prevCount,
            }),
            {
              key: '__other__',
              label: 'Other',
              curMinor: 0,
              curCount: 0,
              prevMinor: 0,
              prevCount: 0,
            }
          ),
        ]
      : sorted;

  const points: CategoryYoYPoint[] = collapsed.map((bucket, idx) => {
    const sharePct =
      currentYearTotalMinor > 0
        ? Math.round((bucket.curMinor / currentYearTotalMinor) * 1000) / 10
        : 0;
    const yoyDeltaMinor = hasComparisonYear ? bucket.curMinor - bucket.prevMinor : null;
    const yoyDeltaPct =
      hasComparisonYear && bucket.prevMinor > 0
        ? Math.round(((bucket.curMinor - bucket.prevMinor) / bucket.prevMinor) * 1000) / 10
        : null;

    const isPeak = idx === 0 && bucket.curMinor > 0;
    const isDecline =
      hasComparisonYear && bucket.prevMinor > 0 && yoyDeltaPct !== null && yoyDeltaPct <= -15;
    const isSurge =
      hasComparisonYear && yoyDeltaPct !== null && yoyDeltaPct >= 25 && !isPeak;

    let annotation: MonthlyRevenueAnnotation | null = null;
    let isAnomaly = false;

    if (isPeak) {
      annotation = {
        kind: 'peak',
        shortLabel: 'Top',
        headline:
          groupingBasis === 'stream'
            ? `Top ${currentYear} stream — ${bucket.label}`
            : `Top ${currentYear} category — ${bucket.label}`,
        detail:
          hasComparisonYear && yoyDeltaPct !== null && yoyDeltaMinor !== null
            ? `${sharePct.toFixed(1)}% share · ${formatSignedPct(yoyDeltaPct)} (${formatSignedMoneyMinor(yoyDeltaMinor)}) vs ${previousYear}`
            : `${sharePct.toFixed(1)}% of ${currentYear} revenue`,
      };
    } else if (isDecline && yoyDeltaPct !== null && yoyDeltaMinor !== null) {
      isAnomaly = true;
      annotation = {
        kind: 'drop',
        shortLabel: 'YoY Dip',
        headline: `Category decline — ${bucket.label}`,
        detail: `${formatSignedPct(yoyDeltaPct)} (${formatSignedMoneyMinor(yoyDeltaMinor)}) vs ${formatMoneyMinor(bucket.prevMinor)} in ${previousYear}`,
      };
    } else if (isSurge && yoyDeltaPct !== null && yoyDeltaMinor !== null) {
      isAnomaly = true;
      annotation = {
        kind: 'surge',
        shortLabel: 'YoY Surge',
        headline: `Category expansion — ${bucket.label}`,
        detail: `${formatSignedPct(yoyDeltaPct)} (${formatSignedMoneyMinor(yoyDeltaMinor)}) vs ${formatMoneyMinor(bucket.prevMinor)} in ${previousYear}`,
      };
    }

    return {
      categoryKey: bucket.key,
      label: truncateAxisLabel(bucket.label, 16),
      fullLabel: bucket.label,
      currentRevenueMinor: bucket.curMinor,
      currentRevenue: Math.round(bucket.curMinor) / 100,
      formattedCurrent: formatMoneyMinor(bucket.curMinor),
      currentCount: bucket.curCount,
      previousRevenueMinor: bucket.prevMinor,
      previousRevenue: Math.round(bucket.prevMinor) / 100,
      formattedPrevious: formatMoneyMinor(bucket.prevMinor),
      previousCount: bucket.prevCount,
      sharePct,
      yoyDeltaMinor,
      yoyDeltaPct,
      isPeak,
      isAnomaly,
      annotation,
    };
  });

  const overallYoYDeltaMinor = hasComparisonYear
    ? currentYearTotalMinor - previousYearTotalMinor
    : null;
  const overallYoYDeltaPct =
    hasComparisonYear && previousYearTotalMinor > 0
      ? Math.round(((currentYearTotalMinor - previousYearTotalMinor) / previousYearTotalMinor) * 1000) /
        10
      : null;

  return {
    points,
    currentYear,
    previousYear,
    hasComparisonYear,
    groupingBasis,
    sourceCategoryName,
    currentYearTotalMinor,
    previousYearTotalMinor,
    overallYoYDeltaMinor,
    overallYoYDeltaPct,
    topCategory: points[0] ?? null,
    totalCategoryCount,
    anomalies: points.filter((p) => p.isAnomaly),
    highlightedPoints: points.filter((p) => p.annotation !== null),
    totalInflowCount: relevantInflows.length,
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

function formatCompactAxisPercent(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0%';
  const rounded = Number.isInteger(value) ? value.toString() : value.toFixed(1);
  return value > 0 ? `+${rounded}%` : `${rounded}%`;
}

interface MonthlyTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: MonthlyRevenuePoint }>;
  metricMode?: RevenueMetricMode;
}

function RevenueTooltip({ active, payload, metricMode = 'absolute' }: MonthlyTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const isMom = metricMode === 'mom_growth';
  const deltaLabel =
    point.momDeltaPct !== null
      ? `${formatSignedPct(point.momDeltaPct)} vs prior month`
      : 'No prior-month baseline';
  const avgLabel =
    point.vsAvgPct !== null ? `${formatSignedPct(point.vsAvgPct)} vs monthly avg` : null;

  return (
    <div className="fs-chart-tooltip">
      <div className="fs-chart-tooltip-month">
        {point.fullLabel}
        {point.annotation ? ` · ${point.annotation.shortLabel}` : ''}
      </div>
      <div className="fs-chart-tooltip-val">
        {isMom
          ? point.momDeltaPct !== null
            ? formatSignedPct(point.momDeltaPct)
            : 'No baseline'
          : point.formattedRevenue}
      </div>
      {isMom ? (
        <div className="fs-chart-tooltip-meta">Revenue: {point.formattedRevenue}</div>
      ) : null}
      <div className="fs-chart-tooltip-meta">
        {point.transactionCount.toLocaleString('en-US')}{' '}
        {point.transactionCount === 1 ? 'revenue inflow' : 'revenue inflows'}
      </div>
      {!isMom && point.momDeltaPct !== null ? (
        <div className="fs-chart-tooltip-meta">{deltaLabel}</div>
      ) : null}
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

interface YoYTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{
    payload?: YearOverYearPoint | QuarterlyYoYPoint | CategoryYoYPoint;
  }>;
  currentYear: string | null;
  previousYear: string | null;
  metricMode?: RevenueMetricMode;
}

function YearOverYearTooltip({
  active,
  payload,
  currentYear,
  previousYear,
  metricMode = 'absolute',
}: YoYTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const isMom = metricMode === 'mom_growth' && 'currentMomDeltaPct' in point;

  return (
    <div className="fs-chart-tooltip">
      <div className="fs-chart-tooltip-month">
        {point.fullLabel}
        {point.annotation ? ` · ${point.annotation.shortLabel}` : ''}
      </div>
      <div className="fs-chart-tooltip-val">
        {isMom
          ? point.currentMomDeltaPct !== null
            ? formatSignedPct(point.currentMomDeltaPct)
            : 'No baseline'
          : point.formattedCurrent}
      </div>
      {isMom ? (
        <>
          <div className="fs-chart-tooltip-meta">
            Current Year ({currentYear}) MoM:{' '}
            {point.currentMomDeltaPct !== null
              ? formatSignedPct(point.currentMomDeltaPct)
              : 'No baseline'}{' '}
            ({point.formattedCurrent})
          </div>
          {previousYear ? (
            <div className="fs-chart-tooltip-meta">
              Prior Year ({previousYear}) MoM:{' '}
              {point.previousMomDeltaPct !== null
                ? formatSignedPct(point.previousMomDeltaPct)
                : 'No baseline'}{' '}
              ({point.formattedPrevious})
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="fs-chart-tooltip-meta">
            Current Year ({currentYear}): {point.formattedCurrent} ({point.currentCount}{' '}
            {point.currentCount === 1 ? 'inflow' : 'inflows'})
          </div>
          {previousYear ? (
            <div className="fs-chart-tooltip-meta">
              Prior Year ({previousYear}): {point.formattedPrevious} ({point.previousCount}{' '}
              {point.previousCount === 1 ? 'inflow' : 'inflows'})
            </div>
          ) : null}
        </>
      )}
      {point.yoyDeltaPct !== null && point.yoyDeltaMinor !== null ? (
        <div className="fs-chart-tooltip-meta">
          YoY variance: {formatSignedPct(point.yoyDeltaPct)} ({formatSignedMoneyMinor(point.yoyDeltaMinor)})
        </div>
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

interface QuarterlyTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: QuarterlyGrowthPoint }>;
}

function QuarterlyTooltip({ active, payload }: QuarterlyTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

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
      {point.qoqDeltaPct !== null && point.qoqDeltaMinor !== null ? (
        <div className="fs-chart-tooltip-meta">
          QoQ: {formatSignedPct(point.qoqDeltaPct)} ({formatSignedMoneyMinor(point.qoqDeltaMinor)})
        </div>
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

interface CategoryTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: CategoryBreakdownPoint }>;
}

function CategoryTooltip({ active, payload }: CategoryTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="fs-chart-tooltip">
      <div className="fs-chart-tooltip-month">
        {point.fullLabel}
        {point.annotation ? ` · ${point.annotation.shortLabel}` : ''}
      </div>
      <div className="fs-chart-tooltip-val">{point.formattedRevenue}</div>
      <div className="fs-chart-tooltip-meta">
        {point.sharePct.toFixed(1)}% of total revenue
      </div>
      <div className="fs-chart-tooltip-meta">
        {point.transactionCount.toLocaleString('en-US')}{' '}
        {point.transactionCount === 1 ? 'revenue inflow' : 'revenue inflows'}
      </div>
      {point.annotation ? (
        <div className="fs-chart-tooltip-callout">
          <span className="fs-chart-tooltip-callout-title">{point.annotation.headline}</span>
          <span className="fs-chart-tooltip-callout-detail">{point.annotation.detail}</span>
        </div>
      ) : null}
    </div>
  );
}

function AnnotationIcon({ kind }: { kind?: RevenueAnnotationKind }) {
  if (kind === 'drop') {
    return (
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
    );
  }
  return (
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
  );
}

function escapeCsvTextCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatCsvMinorDecimal(amountMinor: number): string {
  return (amountMinor / 100).toFixed(2);
}

function formatCsvOptionalPct(pct: number | null): string {
  return pct !== null ? pct.toFixed(1) : '';
}

function formatCsvOptionalMinorDecimal(deltaMinor: number | null): string {
  return deltaMinor !== null ? (deltaMinor / 100).toFixed(2) : '';
}

function sanitizeCsvFilenameSlug(datasetName?: string): string {
  if (!datasetName) return 'revenue';
  const withoutExt = datasetName.replace(/\.(csv|xlsx|xls|json|tsv)$/i, '');
  const slug = withoutExt
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'revenue';
}

function serializeCsvRows(
  headers: readonly string[],
  rows: readonly (readonly { value: string; numeric?: boolean }[])[]
): string {
  const headerLine = headers.map((h) => escapeCsvTextCell(h)).join(',');
  const dataLines = rows.map((row) =>
    row
      .map((cell) => (cell.numeric ? cell.value : escapeCsvTextCell(cell.value)))
      .join(',')
  );
  return [headerLine, ...dataLines].join('\n');
}

export interface BuildRevenueChartCsvParams {
  transactions: readonly Transaction[];
  viewMode: RevenueChartViewMode;
  metricMode?: RevenueMetricMode;
  priorYearOverlay?: boolean;
  selectedPriorYear?: string | null;
  datasetName?: string;
}

/**
 * Builds an RFC-4180 CSV export payload matching the exact chart view, display
 * metric (absolute revenue vs. MoM growth %), active filters, and optional
 * Prior Year vs Current Year overlay currently displayed.
 */
export function buildRevenueChartCsv({
  transactions,
  viewMode,
  metricMode = 'absolute',
  priorYearOverlay = false,
  selectedPriorYear = null,
  datasetName,
}: BuildRevenueChartCsvParams): RevenueChartCsvExport {
  const baseSlug = sanitizeCsvFilenameSlug(datasetName);
  const yoySummary = computeYearOverYearComparison(transactions, selectedPriorYear);
  const canOverlay = yoySummary.previousYearOptions.length > 0;
  const effectiveOverlay = canOverlay && (viewMode === 'yoy' || priorYearOverlay);
  const resolvedPriorYear = effectiveOverlay ? yoySummary.previousYear : null;
  const effectiveMetricMode: RevenueMetricMode =
    viewMode === 'monthly' || viewMode === 'yoy' ? metricMode : 'absolute';
  const isMomMode = effectiveMetricMode === 'mom_growth';

  if (viewMode === 'yoy' || (viewMode === 'monthly' && effectiveOverlay)) {
    const curYear = yoySummary.currentYear ?? 'Current';
    const prevYear = yoySummary.previousYear;
    if (yoySummary.hasComparisonYear && prevYear) {
      if (isMomMode) {
        const headers = [
          'Month',
          `Current Year (${curYear}) MoM Growth (%)`,
          `Current Year (${curYear}) Revenue`,
          `Prior Year (${prevYear}) MoM Growth (%)`,
          `Prior Year (${prevYear}) Revenue`,
          'YoY Change (%)',
          'Annotation',
        ];
        const rows = yoySummary.points.map((pt) => [
          { value: FULL_MONTHS[pt.monthIndex - 1] ?? pt.label },
          { value: formatCsvOptionalPct(pt.currentMomDeltaPct), numeric: true },
          { value: formatCsvMinorDecimal(pt.currentRevenueMinor), numeric: true },
          { value: formatCsvOptionalPct(pt.previousMomDeltaPct), numeric: true },
          { value: formatCsvMinorDecimal(pt.previousRevenueMinor), numeric: true },
          { value: formatCsvOptionalPct(pt.yoyDeltaPct), numeric: true },
          { value: pt.annotation?.headline ?? '' },
        ]);
        return {
          filename: `${baseSlug}-${viewMode === 'monthly' ? 'monthly' : 'yoy'}-mom-growth-${curYear}-vs-${prevYear}.csv`,
          csv: serializeCsvRows(headers, rows),
          rowCount: rows.length,
          viewMode,
          metricMode: effectiveMetricMode,
          priorYearOverlay: effectiveOverlay,
          selectedPriorYear: prevYear,
        };
      }

      const headers = [
        'Month',
        `Current Year (${curYear}) Revenue`,
        'Current Year Inflows',
        `Prior Year (${prevYear}) Revenue`,
        'Prior Year Inflows',
        'YoY Change',
        'YoY Change (%)',
        'Annotation',
      ];
      const rows = yoySummary.points.map((pt) => [
        { value: FULL_MONTHS[pt.monthIndex - 1] ?? pt.label },
        { value: formatCsvMinorDecimal(pt.currentRevenueMinor), numeric: true },
        { value: String(pt.currentCount), numeric: true },
        { value: formatCsvMinorDecimal(pt.previousRevenueMinor), numeric: true },
        { value: String(pt.previousCount), numeric: true },
        { value: formatCsvOptionalMinorDecimal(pt.yoyDeltaMinor), numeric: true },
        { value: formatCsvOptionalPct(pt.yoyDeltaPct), numeric: true },
        { value: pt.annotation?.headline ?? '' },
      ]);
      return {
        filename: `${baseSlug}-${viewMode === 'monthly' ? 'monthly' : 'yoy'}-${curYear}-vs-${prevYear}.csv`,
        csv: serializeCsvRows(headers, rows),
        rowCount: rows.length,
        viewMode,
        metricMode: effectiveMetricMode,
        priorYearOverlay: effectiveOverlay,
        selectedPriorYear: prevYear,
      };
    }

    if (isMomMode) {
      const headers = ['Month', `${curYear} MoM Growth (%)`, `${curYear} Revenue`, 'Inflow Count', 'Annotation'];
      const rows = yoySummary.points.map((pt) => [
        { value: FULL_MONTHS[pt.monthIndex - 1] ?? pt.label },
        { value: formatCsvOptionalPct(pt.currentMomDeltaPct), numeric: true },
        { value: formatCsvMinorDecimal(pt.currentRevenueMinor), numeric: true },
        { value: String(pt.currentCount), numeric: true },
        { value: pt.annotation?.headline ?? '' },
      ]);
      return {
        filename: `${baseSlug}-yoy-mom-growth-${curYear}.csv`,
        csv: serializeCsvRows(headers, rows),
        rowCount: rows.length,
        viewMode,
        metricMode: effectiveMetricMode,
        priorYearOverlay: false,
        selectedPriorYear: null,
      };
    }

    const headers = ['Month', `${curYear} Revenue`, 'Inflow Count', 'Annotation'];
    const rows = yoySummary.points.map((pt) => [
      { value: FULL_MONTHS[pt.monthIndex - 1] ?? pt.label },
      { value: formatCsvMinorDecimal(pt.currentRevenueMinor), numeric: true },
      { value: String(pt.currentCount), numeric: true },
      { value: pt.annotation?.headline ?? '' },
    ]);
    return {
      filename: `${baseSlug}-yoy-${curYear}.csv`,
      csv: serializeCsvRows(headers, rows),
      rowCount: rows.length,
      viewMode,
      metricMode: effectiveMetricMode,
      priorYearOverlay: false,
      selectedPriorYear: null,
    };
  }

  if (viewMode === 'quarterly') {
    if (effectiveOverlay) {
      const qYoY = computeQuarterlyYoYOverlay(transactions, selectedPriorYear);
      const curYear = qYoY.currentYear ?? 'Current';
      const prevYear = qYoY.previousYear ?? 'Prior';
      const headers = [
        'Quarter',
        'Period',
        `Current Year (${curYear}) Revenue`,
        'Current Year Inflows',
        `Prior Year (${prevYear}) Revenue`,
        'Prior Year Inflows',
        'YoY Change',
        'YoY Change (%)',
        'Annotation',
      ];
      const rows = qYoY.points.map((pt) => [
        { value: pt.label },
        { value: pt.fullLabel },
        { value: formatCsvMinorDecimal(pt.currentRevenueMinor), numeric: true },
        { value: String(pt.currentCount), numeric: true },
        { value: formatCsvMinorDecimal(pt.previousRevenueMinor), numeric: true },
        { value: String(pt.previousCount), numeric: true },
        { value: formatCsvOptionalMinorDecimal(pt.yoyDeltaMinor), numeric: true },
        { value: formatCsvOptionalPct(pt.yoyDeltaPct), numeric: true },
        { value: pt.annotation?.headline ?? '' },
      ]);
      return {
        filename: `${baseSlug}-quarterly-${curYear}-vs-${prevYear}.csv`,
        csv: serializeCsvRows(headers, rows),
        rowCount: rows.length,
        viewMode,
        metricMode: effectiveMetricMode,
        priorYearOverlay: true,
        selectedPriorYear: qYoY.previousYear,
      };
    }

    const quarterly = computeQuarterlyGrowthTrends(transactions);
    const headers = [
      'Quarter Key',
      'Quarter',
      'Revenue',
      'Inflow Count',
      'QoQ Change',
      'QoQ Change (%)',
      'Vs Quarterly Avg (%)',
      'Annotation',
    ];
    const rows = quarterly.points.map((pt) => [
      { value: pt.quarterKey },
      { value: pt.fullLabel },
      { value: formatCsvMinorDecimal(pt.revenueMinor), numeric: true },
      { value: String(pt.transactionCount), numeric: true },
      { value: formatCsvOptionalMinorDecimal(pt.qoqDeltaMinor), numeric: true },
      { value: formatCsvOptionalPct(pt.qoqDeltaPct), numeric: true },
      { value: formatCsvOptionalPct(pt.vsAvgPct), numeric: true },
      { value: pt.annotation?.headline ?? '' },
    ]);
    return {
      filename: `${baseSlug}-quarterly-growth.csv`,
      csv: serializeCsvRows(headers, rows),
      rowCount: rows.length,
      viewMode,
      metricMode: effectiveMetricMode,
      priorYearOverlay: false,
      selectedPriorYear: null,
    };
  }

  if (viewMode === 'category') {
    if (effectiveOverlay) {
      const catYoY = computeCategoryYoYOverlay(transactions, selectedPriorYear);
      const curYear = catYoY.currentYear ?? 'Current';
      const prevYear = catYoY.previousYear ?? 'Prior';
      const labelHeader = catYoY.groupingBasis === 'stream' ? 'Revenue Stream' : 'Category';
      const headers = [
        labelHeader,
        `Current Year (${curYear}) Revenue`,
        'Current Year Share (%)',
        'Current Year Inflows',
        `Prior Year (${prevYear}) Revenue`,
        'Prior Year Inflows',
        'YoY Change',
        'YoY Change (%)',
        'Annotation',
      ];
      const rows = catYoY.points.map((pt) => [
        { value: pt.fullLabel },
        { value: formatCsvMinorDecimal(pt.currentRevenueMinor), numeric: true },
        { value: pt.sharePct.toFixed(1), numeric: true },
        { value: String(pt.currentCount), numeric: true },
        { value: formatCsvMinorDecimal(pt.previousRevenueMinor), numeric: true },
        { value: String(pt.previousCount), numeric: true },
        { value: formatCsvOptionalMinorDecimal(pt.yoyDeltaMinor), numeric: true },
        { value: formatCsvOptionalPct(pt.yoyDeltaPct), numeric: true },
        { value: pt.annotation?.headline ?? '' },
      ]);
      return {
        filename: `${baseSlug}-category-${curYear}-vs-${prevYear}.csv`,
        csv: serializeCsvRows(headers, rows),
        rowCount: rows.length,
        viewMode,
        metricMode: effectiveMetricMode,
        priorYearOverlay: true,
        selectedPriorYear: catYoY.previousYear,
      };
    }

    const category = computeCategoryRevenueBreakdown(transactions);
    const labelHeader = category.groupingBasis === 'stream' ? 'Revenue Stream' : 'Category';
    const headers = [labelHeader, 'Revenue', 'Share (%)', 'Inflow Count', 'Annotation'];
    const rows = category.points.map((pt) => [
      { value: pt.fullLabel },
      { value: formatCsvMinorDecimal(pt.revenueMinor), numeric: true },
      { value: pt.sharePct.toFixed(1), numeric: true },
      { value: String(pt.transactionCount), numeric: true },
      { value: pt.annotation?.headline ?? '' },
    ]);
    return {
      filename: `${baseSlug}-category-breakdown.csv`,
      csv: serializeCsvRows(headers, rows),
      rowCount: rows.length,
      viewMode,
      metricMode: effectiveMetricMode,
      priorYearOverlay: false,
      selectedPriorYear: null,
    };
  }

  // Default: Monthly Trends (no prior-year overlay)
  const monthly = computeMonthlyRevenueTrends(transactions);
  if (isMomMode) {
    const headers = [
      'Month Key',
      'Month',
      'MoM Growth (%)',
      'Revenue',
      'Inflow Count',
      'Vs Monthly Avg (%)',
      'Annotation',
    ];
    const rows = monthly.points.map((pt) => [
      { value: pt.monthKey },
      { value: pt.fullLabel },
      { value: formatCsvOptionalPct(pt.momDeltaPct), numeric: true },
      { value: formatCsvMinorDecimal(pt.revenueMinor), numeric: true },
      { value: String(pt.transactionCount), numeric: true },
      { value: formatCsvOptionalPct(pt.vsAvgPct), numeric: true },
      { value: pt.annotation?.headline ?? '' },
    ]);
    return {
      filename: `${baseSlug}-monthly-mom-growth.csv`,
      csv: serializeCsvRows(headers, rows),
      rowCount: rows.length,
      viewMode: 'monthly',
      metricMode: effectiveMetricMode,
      priorYearOverlay: false,
      selectedPriorYear: resolvedPriorYear,
    };
  }

  const headers = [
    'Month Key',
    'Month',
    'Revenue',
    'Inflow Count',
    'MoM Change (%)',
    'Vs Monthly Avg (%)',
    'Annotation',
  ];
  const rows = monthly.points.map((pt) => [
    { value: pt.monthKey },
    { value: pt.fullLabel },
    { value: formatCsvMinorDecimal(pt.revenueMinor), numeric: true },
    { value: String(pt.transactionCount), numeric: true },
    { value: formatCsvOptionalPct(pt.momDeltaPct), numeric: true },
    { value: formatCsvOptionalPct(pt.vsAvgPct), numeric: true },
    { value: pt.annotation?.headline ?? '' },
  ]);
  return {
    filename: `${baseSlug}-monthly-revenue.csv`,
    csv: serializeCsvRows(headers, rows),
    rowCount: rows.length,
    viewMode: 'monthly',
    metricMode: effectiveMetricMode,
    priorYearOverlay: false,
    selectedPriorYear: resolvedPriorYear,
  };
}

function triggerBrowserCsvDownload(filename: string, csvContent: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => {
    URL.revokeObjectURL(objectUrl);
  }, 1000);
}

/**
 * Visualizes revenue trends from parsed ledger data using Recharts with interactive
 * view toggles ('Monthly Trends', 'Year-over-Year', 'Quarterly Growth', and
 * 'Category Breakdown'), selectable 'Prior Year vs Current Year' overlay controls,
 * CSV export for the active view, and hover/focus peak & anomaly annotations.
 */
export function MonthlyRevenueChart({
  transactions,
  datasetName,
  currencySymbol = '$',
  height = 280,
  viewMode,
  defaultViewMode = 'monthly',
  onViewModeChange,
  metricMode,
  defaultMetricMode = 'absolute',
  onMetricModeChange,
  priorYearOverlay,
  defaultPriorYearOverlay = false,
  onPriorYearOverlayChange,
  selectedPriorYear,
  defaultSelectedPriorYear = null,
  onSelectedPriorYearChange,
  onExportCsv,
  initialHoveredMonthKey = null,
  initialHoveredKey = null,
  className = '',
}: MonthlyRevenueChartProps) {
  const instanceId = useId();
  const [internalViewMode, setInternalViewMode] = useState<RevenueChartViewMode>(defaultViewMode);
  const activeView: RevenueChartViewMode = viewMode ?? internalViewMode;

  const [internalMetricMode, setInternalMetricMode] =
    useState<RevenueMetricMode>(defaultMetricMode);
  const requestedMetricMode: RevenueMetricMode = metricMode ?? internalMetricMode;
  const supportsMomGrowth = activeView === 'monthly' || activeView === 'yoy';
  const effectiveMetricMode: RevenueMetricMode = supportsMomGrowth
    ? requestedMetricMode
    : 'absolute';
  const isMomGrowthMode = effectiveMetricMode === 'mom_growth';

  const [internalOverlay, setInternalOverlay] = useState<boolean>(defaultPriorYearOverlay);
  const rawOverlayEnabled = priorYearOverlay ?? internalOverlay;

  const [internalSelectedPriorYear, setInternalSelectedPriorYear] = useState<string | null>(
    defaultSelectedPriorYear
  );
  const requestedPriorYear =
    selectedPriorYear !== undefined ? selectedPriorYear : internalSelectedPriorYear;

  const [hoveredKey, setHoveredKey] = useState<string | null>(
    initialHoveredKey ?? initialHoveredMonthKey
  );

  const monthlySummary = useMemo(
    () => computeMonthlyRevenueTrends(transactions),
    [transactions]
  );
  const yoySummary = useMemo(
    () => computeYearOverYearComparison(transactions, requestedPriorYear),
    [transactions, requestedPriorYear]
  );
  const quarterlySummary = useMemo(
    () => computeQuarterlyGrowthTrends(transactions),
    [transactions]
  );
  const quarterlyYoYSummary = useMemo(
    () => computeQuarterlyYoYOverlay(transactions, requestedPriorYear),
    [transactions, requestedPriorYear]
  );
  const categorySummary = useMemo(
    () => computeCategoryRevenueBreakdown(transactions),
    [transactions]
  );
  const categoryYoYSummary = useMemo(
    () => computeCategoryYoYOverlay(transactions, requestedPriorYear),
    [transactions, requestedPriorYear]
  );

  const canOverlayPriorYear = yoySummary.previousYearOptions.length > 0;
  const resolvedPriorYear = yoySummary.previousYear;
  // In Year-over-Year mode the prior-year comparison is inherently active whenever prior-year data exists.
  const isOverlayActive =
    canOverlayPriorYear && (activeView === 'yoy' || rawOverlayEnabled);

  // Whether we render the monthly YoY comparison chart (either in 'yoy' mode OR in 'monthly' with overlay active)
  const showMonthlyYoYChart = activeView === 'yoy' || (activeView === 'monthly' && isOverlayActive);
  const showQuarterlyYoYChart = activeView === 'quarterly' && isOverlayActive;
  const showCategoryYoYChart = activeView === 'category' && isOverlayActive;

  const handleSelectView = useCallback(
    (nextView: RevenueChartViewMode) => {
      if (viewMode === undefined) {
        setInternalViewMode(nextView);
      }
      setHoveredKey(null);
      onViewModeChange?.(nextView);
    },
    [onViewModeChange, viewMode]
  );

  const handleSelectMetricMode = useCallback(
    (nextMetric: RevenueMetricMode) => {
      if (!supportsMomGrowth) return;
      if (metricMode === undefined) {
        setInternalMetricMode(nextMetric);
      }
      setHoveredKey(null);
      onMetricModeChange?.(nextMetric);
    },
    [metricMode, onMetricModeChange, supportsMomGrowth]
  );

  const handleTogglePriorYearOverlay = useCallback(() => {
    if (!canOverlayPriorYear) return;
    const nextEnabled = !rawOverlayEnabled;
    if (priorYearOverlay === undefined) {
      setInternalOverlay(nextEnabled);
    }
    setHoveredKey(null);
    onPriorYearOverlayChange?.(nextEnabled);
  }, [canOverlayPriorYear, onPriorYearOverlayChange, priorYearOverlay, rawOverlayEnabled]);

  const handleSelectPriorYear = useCallback(
    (nextYear: string) => {
      if (selectedPriorYear === undefined) {
        setInternalSelectedPriorYear(nextYear);
      }
      onSelectedPriorYearChange?.(nextYear);
      // Selecting a previous year while overlay is off automatically activates the comparison overlay
      if (!rawOverlayEnabled && activeView !== 'yoy') {
        if (priorYearOverlay === undefined) {
          setInternalOverlay(true);
        }
        onPriorYearOverlayChange?.(true);
      }
      setHoveredKey(null);
    },
    [
      activeView,
      onPriorYearOverlayChange,
      onSelectedPriorYearChange,
      priorYearOverlay,
      rawOverlayEnabled,
      selectedPriorYear,
    ]
  );

  const handleToggleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
      let nextIdx: number | null = null;
      if (event.key === 'ArrowRight') {
        nextIdx = (idx + 1) % CHART_VIEW_OPTIONS.length;
      } else if (event.key === 'ArrowLeft') {
        nextIdx = (idx - 1 + CHART_VIEW_OPTIONS.length) % CHART_VIEW_OPTIONS.length;
      } else if (event.key === 'Home') {
        nextIdx = 0;
      } else if (event.key === 'End') {
        nextIdx = CHART_VIEW_OPTIONS.length - 1;
      }
      if (nextIdx !== null) {
        event.preventDefault();
        const option = CHART_VIEW_OPTIONS[nextIdx]!;
        handleSelectView(option.id);
      }
    },
    [handleSelectView]
  );

  const handleMouseLeave = useCallback(() => {
    setHoveredKey(null);
  }, []);

  const hasTransactions = transactions.length > 0;
  const hasRevenueData = monthlySummary.points.length > 0;

  const highestGrowthInsight = useMemo(
    () =>
      computeHighestGrowthMonthInsight(monthlySummary, yoySummary, {
        useYoYBasis: showMonthlyYoYChart,
        metricMode: effectiveMetricMode,
      }),
    [effectiveMetricMode, monthlySummary, showMonthlyYoYChart, yoySummary]
  );

  const canHighlightGrowthOnCurrentChart =
    highestGrowthInsight !== null &&
    ((activeView === 'monthly' && !showMonthlyYoYChart) || showMonthlyYoYChart);

  const isTopGrowthHighlighted =
    canHighlightGrowthOnCurrentChart && hoveredKey === highestGrowthInsight.targetKey;

  const handleHighlightTopGrowthMonth = useCallback(() => {
    if (!highestGrowthInsight) return;
    if (canHighlightGrowthOnCurrentChart) {
      setHoveredKey((cur) =>
        cur === highestGrowthInsight.targetKey ? null : highestGrowthInsight.targetKey
      );
      return;
    }
    if (viewMode === undefined) {
      setInternalViewMode('monthly');
    }
    onViewModeChange?.('monthly');
    if (rawOverlayEnabled) {
      if (priorYearOverlay === undefined) {
        setInternalOverlay(false);
      }
      onPriorYearOverlayChange?.(false);
    }
    setHoveredKey(highestGrowthInsight.targetKey);
  }, [
    canHighlightGrowthOnCurrentChart,
    highestGrowthInsight,
    onPriorYearOverlayChange,
    onViewModeChange,
    priorYearOverlay,
    rawOverlayEnabled,
    viewMode,
  ]);

  const [justExported, setJustExported] = useState(false);
  const exportResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (exportResetTimerRef.current !== null) {
        clearTimeout(exportResetTimerRef.current);
      }
    };
  }, []);

  const handleExportCsv = useCallback(() => {
    if (!hasRevenueData) return;
    const exported = buildRevenueChartCsv({
      transactions,
      viewMode: activeView,
      metricMode: effectiveMetricMode,
      priorYearOverlay: isOverlayActive,
      selectedPriorYear: resolvedPriorYear,
      datasetName,
    });
    triggerBrowserCsvDownload(exported.filename, exported.csv);
    onExportCsv?.(exported);
    setJustExported(true);
    if (exportResetTimerRef.current !== null) {
      clearTimeout(exportResetTimerRef.current);
    }
    exportResetTimerRef.current = setTimeout(() => {
      setJustExported(false);
      exportResetTimerRef.current = null;
    }, 1800);
  }, [
    activeView,
    datasetName,
    effectiveMetricMode,
    hasRevenueData,
    isOverlayActive,
    onExportCsv,
    resolvedPriorYear,
    transactions,
  ]);

  // Active point resolution per view & overlay mode
  const activeMonthlyPoint = useMemo(() => {
    if (activeView !== 'monthly' || showMonthlyYoYChart || !hoveredKey) return null;
    return monthlySummary.points.find((pt) => pt.monthKey === hoveredKey) ?? null;
  }, [activeView, hoveredKey, monthlySummary.points, showMonthlyYoYChart]);

  const activeYoYPoint = useMemo(() => {
    if (!showMonthlyYoYChart || !hoveredKey) return null;
    return yoySummary.points.find((pt) => pt.monthKey === hoveredKey) ?? null;
  }, [hoveredKey, showMonthlyYoYChart, yoySummary.points]);

  const activeQuarterlyPoint = useMemo(() => {
    if (activeView !== 'quarterly' || showQuarterlyYoYChart || !hoveredKey) return null;
    return quarterlySummary.points.find((pt) => pt.quarterKey === hoveredKey) ?? null;
  }, [activeView, hoveredKey, quarterlySummary.points, showQuarterlyYoYChart]);

  const activeQuarterlyYoYPoint = useMemo(() => {
    if (!showQuarterlyYoYChart || !hoveredKey) return null;
    return quarterlyYoYSummary.points.find((pt) => pt.quarterKey === hoveredKey) ?? null;
  }, [hoveredKey, quarterlyYoYSummary.points, showQuarterlyYoYChart]);

  const activeCategoryPoint = useMemo(() => {
    if (activeView !== 'category' || showCategoryYoYChart || !hoveredKey) return null;
    return categorySummary.points.find((pt) => pt.categoryKey === hoveredKey) ?? null;
  }, [activeView, categorySummary.points, hoveredKey, showCategoryYoYChart]);

  const activeCategoryYoYPoint = useMemo(() => {
    if (!showCategoryYoYChart || !hoveredKey) return null;
    return categoryYoYSummary.points.find((pt) => pt.categoryKey === hoveredKey) ?? null;
  }, [categoryYoYSummary.points, hoveredKey, showCategoryYoYChart]);

  const makeChartMouseMoveHandler = useCallback(
    (items: ReadonlyArray<{ key: string; label: string }>) =>
      (state: unknown) => {
        const rec = state as {
          activeTooltipIndex?: number | string;
          activeLabel?: string;
        } | null;
        if (!rec) return;
        if (typeof rec.activeTooltipIndex === 'number') {
          const item = items[rec.activeTooltipIndex];
          if (item) {
            setHoveredKey(item.key);
            return;
          }
        }
        if (typeof rec.activeLabel === 'string') {
          const item = items.find((pt) => pt.label === rec.activeLabel);
          if (item) {
            setHoveredKey(item.key);
          }
        }
      },
    []
  );

  const handleMonthlyMouseMove = useMemo(
    () =>
      makeChartMouseMoveHandler(
        monthlySummary.points.map((p) => ({ key: p.monthKey, label: p.label }))
      ),
    [makeChartMouseMoveHandler, monthlySummary.points]
  );

  const handleYoYMouseMove = useMemo(
    () =>
      makeChartMouseMoveHandler(
        yoySummary.points.map((p) => ({ key: p.monthKey, label: p.label }))
      ),
    [makeChartMouseMoveHandler, yoySummary.points]
  );

  const handleQuarterlyMouseMove = useMemo(
    () =>
      makeChartMouseMoveHandler(
        (showQuarterlyYoYChart ? quarterlyYoYSummary.points : quarterlySummary.points).map(
          (p) => ({ key: p.quarterKey, label: p.label })
        )
      ),
    [
      makeChartMouseMoveHandler,
      quarterlySummary.points,
      quarterlyYoYSummary.points,
      showQuarterlyYoYChart,
    ]
  );

  const handleCategoryMouseMove = useMemo(
    () =>
      makeChartMouseMoveHandler(
        (showCategoryYoYChart ? categoryYoYSummary.points : categorySummary.points).map((p) => ({
          key: p.categoryKey,
          label: p.label,
        }))
      ),
    [
      categorySummary.points,
      categoryYoYSummary.points,
      makeChartMouseMoveHandler,
      showCategoryYoYChart,
    ]
  );

  const handleBarHoverKey = useCallback(
    (keyField: 'monthKey' | 'quarterKey' | 'categoryKey') => (entry: unknown) => {
      const rec = entry as Record<string, unknown> | null;
      const payload = rec?.payload as Record<string, unknown> | undefined;
      const key = (rec?.[keyField] ?? payload?.[keyField]) as string | undefined;
      if (key) {
        setHoveredKey(key);
      }
    },
    []
  );

  const handleMonthlyBarEnter = useMemo(
    () => handleBarHoverKey('monthKey'),
    [handleBarHoverKey]
  );
  const handleQuarterlyBarEnter = useMemo(
    () => handleBarHoverKey('quarterKey'),
    [handleBarHoverKey]
  );
  const handleCategoryBarEnter = useMemo(
    () => handleBarHoverKey('categoryKey'),
    [handleBarHoverKey]
  );

  // Resolve header copy per view + overlay + metric mode
  const chartHeading = useMemo(() => {
    if (activeView === 'monthly' && isOverlayActive && resolvedPriorYear && yoySummary.currentYear) {
      return isMomGrowthMode
        ? `Monthly MoM growth (%) — Prior Year (${resolvedPriorYear}) vs Current Year (${yoySummary.currentYear})`
        : `Monthly revenue — Prior Year (${resolvedPriorYear}) vs Current Year (${yoySummary.currentYear})`;
    }
    if (activeView === 'quarterly' && isOverlayActive && resolvedPriorYear && yoySummary.currentYear) {
      return `Quarterly revenue — Prior Year (${resolvedPriorYear}) vs Current Year (${yoySummary.currentYear})`;
    }
    if (activeView === 'category' && isOverlayActive && resolvedPriorYear && yoySummary.currentYear) {
      return `Category revenue — Prior Year (${resolvedPriorYear}) vs Current Year (${yoySummary.currentYear})`;
    }
    switch (activeView) {
      case 'yoy':
        return isMomGrowthMode
          ? 'Year-over-Year MoM growth rate (%)'
          : 'Year-over-Year revenue comparison';
      case 'quarterly':
        return 'Quarterly revenue growth';
      case 'category':
        return 'Revenue category breakdown';
      case 'monthly':
      default:
        return isMomGrowthMode ? 'Month-over-month revenue growth (%)' : 'Monthly revenue trends';
    }
  }, [activeView, isMomGrowthMode, isOverlayActive, resolvedPriorYear, yoySummary.currentYear]);

  const chartSubtitle = useMemo(() => {
    const sourceSuffix = datasetName ? ` from ${datasetName}` : '';
    if (!hasRevenueData) {
      return 'Automatically generated from revenue inflows in your uploaded ledger.';
    }
    if (showMonthlyYoYChart) {
      if (isMomGrowthMode) {
        return yoySummary.hasComparisonYear
          ? `Month-over-previous-month percentage growth comparing Current Year (${yoySummary.currentYear}) against Prior Year (${yoySummary.previousYear})${sourceSuffix}.`
          : `Month-over-previous-month percentage growth in ${yoySummary.currentYear}${sourceSuffix}.`;
      }
      return yoySummary.hasComparisonYear
        ? `Side-by-side calendar months comparing Current Year (${yoySummary.currentYear}) against Prior Year (${yoySummary.previousYear})${sourceSuffix}.`
        : `Single-year ledger (${yoySummary.currentYear})${sourceSuffix}. Upload multi-year data to compare prior-year bars side by side.`;
    }
    if (showQuarterlyYoYChart) {
      return `Quarter-by-quarter Prior Year (${quarterlyYoYSummary.previousYear}) vs Current Year (${quarterlyYoYSummary.currentYear}) overlay${sourceSuffix}.`;
    }
    if (showCategoryYoYChart) {
      return `Ranked ${
        categoryYoYSummary.groupingBasis === 'stream' ? 'revenue streams' : 'categories'
      } comparing Prior Year (${categoryYoYSummary.previousYear}) against Current Year (${categoryYoYSummary.currentYear})${sourceSuffix}.`;
    }
    switch (activeView) {
      case 'quarterly':
        return `Gross inflows aggregated across ${quarterlySummary.points.length} ${
          quarterlySummary.points.length === 1 ? 'quarter' : 'quarters'
        }${sourceSuffix}. Hover any quarter to inspect QoQ velocity.`;
      case 'category':
        return categorySummary.groupingBasis === 'stream' && categorySummary.sourceCategoryName
          ? `Revenue inflows grouped by source stream${sourceSuffix} (all inflows share the ${categorySummary.sourceCategoryName} category).`
          : `Gross inflows ranked across ${categorySummary.totalCategoryCount} ${
              categorySummary.totalCategoryCount === 1 ? 'category' : 'categories'
            }${sourceSuffix}.`;
      case 'monthly':
      default:
        return isMomGrowthMode
          ? `Percentage change over the previous month across ${monthlySummary.points.length} ${
              monthlySummary.points.length === 1 ? 'month' : 'months'
            }${sourceSuffix}. Hover any bar to inspect MoM velocity and revenue.`
          : `Gross inflows across ${monthlySummary.points.length} ${
              monthlySummary.points.length === 1 ? 'month' : 'months'
            }${sourceSuffix}. Hover any bar to inspect peak and anomaly annotations.`;
    }
  }, [
    activeView,
    categorySummary.groupingBasis,
    categorySummary.sourceCategoryName,
    categorySummary.totalCategoryCount,
    categoryYoYSummary.currentYear,
    categoryYoYSummary.groupingBasis,
    categoryYoYSummary.previousYear,
    datasetName,
    hasRevenueData,
    isMomGrowthMode,
    monthlySummary.points.length,
    quarterlySummary.points.length,
    quarterlyYoYSummary.currentYear,
    quarterlyYoYSummary.previousYear,
    showCategoryYoYChart,
    showMonthlyYoYChart,
    showQuarterlyYoYChart,
    yoySummary.currentYear,
    yoySummary.hasComparisonYear,
    yoySummary.previousYear,
  ]);

  // Resolve active annotation banner data across views & overlay modes
  const activeAnnotation = showMonthlyYoYChart
    ? activeYoYPoint?.annotation ?? null
    : showQuarterlyYoYChart
      ? activeQuarterlyYoYPoint?.annotation ?? null
      : showCategoryYoYChart
        ? activeCategoryYoYPoint?.annotation ?? null
        : activeView === 'monthly'
          ? activeMonthlyPoint?.annotation ?? null
          : activeView === 'quarterly'
            ? activeQuarterlyPoint?.annotation ?? null
            : activeCategoryPoint?.annotation ?? null;

  const annotationBannerStateClass = activeAnnotation
    ? activeAnnotation.kind === 'peak'
      ? 'is-peak'
      : 'is-anomaly'
    : '';

  const getMonthlyBarFill = (entry: MonthlyRevenuePoint): string => {
    if (isMomGrowthMode) {
      if (entry.momDeltaPct === null) return 'var(--chart-bar-muted, #CBD5E1)';
      if (entry.momDeltaPct < 0) return 'var(--chart-bar-neg, #DC2626)';
      if (monthlySummary.bestGrowthMonth?.monthKey === entry.monthKey) {
        return 'var(--chart-bar-pos-peak, #15803D)';
      }
      return 'var(--chart-bar-pos, #16A34A)';
    }
    if (entry.isPeak) return 'var(--chart-bar-peak, #69306D)';
    if (entry.annotation?.kind === 'drop') return 'var(--chart-bar-muted, #D3BCC0)';
    if (entry.annotation?.kind === 'surge') return 'var(--chart-bar-surge, #0E103D)';
    return 'var(--chart-bar-standard, #A5668B)';
  };

  const getQuarterlyBarFill = (entry: QuarterlyGrowthPoint): string => {
    if (entry.isPeak) return 'var(--chart-bar-peak, #69306D)';
    if (entry.annotation?.kind === 'drop') return 'var(--chart-bar-muted, #D3BCC0)';
    if (entry.annotation?.kind === 'surge') return 'var(--chart-bar-surge, #0E103D)';
    return 'var(--chart-bar-standard, #A5668B)';
  };

  const getCategoryBarFill = (entry: CategoryBreakdownPoint, idx: number): string => {
    if (entry.categoryKey === '__other__') return 'var(--chart-bar-muted, #D3BCC0)';
    if (entry.isPeak || idx === 0) return 'var(--chart-bar-peak, #69306D)';
    if (idx === 1) return 'var(--chart-bar-surge, #0E103D)';
    if (entry.annotation?.kind === 'drop') return 'var(--chart-bar-muted, #D3BCC0)';
    return 'var(--chart-bar-standard, #A5668B)';
  };

  const activeTabId = `${instanceId}-tab-${activeView}`;
  const activePanelId = `${instanceId}-panel`;
  const viewLabelId = `${instanceId}-view-label`;
  const priorYearSelectId = `${instanceId}-prior-year-select`;

  const renderAnnotationContent = () => {
    if (showMonthlyYoYChart) {
      if (activeYoYPoint?.annotation) {
        return {
          title: activeYoYPoint.annotation.headline,
          detail: `${activeYoYPoint.formattedCurrent} · ${activeYoYPoint.annotation.detail}`,
        };
      }
      if (activeYoYPoint) {
        return {
          title: `${activeYoYPoint.fullLabel} — ${activeYoYPoint.formattedCurrent}`,
          detail: yoySummary.hasComparisonYear
            ? `Prior Year (${yoySummary.previousYear}): ${activeYoYPoint.formattedPrevious}${
                activeYoYPoint.yoyDeltaPct !== null && activeYoYPoint.yoyDeltaMinor !== null
                  ? ` · ${formatSignedPct(activeYoYPoint.yoyDeltaPct)} (${formatSignedMoneyMinor(activeYoYPoint.yoyDeltaMinor)}) YoY`
                  : ''
              }`
            : `${activeYoYPoint.currentCount} ${
                activeYoYPoint.currentCount === 1 ? 'inflow' : 'inflows'
              } recorded in ${yoySummary.currentYear}`,
        };
      }
      return {
        title: yoySummary.hasComparisonYear
          ? `Prior Year (${yoySummary.previousYear}) vs Current Year (${yoySummary.currentYear})`
          : `Single-year view (${yoySummary.currentYear})`,
        detail: yoySummary.hasComparisonYear
          ? 'Hover any month pair to inspect year-over-year variance and growth drivers.'
          : 'Upload transactions spanning two or more fiscal years to unlock side-by-side YoY bars.',
      };
    }

    if (showQuarterlyYoYChart) {
      if (activeQuarterlyYoYPoint?.annotation) {
        return {
          title: activeQuarterlyYoYPoint.annotation.headline,
          detail: `${activeQuarterlyYoYPoint.formattedCurrent} · ${activeQuarterlyYoYPoint.annotation.detail}`,
        };
      }
      if (activeQuarterlyYoYPoint) {
        return {
          title: `${activeQuarterlyYoYPoint.fullLabel} — ${activeQuarterlyYoYPoint.formattedCurrent}`,
          detail: `Prior Year (${quarterlyYoYSummary.previousYear}): ${activeQuarterlyYoYPoint.formattedPrevious}${
            activeQuarterlyYoYPoint.yoyDeltaPct !== null &&
            activeQuarterlyYoYPoint.yoyDeltaMinor !== null
              ? ` · ${formatSignedPct(activeQuarterlyYoYPoint.yoyDeltaPct)} (${formatSignedMoneyMinor(activeQuarterlyYoYPoint.yoyDeltaMinor)}) YoY`
              : ''
          }`,
        };
      }
      return {
        title: `Prior Year (${quarterlyYoYSummary.previousYear}) vs Current Year (${quarterlyYoYSummary.currentYear}) quarters`,
        detail: 'Hover any quarter pair to inspect year-over-year quarterly performance.',
      };
    }

    if (showCategoryYoYChart) {
      if (activeCategoryYoYPoint?.annotation) {
        return {
          title: activeCategoryYoYPoint.annotation.headline,
          detail: `${activeCategoryYoYPoint.formattedCurrent} · ${activeCategoryYoYPoint.annotation.detail}`,
        };
      }
      if (activeCategoryYoYPoint) {
        return {
          title: `${activeCategoryYoYPoint.fullLabel} — ${activeCategoryYoYPoint.formattedCurrent}`,
          detail: `Prior Year (${categoryYoYSummary.previousYear}): ${activeCategoryYoYPoint.formattedPrevious}${
            activeCategoryYoYPoint.yoyDeltaPct !== null &&
            activeCategoryYoYPoint.yoyDeltaMinor !== null
              ? ` · ${formatSignedPct(activeCategoryYoYPoint.yoyDeltaPct)} (${formatSignedMoneyMinor(activeCategoryYoYPoint.yoyDeltaMinor)}) YoY`
              : ''
          }`,
        };
      }
      return {
        title: `Prior Year (${categoryYoYSummary.previousYear}) vs Current Year (${categoryYoYSummary.currentYear}) breakdown`,
        detail: 'Hover any category pair to compare revenue shifts year over year.',
      };
    }

    if (activeView === 'monthly') {
      if (isMomGrowthMode && activeMonthlyPoint) {
        const momHeadline =
          activeMonthlyPoint.momDeltaPct !== null
            ? `${activeMonthlyPoint.fullLabel} — ${formatSignedPct(activeMonthlyPoint.momDeltaPct)} MoM`
            : `${activeMonthlyPoint.fullLabel} — No prior-month baseline`;
        return {
          title: activeMonthlyPoint.annotation
            ? `${activeMonthlyPoint.annotation.headline} (${
                activeMonthlyPoint.momDeltaPct !== null
                  ? formatSignedPct(activeMonthlyPoint.momDeltaPct)
                  : 'Baseline'
              })`
            : momHeadline,
          detail: `Revenue: ${activeMonthlyPoint.formattedRevenue} · ${activeMonthlyPoint.transactionCount} ${
            activeMonthlyPoint.transactionCount === 1 ? 'inflow' : 'inflows'
          }${
            activeMonthlyPoint.annotation ? ` · ${activeMonthlyPoint.annotation.detail}` : ''
          }`,
        };
      }
      if (activeMonthlyPoint?.annotation) {
        return {
          title: activeMonthlyPoint.annotation.headline,
          detail: `${activeMonthlyPoint.formattedRevenue} · ${activeMonthlyPoint.annotation.detail}`,
        };
      }
      if (activeMonthlyPoint) {
        return {
          title: `${activeMonthlyPoint.fullLabel} — ${activeMonthlyPoint.formattedRevenue}`,
          detail: `${activeMonthlyPoint.transactionCount} ${
            activeMonthlyPoint.transactionCount === 1 ? 'inflow' : 'inflows'
          }${
            activeMonthlyPoint.vsAvgPct !== null
              ? ` · ${formatSignedPct(activeMonthlyPoint.vsAvgPct)} vs monthly avg`
              : ''
          }${
            activeMonthlyPoint.momDeltaPct !== null
              ? ` · ${formatSignedPct(activeMonthlyPoint.momDeltaPct)} vs prior month`
              : ''
          }`,
        };
      }
      return {
        title: isMomGrowthMode
          ? monthlySummary.bestGrowthMonth && monthlySummary.bestGrowthMonth.momDeltaPct !== null
            ? `Fastest month-over-month gain: ${monthlySummary.bestGrowthMonth.fullLabel} (${formatSignedPct(monthlySummary.bestGrowthMonth.momDeltaPct)})`
            : 'Hover a month to inspect MoM growth rates'
          : monthlySummary.anomalies.length > 0
            ? `${monthlySummary.highlightedPoints.length} chart ${
                monthlySummary.highlightedPoints.length === 1 ? 'annotation' : 'annotations'
              } detected`
            : 'Hover a month to inspect annotations',
        detail: isMomGrowthMode
          ? 'Positive bars indicate month-over-month expansion; negative bars indicate contraction against the prior month.'
          : 'Hover over any bar or select a flagged month to highlight peaks and anomalies.',
      };
    }

    if (activeView === 'quarterly') {
      if (activeQuarterlyPoint?.annotation) {
        return {
          title: activeQuarterlyPoint.annotation.headline,
          detail: `${activeQuarterlyPoint.formattedRevenue} · ${activeQuarterlyPoint.annotation.detail}`,
        };
      }
      if (activeQuarterlyPoint) {
        return {
          title: `${activeQuarterlyPoint.fullLabel} — ${activeQuarterlyPoint.formattedRevenue}`,
          detail: `${activeQuarterlyPoint.transactionCount} ${
            activeQuarterlyPoint.transactionCount === 1 ? 'inflow' : 'inflows'
          }${
            activeQuarterlyPoint.qoqDeltaPct !== null && activeQuarterlyPoint.qoqDeltaMinor !== null
              ? ` · ${formatSignedPct(activeQuarterlyPoint.qoqDeltaPct)} (${formatSignedMoneyMinor(activeQuarterlyPoint.qoqDeltaMinor)}) QoQ`
              : ''
          }`,
        };
      }
      return {
        title:
          quarterlySummary.highlightedPoints.length > 0
            ? `${quarterlySummary.highlightedPoints.length} quarterly ${
                quarterlySummary.highlightedPoints.length === 1 ? 'highlight' : 'highlights'
              } detected`
            : 'Hover a quarter to inspect QoQ growth',
        detail:
          'Hover over any quarter bar or select a flagged quarter to inspect acceleration or dips.',
      };
    }

    // Category view (non-overlay)
    if (activeCategoryPoint?.annotation) {
      return {
        title: activeCategoryPoint.annotation.headline,
        detail: `${activeCategoryPoint.formattedRevenue} · ${activeCategoryPoint.annotation.detail}`,
      };
    }
    if (activeCategoryPoint) {
      return {
        title: `${activeCategoryPoint.fullLabel} — ${activeCategoryPoint.formattedRevenue}`,
        detail: `${activeCategoryPoint.sharePct.toFixed(1)}% of total revenue · ${
          activeCategoryPoint.transactionCount
        } ${activeCategoryPoint.transactionCount === 1 ? 'inflow' : 'inflows'}`,
      };
    }
    return {
      title: categorySummary.topCategory
        ? `${categorySummary.topCategory.fullLabel} leads at ${categorySummary.topCategory.sharePct.toFixed(1)}%`
        : 'Hover a category to inspect revenue share',
      detail:
        categorySummary.groupingBasis === 'stream'
          ? 'Hover any bar to inspect each revenue stream share and inflow volume.'
          : 'Hover any bar to inspect each category share and inflow volume.',
    };
  };

  const annotationCopy = renderAnnotationContent();

  const activeTriggers: ReadonlyArray<{
    key: string;
    label: string;
    testId: string;
  }> = useMemo(() => {
    if (showMonthlyYoYChart) {
      return yoySummary.highlightedPoints.map((pt) => ({
        key: pt.monthKey,
        label: `${pt.annotation?.shortLabel}: ${pt.label}`,
        testId: `yoy-revenue-trigger-${pt.monthKey}`,
      }));
    }
    if (showQuarterlyYoYChart) {
      return quarterlyYoYSummary.highlightedPoints.map((pt) => ({
        key: pt.quarterKey,
        label: `${pt.annotation?.shortLabel}: ${pt.label}`,
        testId: `quarterly-yoy-trigger-${pt.quarterKey}`,
      }));
    }
    if (showCategoryYoYChart) {
      return categoryYoYSummary.highlightedPoints.map((pt) => ({
        key: pt.categoryKey,
        label: `${pt.annotation?.shortLabel}: ${pt.label}`,
        testId: `category-yoy-trigger-${pt.categoryKey}`,
      }));
    }
    if (activeView === 'monthly') {
      return monthlySummary.highlightedPoints.map((pt) => ({
        key: pt.monthKey,
        label: `${pt.annotation?.shortLabel}: ${pt.label}`,
        testId: `monthly-revenue-trigger-${pt.monthKey}`,
      }));
    }
    if (activeView === 'quarterly') {
      return quarterlySummary.highlightedPoints.map((pt) => ({
        key: pt.quarterKey,
        label: `${pt.annotation?.shortLabel}: ${pt.label}`,
        testId: `quarterly-revenue-trigger-${pt.quarterKey}`,
      }));
    }
    return categorySummary.highlightedPoints.map((pt) => ({
      key: pt.categoryKey,
      label: `${pt.annotation?.shortLabel}: ${pt.label}`,
      testId: `category-revenue-trigger-${pt.categoryKey}`,
    }));
  }, [
    activeView,
    categorySummary.highlightedPoints,
    categoryYoYSummary.highlightedPoints,
    monthlySummary.highlightedPoints,
    quarterlySummary.highlightedPoints,
    quarterlyYoYSummary.highlightedPoints,
    showCategoryYoYChart,
    showMonthlyYoYChart,
    showQuarterlyYoYChart,
    yoySummary.highlightedPoints,
  ]);

  return (
    <section
      className={['fs-chart-section', className].filter(Boolean).join(' ')}
      data-testid="monthly-revenue-chart"
      aria-label="Revenue analytics chart"
    >
      {/* Segmented UI toggles placed cleanly above the MonthlyRevenueChart card */}
      <div className="fs-chart-toolbar" data-testid="chart-view-toolbar">
        <span className="fs-chart-toolbar-label" id={viewLabelId}>
          Chart view
        </span>
        <div
          className="fs-chart-toggle-group"
          role="tablist"
          aria-labelledby={viewLabelId}
          data-testid="chart-view-toggles"
        >
          {CHART_VIEW_OPTIONS.map((option, idx) => {
            const isSelected = activeView === option.id;
            return (
              <button
                key={option.id}
                id={`${instanceId}-tab-${option.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={activePanelId}
                tabIndex={isSelected ? 0 : -1}
                className={`fs-chart-toggle-btn ${isSelected ? 'is-active' : ''}`}
                onClick={() => handleSelectView(option.id)}
                onKeyDown={(e) => handleToggleKeyDown(e, idx)}
                data-testid={`chart-view-toggle-${option.id}`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        id={activePanelId}
        role="tabpanel"
        aria-labelledby={activeTabId}
        className="fs-chart-card"
        data-view={activeView}
        data-metric-mode={effectiveMetricMode}
        data-overlay={isOverlayActive ? 'prior-year' : 'none'}
        data-prior-year={isOverlayActive && resolvedPriorYear ? resolvedPriorYear : ''}
        data-testid="monthly-revenue-chart-panel"
      >
        <div className="fs-chart-header">
          <div className="fs-chart-header-text">
            <h2 className="fs-chart-title" data-testid="monthly-revenue-heading">
              {chartHeading}
            </h2>
            <p className="fs-chart-subtitle">{chartSubtitle}</p>
          </div>
          <div className="fs-chart-header-actions">
            <Button
              variant="secondary"
              className="fs-chart-export-btn"
              onClick={handleExportCsv}
              disabled={!hasRevenueData}
              title={
                hasRevenueData
                  ? `Download ${chartHeading} as a CSV file`
                  : 'Upload ledger data to export CSV'
              }
              aria-label={`Export ${chartHeading} as CSV`}
              data-testid="monthly-revenue-export-csv"
            >
              {justExported ? (
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
              )}
              <span>{justExported ? 'Exported CSV' : 'Export CSV'}</span>
            </Button>
          </div>
        </div>

        {/* Prior Year vs Current Year Overlay + Absolute / MoM Growth (%) Metric Controls */}
        {hasRevenueData ? (
          <div className="fs-chart-overlay-bar" data-testid="prior-year-overlay-bar">
            <div className="fs-chart-overlay-controls">
              {activeView !== 'yoy' ? (
                <button
                  type="button"
                  className={`fs-chart-overlay-toggle ${isOverlayActive ? 'is-active' : ''}`}
                  aria-pressed={isOverlayActive}
                  disabled={!canOverlayPriorYear}
                  onClick={handleTogglePriorYearOverlay}
                  data-testid="prior-year-overlay-toggle"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="3" y="10" width="6" height="10" rx="1" />
                    <rect x="13" y="4" width="8" height="16" rx="1" />
                  </svg>
                  <span>Prior Year vs Current Year</span>
                </button>
              ) : null}

              {canOverlayPriorYear ? (
                <div className="fs-chart-overlay-picker">
                  <label htmlFor={priorYearSelectId} className="fs-chart-overlay-label">
                    Prior year
                  </label>
                  <select
                    id={priorYearSelectId}
                    className="fs-chart-year-select"
                    value={resolvedPriorYear ?? ''}
                    onChange={(e) => handleSelectPriorYear(e.target.value)}
                    aria-label="Select previous year to overlay"
                    data-testid="prior-year-select"
                  >
                    {yoySummary.previousYearOptions.map((year) => (
                      <option key={year} value={year}>
                        {year}
                      </option>
                    ))}
                  </select>
                  <span className="fs-chart-overlay-vs">
                    vs {yoySummary.currentYear} (Current Year)
                  </span>
                </div>
              ) : (
                <span className="fs-chart-overlay-note" data-testid="prior-year-unavailable-note">
                  Single-year ledger ({yoySummary.currentYear}) — upload multi-year data to overlay
                  a previous year.
                </span>
              )}
            </div>

            <div className="fs-chart-metric-wrap">
              <span className="fs-chart-metric-label">Values</span>
              <div
                className="fs-chart-metric-toggle"
                role="group"
                aria-label="Revenue display metric"
                data-testid="metric-mode-toggle"
              >
                {CHART_METRIC_OPTIONS.map((option) => {
                  const isActive = effectiveMetricMode === option.id;
                  const isDisabled = !supportsMomGrowth && option.id === 'mom_growth';
                  return (
                    <button
                      key={option.id}
                      type="button"
                      className={`fs-chart-metric-btn ${isActive ? 'is-active' : ''}`}
                      aria-pressed={isActive}
                      disabled={isDisabled}
                      title={
                        isDisabled
                          ? 'MoM growth (%) is available in Monthly Trends and Year-over-Year views'
                          : option.description
                      }
                      onClick={() => handleSelectMetricMode(option.id)}
                      data-testid={
                        option.id === 'absolute'
                          ? 'metric-mode-absolute'
                          : 'metric-mode-mom-growth'
                      }
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {hasRevenueData ? (
          <>
            {/* View-specific KPI Summary Strip */}
            {activeView === 'monthly' && !showMonthlyYoYChart ? (
              <div className="fs-chart-stats" data-testid="monthly-revenue-summary">
                {isMomGrowthMode ? (
                  <>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">Avg MoM growth</span>
                      <span className="fs-chart-stat-value" data-testid="monthly-mom-avg">
                        {monthlySummary.avgMomGrowthPct !== null
                          ? formatSignedPct(monthlySummary.avgMomGrowthPct)
                          : 'N/A'}
                      </span>
                    </div>
                    <span className="fs-chart-stat-sep" aria-hidden="true">
                      ·
                    </span>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">Latest MoM</span>
                      <span className="fs-chart-stat-value" data-testid="monthly-mom-latest">
                        {monthlySummary.latestMomGrowthPct !== null
                          ? formatSignedPct(monthlySummary.latestMomGrowthPct)
                          : 'N/A'}
                      </span>
                    </div>
                    {monthlySummary.bestGrowthMonth &&
                    monthlySummary.bestGrowthMonth.momDeltaPct !== null ? (
                      <>
                        <span className="fs-chart-stat-sep" aria-hidden="true">
                          ·
                        </span>
                        <div className="fs-chart-stat">
                          <span className="fs-chart-stat-label">Best MoM gain</span>
                          <span className="fs-chart-stat-value" data-testid="monthly-mom-best">
                            {monthlySummary.bestGrowthMonth.label} (
                            {formatSignedPct(monthlySummary.bestGrowthMonth.momDeltaPct)})
                          </span>
                        </div>
                      </>
                    ) : null}
                  </>
                ) : (
                  <>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">Total revenue</span>
                      <span className="fs-chart-stat-value" data-testid="monthly-revenue-total">
                        {formatMoneyMinor(monthlySummary.totalRevenueMinor)}
                      </span>
                    </div>
                    <span className="fs-chart-stat-sep" aria-hidden="true">
                      ·
                    </span>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">Monthly avg</span>
                      <span className="fs-chart-stat-value" data-testid="monthly-revenue-avg">
                        {formatMoneyMinor(monthlySummary.averageMonthlyMinor)}
                      </span>
                    </div>
                    {monthlySummary.peakMonth ? (
                      <>
                        <span className="fs-chart-stat-sep" aria-hidden="true">
                          ·
                        </span>
                        <div className="fs-chart-stat">
                          <span className="fs-chart-stat-label">Peak month</span>
                          <span className="fs-chart-stat-value" data-testid="monthly-revenue-peak">
                            {monthlySummary.peakMonth.label} (
                            {monthlySummary.peakMonth.formattedRevenue})
                          </span>
                        </div>
                      </>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}

            {showMonthlyYoYChart ? (
              <div className="fs-chart-stats" data-testid="yoy-revenue-summary">
                {isMomGrowthMode ? (
                  <>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">
                        {yoySummary.currentYear} avg MoM
                      </span>
                      <span className="fs-chart-stat-value" data-testid="yoy-current-mom-avg">
                        {yoySummary.avgCurrentMomPct !== null
                          ? formatSignedPct(yoySummary.avgCurrentMomPct)
                          : 'N/A'}
                      </span>
                    </div>
                    {yoySummary.hasComparisonYear ? (
                      <>
                        <span className="fs-chart-stat-sep" aria-hidden="true">
                          ·
                        </span>
                        <div className="fs-chart-stat">
                          <span className="fs-chart-stat-label">
                            {yoySummary.previousYear} avg MoM
                          </span>
                          <span className="fs-chart-stat-value" data-testid="yoy-previous-mom-avg">
                            {yoySummary.avgPreviousMomPct !== null
                              ? formatSignedPct(yoySummary.avgPreviousMomPct)
                              : 'N/A'}
                          </span>
                        </div>
                      </>
                    ) : null}
                    {yoySummary.overallYoYDeltaPct !== null ? (
                      <>
                        <span className="fs-chart-stat-sep" aria-hidden="true">
                          ·
                        </span>
                        <div className="fs-chart-stat">
                          <span className="fs-chart-stat-label">Overall YoY</span>
                          <span className="fs-chart-stat-value" data-testid="yoy-overall-delta">
                            {formatSignedPct(yoySummary.overallYoYDeltaPct)}
                          </span>
                        </div>
                      </>
                    ) : null}
                  </>
                ) : (
                  <>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">{yoySummary.currentYear} total</span>
                      <span className="fs-chart-stat-value" data-testid="yoy-current-total">
                        {formatMoneyMinor(yoySummary.currentYearTotalMinor)}
                      </span>
                    </div>
                    <span className="fs-chart-stat-sep" aria-hidden="true">
                      ·
                    </span>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">
                        {yoySummary.previousYear ? `${yoySummary.previousYear} total` : 'Prior year'}
                      </span>
                      <span className="fs-chart-stat-value" data-testid="yoy-previous-total">
                        {yoySummary.hasComparisonYear
                          ? formatMoneyMinor(yoySummary.previousYearTotalMinor)
                          : 'No prior-year data'}
                      </span>
                    </div>
                    {yoySummary.overallYoYDeltaPct !== null &&
                    yoySummary.overallYoYDeltaMinor !== null ? (
                      <>
                        <span className="fs-chart-stat-sep" aria-hidden="true">
                          ·
                        </span>
                        <div className="fs-chart-stat">
                          <span className="fs-chart-stat-label">YoY change</span>
                          <span className="fs-chart-stat-value" data-testid="yoy-overall-delta">
                            {formatSignedPct(yoySummary.overallYoYDeltaPct)} (
                            {formatSignedMoneyMinor(yoySummary.overallYoYDeltaMinor)})
                          </span>
                        </div>
                      </>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}

            {activeView === 'quarterly' && !showQuarterlyYoYChart ? (
              <div className="fs-chart-stats" data-testid="quarterly-revenue-summary">
                <div className="fs-chart-stat">
                  <span className="fs-chart-stat-label">Total revenue</span>
                  <span className="fs-chart-stat-value" data-testid="quarterly-revenue-total">
                    {formatMoneyMinor(quarterlySummary.totalRevenueMinor)}
                  </span>
                </div>
                <span className="fs-chart-stat-sep" aria-hidden="true">
                  ·
                </span>
                <div className="fs-chart-stat">
                  <span className="fs-chart-stat-label">Quarterly avg</span>
                  <span className="fs-chart-stat-value" data-testid="quarterly-revenue-avg">
                    {formatMoneyMinor(quarterlySummary.averageQuarterlyMinor)}
                  </span>
                </div>
                {quarterlySummary.latestQoQDeltaPct !== null ? (
                  <>
                    <span className="fs-chart-stat-sep" aria-hidden="true">
                      ·
                    </span>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">Latest QoQ</span>
                      <span className="fs-chart-stat-value" data-testid="quarterly-latest-qoq">
                        {formatSignedPct(quarterlySummary.latestQoQDeltaPct)}
                      </span>
                    </div>
                  </>
                ) : null}
                {quarterlySummary.peakQuarter ? (
                  <>
                    <span className="fs-chart-stat-sep" aria-hidden="true">
                      ·
                    </span>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">Peak quarter</span>
                      <span className="fs-chart-stat-value" data-testid="quarterly-revenue-peak">
                        {quarterlySummary.peakQuarter.label} (
                        {quarterlySummary.peakQuarter.formattedRevenue})
                      </span>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            {showQuarterlyYoYChart ? (
              <div className="fs-chart-stats" data-testid="quarterly-yoy-summary">
                <div className="fs-chart-stat">
                  <span className="fs-chart-stat-label">{quarterlyYoYSummary.currentYear} total</span>
                  <span className="fs-chart-stat-value" data-testid="quarterly-yoy-current-total">
                    {formatMoneyMinor(quarterlyYoYSummary.currentYearTotalMinor)}
                  </span>
                </div>
                <span className="fs-chart-stat-sep" aria-hidden="true">
                  ·
                </span>
                <div className="fs-chart-stat">
                  <span className="fs-chart-stat-label">
                    {quarterlyYoYSummary.previousYear} total
                  </span>
                  <span className="fs-chart-stat-value" data-testid="quarterly-yoy-previous-total">
                    {formatMoneyMinor(quarterlyYoYSummary.previousYearTotalMinor)}
                  </span>
                </div>
                {quarterlyYoYSummary.overallYoYDeltaPct !== null &&
                quarterlyYoYSummary.overallYoYDeltaMinor !== null ? (
                  <>
                    <span className="fs-chart-stat-sep" aria-hidden="true">
                      ·
                    </span>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">YoY change</span>
                      <span className="fs-chart-stat-value" data-testid="quarterly-yoy-delta">
                        {formatSignedPct(quarterlyYoYSummary.overallYoYDeltaPct)} (
                        {formatSignedMoneyMinor(quarterlyYoYSummary.overallYoYDeltaMinor)})
                      </span>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            {activeView === 'category' && !showCategoryYoYChart ? (
              <div className="fs-chart-stats" data-testid="category-revenue-summary">
                <div className="fs-chart-stat">
                  <span className="fs-chart-stat-label">Total revenue</span>
                  <span className="fs-chart-stat-value" data-testid="category-revenue-total">
                    {formatMoneyMinor(categorySummary.totalRevenueMinor)}
                  </span>
                </div>
                <span className="fs-chart-stat-sep" aria-hidden="true">
                  ·
                </span>
                <div className="fs-chart-stat">
                  <span className="fs-chart-stat-label">
                    {categorySummary.groupingBasis === 'stream' ? 'Revenue streams' : 'Categories'}
                  </span>
                  <span className="fs-chart-stat-value" data-testid="category-count">
                    {categorySummary.totalCategoryCount}
                  </span>
                </div>
                {categorySummary.topCategory ? (
                  <>
                    <span className="fs-chart-stat-sep" aria-hidden="true">
                      ·
                    </span>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">Top share</span>
                      <span className="fs-chart-stat-value" data-testid="category-top-share">
                        {categorySummary.topCategory.fullLabel} (
                        {categorySummary.topCategory.sharePct.toFixed(1)}%)
                      </span>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            {showCategoryYoYChart ? (
              <div className="fs-chart-stats" data-testid="category-yoy-summary">
                <div className="fs-chart-stat">
                  <span className="fs-chart-stat-label">{categoryYoYSummary.currentYear} total</span>
                  <span className="fs-chart-stat-value" data-testid="category-yoy-current-total">
                    {formatMoneyMinor(categoryYoYSummary.currentYearTotalMinor)}
                  </span>
                </div>
                <span className="fs-chart-stat-sep" aria-hidden="true">
                  ·
                </span>
                <div className="fs-chart-stat">
                  <span className="fs-chart-stat-label">
                    {categoryYoYSummary.previousYear} total
                  </span>
                  <span className="fs-chart-stat-value" data-testid="category-yoy-previous-total">
                    {formatMoneyMinor(categoryYoYSummary.previousYearTotalMinor)}
                  </span>
                </div>
                {categoryYoYSummary.overallYoYDeltaPct !== null &&
                categoryYoYSummary.overallYoYDeltaMinor !== null ? (
                  <>
                    <span className="fs-chart-stat-sep" aria-hidden="true">
                      ·
                    </span>
                    <div className="fs-chart-stat">
                      <span className="fs-chart-stat-label">YoY change</span>
                      <span className="fs-chart-stat-value" data-testid="category-yoy-delta">
                        {formatSignedPct(categoryYoYSummary.overallYoYDeltaPct)} (
                        {formatSignedMoneyMinor(categoryYoYSummary.overallYoYDeltaMinor)})
                      </span>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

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
                  <AnnotationIcon kind={activeAnnotation?.kind} />
                </span>

                <div className="fs-chart-annotation-text">
                  <span
                    className="fs-chart-annotation-title"
                    data-testid="monthly-revenue-annotation-title"
                  >
                    {annotationCopy.title}
                  </span>
                  <span
                    className="fs-chart-annotation-detail"
                    data-testid="monthly-revenue-annotation-detail"
                  >
                    {annotationCopy.detail}
                  </span>
                </div>
              </div>

              {activeTriggers.length > 0 ? (
                <div
                  className="fs-chart-annotation-triggers"
                  data-testid="monthly-revenue-annotation-triggers"
                  aria-label="Flagged peaks and anomalies"
                >
                  {activeTriggers.map((trigger) => {
                    const isActive = hoveredKey === trigger.key;
                    return (
                      <button
                        key={trigger.key}
                        type="button"
                        className={`fs-chart-trigger-btn ${isActive ? 'is-active' : ''}`}
                        onMouseEnter={() => setHoveredKey(trigger.key)}
                        onMouseLeave={handleMouseLeave}
                        onFocus={() => setHoveredKey(trigger.key)}
                        onBlur={handleMouseLeave}
                        onClick={() =>
                          setHoveredKey((cur) => (cur === trigger.key ? null : trigger.key))
                        }
                        aria-pressed={isActive}
                        data-testid={trigger.testId}
                      >
                        {trigger.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {/* Recharts Stage */}
            <div
              className="fs-chart-stage"
              style={{ height: `${height}px` }}
              data-testid="monthly-revenue-bar-container"
            >
              {activeView === 'monthly' && !showMonthlyYoYChart ? (
                isMomGrowthMode && !monthlySummary.hasMomGrowthData ? (
                  <div className="fs-chart-empty" data-testid="monthly-mom-empty">
                    <span className="fs-empty-title">Not enough months for MoM growth</span>
                    <span className="fs-empty-copy">
                      At least two consecutive months with prior-month revenue are needed to plot
                      percentage-over-previous-month growth rates.
                    </span>
                    <Button
                      variant="secondary"
                      onClick={() => handleSelectMetricMode('absolute')}
                    >
                      Switch to Absolute
                    </Button>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={height}>
                    <BarChart
                      data={[...monthlySummary.points]}
                      margin={{ top: 24, right: 16, left: 4, bottom: 4 }}
                      onMouseMove={handleMonthlyMouseMove}
                      onMouseLeave={handleMouseLeave}
                    >
                      <CartesianGrid
                        stroke="var(--chart-grid, #D3BCC0)"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{
                          fill: 'var(--chart-axis, #0E103D)',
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
                          isMomGrowthMode
                            ? formatCompactAxisPercent(val)
                            : formatCompactAxisCurrency(val, currencySymbol)
                        }
                        tick={{
                          fill: 'var(--chart-axis, #0E103D)',
                          fontSize: 12,
                          fontFamily: 'JetBrains Mono, monospace',
                        }}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--chart-cursor, rgba(242, 215, 238, 0.55))' }}
                        content={<RevenueTooltip metricMode={effectiveMetricMode} />}
                      />
                      {isMomGrowthMode ? (
                        <ReferenceLine
                          y={0}
                          stroke="var(--chart-zero-line, #64748B)"
                          strokeWidth={1.25}
                        />
                      ) : null}
                      {isMomGrowthMode && monthlySummary.avgMomGrowthPct !== null ? (
                        <ReferenceLine
                          y={monthlySummary.avgMomGrowthPct}
                          stroke="var(--chart-ref, #69306D)"
                          strokeDasharray="4 4"
                          strokeOpacity={0.65}
                          label={{
                            value: `Avg ${formatSignedPct(monthlySummary.avgMomGrowthPct)}`,
                            position: 'insideTopRight',
                            fill: 'var(--chart-ref, #69306D)',
                            fontSize: 11,
                            fontFamily: 'JetBrains Mono, monospace',
                          }}
                        />
                      ) : null}
                      {!isMomGrowthMode && monthlySummary.averageMonthly > 0 ? (
                        <ReferenceLine
                          y={monthlySummary.averageMonthly}
                          stroke="var(--chart-ref, #69306D)"
                          strokeDasharray="4 4"
                          strokeOpacity={0.65}
                          label={{
                            value: `Avg ${formatCompactAxisCurrency(monthlySummary.averageMonthly, currencySymbol)}`,
                            position: 'insideTopRight',
                            fill: 'var(--chart-ref, #69306D)',
                            fontSize: 11,
                            fontFamily: 'JetBrains Mono, monospace',
                          }}
                        />
                      ) : null}
                      {activeMonthlyPoint ? (
                        <ReferenceLine
                          x={activeMonthlyPoint.label}
                          stroke="var(--chart-ref, #69306D)"
                          strokeDasharray="2 2"
                          strokeOpacity={0.65}
                        />
                      ) : null}
                      <Bar
                        dataKey={isMomGrowthMode ? 'momDeltaPct' : 'revenue'}
                        name={isMomGrowthMode ? 'MoM growth (%)' : 'Monthly revenue'}
                        radius={[6, 6, 0, 0]}
                        maxBarSize={52}
                        onMouseEnter={handleMonthlyBarEnter}
                        onMouseLeave={handleMouseLeave}
                      >
                        {monthlySummary.points.map((entry) => {
                          const isHovered = activeMonthlyPoint?.monthKey === entry.monthKey;
                          const isDrop = !isMomGrowthMode && entry.annotation?.kind === 'drop';
                          return (
                            <Cell
                              key={entry.monthKey}
                              fill={getMonthlyBarFill(entry)}
                              stroke={
                                isHovered
                                  ? 'var(--chart-bar-hover-stroke, #0E103D)'
                                  : isDrop
                                    ? 'var(--chart-bar-muted-stroke, #69306D)'
                                    : 'transparent'
                              }
                              strokeWidth={isHovered ? 2 : isDrop ? 1.5 : 0}
                              fillOpacity={activeMonthlyPoint && !isHovered ? 0.65 : 1}
                            />
                          );
                        })}
                      </Bar>
                      {activeMonthlyPoint?.annotation &&
                      (!isMomGrowthMode || activeMonthlyPoint.momDeltaPct !== null) ? (
                        <ReferenceDot
                          x={activeMonthlyPoint.label}
                          y={
                            isMomGrowthMode
                              ? (activeMonthlyPoint.momDeltaPct ?? 0)
                              : activeMonthlyPoint.revenue
                          }
                          r={6}
                          fill={
                            isMomGrowthMode
                              ? (activeMonthlyPoint.momDeltaPct ?? 0) < 0
                                ? 'var(--chart-bar-neg, #DC2626)'
                                : 'var(--chart-bar-pos-peak, #15803D)'
                              : activeMonthlyPoint.annotation.kind === 'drop'
                                ? 'var(--chart-bar-surge, #0E103D)'
                                : 'var(--chart-bar-peak, #69306D)'
                          }
                          stroke="var(--chart-dot-stroke, #FFFFFF)"
                          strokeWidth={2}
                          label={{
                            value: isMomGrowthMode
                              ? `${activeMonthlyPoint.annotation.shortLabel}: ${formatSignedPct(activeMonthlyPoint.momDeltaPct ?? 0)}`
                              : `${activeMonthlyPoint.annotation.shortLabel}: ${activeMonthlyPoint.formattedRevenue}`,
                            position:
                              isMomGrowthMode && (activeMonthlyPoint.momDeltaPct ?? 0) < 0
                                ? 'bottom'
                                : 'top',
                            fill: 'var(--chart-dot-label, #0E103D)',
                            fontSize: 11.5,
                            fontWeight: 700,
                            fontFamily: 'JetBrains Mono, monospace',
                            offset: 10,
                          }}
                        />
                      ) : null}
                    </BarChart>
                  </ResponsiveContainer>
                )
              ) : null}

              {showMonthlyYoYChart ? (
                isMomGrowthMode && !yoySummary.hasMomGrowthData ? (
                  <div className="fs-chart-empty" data-testid="yoy-mom-empty">
                    <span className="fs-empty-title">Not enough months for MoM growth</span>
                    <span className="fs-empty-copy">
                      At least two consecutive months with prior-month revenue are needed to compare
                      month-over-month growth rates.
                    </span>
                    <Button
                      variant="secondary"
                      onClick={() => handleSelectMetricMode('absolute')}
                    >
                      Switch to Absolute
                    </Button>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={height}>
                    <BarChart
                      data={[...yoySummary.points]}
                      margin={{ top: 24, right: 16, left: 4, bottom: 4 }}
                      onMouseMove={handleYoYMouseMove}
                      onMouseLeave={handleMouseLeave}
                      barGap={3}
                    >
                      <CartesianGrid
                        stroke="var(--chart-grid, #D3BCC0)"
                        strokeDasharray="3 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{
                          fill: 'var(--chart-axis, #0E103D)',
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
                          isMomGrowthMode
                            ? formatCompactAxisPercent(val)
                            : formatCompactAxisCurrency(val, currencySymbol)
                        }
                        tick={{
                          fill: 'var(--chart-axis, #0E103D)',
                          fontSize: 12,
                          fontFamily: 'JetBrains Mono, monospace',
                        }}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--chart-cursor, rgba(242, 215, 238, 0.55))' }}
                        content={
                          <YearOverYearTooltip
                            currentYear={yoySummary.currentYear}
                            previousYear={yoySummary.previousYear}
                            metricMode={effectiveMetricMode}
                          />
                        }
                      />
                      {isMomGrowthMode ? (
                        <ReferenceLine
                          y={0}
                          stroke="var(--chart-zero-line, #64748B)"
                          strokeWidth={1.25}
                        />
                      ) : null}
                      {activeYoYPoint ? (
                        <ReferenceLine
                          x={activeYoYPoint.label}
                          stroke="var(--chart-ref, #69306D)"
                          strokeDasharray="2 2"
                          strokeOpacity={0.65}
                        />
                      ) : null}
                      {yoySummary.hasComparisonYear ? (
                        <Bar
                          dataKey={isMomGrowthMode ? 'previousMomDeltaPct' : 'previousRevenue'}
                          name={
                            isMomGrowthMode
                              ? `Prior Year (${yoySummary.previousYear}) MoM %`
                              : `Prior Year (${yoySummary.previousYear})`
                          }
                          radius={[5, 5, 0, 0]}
                          maxBarSize={32}
                          onMouseEnter={handleMonthlyBarEnter}
                          onMouseLeave={handleMouseLeave}
                        >
                          {yoySummary.points.map((entry) => {
                            const isHovered = activeYoYPoint?.monthKey === entry.monthKey;
                            return (
                              <Cell
                                key={`prev-${entry.monthKey}`}
                                fill="var(--chart-bar-prior, #D3BCC0)"
                                stroke={
                                  isHovered
                                    ? 'var(--chart-bar-hover-stroke, #0E103D)'
                                    : 'var(--chart-bar-prior-stroke, #A5668B)'
                                }
                                strokeWidth={isHovered ? 1.8 : 1.2}
                                fillOpacity={activeYoYPoint && !isHovered ? 0.6 : 1}
                              />
                            );
                          })}
                        </Bar>
                      ) : null}
                      <Bar
                        dataKey={isMomGrowthMode ? 'currentMomDeltaPct' : 'currentRevenue'}
                        name={
                          isMomGrowthMode
                            ? `Current Year (${yoySummary.currentYear ?? ''}) MoM %`
                            : `Current Year (${yoySummary.currentYear ?? ''})`
                        }
                        radius={[5, 5, 0, 0]}
                        maxBarSize={yoySummary.hasComparisonYear ? 32 : 52}
                        onMouseEnter={handleMonthlyBarEnter}
                        onMouseLeave={handleMouseLeave}
                      >
                        {yoySummary.points.map((entry) => {
                          const isHovered = activeYoYPoint?.monthKey === entry.monthKey;
                          const fill = isMomGrowthMode
                            ? entry.currentMomDeltaPct === null
                              ? 'var(--chart-bar-muted, #CBD5E1)'
                              : entry.currentMomDeltaPct < 0
                                ? 'var(--chart-bar-neg, #DC2626)'
                                : 'var(--chart-bar-pos, #16A34A)'
                            : entry.isPeak
                              ? 'var(--chart-bar-peak, #69306D)'
                              : entry.annotation?.kind === 'surge'
                                ? 'var(--chart-bar-surge, #0E103D)'
                                : entry.annotation?.kind === 'drop'
                                  ? 'var(--chart-bar-standard, #A5668B)'
                                  : 'var(--chart-bar-peak, #69306D)';
                          return (
                            <Cell
                              key={`cur-${entry.monthKey}`}
                              fill={fill}
                              stroke={
                                isHovered
                                  ? 'var(--chart-bar-hover-stroke, #0E103D)'
                                  : 'transparent'
                              }
                              strokeWidth={isHovered ? 2 : 0}
                              fillOpacity={activeYoYPoint && !isHovered ? 0.65 : 1}
                            />
                          );
                        })}
                      </Bar>
                      {activeYoYPoint?.annotation && !isMomGrowthMode ? (
                        <ReferenceDot
                          x={activeYoYPoint.label}
                          y={Math.max(activeYoYPoint.currentRevenue, activeYoYPoint.previousRevenue)}
                          r={6}
                          fill={
                            activeYoYPoint.annotation.kind === 'drop'
                              ? 'var(--chart-bar-surge, #0E103D)'
                              : 'var(--chart-bar-peak, #69306D)'
                          }
                          stroke="var(--chart-dot-stroke, #FFFFFF)"
                          strokeWidth={2}
                          label={{
                            value:
                              activeYoYPoint.yoyDeltaPct !== null
                                ? `${activeYoYPoint.annotation.shortLabel}: ${formatSignedPct(activeYoYPoint.yoyDeltaPct)}`
                                : `${activeYoYPoint.annotation.shortLabel}: ${activeYoYPoint.formattedCurrent}`,
                            position: 'top',
                            fill: 'var(--chart-dot-label, #0E103D)',
                            fontSize: 11.5,
                            fontWeight: 700,
                            fontFamily: 'JetBrains Mono, monospace',
                            offset: 10,
                          }}
                        />
                      ) : null}
                    </BarChart>
                  </ResponsiveContainer>
                )
              ) : null}

              {activeView === 'quarterly' && !showQuarterlyYoYChart ? (
                <ResponsiveContainer width="100%" height={height}>
                  <BarChart
                    data={[...quarterlySummary.points]}
                    margin={{ top: 24, right: 16, left: 4, bottom: 4 }}
                    onMouseMove={handleQuarterlyMouseMove}
                    onMouseLeave={handleMouseLeave}
                  >
                    <CartesianGrid stroke="var(--chart-grid, #D3BCC0)" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{
                        fill: 'var(--chart-axis, #0E103D)',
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
                        fill: 'var(--chart-axis, #0E103D)',
                        fontSize: 12,
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--chart-cursor, rgba(242, 215, 238, 0.55))' }}
                      content={<QuarterlyTooltip />}
                    />
                    {quarterlySummary.averageQuarterly > 0 ? (
                      <ReferenceLine
                        y={quarterlySummary.averageQuarterly}
                        stroke="var(--chart-ref, #69306D)"
                        strokeDasharray="4 4"
                        strokeOpacity={0.65}
                        label={{
                          value: `Avg ${formatCompactAxisCurrency(quarterlySummary.averageQuarterly, currencySymbol)}`,
                          position: 'insideTopRight',
                          fill: 'var(--chart-ref, #69306D)',
                          fontSize: 11,
                          fontFamily: 'JetBrains Mono, monospace',
                        }}
                      />
                    ) : null}
                    {activeQuarterlyPoint ? (
                      <ReferenceLine
                        x={activeQuarterlyPoint.label}
                        stroke="var(--chart-ref, #69306D)"
                        strokeDasharray="2 2"
                        strokeOpacity={0.65}
                      />
                    ) : null}
                    <Bar
                      dataKey="revenue"
                      name="Quarterly revenue"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={64}
                      onMouseEnter={handleQuarterlyBarEnter}
                      onMouseLeave={handleMouseLeave}
                    >
                      {quarterlySummary.points.map((entry) => {
                        const isHovered = activeQuarterlyPoint?.quarterKey === entry.quarterKey;
                        const isDrop = entry.annotation?.kind === 'drop';
                        return (
                          <Cell
                            key={entry.quarterKey}
                            fill={getQuarterlyBarFill(entry)}
                            stroke={
                              isHovered
                                ? 'var(--chart-bar-hover-stroke, #0E103D)'
                                : isDrop
                                  ? 'var(--chart-bar-muted-stroke, #69306D)'
                                  : 'transparent'
                            }
                            strokeWidth={isHovered ? 2 : isDrop ? 1.5 : 0}
                            fillOpacity={activeQuarterlyPoint && !isHovered ? 0.65 : 1}
                          />
                        );
                      })}
                    </Bar>
                    {activeQuarterlyPoint?.annotation ? (
                      <ReferenceDot
                        x={activeQuarterlyPoint.label}
                        y={activeQuarterlyPoint.revenue}
                        r={6}
                        fill={
                          activeQuarterlyPoint.annotation.kind === 'drop'
                            ? 'var(--chart-bar-surge, #0E103D)'
                            : 'var(--chart-bar-peak, #69306D)'
                        }
                        stroke="var(--chart-dot-stroke, #FFFFFF)"
                        strokeWidth={2}
                        label={{
                          value:
                            activeQuarterlyPoint.qoqDeltaPct !== null
                              ? `${activeQuarterlyPoint.annotation.shortLabel}: ${formatSignedPct(activeQuarterlyPoint.qoqDeltaPct)} QoQ`
                              : `${activeQuarterlyPoint.annotation.shortLabel}: ${activeQuarterlyPoint.formattedRevenue}`,
                          position: 'top',
                          fill: 'var(--chart-dot-label, #0E103D)',
                          fontSize: 11.5,
                          fontWeight: 700,
                          fontFamily: 'JetBrains Mono, monospace',
                          offset: 10,
                        }}
                      />
                    ) : null}
                  </BarChart>
                </ResponsiveContainer>
              ) : null}

              {showQuarterlyYoYChart ? (
                <ResponsiveContainer width="100%" height={height}>
                  <BarChart
                    data={[...quarterlyYoYSummary.points]}
                    margin={{ top: 24, right: 16, left: 4, bottom: 4 }}
                    onMouseMove={handleQuarterlyMouseMove}
                    onMouseLeave={handleMouseLeave}
                    barGap={4}
                  >
                    <CartesianGrid stroke="var(--chart-grid, #D3BCC0)" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{
                        fill: 'var(--chart-axis, #0E103D)',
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
                        fill: 'var(--chart-axis, #0E103D)',
                        fontSize: 12,
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--chart-cursor, rgba(242, 215, 238, 0.55))' }}
                      content={
                        <YearOverYearTooltip
                          currentYear={quarterlyYoYSummary.currentYear}
                          previousYear={quarterlyYoYSummary.previousYear}
                        />
                      }
                    />
                    {activeQuarterlyYoYPoint ? (
                      <ReferenceLine
                        x={activeQuarterlyYoYPoint.label}
                        stroke="var(--chart-ref, #69306D)"
                        strokeDasharray="2 2"
                        strokeOpacity={0.65}
                      />
                    ) : null}
                    <Bar
                      dataKey="previousRevenue"
                      name={`Prior Year (${quarterlyYoYSummary.previousYear})`}
                      radius={[5, 5, 0, 0]}
                      maxBarSize={42}
                      onMouseEnter={handleQuarterlyBarEnter}
                      onMouseLeave={handleMouseLeave}
                    >
                      {quarterlyYoYSummary.points.map((entry) => {
                        const isHovered = activeQuarterlyYoYPoint?.quarterKey === entry.quarterKey;
                        return (
                          <Cell
                            key={`q-prev-${entry.quarterKey}`}
                            fill="var(--chart-bar-prior, #D3BCC0)"
                            stroke={
                              isHovered
                                ? 'var(--chart-bar-hover-stroke, #0E103D)'
                                : 'var(--chart-bar-prior-stroke, #A5668B)'
                            }
                            strokeWidth={isHovered ? 1.8 : 1.2}
                            fillOpacity={activeQuarterlyYoYPoint && !isHovered ? 0.6 : 1}
                          />
                        );
                      })}
                    </Bar>
                    <Bar
                      dataKey="currentRevenue"
                      name={`Current Year (${quarterlyYoYSummary.currentYear})`}
                      radius={[5, 5, 0, 0]}
                      maxBarSize={42}
                      onMouseEnter={handleQuarterlyBarEnter}
                      onMouseLeave={handleMouseLeave}
                    >
                      {quarterlyYoYSummary.points.map((entry) => {
                        const isHovered = activeQuarterlyYoYPoint?.quarterKey === entry.quarterKey;
                        const fill = entry.isPeak
                          ? 'var(--chart-bar-peak, #69306D)'
                          : entry.annotation?.kind === 'surge'
                            ? 'var(--chart-bar-surge, #0E103D)'
                            : 'var(--chart-bar-peak, #69306D)';
                        return (
                          <Cell
                            key={`q-cur-${entry.quarterKey}`}
                            fill={fill}
                            stroke={
                              isHovered ? 'var(--chart-bar-hover-stroke, #0E103D)' : 'transparent'
                            }
                            strokeWidth={isHovered ? 2 : 0}
                            fillOpacity={activeQuarterlyYoYPoint && !isHovered ? 0.65 : 1}
                          />
                        );
                      })}
                    </Bar>
                    {activeQuarterlyYoYPoint?.annotation ? (
                      <ReferenceDot
                        x={activeQuarterlyYoYPoint.label}
                        y={Math.max(
                          activeQuarterlyYoYPoint.currentRevenue,
                          activeQuarterlyYoYPoint.previousRevenue
                        )}
                        r={6}
                        fill={
                          activeQuarterlyYoYPoint.annotation.kind === 'drop'
                            ? 'var(--chart-bar-surge, #0E103D)'
                            : 'var(--chart-bar-peak, #69306D)'
                        }
                        stroke="var(--chart-dot-stroke, #FFFFFF)"
                        strokeWidth={2}
                        label={{
                          value:
                            activeQuarterlyYoYPoint.yoyDeltaPct !== null
                              ? `${activeQuarterlyYoYPoint.annotation.shortLabel}: ${formatSignedPct(activeQuarterlyYoYPoint.yoyDeltaPct)}`
                              : `${activeQuarterlyYoYPoint.annotation.shortLabel}: ${activeQuarterlyYoYPoint.formattedCurrent}`,
                          position: 'top',
                          fill: 'var(--chart-dot-label, #0E103D)',
                          fontSize: 11.5,
                          fontWeight: 700,
                          fontFamily: 'JetBrains Mono, monospace',
                          offset: 10,
                        }}
                      />
                    ) : null}
                  </BarChart>
                </ResponsiveContainer>
              ) : null}

              {activeView === 'category' && !showCategoryYoYChart ? (
                <ResponsiveContainer width="100%" height={height}>
                  <BarChart
                    data={[...categorySummary.points]}
                    margin={{ top: 24, right: 16, left: 4, bottom: 4 }}
                    onMouseMove={handleCategoryMouseMove}
                    onMouseLeave={handleMouseLeave}
                  >
                    <CartesianGrid stroke="var(--chart-grid, #D3BCC0)" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{
                        fill: 'var(--chart-axis, #0E103D)',
                        fontSize: 11.5,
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
                        fill: 'var(--chart-axis, #0E103D)',
                        fontSize: 12,
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--chart-cursor, rgba(242, 215, 238, 0.55))' }}
                      content={<CategoryTooltip />}
                    />
                    {activeCategoryPoint ? (
                      <ReferenceLine
                        x={activeCategoryPoint.label}
                        stroke="var(--chart-ref, #69306D)"
                        strokeDasharray="2 2"
                        strokeOpacity={0.65}
                      />
                    ) : null}
                    <Bar
                      dataKey="revenue"
                      name="Category revenue"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={64}
                      onMouseEnter={handleCategoryBarEnter}
                      onMouseLeave={handleMouseLeave}
                    >
                      {categorySummary.points.map((entry, idx) => {
                        const isHovered = activeCategoryPoint?.categoryKey === entry.categoryKey;
                        const isMuted =
                          entry.categoryKey === '__other__' || entry.annotation?.kind === 'drop';
                        return (
                          <Cell
                            key={entry.categoryKey}
                            fill={getCategoryBarFill(entry, idx)}
                            stroke={
                              isHovered
                                ? 'var(--chart-bar-hover-stroke, #0E103D)'
                                : isMuted
                                  ? 'var(--chart-bar-muted-stroke, #69306D)'
                                  : 'transparent'
                            }
                            strokeWidth={isHovered ? 2 : isMuted ? 1.5 : 0}
                            fillOpacity={activeCategoryPoint && !isHovered ? 0.65 : 1}
                          />
                        );
                      })}
                    </Bar>
                    {activeCategoryPoint?.annotation ? (
                      <ReferenceDot
                        x={activeCategoryPoint.label}
                        y={activeCategoryPoint.revenue}
                        r={6}
                        fill={
                          activeCategoryPoint.annotation.kind === 'drop'
                            ? 'var(--chart-bar-surge, #0E103D)'
                            : 'var(--chart-bar-peak, #69306D)'
                        }
                        stroke="var(--chart-dot-stroke, #FFFFFF)"
                        strokeWidth={2}
                        label={{
                          value: `${activeCategoryPoint.sharePct.toFixed(1)}% · ${activeCategoryPoint.formattedRevenue}`,
                          position: 'top',
                          fill: 'var(--chart-dot-label, #0E103D)',
                          fontSize: 11.5,
                          fontWeight: 700,
                          fontFamily: 'JetBrains Mono, monospace',
                          offset: 10,
                        }}
                      />
                    ) : null}
                  </BarChart>
                </ResponsiveContainer>
              ) : null}

              {showCategoryYoYChart ? (
                <ResponsiveContainer width="100%" height={height}>
                  <BarChart
                    data={[...categoryYoYSummary.points]}
                    margin={{ top: 24, right: 16, left: 4, bottom: 4 }}
                    onMouseMove={handleCategoryMouseMove}
                    onMouseLeave={handleMouseLeave}
                    barGap={4}
                  >
                    <CartesianGrid stroke="var(--chart-grid, #D3BCC0)" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      axisLine={false}
                      tickLine={false}
                      tick={{
                        fill: 'var(--chart-axis, #0E103D)',
                        fontSize: 11.5,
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
                        fill: 'var(--chart-axis, #0E103D)',
                        fontSize: 12,
                        fontFamily: 'JetBrains Mono, monospace',
                      }}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--chart-cursor, rgba(242, 215, 238, 0.55))' }}
                      content={
                        <YearOverYearTooltip
                          currentYear={categoryYoYSummary.currentYear}
                          previousYear={categoryYoYSummary.previousYear}
                        />
                      }
                    />
                    {activeCategoryYoYPoint ? (
                      <ReferenceLine
                        x={activeCategoryYoYPoint.label}
                        stroke="var(--chart-ref, #69306D)"
                        strokeDasharray="2 2"
                        strokeOpacity={0.65}
                      />
                    ) : null}
                    <Bar
                      dataKey="previousRevenue"
                      name={`Prior Year (${categoryYoYSummary.previousYear})`}
                      radius={[5, 5, 0, 0]}
                      maxBarSize={36}
                      onMouseEnter={handleCategoryBarEnter}
                      onMouseLeave={handleMouseLeave}
                    >
                      {categoryYoYSummary.points.map((entry) => {
                        const isHovered =
                          activeCategoryYoYPoint?.categoryKey === entry.categoryKey;
                        return (
                          <Cell
                            key={`cat-prev-${entry.categoryKey}`}
                            fill="var(--chart-bar-prior, #D3BCC0)"
                            stroke={
                              isHovered
                                ? 'var(--chart-bar-hover-stroke, #0E103D)'
                                : 'var(--chart-bar-prior-stroke, #A5668B)'
                            }
                            strokeWidth={isHovered ? 1.8 : 1.2}
                            fillOpacity={activeCategoryYoYPoint && !isHovered ? 0.6 : 1}
                          />
                        );
                      })}
                    </Bar>
                    <Bar
                      dataKey="currentRevenue"
                      name={`Current Year (${categoryYoYSummary.currentYear})`}
                      radius={[5, 5, 0, 0]}
                      maxBarSize={36}
                      onMouseEnter={handleCategoryBarEnter}
                      onMouseLeave={handleMouseLeave}
                    >
                      {categoryYoYSummary.points.map((entry) => {
                        const isHovered =
                          activeCategoryYoYPoint?.categoryKey === entry.categoryKey;
                        const fill = entry.isPeak
                          ? 'var(--chart-bar-peak, #69306D)'
                          : entry.annotation?.kind === 'surge'
                            ? 'var(--chart-bar-surge, #0E103D)'
                            : 'var(--chart-bar-peak, #69306D)';
                        return (
                          <Cell
                            key={`cat-cur-${entry.categoryKey}`}
                            fill={fill}
                            stroke={
                              isHovered ? 'var(--chart-bar-hover-stroke, #0E103D)' : 'transparent'
                            }
                            strokeWidth={isHovered ? 2 : 0}
                            fillOpacity={activeCategoryYoYPoint && !isHovered ? 0.65 : 1}
                          />
                        );
                      })}
                    </Bar>
                    {activeCategoryYoYPoint?.annotation ? (
                      <ReferenceDot
                        x={activeCategoryYoYPoint.label}
                        y={Math.max(
                          activeCategoryYoYPoint.currentRevenue,
                          activeCategoryYoYPoint.previousRevenue
                        )}
                        r={6}
                        fill={
                          activeCategoryYoYPoint.annotation.kind === 'drop'
                            ? 'var(--chart-bar-surge, #0E103D)'
                            : 'var(--chart-bar-peak, #69306D)'
                        }
                        stroke="var(--chart-dot-stroke, #FFFFFF)"
                        strokeWidth={2}
                        label={{
                          value:
                            activeCategoryYoYPoint.yoyDeltaPct !== null
                              ? `${activeCategoryYoYPoint.annotation.shortLabel}: ${formatSignedPct(activeCategoryYoYPoint.yoyDeltaPct)}`
                              : `${activeCategoryYoYPoint.sharePct.toFixed(1)}% · ${activeCategoryYoYPoint.formattedCurrent}`,
                          position: 'top',
                          fill: 'var(--chart-dot-label, #0E103D)',
                          fontSize: 11.5,
                          fontWeight: 700,
                          fontFamily: 'JetBrains Mono, monospace',
                          offset: 10,
                        }}
                      />
                    ) : null}
                  </BarChart>
                </ResponsiveContainer>
              ) : null}
            </div>

            {/* View-specific Legend Footer */}
            <div className="fs-chart-legend">
              {showMonthlyYoYChart || showQuarterlyYoYChart || showCategoryYoYChart ? (
                <div className="fs-chart-legend-items" data-testid="prior-year-legend">
                  <span className="fs-chart-legend-item">
                    <span
                      className="fs-chart-swatch"
                      style={{ background: 'var(--chart-bar-peak, #69306D)' }}
                    />
                    <span>Current Year ({yoySummary.currentYear})</span>
                  </span>
                  {yoySummary.hasComparisonYear ? (
                    <span className="fs-chart-legend-item">
                      <span
                        className="fs-chart-swatch"
                        style={{
                          background: 'var(--chart-bar-prior, #D3BCC0)',
                          border: '1.5px solid var(--chart-bar-prior-stroke, #A5668B)',
                        }}
                      />
                      <span>Prior Year ({yoySummary.previousYear})</span>
                    </span>
                  ) : null}
                </div>
              ) : null}

              {activeView === 'monthly' && !showMonthlyYoYChart ? (
                isMomGrowthMode ? (
                  <div className="fs-chart-legend-items" data-testid="monthly-mom-legend">
                    <span className="fs-chart-legend-item">
                      <span
                        className="fs-chart-swatch"
                        style={{ background: 'var(--chart-bar-pos, #16A34A)' }}
                      />
                      <span>Positive MoM growth</span>
                    </span>
                    <span className="fs-chart-legend-item">
                      <span
                        className="fs-chart-swatch"
                        style={{ background: 'var(--chart-bar-neg, #DC2626)' }}
                      />
                      <span>Negative MoM growth</span>
                    </span>
                  </div>
                ) : (
                  <div className="fs-chart-legend-items">
                    <span className="fs-chart-legend-item">
                      <span
                        className="fs-chart-swatch"
                        style={{ background: 'var(--chart-bar-peak, #69306D)' }}
                      />
                      <span>Peak month</span>
                    </span>
                    <span className="fs-chart-legend-item">
                      <span
                        className="fs-chart-swatch"
                        style={{ background: 'var(--chart-bar-standard, #A5668B)' }}
                      />
                      <span>Standard month</span>
                    </span>
                    {monthlySummary.anomalies.length > 0 ? (
                      <span className="fs-chart-legend-item">
                        <span
                          className="fs-chart-swatch"
                          style={{
                            background: 'var(--chart-bar-muted, #D3BCC0)',
                            border: '1.5px solid var(--chart-bar-muted-stroke, #69306D)',
                          }}
                        />
                        <span>Anomaly ({monthlySummary.anomalies.length})</span>
                      </span>
                    ) : null}
                  </div>
                )
              ) : null}

              {activeView === 'quarterly' && !showQuarterlyYoYChart ? (
                <div className="fs-chart-legend-items">
                  <span className="fs-chart-legend-item">
                    <span
                      className="fs-chart-swatch"
                      style={{ background: 'var(--chart-bar-peak, #69306D)' }}
                    />
                    <span>Peak quarter</span>
                  </span>
                  <span className="fs-chart-legend-item">
                    <span
                      className="fs-chart-swatch"
                      style={{ background: 'var(--chart-bar-surge, #0E103D)' }}
                    />
                    <span>QoQ acceleration</span>
                  </span>
                  <span className="fs-chart-legend-item">
                    <span
                      className="fs-chart-swatch"
                      style={{ background: 'var(--chart-bar-standard, #A5668B)' }}
                    />
                    <span>Standard quarter</span>
                  </span>
                  {quarterlySummary.anomalies.some((a) => a.annotation?.kind === 'drop') ? (
                    <span className="fs-chart-legend-item">
                      <span
                        className="fs-chart-swatch"
                        style={{
                          background: 'var(--chart-bar-muted, #D3BCC0)',
                          border: '1.5px solid var(--chart-bar-muted-stroke, #69306D)',
                        }}
                      />
                      <span>Contraction / dip</span>
                    </span>
                  ) : null}
                </div>
              ) : null}

              {activeView === 'category' && !showCategoryYoYChart ? (
                <div className="fs-chart-legend-items">
                  <span className="fs-chart-legend-item">
                    <span
                      className="fs-chart-swatch"
                      style={{ background: 'var(--chart-bar-peak, #69306D)' }}
                    />
                    <span>
                      Top {categorySummary.groupingBasis === 'stream' ? 'stream' : 'category'}
                    </span>
                  </span>
                  {categorySummary.points.length >= 2 ? (
                    <span className="fs-chart-legend-item">
                      <span
                        className="fs-chart-swatch"
                        style={{ background: 'var(--chart-bar-surge, #0E103D)' }}
                      />
                      <span>#2 contributor</span>
                    </span>
                  ) : null}
                  {categorySummary.points.length >= 3 ? (
                    <span className="fs-chart-legend-item">
                      <span
                        className="fs-chart-swatch"
                        style={{ background: 'var(--chart-bar-standard, #A5668B)' }}
                      />
                      <span>Additional contributors</span>
                    </span>
                  ) : null}
                </div>
              ) : null}

              <span className="fs-query-context">
                {monthlySummary.totalInflowCount.toLocaleString('en-US')}{' '}
                {monthlySummary.totalInflowCount === 1 ? 'inflow' : 'inflows'} · transfers &amp;
                refunds excluded
              </span>
            </div>
          </>
        ) : (
          <div className="fs-chart-empty" data-testid="monthly-revenue-empty">
            <span className="fs-empty-icon" aria-hidden="true">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="20" x2="18" y2="10" />
                <line x1="12" y1="20" x2="12" y2="4" />
                <line x1="6" y1="20" x2="6" y2="14" />
              </svg>
            </span>
            <span className="fs-empty-title">
              {hasTransactions ? 'No revenue inflows found' : 'No revenue chart yet'}
            </span>
            <span className="fs-empty-copy">
              {hasTransactions
                ? 'No positive revenue inflows were detected in this ledger (outflows, transfers, and refunds are excluded).'
                : 'Upload a CSV or Excel (.xlsx) ledger above to visualize monthly revenue trends and year-over-year performance.'}
            </span>
          </div>
        )}
      </div>

      {hasRevenueData ? (
        highestGrowthInsight ? (
          <aside
            className={`fs-growth-insight-card is-${highestGrowthInsight.direction}`}
            aria-label="Highest revenue growth month summary"
            data-testid="highest-growth-month-card"
            data-basis={highestGrowthInsight.basis}
            data-month-key={highestGrowthInsight.targetKey}
          >
            <div className="fs-growth-insight-lead">
              <span
                className={`fs-growth-insight-icon is-${highestGrowthInsight.direction}`}
                aria-hidden="true"
              >
                {highestGrowthInsight.direction === 'down' ? (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="22 17 13.5 8.5 8.5 13.5 2 7" />
                    <polyline points="16 17 22 17 22 11" />
                  </svg>
                ) : highestGrowthInsight.direction === 'flat' ? (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                ) : (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
                    <polyline points="16 7 22 7 22 13" />
                  </svg>
                )}
              </span>

              <div className="fs-growth-insight-copy">
                <div className="fs-growth-insight-kicker">
                  <span>Highest revenue growth month</span>
                  <span aria-hidden="true">·</span>
                  <span>{highestGrowthInsight.basisLabel}</span>
                </div>
                <h3
                  className="fs-growth-insight-title"
                  data-testid="highest-growth-month-name"
                >
                  {highestGrowthInsight.monthLabel}
                </h3>
                <p
                  className="fs-growth-insight-narrative"
                  data-testid="highest-growth-month-narrative"
                >
                  {highestGrowthInsight.narrative}
                </p>
              </div>
            </div>

            <div className="fs-growth-insight-right">
              <div className="fs-growth-insight-metrics">
                <div className="fs-growth-insight-metric">
                  <span
                    className={`fs-growth-insight-pct is-${highestGrowthInsight.direction}`}
                    data-testid="highest-growth-month-pct"
                  >
                    {highestGrowthInsight.formattedGrowthPct}
                  </span>
                  <span className="fs-growth-insight-metric-label">
                    {highestGrowthInsight.basis === 'yoy' ? 'YoY growth' : 'MoM growth'}
                  </span>
                </div>

                <span className="fs-growth-insight-divider" aria-hidden="true" />

                <div className="fs-growth-insight-metric">
                  <span
                    className="fs-growth-insight-revenue"
                    data-testid="highest-growth-month-revenue"
                  >
                    {highestGrowthInsight.formattedRevenue}
                  </span>
                  <span className="fs-growth-insight-metric-label">
                    {highestGrowthInsight.shortLabel} revenue
                  </span>
                </div>
              </div>

              <button
                type="button"
                className={`fs-growth-insight-action ${isTopGrowthHighlighted ? 'is-active' : ''}`}
                aria-pressed={canHighlightGrowthOnCurrentChart ? isTopGrowthHighlighted : undefined}
                onClick={handleHighlightTopGrowthMonth}
                data-testid="highest-growth-month-action"
              >
                {canHighlightGrowthOnCurrentChart
                  ? isTopGrowthHighlighted
                    ? 'Highlighted'
                    : 'Highlight month'
                  : 'Inspect in Monthly'}
              </button>
            </div>
          </aside>
        ) : (
          <aside
            className="fs-growth-insight-card is-empty"
            aria-label="Highest revenue growth month summary"
            data-testid="highest-growth-month-empty"
          >
            <div className="fs-growth-insight-lead">
              <span className="fs-growth-insight-icon is-flat" aria-hidden="true">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
                  <polyline points="16 7 22 7 22 13" />
                </svg>
              </span>
              <div className="fs-growth-insight-copy">
                <div className="fs-growth-insight-kicker">
                  <span>Highest revenue growth month</span>
                  <span aria-hidden="true">·</span>
                  <span>Needs baseline</span>
                </div>
                <p className="fs-growth-insight-narrative">
                  Upload at least two consecutive months with prior-month revenue to highlight your
                  highest monthly growth percentage.
                </p>
              </div>
            </div>
          </aside>
        )
      ) : null}
    </section>
  );
}

export default MonthlyRevenueChart;
