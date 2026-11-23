/**
 * Strict 5-Color Brand Palette System, Curated Chapter Palettes, Category Colors,
 * and WCAG 2.1 Contrast Verification Utilities.
 *
 * Brand Palette:
 * - Pale Lavender (#F2D7EE): Primary light canvas, elevated surface fills, primary foreground on dark surfaces
 * - Dusty Rose    (#D3BCC0): Secondary neutral surfaces, muted dividers, inactive tracks, hairline borders
 * - Orchid Mauve  (#A5668B): Secondary interactive accents, focus indicators, active icons & subtle highlights
 * - Deep Plum     (#69306D): Primary brand CTA buttons, active navigation indicators, strong visual anchors
 * - Midnight Indigo (#0E103D): Primary headings, body text, strong icons on light surfaces, dark stage canvas
 */

import type { Category } from '../../contracts/data.js';
import type { PaletteTheme } from '../../contracts/story.js';

export type RGBTuple = [number, number, number];

export const BRAND_PALETTE = {
  paleLavender: '#F2D7EE',
  dustyRose: '#D3BCC0',
  orchidMauve: '#A5668B',
  deepPlum: '#69306D',
  midnightIndigo: '#0E103D',
  // Subtle tint & shade derivatives strictly for borders, surfaces, and hover/active states
  lavenderSurface: '#FAF1F9',
  lavenderMuted: '#E9CBE4',
  roseBorder: '#C5AAB0',
  plumHover: '#552459',
  plumActive: '#431A47',
  indigoSurface: '#181A4E',
  indigoElevated: '#23265F',
  indigoBorder: '#353872',
  mauveLight: '#C588AC',
  mauveMist: '#D8A8C5',
} as const;

export const CORE_COLORS = {
  ink: '#0E103D', // Midnight Indigo
  bone: '#F2D7EE', // Pale Lavender
  paper: '#D3BCC0', // Dusty Rose
  ghostOnInk: '#181A4E',
  ghostOnBone: '#E9CBE4',
  emptyCell: '#1C1F54',
  dimCell: '#151747',
  quietCell: '#242761',
  ruleDark: '#353872',
  ruleLight: '#D3BCC0',
  mutedTextOnInk: '#D3BCC0',
  mutedTextOnBone: '#69306D',
  solar: '#F2D7EE',
  rose: '#D3BCC0',
  olive: '#DFC7CB',
  ember: '#D8A8C5',
  ochre: '#E6C9DC',
  coral: '#CF99B9',
  lavender: '#EBD0E7',
  mint: '#DFBCD4',
  cobalt: '#C588AC',
  lime: '#E2C2DD',
  cyan: '#D9B6CD',
  peach: '#E4C6D5',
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
 * Category metadata and accessible brand-family tints for all 17 canonical categories.
 * Every category color is strictly derived from Pale Lavender (#F2D7EE), Dusty Rose (#D3BCC0),
 * and Orchid Mauve (#A5668B) tints, and verified to achieve >= 5.5:1 contrast against
 * Midnight Indigo (#0E103D).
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
  groceries: '#F2D7EE', // Pale Lavender
  'eating out': '#D8A8C5', // Light Orchid
  takeaway: '#E6C9DC', // Petal Lavender
  coffee: '#D3BCC0', // Dusty Rose
  transport: '#C588AC', // Soft Orchid Mauve
  travel: '#CF99B9', // Orchid Mist
  shopping: '#EBD0E7', // Soft Lavender
  fun: '#DFBCD4', // Lilac Rose
  subscriptions: '#C89BB8', // Muted Orchid
  bills: '#DFC7CB', // Light Dusty Rose
  rent: '#E2C2DD', // Blush Lavender
  health: '#D9B6CD', // Rose Orchid
  gifts: '#E4C6D5', // Pale Rose Tint
  fees: '#CBB0B6', // Warm Dusty Rose
  savings: '#F5E0F2', // Luminous Lavender
  transfers: '#CCA3BC', // Dusty Orchid
  income: '#BC7FA3', // Luminous Mauve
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
 * 5-step Brand Intensity Ramp on Midnight Indigo (#0E103D) stage:
 * Empty/Quiet -> Deep Plum -> Orchid Mauve -> Dusty Rose -> Pale Lavender (Peak).
 */
export const GRID_INTENSITY_STEPS_RGB: readonly RGBTuple[] = [
  hexToRgb('#1C1F54'), // Step 0: Quiet / Empty cell on #0E103D
  hexToRgb('#69306D'), // Step 1: Deep Plum (Low)
  hexToRgb('#A5668B'), // Step 2: Orchid Mauve (Medium)
  hexToRgb('#D3BCC0'), // Step 3: Dusty Rose (High)
  hexToRgb('#F2D7EE'), // Step 4: Pale Lavender (Peak)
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
 * 9 Curated Brand-Consistent Palettes for Chapters.
 * Strictly anchored in #F2D7EE, #D3BCC0, #A5668B, #69306D, and #0E103D (+ subtle tints).
 * Every foreground/background pair is verified to achieve WCAG AA/AAA contrast (>= 4.5:1).
 */
export const PALETTES: Record<string, PaletteTheme> = {
  ink_solar: {
    id: 'ink_solar',
    name: 'Midnight Indigo & Pale Lavender',
    bg: '#0E103D',
    fg: '#F2D7EE',
    accent: '#F2D7EE',
    secondary: '#D3BCC0',
    muted: '#D3BCC0',
    blocks: {
      primary: { bg: '#F2D7EE', fg: '#0E103D' },
      secondary: { bg: '#D3BCC0', fg: '#0E103D' },
      tertiary: { bg: '#69306D', fg: '#F2D7EE' },
      quaternary: { bg: '#D8A8C5', fg: '#0E103D' },
    },
  },
  solar_ember: {
    id: 'solar_ember',
    name: 'Deep Plum & Pale Lavender',
    bg: '#0E103D',
    fg: '#F2D7EE',
    accent: '#D8A8C5',
    secondary: '#D3BCC0',
    muted: '#D3BCC0',
    blocks: {
      primary: { bg: '#F2D7EE', fg: '#0E103D' },
      secondary: { bg: '#69306D', fg: '#F2D7EE' },
      tertiary: { bg: '#D3BCC0', fg: '#0E103D' },
      quaternary: { bg: '#DFBCD4', fg: '#0E103D' },
    },
  },
  ink_rose: {
    id: 'ink_rose',
    name: 'Dusty Rose & Midnight Indigo',
    bg: '#0E103D',
    fg: '#F2D7EE',
    accent: '#D3BCC0',
    secondary: '#F2D7EE',
    muted: '#D3BCC0',
    blocks: {
      primary: { bg: '#D3BCC0', fg: '#0E103D' },
      secondary: { bg: '#F2D7EE', fg: '#0E103D' },
      tertiary: { bg: '#69306D', fg: '#F2D7EE' },
      quaternary: { bg: '#E6C9DC', fg: '#0E103D' },
    },
  },
  paper_studio: {
    id: 'paper_studio',
    name: 'Editorial Lavender Surface',
    bg: '#0E103D',
    fg: '#F2D7EE',
    accent: '#EBD0E7',
    secondary: '#D3BCC0',
    muted: '#D3BCC0',
    blocks: {
      primary: { bg: '#F2D7EE', fg: '#0E103D' },
      secondary: { bg: '#69306D', fg: '#F2D7EE' },
      tertiary: { bg: '#D3BCC0', fg: '#0E103D' },
      quaternary: { bg: '#D8A8C5', fg: '#0E103D' },
    },
  },
  olive_lime: {
    id: 'olive_lime',
    name: 'Lavender Cadence Ramp',
    bg: '#0E103D',
    fg: '#F2D7EE',
    accent: '#DFC7CB',
    secondary: '#F2D7EE',
    muted: '#D3BCC0',
    blocks: {
      primary: { bg: '#F2D7EE', fg: '#0E103D' },
      secondary: { bg: '#D3BCC0', fg: '#0E103D' },
      tertiary: { bg: '#69306D', fg: '#F2D7EE' },
      quaternary: { bg: '#E2C2DD', fg: '#0E103D' },
    },
  },
  lavender_night: {
    id: 'lavender_night',
    name: 'Orchid Mist & Deep Plum',
    bg: '#0E103D',
    fg: '#F2D7EE',
    accent: '#CF99B9',
    secondary: '#F2D7EE',
    muted: '#D3BCC0',
    blocks: {
      primary: { bg: '#DFBCD4', fg: '#0E103D' },
      secondary: { bg: '#69306D', fg: '#F2D7EE' },
      tertiary: { bg: '#F2D7EE', fg: '#0E103D' },
      quaternary: { bg: '#D3BCC0', fg: '#0E103D' },
    },
  },
  cobalt_bone: {
    id: 'cobalt_bone',
    name: 'Indigo Anchor & Lavender',
    bg: '#0E103D',
    fg: '#F2D7EE',
    accent: '#C588AC',
    secondary: '#F2D7EE',
    muted: '#D3BCC0',
    blocks: {
      primary: { bg: '#D8A8C5', fg: '#0E103D' },
      secondary: { bg: '#F2D7EE', fg: '#0E103D' },
      tertiary: { bg: '#69306D', fg: '#F2D7EE' },
      quaternary: { bg: '#D3BCC0', fg: '#0E103D' },
    },
  },
  crimson_ink: {
    id: 'crimson_ink',
    name: 'Plum Peak & Dusty Rose',
    bg: '#0E103D',
    fg: '#F2D7EE',
    accent: '#E4C6D5',
    secondary: '#D3BCC0',
    muted: '#D3BCC0',
    blocks: {
      primary: { bg: '#69306D', fg: '#F2D7EE' },
      secondary: { bg: '#F2D7EE', fg: '#0E103D' },
      tertiary: { bg: '#D3BCC0', fg: '#0E103D' },
      quaternary: { bg: '#D9B6CD', fg: '#0E103D' },
    },
  },
  mint_obsidian: {
    id: 'mint_obsidian',
    name: 'Soft Lavender & Indigo',
    bg: '#0E103D',
    fg: '#F2D7EE',
    accent: '#E6C9DC',
    secondary: '#D3BCC0',
    muted: '#D3BCC0',
    blocks: {
      primary: { bg: '#F2D7EE', fg: '#0E103D' },
      secondary: { bg: '#D3BCC0', fg: '#0E103D' },
      tertiary: { bg: '#69306D', fg: '#F2D7EE' },
      quaternary: { bg: '#C89BB8', fg: '#0E103D' },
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
