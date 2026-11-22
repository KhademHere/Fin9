/**
 * GitHub Primer Dark Color System, Curated Chapter Palettes, Category Colors,
 * and WCAG 2.1 Contrast Verification Utilities.
 */

import type { Category } from '../../contracts/data.js';
import type { PaletteTheme } from '../../contracts/story.js';

export type RGBTuple = [number, number, number];

export const CORE_COLORS = {
  ink: '#0D1117',
  bone: '#E6EDF3',
  paper: '#161B22',
  ghostOnInk: '#161B22',
  ghostOnBone: '#21262D',
  emptyCell: '#161B22',
  dimCell: '#0D1117',
  quietCell: '#161B22',
  ruleDark: '#30363D',
  ruleLight: '#30363D',
  mutedTextOnInk: '#8B949E',
  mutedTextOnBone: '#8B949E',
  solar: '#3FB950',
  rose: '#FF9BCE',
  olive: '#7EE787',
  ember: '#F78166',
  ochre: '#E3B341',
  coral: '#FF7B72',
  lavender: '#D2A8FF',
  mint: '#56D364',
  cobalt: '#58A6FF',
  lime: '#7EE787',
  cyan: '#79C0FF',
  peach: '#FFA657',
} as const;

/**
 * Parse a 6-digit or 3-digit hex color string into an [R, G, B] tuple (0..255).
 */
export function hexToRgb(hex: string): RGBTuple {
  const clean = hex.replace(/^#/, '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    return [r, g, b];
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

/**
 * Convert an [R, G, B] tuple (0..255) to a #RRGGBB hex string.
 */
export function rgbToHex(rgb: Readonly<RGBTuple>): string {
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    clampByte(rgb[0]).toString(16).padStart(2, '0').toUpperCase() +
    clampByte(rgb[1]).toString(16).padStart(2, '0').toUpperCase() +
    clampByte(rgb[2]).toString(16).padStart(2, '0').toUpperCase()
  );
}

/**
 * Linearly interpolate between two RGB tuples.
 */
export function mixRgb(a: Readonly<RGBTuple>, b: Readonly<RGBTuple>, t: number): RGBTuple {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * clamped,
    a[1] + (b[1] - a[1]) * clamped,
    a[2] + (b[2] - a[2]) * clamped,
  ];
}

/**
 * Compute WCAG 2.1 relative luminance (0.0 for pure black, 1.0 for pure white).
 */
export function getRelativeLuminance(hexOrRgb: string | Readonly<RGBTuple>): number {
  const [r, g, b] = typeof hexOrRgb === 'string' ? hexToRgb(hexOrRgb) : hexOrRgb;
  const toLinear = (channel: number): number => {
    const sRGB = channel / 255;
    return sRGB <= 0.04045 ? sRGB / 12.92 : Math.pow((sRGB + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * Compute WCAG 2.1 contrast ratio between two colors (range 1.0 .. 21.0).
 */
export function getContrastRatio(
  fg: string | Readonly<RGBTuple>,
  bg: string | Readonly<RGBTuple>
): number {
  const l1 = getRelativeLuminance(fg);
  const l2 = getRelativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Verify whether a foreground/background pair meets WCAG AA contrast (default >= 4.5).
 */
export function meetsContrastAA(
  fg: string | Readonly<RGBTuple>,
  bg: string | Readonly<RGBTuple>,
  minRatio = 4.5
): boolean {
  return getContrastRatio(fg, bg) >= minRatio;
}

/**
 * Category metadata and GitHub Primer high-contrast colors for all 17 canonical categories.
 * Every category color is chosen so that `getContrastRatio(color, '#0D1117') >= 4.5`.
 */
export interface CategoryMeta {
  id: Category;
  label: string;
  shortLabel: string;
  color: string;
  rgb: RGBTuple;
  textColor: string;
}

export const CATEGORY_COLORS: Record<Category, string> = {
  groceries: '#7EE787', // GitHub Bright Green
  'eating out': '#FF7B72', // GitHub Coral Red
  takeaway: '#FFA657', // GitHub Orange
  coffee: '#E3B341', // GitHub Star Amber
  transport: '#D2A8FF', // GitHub Merged Purple
  travel: '#58A6FF', // GitHub Accent Blue
  shopping: '#FF9BCE', // GitHub Sponsor Pink
  fun: '#F2CC60', // GitHub Gold
  subscriptions: '#79C0FF', // GitHub Sky Blue
  bills: '#56D364', // GitHub Success Green
  rent: '#79E4C1', // GitHub Mint Teal
  health: '#3FB950', // GitHub Contribution Green
  gifts: '#FFB4A2', // GitHub Soft Peach
  fees: '#C9D1D9', // GitHub Neutral Light
  savings: '#A5D6FF', // GitHub Ice Blue
  transfers: '#8B949E', // GitHub Muted Grey
  income: '#F78166', // GitHub Active Tab Coral
};

export const CATEGORY_LABELS: Record<Category, string> = {
  groceries: 'Groceries',
  'eating out': 'Eating out',
  takeaway: 'Takeaway',
  coffee: 'Coffee',
  transport: 'Transport',
  travel: 'Travel',
  shopping: 'Shopping',
  fun: 'Fun',
  subscriptions: 'Subscriptions',
  bills: 'Bills',
  rent: 'Rent',
  health: 'Health',
  gifts: 'Gifts',
  fees: 'Fees',
  savings: 'Savings',
  transfers: 'Transfers',
  income: 'Income',
};

export const CATEGORY_META: Record<Category, CategoryMeta> = Object.fromEntries(
  (Object.keys(CATEGORY_COLORS) as Category[]).map((cat) => {
    const color = CATEGORY_COLORS[cat];
    return [
      cat,
      {
        id: cat,
        label: CATEGORY_LABELS[cat],
        shortLabel: CATEGORY_LABELS[cat].toUpperCase(),
        color,
        rgb: hexToRgb(color),
        textColor: CORE_COLORS.ink,
      },
    ];
  })
) as Record<Category, CategoryMeta>;

/**
 * 5-step GitHub Contribution Graph green intensity ramp (quiet -> peak).
 */
export const GRID_INTENSITY_STEPS_RGB: readonly RGBTuple[] = [
  hexToRgb('#161B22'), // Step 0: Empty / Quiet
  hexToRgb('#0E4429'), // Step 1: Low
  hexToRgb('#006D32'), // Step 2: Medium
  hexToRgb('#26A641'), // Step 3: High
  hexToRgb('#39D353'), // Step 4: Peak
];

export const GRID_INTENSITY_STEPS_HEX: readonly string[] = GRID_INTENSITY_STEPS_RGB.map(rgbToHex);

/**
 * Compute the 0..4 intensity bucket for a day's spend relative to the p97 threshold.
 */
export function getIntensityBucket(spendMinor: number, p97Minor: number): 0 | 1 | 2 | 3 | 4 {
  if (spendMinor <= 0 || p97Minor <= 0) return 0;
  const v = Math.min(1, Math.sqrt(spendMinor / p97Minor));
  if (v < 0.14) return 0;
  if (v < 0.36) return 1;
  if (v < 0.6) return 2;
  if (v < 0.82) return 3;
  return 4;
}

/**
 * 9 Curated GitHub Primer Dark Palettes for Chapters.
 * Every foreground/background pair is verified to have WCAG contrast >= 4.5.
 */
export const PALETTES: Record<string, PaletteTheme> = {
  ink_solar: {
    id: 'ink_solar',
    name: 'GitHub Green & Canvas',
    bg: '#0D1117',
    fg: '#E6EDF3',
    accent: '#3FB950',
    secondary: '#F78166',
    muted: '#8B949E',
    blocks: {
      primary: { bg: '#3FB950', fg: '#0D1117' },
      secondary: { bg: '#58A6FF', fg: '#0D1117' },
      tertiary: { bg: '#F78166', fg: '#0D1117' },
      quaternary: { bg: '#D2A8FF', fg: '#0D1117' },
    },
  },
  solar_ember: {
    id: 'solar_ember',
    name: 'GitHub Action & Coral',
    bg: '#0D1117',
    fg: '#E6EDF3',
    accent: '#3FB950',
    secondary: '#F78166',
    muted: '#8B949E',
    blocks: {
      primary: { bg: '#3FB950', fg: '#0D1117' },
      secondary: { bg: '#F78166', fg: '#0D1117' },
      tertiary: { bg: '#58A6FF', fg: '#0D1117' },
      quaternary: { bg: '#D2A8FF', fg: '#0D1117' },
    },
  },
  ink_rose: {
    id: 'ink_rose',
    name: 'GitHub Sponsor & Blue',
    bg: '#0D1117',
    fg: '#E6EDF3',
    accent: '#FF9BCE',
    secondary: '#3FB950',
    muted: '#8B949E',
    blocks: {
      primary: { bg: '#FF9BCE', fg: '#0D1117' },
      secondary: { bg: '#3FB950', fg: '#0D1117' },
      tertiary: { bg: '#56D364', fg: '#0D1117' },
      quaternary: { bg: '#58A6FF', fg: '#0D1117' },
    },
  },
  paper_studio: {
    id: 'paper_studio',
    name: 'GitHub README & Coral',
    bg: '#0D1117',
    fg: '#E6EDF3',
    accent: '#F78166',
    secondary: '#7EE787',
    muted: '#8B949E',
    blocks: {
      primary: { bg: '#E6EDF3', fg: '#0D1117' },
      secondary: { bg: '#F78166', fg: '#0D1117' },
      tertiary: { bg: '#7EE787', fg: '#0D1117' },
      quaternary: { bg: '#58A6FF', fg: '#0D1117' },
    },
  },
  olive_lime: {
    id: 'olive_lime',
    name: 'Contribution Graph Ramp',
    bg: '#0D1117',
    fg: '#E6EDF3',
    accent: '#7EE787',
    secondary: '#3FB950',
    muted: '#8B949E',
    blocks: {
      primary: { bg: '#7EE787', fg: '#0D1117' },
      secondary: { bg: '#3FB950', fg: '#0D1117' },
      tertiary: { bg: '#E3B341', fg: '#0D1117' },
      quaternary: { bg: '#56D364', fg: '#0D1117' },
    },
  },
  lavender_night: {
    id: 'lavender_night',
    name: 'Merged Purple & Pink',
    bg: '#0D1117',
    fg: '#E6EDF3',
    accent: '#D2A8FF',
    secondary: '#FF9BCE',
    muted: '#8B949E',
    blocks: {
      primary: { bg: '#D2A8FF', fg: '#0D1117' },
      secondary: { bg: '#FF9BCE', fg: '#0D1117' },
      tertiary: { bg: '#3FB950', fg: '#0D1117' },
      quaternary: { bg: '#FF7B72', fg: '#0D1117' },
    },
  },
  cobalt_bone: {
    id: 'cobalt_bone',
    name: 'Primer Blue & Canvas',
    bg: '#0D1117',
    fg: '#E6EDF3',
    accent: '#58A6FF',
    secondary: '#3FB950',
    muted: '#8B949E',
    blocks: {
      primary: { bg: '#58A6FF', fg: '#0D1117' },
      secondary: { bg: '#E6EDF3', fg: '#0D1117' },
      tertiary: { bg: '#3FB950', fg: '#0D1117' },
      quaternary: { bg: '#56D364', fg: '#0D1117' },
    },
  },
  crimson_ink: {
    id: 'crimson_ink',
    name: 'Diff Coral & Star Gold',
    bg: '#0D1117',
    fg: '#E6EDF3',
    accent: '#FF7B72',
    secondary: '#E3B341',
    muted: '#8B949E',
    blocks: {
      primary: { bg: '#FF7B72', fg: '#0D1117' },
      secondary: { bg: '#E3B341', fg: '#0D1117' },
      tertiary: { bg: '#3FB950', fg: '#0D1117' },
      quaternary: { bg: '#E6EDF3', fg: '#0D1117' },
    },
  },
  mint_obsidian: {
    id: 'mint_obsidian',
    name: 'Success Mint & Slate',
    bg: '#0D1117',
    fg: '#E6EDF3',
    accent: '#56D364',
    secondary: '#58A6FF',
    muted: '#8B949E',
    blocks: {
      primary: { bg: '#56D364', fg: '#0D1117' },
      secondary: { bg: '#58A6FF', fg: '#0D1117' },
      tertiary: { bg: '#D2A8FF', fg: '#0D1117' },
      quaternary: { bg: '#F78166', fg: '#0D1117' },
    },
  },
};

export const PALETTE_LIST: readonly PaletteTheme[] = Object.values(PALETTES);

/**
 * Retrieve a PaletteTheme by ID, falling back to `ink_solar` if unknown.
 */
export function getPaletteById(paletteId?: string): PaletteTheme {
  if (paletteId && PALETTES[paletteId]) {
    return PALETTES[paletteId]!;
  }
  return PALETTES.ink_solar!;
}
