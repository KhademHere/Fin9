import gsap from 'gsap';
import type {
  AskQueryResult,
  Category,
  Chapter,
  ChapterModule,
  DatasetBundle,
  Day,
  Fact,
  IngestProgressStep,
  MotionEvent,
  PaletteTheme,
  RawIngestFile,
  StoryPlan,
  Transaction,
} from '../../contracts/index.js';
import { formatMoneyMinor } from '../../contracts/index.js';
import { answerQuestionDeterministically } from '../ask/index.js';
import { createCoreChapterModule } from '../chapters/core/index.js';
import type { ExtendedChapterContext } from '../chapters/core/pour-chapter.js';
import { ExploreOverlay } from '../explore/explore-overlay.js';
import { ReceiptsDrawer } from '../explore/receipts-drawer.js';
import { ShareExporter, type ShareCardSize } from '../explore/share-exporter.js';
import {
  CATEGORY_COLORS,
  EASE,
  GRID_PRESETS,
  InteractiveGrid,
  RGB_PALETTE,
  hexToRgb,
} from '../grid/interactive-grid.js';
import {
  FileUploadInput,
  fetchGoogleDriveInput,
  processByoIngestion,
  readBrowserFiles,
} from '../ingest/index.js';
import { AudioCueSlot } from './audio-cue.js';
import {
  MOTION_TOKENS,
  Odometer,
  PlayerTimelineController,
  enterStageGroup,
  exitStageGroup,
  resolveCopyTemplate,
} from './timeline-controller.js';

export interface StoryPlayerData {
  transactions: readonly Transaction[];
  days: readonly Day[];
  facts: readonly Fact[];
  plan: StoryPlan;
}

export type CustomAskExecutor = (question: string) => Promise<AskQueryResult> | AskQueryResult;

const DEFAULT_PALETTES: Record<string, PaletteTheme> = {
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
    },
  },
};

const ASK_SAMPLE_QUESTIONS = [
  'How much did I spend on coffee in December?',
  'What did Blue Bottle Coffee cost me?',
  'How many takeaway orders?',
  'Eating out on weekends',
  'Biggest purchase?',
  'Spending by time of day',
];

export class StoryPlayer {
  public readonly rootEl: HTMLElement;
  public data: StoryPlayerData;
  public factMap: ReadonlyMap<string, Fact>;
  public readonly audioCue: AudioCueSlot;
  public readonly timeline: PlayerTimelineController;
  public readonly grid: InteractiveGrid;
  public readonly receiptsDrawer: ReceiptsDrawer;
  public readonly exploreOverlay: ExploreOverlay;
  public fileUploadInput!: FileUploadInput;

  private stageWrapEl!: HTMLElement;
  private stageEl!: HTMLElement;
  private underLayerEl!: HTMLElement;
  private overLayerEl!: HTMLElement;
  private chromeLayerEl!: HTMLElement;
  private startScreenEl!: HTMLElement;
  private askLayerEl!: HTMLElement;
  private chapterHostEl!: HTMLElement;

  private stageScale = 0.5;
  private viewportMode: 'desktop' | 'phone' = 'desktop';
  private started = false;
  private currentChapterIdx = -1;
  private activeChapterModule: ChapterModule | null = null;
  private mode: 'start' | 'story' | 'explore' | 'ask' = 'start';
  private customAskExecutor: CustomAskExecutor | null = null;
  private readonly customChapterRegistry = new Map<string, () => ChapterModule>();
  public manualStepping = false;
  public byoMode = false;
  public byoLoaded = false;
  private byoBusy = false;
  private deepAgentAbortController: AbortController | null = null;
  private byoElapsedTimer: ReturnType<typeof setInterval> | null = null;
  private byoStartMs = 0;
  private byoLastPct = 0;
  private byoDeepAgentActive = false;

  private lastFrameMs = 0;
  private tickerBound: (() => void) | null = null;
  private resizeBound: (() => void) | null = null;
  private keydownBound: ((e: KeyboardEvent) => void) | null = null;

  constructor(rootEl: HTMLElement, data: StoryPlayerData) {
    this.rootEl = rootEl;
    this.data = data;
    this.factMap = new Map(data.facts.map((f) => [f.id, f]));
    this.audioCue = new AudioCueSlot();

    const search = typeof window !== 'undefined' ? window.location.search : '';
    const isWebdriver = typeof navigator !== 'undefined' && Boolean(navigator.webdriver);
    this.byoMode =
      search.includes('byo=1') ||
      (!search.includes('film=1') &&
        !search.includes('chapter=') &&
        !search.includes('legacy=1') &&
        !isWebdriver);

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.timeline = new PlayerTimelineController({
      reducedMotion: prefersReduced,
      onSeek: (_sec, deltaSec) => {
        if (deltaSec !== 0) {
          this.grid.stepAndDraw(Math.abs(deltaSec));
        } else {
          this.grid.stepAndDraw(1 / 60);
        }
      },
    });

    this.injectStyles();
    this.buildShellDom();

    const canvas = this.stageEl.querySelector<HTMLCanvasElement>('#cv')!;
    this.grid = new InteractiveGrid(canvas, data.days, data.transactions, {
      categoryLabels: data.plan.category_labels,
      isB2B: Boolean(data.plan.business_meta),
      milestoneLabel: data.plan.business_meta?.milestone_singular ?? 'Payday',
      currencySymbol: data.plan.business_meta?.currency_symbol ?? 'US$',
    });
    this.grid.reducedMotion = prefersReduced;

    this.receiptsDrawer = new ReceiptsDrawer(this.rootEl, data.transactions, (type, val) =>
      this.timeline.logEvent(type, val)
    );
    this.receiptsDrawer.reducedMotion = prefersReduced;
    if (data.plan.business_meta?.currency_symbol) {
      this.receiptsDrawer.currencySymbol = data.plan.business_meta.currency_symbol;
    }

    this.exploreOverlay = new ExploreOverlay(
      this.underLayerEl,
      this.overLayerEl,
      this.chromeLayerEl,
      this.grid,
      {
        onCloseExplore: () => this.closeExplore(),
        onOpenReceipts: (title, ids) => this.openReceipts(title, ids),
        onOpenAsk: (q) => this.openAsk(q),
        onExportShareCard: (size) => this.exportShareCard(size),
        onLogEvent: (type, val) => this.timeline.logEvent(type, val),
        getStageScale: () => this.stageScale,
        getStageElement: () => this.stageEl,
      }
    );
    this.exploreOverlay.setDataset(
      data.days,
      data.transactions,
      data.plan.category_labels,
      Boolean(data.plan.business_meta),
      data.plan.business_meta?.currency_symbol
    );

    this.buildAskOverlayDom();
    this.bindEvents();
    this.fitViewport();
    this.grid.stepAndDraw(0);
    this.playStartScreenIntro();
  }

  public registerChapterModule(key: string, factory: () => ChapterModule): void {
    this.customChapterRegistry.set(key, factory);
  }

  public setCustomAskExecutor(executor: CustomAskExecutor): void {
    this.customAskExecutor = executor;
  }

  public resolveCopy(template: string): string {
    return resolveCopyTemplate(template, this.factMap);
  }

  public getFact(factId: string): Fact {
    const f = this.factMap.get(factId);
    if (!f) {
      throw new Error(`Fact "${factId}" not found in StoryPlayer factMap`);
    }
    return f;
  }

  private injectStyles(): void {
    if (document.getElementById('sam-2025-player-styles')) return;
    const style = document.createElement('style');
    style.id = 'sam-2025-player-styles';
    style.textContent = `
      :root {
        --brand-lavender: #F2D7EE;
        --brand-rose: #D3BCC0;
        --brand-mauve: #A5668B;
        --brand-plum: #69306D;
        --brand-indigo: #0E103D;
        --surface-canvas: #F2D7EE;
        --surface-elevated: #FAF1F9;
        --surface-subtle: #E9CBE4;
        --border-hairline: #D3BCC0;
        --border-strong: #A5668B;
        --cta-primary-bg: #69306D;
        --cta-primary-hover: #552459;
        --cta-primary-active: #431A47;
        --cta-primary-fg: #F2D7EE;
        --stage-canvas: #0E103D;
        --stage-surface: #181A4E;
        --stage-elevated: #23265F;
        --stage-border: #353872;
        --ink: #0E103D;
        --bone: #F2D7EE;
        --paper: #D3BCC0;
        --c1: #F2D7EE;
        --c2: #D3BCC0;
        --c3: #E6C9DC;
        --c4: #D8A8C5;
        --c5: #DFBCD4;
        --c6: #CF99B9;
        --lav: #EBD0E7;
        --mint: #DFC7CB;
        --blue: #C588AC;
        --ghost: #181A4E;
      }
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body { background: var(--surface-canvas); color: var(--brand-indigo); overflow: hidden; width: 100vw; height: 100vh; font-family: 'Plus Jakarta Sans', 'Inter Tight', system-ui, -apple-system, sans-serif; -webkit-font-smoothing: antialiased; }
      #app { width: 100vw; height: 100vh; display: flex; flex-direction: column; overflow: hidden; background: var(--surface-canvas); }
      button, input { font: inherit; color: inherit; background: none; border: 0; }
      button { cursor: pointer; }
      button:focus-visible, input:focus-visible, a:focus-visible, summary:focus-visible, [role="button"]:focus-visible { outline: 2.5px solid var(--brand-mauve); outline-offset: 2px; box-shadow: 0 0 0 4px rgba(14, 16, 61, 0.16); }
      .mono, .lab { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
      .lab { font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; font-weight: 600; line-height: 1.45; }

      /* 3-Zone Top Bar */
      #bar { position: relative; z-index: 40; width: 100%; background: var(--surface-elevated); color: var(--brand-indigo); border-bottom: 1px solid var(--border-hairline); flex-shrink: 0; }
      .fs-topbar { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 16px; padding: 0 24px; min-height: 64px; }
      .fs-brand { display: inline-flex; align-items: center; gap: 12px; min-width: 0; white-space: nowrap; }
      .fs-brand-mark { width: 34px; height: 34px; border-radius: 8px; background: var(--brand-plum); color: var(--brand-lavender); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
      #bar-brand-title { font-weight: 700; font-size: 16px; color: var(--brand-indigo); letter-spacing: -0.02em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .fs-nav-tabs { display: flex; align-items: center; justify-content: center; gap: 4px; }
      .fs-nav-tab { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 0 14px; font-size: 14px; font-weight: 500; color: var(--brand-indigo); border-radius: 8px; white-space: nowrap; flex-shrink: 0; transition: color 0.16s ease, background-color 0.16s ease; }
      .fs-nav-tab:hover { background: var(--brand-lavender); color: var(--brand-indigo); }
      .fs-nav-tab.is-active, .fs-nav-tab[aria-current="page"] { color: var(--brand-plum); font-weight: 700; background: rgba(242, 215, 238, 0.72); }
      .fs-nav-tab.is-active::after, .fs-nav-tab[aria-current="page"]::after { content: ''; position: absolute; left: 10px; right: 10px; bottom: -10px; height: 3px; background: var(--brand-plum); border-radius: 3px 3px 0 0; }
      .fs-nav-tab svg { color: var(--brand-mauve); flex-shrink: 0; }
      .fs-nav-tab.is-active svg, .fs-nav-tab[aria-current="page"] svg { color: var(--brand-plum); }
      .fs-topbar-right { display: flex; align-items: center; justify-content: flex-end; gap: 12px; min-width: 0; }
      .fs-more-menu { position: relative; }
      .fs-more-summary { list-style: none; display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 12px; border-radius: 8px; border: 1.5px solid var(--border-hairline); background: var(--surface-elevated); color: var(--brand-indigo); font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap; transition: background-color 0.16s ease, border-color 0.16s ease; }
      .fs-more-summary::-webkit-details-marker { display: none; }
      .fs-more-summary:hover { background: var(--brand-lavender); border-color: var(--brand-mauve); }
      .fs-more-popover { position: absolute; right: 0; top: calc(100% + 8px); min-width: 280px; padding: 16px; background: var(--surface-elevated); border: 1.5px solid var(--border-hairline); border-radius: 12px; box-shadow: 0 14px 32px rgba(14, 16, 61, 0.16); display: flex; flex-direction: column; gap: 12px; z-index: 90; }
      .fs-more-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }

      /* 4-Tier Accessible Buttons */
      .btn, .fs-btn { font-family: 'Plus Jakarta Sans', 'Inter Tight', sans-serif; font-size: 14px; font-weight: 600; line-height: 1.2; min-height: 40px; padding: 8px 16px; border-radius: 8px; border: 1.5px solid var(--border-strong); background: var(--surface-elevated); color: var(--brand-indigo); display: inline-flex; align-items: center; justify-content: center; gap: 8px; white-space: nowrap; flex-shrink: 0; transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease, transform 0.1s ease; }
      .btn:hover, .fs-btn:hover { background: var(--brand-lavender); border-color: var(--brand-plum); }
      .btn:active, .fs-btn:active { transform: translateY(1px); }
      .btn:disabled, .fs-btn:disabled { opacity: 0.48; cursor: not-allowed; transform: none; }
      .btn.primary, .fs-btn-primary { background: var(--cta-primary-bg); border-color: var(--cta-primary-bg); color: var(--cta-primary-fg); font-weight: 600; }
      .btn.primary:hover, .fs-btn-primary:hover { background: var(--cta-primary-hover); border-color: var(--cta-primary-hover); color: var(--cta-primary-fg); }
      .fs-btn-secondary { background: var(--surface-subtle); border-color: var(--border-strong); color: var(--brand-indigo); }
      .fs-btn-secondary:hover { background: var(--brand-rose); border-color: var(--brand-plum); }
      .fs-btn-ghost { background: transparent; border-color: transparent; color: var(--brand-plum); }
      .fs-btn-ghost:hover { background: var(--brand-lavender); border-color: var(--border-hairline); color: var(--brand-indigo); }
      .fs-btn-destructive { background: transparent; border-color: var(--border-hairline); color: var(--brand-plum); }
      .fs-btn-destructive:hover { background: var(--brand-rose); border-color: var(--brand-plum); color: var(--brand-indigo); }

      /* Accessible File Upload Component */
      .fs-upload-box { display: flex; flex-direction: column; gap: 14px; }
      .fs-field-label { display: block; font-size: 14px; font-weight: 700; color: var(--brand-indigo); margin-bottom: 4px; }
      .fs-field-hint { font-size: 13px; color: var(--brand-plum); line-height: 1.45; }
      .fs-dropzone { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 26px 24px; border: 2px dashed var(--brand-mauve); border-radius: 12px; background: var(--surface-elevated); color: var(--brand-indigo); text-align: center; cursor: pointer; transition: border-color 0.16s ease, background-color 0.16s ease; }
      .fs-dropzone:hover { border-color: var(--brand-plum); background: var(--brand-lavender); }
      .fs-dropzone.is-dragover { border-color: var(--brand-plum); border-style: solid; background: var(--surface-subtle); }
      .fs-dropzone.is-staged { border-style: solid; border-color: var(--brand-plum); background: var(--surface-elevated); padding: 18px 22px; }
      .fs-dropzone-icon { width: 42px; height: 42px; border-radius: 10px; background: var(--brand-lavender); color: var(--brand-plum); display: inline-flex; align-items: center; justify-content: center; margin-bottom: 2px; }
      .fs-dropzone-title { font-size: 17px; font-weight: 700; color: var(--brand-indigo); line-height: 1.35; }
      .fs-dropzone-sub { font-size: 13.5px; color: var(--brand-plum); line-height: 1.45; }
      .fs-file-staged-list { border: 1.5px solid var(--border-strong); border-radius: 10px; background: var(--surface-elevated); overflow: hidden; }
      .fs-file-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 18px; border-bottom: 1px solid var(--border-hairline); }
      .fs-file-row-main { display: flex; align-items: center; gap: 12px; min-width: 0; }
      .fs-file-icon { color: var(--brand-plum); flex-shrink: 0; }
      .fs-file-row-text { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
      .fs-file-name { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 14px; font-weight: 700; color: var(--brand-indigo); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .fs-file-meta { font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 12px; color: var(--brand-plum); font-variant-numeric: tabular-nums; }
      .fs-file-ready-label { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 700; color: var(--brand-plum); white-space: nowrap; flex-shrink: 0; }
      .fs-file-actions { display: flex; align-items: center; gap: 12px; padding: 12px 18px; background: var(--brand-lavender); flex-wrap: wrap; }
      .fs-file-actions .fs-btn-destructive { margin-left: auto; }
      .fs-alert { display: flex; align-items: flex-start; gap: 10px; padding: 12px 16px; border-radius: 8px; border: 1.5px solid var(--brand-plum); background: var(--brand-rose); color: var(--brand-indigo); font-size: 13.5px; font-weight: 500; line-height: 1.45; }
      .fs-alert svg { flex-shrink: 0; margin-top: 2px; color: var(--brand-plum); }

      #chnav { display: none; border: 1px solid var(--border-hairline); border-radius: 8px; overflow: hidden; flex-wrap: wrap; }
      body.show-dev-bar #chnav { display: flex; }
      #chnav button { font-family: 'JetBrains Mono', monospace; font-size: 11px; min-height: 36px; padding: 5px 8px; color: var(--brand-indigo); background: var(--surface-elevated); }
      #chnav button + button { border-left: 1px solid var(--border-hairline); }
      #chnav button[aria-current="true"] { background: var(--brand-plum); color: var(--brand-lavender); }
      .tog { font-size: 13px; font-weight: 500; color: var(--brand-indigo); display: flex; gap: 8px; align-items: center; min-height: 40px; cursor: pointer; white-space: nowrap; flex-shrink: 0; }
      .tog input { width: 18px; height: 18px; accent-color: var(--brand-plum); }

      #stage-viewport { flex: 1; min-height: 0; width: 100%; display: flex; align-items: center; justify-content: center; overflow: hidden; background: var(--surface-canvas); }
      #stagewrap { position: relative; margin: 0 auto; width: calc(1920px * var(--s, 0.5)); height: calc(1080px * var(--s, 0.5)); flex-shrink: 0; }
      #stage { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; transform: scale(var(--s, 0.5)); transform-origin: 0 0; background: var(--stage-canvas); color: var(--brand-lavender); overflow: hidden; contain: strict; user-select: none; -webkit-user-select: none; }
      .layer { position: absolute; inset: 0; }
      #cv { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; }
      .ch { position: absolute; inset: 0; }
      .ia { pointer-events: auto; }
      .ch-header-stack { position: absolute; display: flex; flex-direction: column; align-items: flex-start; gap: 12px; z-index: 6; pointer-events: none; }
      .ch-header-stack > .lab, .ch-header-stack > .tx, .ch-header-stack > [data-testid='chapter-headline'], .ch-header-stack > [data-testid='chapter-body'] { position: relative !important; top: auto !important; left: auto !important; right: auto !important; margin: 0; pointer-events: auto; }
      .blk { position: absolute; overflow: hidden; border-radius: 10px; }
      .blk > .lab { overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.25; }
      .blk:has(> .rc) > .lab:first-child:not([style*='right']):not([style*='display:flex']):not([style*='display: flex']), .blk:has(> .receipt-trigger) > .lab:first-child:not([style*='right']):not([style*='display:flex']):not([style*='display: flex']) { max-width: calc(100% - 132px); }
      .blk > .lab[style*='display:flex'], .blk > .lab[style*='display: flex'] { max-width: none; gap: 8px; }
      .blk > .lab > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .blk > .lab > button { flex-shrink: 0; white-space: nowrap; }
      .blk[data-ax="b"] { transform-origin: 50% 100%; }
      .blk[data-ax="t"] { transform-origin: 50% 0%; }
      .blk[data-ax="l"] { transform-origin: 0% 50%; }
      .blk[data-ax="r"] { transform-origin: 100% 50%; }
      .num { font-weight: 600; letter-spacing: -0.04em; line-height: 1; white-space: nowrap; display: flex; align-items: flex-start; font-feature-settings: 'tnum'; font-variant-numeric: tabular-nums; }
      .num sup { font-family: 'JetBrains Mono', monospace; font-size: clamp(11px, 0.12em, 26px); font-weight: 600; letter-spacing: 0.06em; line-height: 1; margin: 0.34em 0.16em 0 0; }
      .num sup.aft { margin: 0.34em 0 0 0.14em; }
      .odo { display: inline-flex; }
      .odo .dg { display: inline-block; height: 1em; overflow: hidden; }
      .odo .st { display: block; will-change: transform; }
      .odo .st i { display: block; height: 1em; line-height: 1em; font-style: normal; text-align: center; }
      .odo .sp { display: inline-block; height: 1em; line-height: 1em; }
      .split .ln { display: block; white-space: normal; overflow: visible; }
      .split .w { display: inline-block; overflow: hidden; vertical-align: top; padding: 0.04em 0.03em 0.16em; margin: -0.04em -0.03em -0.16em; }
      .split .l { display: inline-block; will-change: transform; }
      .chip { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 8px 14px; border: 1.5px solid var(--stage-border); border-radius: 8px; background: var(--stage-surface); font-family: 'Plus Jakarta Sans', sans-serif; font-size: 13.5px; font-weight: 600; color: var(--brand-lavender); transition: border-color 0.15s ease, background-color 0.15s ease; }
      .chip:hover { border-color: var(--brand-mauve); background: var(--stage-elevated); }
      .chip i { width: 10px; height: 10px; display: block; border-radius: 3px; }
      .chip[aria-pressed="true"] { background: var(--brand-plum); border-color: var(--brand-lavender); color: var(--brand-lavender); }
      #prog { position: absolute; left: 0; top: 0; right: 0; height: 5px; display: flex; gap: 4px; pointer-events: auto; }
      #prog button { flex: 1; background: var(--stage-elevated); position: relative; overflow: hidden; height: 5px; border: 0; padding: 0; cursor: pointer; }
      #prog button i { position: absolute; inset: 0; background: var(--brand-lavender); transform-origin: 0 50%; transform: scaleX(0); }
      #beatdot { display: inline-block; width: 8px; height: 8px; border-radius: 2px; background: var(--brand-mauve); margin-right: 6px; }
      #stage-hud-nav { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); display: flex; align-items: center; gap: 6px; padding: 6px 8px; background: rgba(24, 26, 78, 0.96); border: 1.5px solid var(--brand-mauve); border-radius: 10px; color: var(--brand-lavender); pointer-events: auto; z-index: 55; box-shadow: 0 12px 28px rgba(14, 16, 61, 0.55); }
      #stage-hud-nav button { font-family: 'Plus Jakarta Sans', sans-serif; font-size: 13px; font-weight: 600; min-height: 40px; padding: 8px 14px; border-radius: 7px; color: var(--brand-lavender); transition: background-color 0.15s, color 0.15s; white-space: nowrap; }
      #stage-hud-nav button:hover { background: var(--stage-elevated); color: var(--brand-lavender); }
      #stage-hud-nav button.hud-primary { background: var(--brand-plum); color: var(--brand-lavender); font-weight: 700; }
      #stage-hud-nav button.hud-primary:hover { background: var(--cta-primary-hover); }
      body.film { padding: 0; background: var(--stage-canvas); overflow: hidden; }
      body.film #bar { display: none; }
      body.film #stage-hud-nav { display: none !important; }
      body.film #stagewrap { margin: 0; }
      #stagewrap.native-phone { width: calc(390px * var(--s, 0.85)); height: calc(844px * var(--s, 0.85)); }
      #stage.native-phone { width: 390px; height: 844px; }
      #stage.native-phone #chrome > .lab { display: none; }
      #stage.native-phone #stage-hud-nav { bottom: 10px; transform: translateX(-50%) scale(0.76); }
      @media (max-width: 767px) {
        #app { flex-direction: column-reverse; }
        #bar { border-bottom: 0; border-top: 1px solid var(--border-hairline); max-height: 15vh; }
        .fs-topbar { grid-template-columns: 1fr auto; padding: 6px 12px; min-height: 58px; gap: 8px; }
        .fs-brand, .fs-more-menu { display: none; }
        .fs-nav-tab { min-height: 44px; padding: 0 10px; font-size: 12.5px; }
        .btn, .fs-btn { min-height: 44px; }
      }
    `;
    document.head.appendChild(style);
  }

  private buildShellDom(): void {
    const yearStr =
      this.factMap.get(this.data.plan.year_fact_id)?.formatted ?? String(this.data.plan.year);
    const spendFact = this.factMap.get('total_spend_usd');
    const txnsFact = this.factMap.get('total_transactions_count');
    const byoAwaiting = this.byoMode && !this.byoLoaded;

    const chButtonsHtml = this.data.plan.chapters
      .map(
        (ch, i) =>
          `<button type="button" data-ch-index="${i}" data-testid="nav-chapter-${i}">${String(i + 1).padStart(2, '0')} ${this.escapeHtml((ch.params.kicker ?? ch.type).replace(/^\d+\s*(?:\/\s*\d+\s*)?·\s*/, ''))}</button>`
      )
      .join('');

    const progSegmentsHtml = this.data.plan.chapters
      .map(
        (ch, i) =>
          `<button type="button" data-prog-index="${i}" aria-label="Jump to ${this.escapeHtml(ch.id)}"><i></i></button>`
      )
      .join('');

    const brandRamp = ['#F2D7EE', '#D3BCC0', '#A5668B', '#69306D', '#0E103D'];
    const startBgTilesHtml = Array.from({ length: 18 }, (_, idx) => {
      const col = idx % 6;
      const row = Math.floor(idx / 6);
      const x = 110 + col * 320 + (row % 2 === 1 ? 56 : 0);
      const y = 140 + row * 340 + ((col % 3) - 1) * 24;
      const size = 24 + (idx % 3) * 10;
      const color = idx % 2 === 0 ? '#D3BCC0' : '#A5668B';
      const baseOp = (0.12 + (idx % 3) * 0.04).toFixed(2);
      return `<div class="start-bg-tile" data-base-op="${baseOp}" style="position:absolute;left:${x}px;top:${y}px;width:${size}px;height:${size}px;border-radius:6px;background:${color};opacity:${baseOp};pointer-events:none;"></div>`;
    }).join('');

    const previewCellsHtml = Array.from({ length: 60 }, (_, idx) => {
      const level = (idx * 7 + (idx % 5) * 3) % 5;
      const fill = brandRamp[level]!;
      return `<span style="display:block;width:14px;height:14px;border-radius:3px;background:${fill};border:1px solid rgba(14,16,61,0.12);"></span>`;
    }).join('');

    const isB2BOrInteractive = byoAwaiting || Boolean(this.data.plan.business_meta);
    const heroTitleText = isB2BOrInteractive
      ? 'Finance Story.'
      : `Your ${this.escapeHtml(yearStr)}.`;
    const openBtnText = isB2BOrInteractive
      ? 'Open Finance Story'
      : `Open your ${this.escapeHtml(yearStr)}`;

    this.rootEl.innerHTML = `
      <header id="bar" data-testid="player-top-bar">
        <div class="fs-topbar">
          <div class="fs-brand">
            <span class="fs-brand-mark" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
            </span>
            <span id="bar-brand-title" class="fs-brand-title">${
              byoAwaiting
                ? 'Finance Story'
                : `${this.escapeHtml(this.data.plan.person_name)} · ${this.escapeHtml(yearStr)}`
            }</span>
          </div>

          <nav class="fs-nav-tabs" aria-label="Workspace navigation">
            <button type="button" class="fs-nav-tab is-active" id="nav-tab-data" data-testid="nav-tab-data" aria-current="page">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
              <span>Data</span>
            </button>
            <button type="button" class="fs-nav-tab" id="nav-tab-story" data-testid="nav-tab-story">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
              <span>Story</span>
            </button>
            <button type="button" class="fs-nav-tab" id="nav-explore-btn" data-testid="nav-explore-btn">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <line x1="9" y1="3" x2="9" y2="21" />
                <line x1="15" y1="3" x2="15" y2="21" />
                <line x1="3" y1="9" x2="21" y2="9" />
                <line x1="3" y1="15" x2="21" y2="15" />
              </svg>
              <span>Explore</span>
            </button>
            <button type="button" class="fs-nav-tab" id="nav-ask-btn" data-testid="nav-ask-btn">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <span>Ask</span>
            </button>
            <button type="button" class="fs-nav-tab" id="nav-receipts-btn" data-testid="nav-receipts-btn">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="8" y1="6" x2="21" y2="6" />
                <line x1="8" y1="12" x2="21" y2="12" />
                <line x1="8" y1="18" x2="21" y2="18" />
                <line x1="3" y1="6" x2="3.01" y2="6" />
                <line x1="3" y1="12" x2="3.01" y2="12" />
                <line x1="3" y1="18" x2="3.01" y2="18" />
              </svg>
              <span>Receipts</span>
            </button>
          </nav>

          <div class="fs-topbar-right">
            <details class="fs-more-menu">
              <summary class="fs-more-summary" aria-label="Playback and accessibility controls">
                <span>Controls</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </summary>
              <div class="fs-more-popover">
                <div class="fs-more-row">
                  <button type="button" class="fs-btn fs-btn-secondary" id="nav-prev-btn" data-testid="nav-prev-btn">← Prev</button>
                  <button type="button" class="fs-btn fs-btn-secondary" id="nav-next-btn" data-testid="nav-next-btn">Next →</button>
                </div>
                <div class="fs-more-row">
                  <button type="button" class="fs-btn fs-btn-secondary" id="nav-pause-btn" data-testid="nav-pause-btn">❚❚ Pause</button>
                  <button type="button" class="fs-btn fs-btn-secondary" id="nav-share-btn" data-testid="nav-share-btn">Share PNG</button>
                </div>
                <nav id="chnav" aria-label="Chapters">${chButtonsHtml}</nav>
                <label class="tog" style="padding-top:8px;border-top:1px solid #D3BCC0;">
                  <input type="checkbox" id="rmtog" data-testid="reduced-motion-toggle" ${this.timeline.isReducedMotion() ? 'checked' : ''} />
                  <span>Reduced motion</span>
                </label>
              </div>
            </details>
            <button type="button" class="btn primary" id="nav-data-btn" data-testid="nav-data-btn" title="Return to landing page to upload a new dataset">Upload Data</button>
          </div>
        </div>
      </header>

      <div id="stage-viewport">
        <div id="stagewrap">
          <div id="stage" data-testid="player-stage">
            <div id="under" class="layer"></div>
            <canvas id="cv" width="1920" height="1080"></canvas>
            <div id="over" class="layer">
              <div id="chapter-host" class="ch"></div>
            </div>
            <div id="chrome" class="layer" style="pointer-events:none">
              <div id="prog" data-testid="story-progress-bar">${progSegmentsHtml}</div>
              <div class="lab" id="chrome-brand-label" style="position:absolute;left:64px;top:24px;font-size:12px;color:#D3BCC0;">${
                byoAwaiting
                  ? 'Finance Story · Interactive Summary'
                  : `${this.escapeHtml(this.data.plan.person_name)} · ${this.escapeHtml(yearStr)} · Finance Story`
              }</div>
              <div class="lab" id="chl" data-testid="chapter-indicator" style="position:absolute;right:64px;top:24px;font-size:12px;text-align:right;color:#F2D7EE;">START</div>
              <div class="lab" style="position:absolute;right:64px;bottom:24px;font-size:11.5px;color:#D3BCC0;"><i id="beatdot"></i>120 BPM · BEAT <span id="beatn">000</span></div>
              <div class="lab" style="position:absolute;left:64px;bottom:24px;font-size:11.5px;color:#D3BCC0;">← → chapters · space pause · E explore · A ask</div>
              <div id="stage-hud-nav" data-testid="stage-hud-nav">
                <button type="button" id="hud-prev-btn" data-testid="hud-prev-btn">← Prev</button>
                <button type="button" id="hud-pause-btn" data-testid="hud-pause-btn" class="hud-primary">❚❚ Pause</button>
                <button type="button" id="hud-next-btn" data-testid="hud-next-btn">Next →</button>
                <button type="button" id="hud-explore-btn" data-testid="hud-explore-btn">Explore</button>
                <button type="button" id="hud-ask-btn" data-testid="hud-ask-btn">Ask</button>
                <button type="button" id="hud-receipts-btn" data-testid="hud-receipts-btn">Receipts</button>
                <button type="button" id="hud-share-btn" data-testid="hud-share-btn">Share</button>
                <button type="button" id="hud-data-btn" data-testid="hud-data-btn" title="Return to landing page to upload a new dataset">Upload Data</button>
              </div>
              <div id="fclick" style="position:absolute;left:0;top:0;width:60px;height:60px;margin:-30px 0 0 -30px;border:2px solid #F2D7EE;border-radius:50%;opacity:0;pointer-events:none;z-index:60"></div>
              <div id="fcur" data-testid="fake-cursor" style="position:absolute;left:0;top:0;pointer-events:none;opacity:0;z-index:65">
                <svg width="34" height="40" viewBox="0 0 34 40"><path d="M4 3 L4 33 L12 25 L18 38 L24 35.5 L18 23 L29 23 Z" fill="#F2D7EE" stroke="#0E103D" stroke-width="2.4" stroke-linejoin="round" /></svg>
              </div>
            </div>

            <!-- Light Pale Lavender Landing & Data Workspace Screen -->
            <div id="start-screen" data-testid="start-screen" style="position:absolute;inset:0;background:#F2D7EE;color:#0E103D;z-index:60;display:flex;flex-direction:column;justify-content:space-between;padding:48px 80px;overflow:hidden;">
              <div id="start-bg-grid" data-testid="start-bg-grid" style="position:absolute;inset:0;pointer-events:none;z-index:0;">${startBgTilesHtml}</div>

              <div style="position:relative;z-index:2;display:flex;justify-content:space-between;align-items:center;padding-bottom:18px;border-bottom:1.5px solid #D3BCC0;">
                <span class="lab" id="start-top-left-label" style="color:#0E103D;font-size:13px;">${isB2BOrInteractive ? 'FINANCE STORY · INTERACTIVE SUMMARY' : `${this.escapeHtml(this.data.plan.person_name)} · FINANCIAL ARCHIVE`}</span>
                <span class="lab" id="start-top-right-label" style="color:#69306D;font-size:13px;">${byoAwaiting ? 'LEDGER ANALYSIS' : `${this.escapeHtml(txnsFact?.formatted ?? '1,000')} TRANSACTIONS · ${this.escapeHtml(yearStr)}`}</span>
              </div>

              <div style="position:relative;z-index:2;display:grid;grid-template-columns:1.18fr 0.82fr;gap:40px;align-items:start;margin:auto 0;">
                <!-- Left Column: Editorial Hero + Primary File Upload Focal Point -->
                <div style="display:flex;flex-direction:column;gap:28px;">
                  <section id="start-hero-block" data-ax="b" style="display:flex;flex-direction:column;gap:14px;transform-origin:50% 100%;">
                    <span class="lab" id="start-hero-kicker" style="font-size:12.5px;color:#69306D;">${isB2BOrInteractive ? 'EXECUTIVE INTELLIGENCE' : 'AN APP BUILT JUST FOR YOU'}</span>
                    <h1 id="start-hero-title" style="font-size:84px;font-weight:700;letter-spacing:-0.04em;line-height:1.02;color:#0E103D;">${heroTitleText}</h1>
                    <p id="start-hero-copy" style="font-size:20px;line-height:1.55;color:#0E103D;max-width:58ch;">${
                      byoAwaiting
                        ? 'Turn financial ledgers, Excel workbooks, or Google Drive folders into an interactive financial summary.'
                        : this.escapeHtml(this.resolveCopy(this.data.plan.one_line))
                    }</p>
                  </section>

                  <section style="background:#FAF1F9;border:1.5px solid #D3BCC0;border-radius:14px;padding:28px 30px;display:flex;flex-direction:column;gap:20px;box-shadow:0 8px 24px rgba(14,16,61,0.06);">
                    <div id="byo-file-upload-host" data-testid="byo-file-upload-host"></div>

                    <div style="padding-top:16px;border-top:1px solid #D3BCC0;display:flex;align-items:center;justify-content:space-between;gap:16px;">
                      <div style="display:grid;grid-template-columns:repeat(20, 14px);gap:4px;" aria-hidden="true">${previewCellsHtml}</div>
                      <div style="display:flex;align-items:center;gap:6px;font-family:'JetBrains Mono',monospace;font-size:11.5px;color:#69306D;white-space:nowrap;">
                        <span>Quiet</span>
                        <span style="width:12px;height:12px;border-radius:3px;background:#F2D7EE;border:1px solid #D3BCC0;display:inline-block;"></span>
                        <span style="width:12px;height:12px;border-radius:3px;background:#D3BCC0;display:inline-block;"></span>
                        <span style="width:12px;height:12px;border-radius:3px;background:#A5668B;display:inline-block;"></span>
                        <span style="width:12px;height:12px;border-radius:3px;background:#69306D;display:inline-block;"></span>
                        <span style="width:12px;height:12px;border-radius:3px;background:#0E103D;display:inline-block;"></span>
                        <span>Peak</span>
                      </div>
                    </div>
                  </section>
                </div>

                <!-- Right Column: Cloud Import, Options & Primary Launch Action -->
                <aside id="start-cta-card" data-ax="b" style="background:#FAF1F9;color:#0E103D;border:1.5px solid #D3BCC0;border-radius:14px;padding:32px;display:flex;flex-direction:column;justify-content:space-between;gap:24px;min-height:610px;box-sizing:border-box;transform-origin:50% 100%;box-shadow:0 8px 24px rgba(14,16,61,0.06);">
                  <div style="display:flex;flex-direction:column;gap:20px;">
                    <div style="padding-bottom:14px;border-bottom:1px solid #D3BCC0;">
                      <div class="lab" id="start-cta-kicker" style="font-size:12.5px;color:#69306D;">${byoAwaiting ? 'CONNECT DATA SOURCE' : 'READY TO PLAY · 120 BPM'}</div>
                    </div>

                    <div id="start-stat-box" style="display:${byoAwaiting ? 'none' : 'block'};padding:18px 20px;background:#F2D7EE;border:1px solid #D3BCC0;border-radius:10px;">
                      <div class="lab" id="start-stat-label" style="font-size:11.5px;color:#69306D;">TOTAL OPERATING OUTFLOW</div>
                      <div class="num" style="font-size:56px;margin-top:6px;color:#0E103D;"><sup id="start-stat-sup" style="color:#69306D;">US</sup><span id="start-spend-val">${this.escapeHtml(spendFact?.formatted ?? '')}</span></div>
                    </div>

                    <!-- Data Input Section -->
                    <div id="byo-studio-panel" data-testid="byo-studio-panel" style="display:flex;flex-direction:column;gap:18px;">
                      <div style="display:flex;flex-direction:column;gap:8px;">
                        <label for="byo-drive-input" class="fs-field-label" style="margin:0;">Import from Google Drive or Sheets</label>
                        <div style="display:grid;grid-template-columns:1fr auto;gap:10px;align-items:stretch;">
                          <input
                            type="text"
                            id="byo-drive-input"
                            data-testid="byo-drive-input"
                            autocomplete="off"
                            placeholder="https://drive.google.com/..."
                            style="width:100%;min-height:46px;box-sizing:border-box;padding:10px 14px;background:#FFFFFF;color:#0E103D;border:1.5px solid #A5668B;border-radius:8px;font-family:'JetBrains Mono',monospace;font-size:13px;"
                          />
                          <button
                            type="button"
                            id="byo-drive-fetch-btn"
                            data-testid="byo-drive-fetch-btn"
                            class="fs-btn fs-btn-secondary"
                            style="min-height:46px;padding:0 18px;"
                          >
                            Import
                          </button>
                        </div>
                      </div>

                      <details open style="border:1px solid #D3BCC0;border-radius:10px;background:#F2D7EE;padding:12px 16px;">
                        <summary style="font-size:13px;font-weight:700;color:#69306D;cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;">
                          <span>Analysis options</span>
                          <span style="font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:600;color:#69306D;">OPTIONAL</span>
                        </summary>
                        <label for="byo-deep-agent-toggle" style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px;padding-top:12px;border-top:1px solid #D3BCC0;cursor:pointer;user-select:none;min-height:40px;">
                          <span style="display:flex;align-items:center;gap:10px;font-size:14px;font-weight:600;color:#0E103D;">
                            <input type="checkbox" id="byo-deep-agent-toggle" data-testid="byo-deep-agent-toggle" style="accent-color:#69306D;width:18px;height:18px;cursor:pointer;" />
                            Advanced: Deep Agent Audit
                          </span>
                          <span style="font-family:'JetBrains Mono',monospace;font-size:11px;color:#69306D;">UP TO 10 MIN</span>
                        </label>
                      </details>

                      <div
                        id="byo-progress-box"
                        data-testid="byo-progress-box"
                        style="display:none;padding:16px 18px;background:#F2D7EE;color:#0E103D;border:1.5px solid #A5668B;border-radius:10px;font-family:'JetBrains Mono',monospace;font-size:12.5px;"
                      >
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                          <span id="byo-progress-label" style="color:#0E103D;font-weight:700;">Processing dataset...</span>
                          <span id="byo-progress-pct" style="color:#69306D;font-weight:600;">0%</span>
                        </div>
                        <div style="width:100%;height:8px;background:#D3BCC0;border-radius:4px;margin-top:10px;overflow:hidden;">
                          <div id="byo-progress-fill" style="width:0%;height:100%;background:#69306D;transition:width 0.22s ease-out;"></div>
                        </div>
                        <div id="byo-deep-agent-notice" data-testid="byo-deep-agent-notice" style="display:none;margin-top:12px;padding-top:12px;border-top:1px solid #D3BCC0;flex-direction:column;gap:10px;">
                          <div style="font-size:12px;color:#0E103D;line-height:1.45;">Deep Agent Audit running in Python sandbox (can take up to 10 minutes)...</div>
                          <button type="button" id="byo-skip-agent-btn" data-testid="byo-skip-agent-btn" class="fs-btn fs-btn-secondary" style="align-self:flex-start;font-size:12.5px;">Skip wait &amp; open fast summary →</button>
                        </div>
                      </div>

                      <div
                        id="byo-status-msg"
                        data-testid="byo-status-msg"
                        role="status"
                        aria-live="polite"
                        style="display:none;padding:12px 16px;background:#F2D7EE;color:#0E103D;border:1.5px solid #A5668B;border-radius:8px;font-size:13.5px;font-weight:500;line-height:1.45;"
                      ></div>

                      <!-- Upload Disclaimer -->
                      <div
                        id="byo-upload-disclaimer"
                        data-testid="byo-upload-disclaimer"
                        style="font-size:12.5px;line-height:1.55;color:#0E103D;padding-top:14px;border-top:1px solid #D3BCC0;"
                      >
                        <p style="margin:0 0 8px 0;">
                          By using this feature, you confirm that you have the necessary rights to any content that you upload. Do not generate content that infringes on others’ intellectual property or privacy rights. Your use of this generative AI service is subject to our <a href="https://policies.google.com/terms/generative-ai/use-policy" target="_blank" rel="noopener noreferrer" style="color:#69306D;text-decoration:underline;font-weight:700;">Prohibited Use Policy</a>.
                        </p>
                        <p style="margin:0;">
                          Please note that uploads, including those from Google Workspace, may be used to develop and improve Google products and services in accordance with our <a href="https://ai.google.dev/gemini-api/terms" target="_blank" rel="noopener noreferrer" style="color:#69306D;text-decoration:underline;font-weight:700;">terms</a>.
                        </p>
                      </div>
                    </div>
                  </div>

                  <button type="button" id="start-open-btn" data-testid="start-open-btn" class="fs-btn fs-btn-primary mag" style="width:100%;min-height:54px;padding:16px 24px;font-size:17px;font-weight:700;border-radius:10px;text-align:center;">
                    ${openBtnText} <span class="start-cta-arrow" style="display:inline-block">→</span>
                  </button>
                </aside>
              </div>

              <div style="position:relative;z-index:2;display:flex;justify-content:space-between;align-items:center;padding-top:16px;border-top:1px solid #D3BCC0;font-family:'JetBrains Mono',monospace;font-size:12px;color:#69306D;">
                <span>CSV (.csv) · Excel (.xlsx, .xls) · Google Drive &amp; Sheets</span>
                <span>Shortcuts: ← → chapters · Space play/pause · E explore · A ask</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.stageWrapEl = this.rootEl.querySelector<HTMLElement>('#stagewrap')!;
    this.stageEl = this.rootEl.querySelector<HTMLElement>('#stage')!;
    this.underLayerEl = this.rootEl.querySelector<HTMLElement>('#under')!;
    this.overLayerEl = this.rootEl.querySelector<HTMLElement>('#over')!;
    this.chromeLayerEl = this.rootEl.querySelector<HTMLElement>('#chrome')!;
    this.startScreenEl = this.rootEl.querySelector<HTMLElement>('#start-screen')!;
    this.chapterHostEl = this.rootEl.querySelector<HTMLElement>('#chapter-host')!;

    const uploadHostEl = this.rootEl.querySelector<HTMLElement>('#byo-file-upload-host')!;
    this.fileUploadInput = new FileUploadInput(uploadHostEl, {
      onFilesPrepared: (payload) => {
        const countLabel =
          payload.summaries.length === 1
            ? payload.primaryFileName
            : `${payload.primaryFileName} + ${payload.summaries.length - 1} more`;
        this.setByoStatusMessage(
          `Prepared ${countLabel} for data processing — click "Process dataset" or "Process & Open Finance Story".`
        );
        const openBtnEl = this.rootEl.querySelector<HTMLButtonElement>('#start-open-btn');
        if (openBtnEl) {
          openBtnEl.innerHTML = `Process &amp; Open Finance Story <span class="start-cta-arrow" style="display:inline-block">→</span>`;
        }
      },
      onProcessRequested: (payload) => {
        void this.processPreparedUploadFiles(payload.rawFiles);
      },
      onCleared: () => {
        this.setByoStatusMessage(null);
        const openBtnEl = this.rootEl.querySelector<HTMLButtonElement>('#start-open-btn');
        if (openBtnEl) {
          openBtnEl.innerHTML = `${openBtnText} <span class="start-cta-arrow" style="display:inline-block">→</span>`;
        }
      },
      onError: (msg) => {
        this.setByoStatusMessage(msg, true);
      },
    });
  }

  private buildAskOverlayDom(): void {
    this.askLayerEl = document.createElement('div');
    this.askLayerEl.className = 'ch';
    this.askLayerEl.id = 'o-ask';
    this.askLayerEl.dataset.testid = 'ask-overlay';
    this.askLayerEl.style.cssText =
      'position:absolute;inset:0;visibility:hidden;pointer-events:none;z-index:20;';

    const sampleQuestions =
      this.data.plan.sample_questions && this.data.plan.sample_questions.length > 0
        ? this.data.plan.sample_questions
        : ASK_SAMPLE_QUESTIONS;

    const chipsHtml = sampleQuestions
      .map(
        (q) =>
          `<button type="button" class="chip mag" data-ask-q="${this.escapeHtml(q)}" style="cursor:pointer;pointer-events:auto;">${this.escapeHtml(q)}</button>`
      )
      .join('');

    this.askLayerEl.innerHTML = `
      <div class="blk ia" data-ax="l" style="position:absolute;left:64px;top:84px;width:1792px;height:172px;background:#FAF1F9;color:#0E103D;border:1.5px solid #A5668B;border-radius:14px;transform-origin:0 50%;pointer-events:auto;">
        <div class="lab tx" style="position:absolute;left:28px;top:16px;right:28px;display:flex;justify-content:space-between;align-items:center;color:#69306D;">
          <label for="askin" style="cursor:pointer;">ASK A QUESTION ABOUT YOUR FINANCIAL LEDGER</label>
          <button type="button" id="ask-close-btn" data-testid="ask-close-btn" class="fs-btn fs-btn-secondary" style="font-size:13px;min-height:36px;padding:6px 14px;cursor:pointer;">← Back to story</button>
        </div>
        <input class="tx ia" id="askin" data-testid="ask-input" autocomplete="off" spellcheck="false" placeholder="What was our total revenue last month?" style="position:absolute;left:28px;top:64px;width:1500px;height:84px;padding:0 20px;background:#FFFFFF;border:1.5px solid #A5668B;border-radius:10px;font-size:40px;font-weight:500;letter-spacing:-0.02em;color:#0E103D;caret-color:#69306D;" />
        <button type="button" class="tx ia fs-btn fs-btn-primary mag" id="askgo" data-testid="ask-submit-btn" style="position:absolute;right:28px;top:64px;width:214px;height:84px;border-radius:10px;font-family:'Plus Jakarta Sans',sans-serif;font-size:17px;font-weight:700;cursor:pointer;">Ask ↵</button>
      </div>
      <div class="tx ia" id="asks" style="position:absolute;left:64px;top:276px;display:flex;gap:10px;flex-wrap:wrap;width:1792px;pointer-events:auto;">${chipsHtml}</div>
      <div class="lab tx" style="position:absolute;left:64px;top:362px;color:#D3BCC0;">ANSWER</div>
      <div class="later" id="askans" data-testid="ask-answer-value" style="position:absolute;left:52px;top:388px;color:#F2D7EE;">
        <div class="num" style="font-size:240px" id="asknum"></div>
      </div>
      <div class="later" id="askint" data-testid="ask-answer-interpretation" style="position:absolute;left:64px;top:658px;width:1300px;color:#F2D7EE;">
        <div style="font-size:32px;letter-spacing:-0.015em;line-height:1.25" id="askintt"></div>
        <div class="lab" style="position:static;font-size:12px;margin-top:10px;color:#D3BCC0;" id="askmeta"></div>
      </div>
      <div class="blk later ia" data-ax="b" id="askrc" data-testid="ask-receipts-block" style="position:absolute;left:1424px;top:362px;width:432px;height:616px;background:#FAF1F9;color:#0E103D;border:1.5px solid #A5668B;border-radius:14px;transform-origin:50% 100%;pointer-events:auto;">
        <div class="tx" id="askrct" style="position:absolute;left:24px;top:22px;right:24px"></div>
      </div>
      ${this.grid.renderAnnotationsHtml(GRID_PRESETS.ask, { legend: false, dows: true })}
    `;

    this.overLayerEl.appendChild(this.askLayerEl);

    const inputEl = this.askLayerEl.querySelector<HTMLInputElement>('#askin')!;
    const submitBtn = this.askLayerEl.querySelector<HTMLButtonElement>('#askgo')!;
    const closeBtn = this.askLayerEl.querySelector<HTMLButtonElement>('#ask-close-btn')!;

    submitBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.submitAskQuestion(inputEl.value, submitBtn);
    });

    inputEl.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        void this.submitAskQuestion(inputEl.value, submitBtn);
      } else if (e.key === 'Escape') {
        this.closeAsk();
      }
    });

    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeAsk();
    });

    this.bindAskSampleChips();
  }

  private bindAskSampleChips(): void {
    const inputEl = this.askLayerEl?.querySelector<HTMLInputElement>('#askin');
    this.askLayerEl?.querySelectorAll<HTMLButtonElement>('[data-ask-q]').forEach((chip) => {
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const q = chip.dataset.askQ ?? '';
        if (inputEl) inputEl.value = q;
        void this.submitAskQuestion(q, chip);
      });
    });
  }

  private bindChapterNavButtons(): void {
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-ch-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.chIndex);
        this.goToChapter(idx);
      });
    });
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-prog-index]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.progIndex);
        this.goToChapter(idx);
      });
    });
  }

  private setByoStatusMessage(message: string | null, isError = false): void {
    const msgEl = this.rootEl.querySelector<HTMLElement>('#byo-status-msg');
    if (!msgEl) return;
    if (!message) {
      msgEl.style.display = 'none';
      msgEl.textContent = '';
      return;
    }
    msgEl.style.display = 'block';
    msgEl.style.color = '#0E103D';
    msgEl.style.borderColor = isError ? '#69306D' : '#A5668B';
    msgEl.style.background = isError ? '#D3BCC0' : '#F2D7EE';
    msgEl.textContent = isError ? `Notice: ${message}` : message;
  }

  private formatElapsedMmSs(elapsedMs: number): string {
    const totalSec = Math.max(0, Math.floor(elapsedMs / 1000));
    const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const ss = String(totalSec % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  private stopByoElapsedTimer(): void {
    if (this.byoElapsedTimer) {
      clearInterval(this.byoElapsedTimer);
      this.byoElapsedTimer = null;
    }
    this.byoDeepAgentActive = false;
    this.deepAgentAbortController = null;
    const noticeEl = this.rootEl.querySelector<HTMLElement>('#byo-deep-agent-notice');
    if (noticeEl) {
      noticeEl.style.display = 'none';
    }
  }

  private updateByoProgress(step: IngestProgressStep | null): void {
    const boxEl = this.rootEl.querySelector<HTMLElement>('#byo-progress-box');
    const labelEl = this.rootEl.querySelector<HTMLElement>('#byo-progress-label');
    const pctEl = this.rootEl.querySelector<HTMLElement>('#byo-progress-pct');
    const fillEl = this.rootEl.querySelector<HTMLElement>('#byo-progress-fill');
    const noticeEl = this.rootEl.querySelector<HTMLElement>('#byo-deep-agent-notice');
    if (!boxEl || !labelEl || !pctEl || !fillEl) return;

    if (!step) {
      boxEl.style.display = 'none';
      if (noticeEl) noticeEl.style.display = 'none';
      return;
    }
    boxEl.style.display = 'block';
    if (noticeEl) {
      noticeEl.style.display = this.byoDeepAgentActive ? 'flex' : 'none';
    }
    labelEl.textContent = step.label;
    const clampedPct = Math.max(0, Math.min(100, Math.round(step.progress_pct)));
    this.byoLastPct = clampedPct;
    if (this.byoDeepAgentActive) {
      const mmSs = this.formatElapsedMmSs(Date.now() - this.byoStartMs);
      pctEl.textContent = `${clampedPct}% · ${mmSs}`;
    } else {
      pctEl.textContent = `${clampedPct}%`;
    }
    fillEl.style.width = `${clampedPct}%`;
  }

  private async processPreparedUploadFiles(rawFiles: RawIngestFile[]): Promise<void> {
    if (rawFiles.length === 0 || this.byoBusy) return;
    this.byoBusy = true;
    this.fileUploadInput?.setBusy(true);
    this.setByoStatusMessage(null);
    try {
      this.updateByoProgress({
        phase: 'parse',
        label: `Processing ${rawFiles.length} prepared ledger table${rawFiles.length === 1 ? '' : 's'}...`,
        progress_pct: 15,
      });
      await this.runByoIngestionFiles(rawFiles);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to ingest uploaded files.';
      this.setByoStatusMessage(message, true);
      this.updateByoProgress(null);
    } finally {
      this.byoBusy = false;
      this.fileUploadInput?.setBusy(false);
    }
  }

  public async handleByoFileUpload(fileList: FileList | File[] | null): Promise<void> {
    if (!fileList || fileList.length === 0 || this.byoBusy) return;
    this.byoBusy = true;
    this.fileUploadInput?.setBusy(true);
    this.setByoStatusMessage(null);

    try {
      this.updateByoProgress({
        phase: 'parse',
        label: `Reading ${fileList.length} selected file${fileList.length === 1 ? '' : 's'}...`,
        progress_pct: 10,
      });
      const rawFiles = await readBrowserFiles(fileList);
      await this.runByoIngestionFiles(rawFiles);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to ingest uploaded files.';
      this.setByoStatusMessage(message, true);
      this.updateByoProgress(null);
    } finally {
      this.byoBusy = false;
      this.fileUploadInput?.setBusy(false);
    }
  }

  public async handleByoDriveFetch(): Promise<void> {
    if (this.byoBusy) return;
    const driveInput = this.rootEl.querySelector<HTMLInputElement>('#byo-drive-input');
    const rawUrl = driveInput?.value.trim() ?? '';
    if (!rawUrl) {
      this.setByoStatusMessage(
        'Paste a Google Drive file/folder link or Google Sheets URL first.',
        true
      );
      driveInput?.focus();
      return;
    }

    this.byoBusy = true;
    this.setByoStatusMessage(null);

    try {
      const files = await fetchGoogleDriveInput(rawUrl, undefined, (step) =>
        this.updateByoProgress(step)
      );
      await this.runByoIngestionFiles(files);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch from Google Drive / Sheets.';
      this.setByoStatusMessage(message, true);
      this.updateByoProgress(null);
    } finally {
      this.byoBusy = false;
    }
  }

  private async runByoIngestionFiles(files: RawIngestFile[]): Promise<void> {
    const entityInput = this.rootEl.querySelector<HTMLInputElement>('#byo-entity-input');
    const entityNameHint = entityInput?.value.trim() || undefined;
    const deepAgentAudit = Boolean(
      this.rootEl.querySelector<HTMLInputElement>('#byo-deep-agent-toggle')?.checked
    );

    this.stopByoElapsedTimer();
    this.byoDeepAgentActive = deepAgentAudit;
    this.byoStartMs = Date.now();

    if (deepAgentAudit) {
      this.deepAgentAbortController = new AbortController();
      this.byoElapsedTimer = setInterval(() => {
        const pctEl = this.rootEl.querySelector<HTMLElement>('#byo-progress-pct');
        if (pctEl && this.byoDeepAgentActive) {
          const mmSs = this.formatElapsedMmSs(Date.now() - this.byoStartMs);
          pctEl.textContent = `${this.byoLastPct}% · ${mmSs}`;
        }
      }, 1000);
    }

    try {
      const bundle = await processByoIngestion({
        files,
        entityNameHint,
        deepAgentAudit,
        abortSignal: this.deepAgentAbortController?.signal,
        onProgress: (step) => this.updateByoProgress(step),
      });

      this.loadDataset(bundle, true);
    } finally {
      this.stopByoElapsedTimer();
    }
  }

  /**
   * Hot-swaps the active `DatasetBundle` across the StoryPlayer, 53x7 InteractiveGrid,
   * ReceiptsDrawer, ExploreOverlay, and Ask engine, and optionally starts Chapter 1 (`PourChapter`).
   */
  public loadDataset(bundle: DatasetBundle, autoStart = true): void {
    this.timeline.pause();
    if (this.activeChapterModule) {
      this.activeChapterModule.unmount();
      this.activeChapterModule = null;
    }

    this.data = bundle;
    this.factMap = new Map(bundle.facts.map((f) => [f.id, f]));
    this.byoLoaded = true;
    this.currentChapterIdx = -1;

    const gridAny = this.grid as unknown as {
      setDataset?: (
        days: readonly Day[],
        transactions: readonly Transaction[],
        options?: {
          categoryLabels?: Record<string, string>;
          isB2B?: boolean;
          milestoneLabel?: string;
          currencySymbol?: string;
        }
      ) => void;
      initData?: (days: readonly Day[], transactions: readonly Transaction[]) => void;
      baseColors?: unknown[];
    };

    if (typeof gridAny.setDataset === 'function') {
      gridAny.setDataset(bundle.days, bundle.transactions, {
        categoryLabels: bundle.plan.category_labels,
        isB2B: Boolean(bundle.plan.business_meta),
        milestoneLabel: bundle.plan.business_meta?.milestone_singular ?? 'Settlement',
        currencySymbol: bundle.plan.business_meta?.currency_symbol ?? 'US$',
      });
    } else if (typeof gridAny.initData === 'function') {
      this.grid.days.length = 0;
      this.grid.particles.length = 0;
      this.grid.rings = [];
      this.grid.topDayIndex = 0;
      if (Array.isArray(gridAny.baseColors)) {
        gridAny.baseColors.length = 0;
      }
      gridAny.initData(bundle.days, bundle.transactions);
    }

    this.receiptsDrawer.setTransactions(
      bundle.transactions,
      bundle.plan.business_meta?.currency_symbol
    );
    this.exploreOverlay.setDataset(
      bundle.days,
      bundle.transactions,
      bundle.plan.category_labels,
      Boolean(bundle.plan.business_meta),
      bundle.plan.business_meta?.currency_symbol
    );

    const yearStr =
      this.factMap.get(bundle.plan.year_fact_id)?.formatted ?? String(bundle.plan.year);
    const spendFact = this.factMap.get('total_spend_usd');
    const txnsFact = this.factMap.get('total_transactions_count');
    const bizMeta = bundle.plan.business_meta;

    // Update top bar & chrome HUD labels
    const barTitleEl = this.rootEl.querySelector<HTMLElement>('#bar-brand-title');
    const barSubEl = this.rootEl.querySelector<HTMLElement>('#bar-brand-sub');
    const chromeBrandEl = this.rootEl.querySelector<HTMLElement>('#chrome-brand-label');

    if (barTitleEl) {
      barTitleEl.textContent = `${bundle.plan.person_name} · ${bizMeta?.fiscal_period_label ?? yearStr}`;
    }
    if (barSubEl) {
      barSubEl.textContent = `${bizMeta?.archetype_label ?? 'Finance Story'} · ledger analysis`;
    }
    if (chromeBrandEl) {
      chromeBrandEl.textContent = `${bundle.plan.person_name} · ${bizMeta?.fiscal_period_label ?? yearStr} · Finance Story`;
    }

    // Rebuild chapter nav buttons and progress bar segments
    const chnavEl = this.rootEl.querySelector<HTMLElement>('#chnav');
    if (chnavEl) {
      chnavEl.innerHTML = bundle.plan.chapters
        .map(
          (ch, i) =>
            `<button type="button" data-ch-index="${i}" data-testid="nav-chapter-${i}">${String(i + 1).padStart(2, '0')} ${this.escapeHtml((ch.params.kicker ?? ch.type).replace(/^\d+\s*(?:\/\s*\d+\s*)?·\s*/, ''))}</button>`
        )
        .join('');
    }
    const progEl = this.rootEl.querySelector<HTMLElement>('#prog');
    if (progEl) {
      progEl.innerHTML = bundle.plan.chapters
        .map(
          (ch, i) =>
            `<button type="button" data-prog-index="${i}" aria-label="Jump to ${this.escapeHtml(ch.id)}"><i></i></button>`
        )
        .join('');
    }
    this.bindChapterNavButtons();

    // Update Ask sample question chips
    const asksEl = this.askLayerEl?.querySelector<HTMLElement>('#asks');
    if (asksEl) {
      const dynamicQuestions =
        bundle.plan.sample_questions && bundle.plan.sample_questions.length > 0
          ? bundle.plan.sample_questions
          : this.buildDynamicAskSampleQuestions(bundle);
      asksEl.innerHTML = dynamicQuestions
        .map(
          (q) =>
            `<button type="button" class="chip mag" data-ask-q="${this.escapeHtml(q)}" style="cursor:pointer;pointer-events:auto;">${this.escapeHtml(q)}</button>`
        )
        .join('');
      this.bindAskSampleChips();
    }

    // Update Start Screen copy & stats
    const topLeftEl = this.rootEl.querySelector<HTMLElement>('#start-top-left-label');
    const topRightEl = this.rootEl.querySelector<HTMLElement>('#start-top-right-label');
    const heroKickerEl = this.rootEl.querySelector<HTMLElement>('#start-hero-kicker');
    const heroTitleEl = this.rootEl.querySelector<HTMLElement>('#start-hero-title');
    const heroCopyEl = this.rootEl.querySelector<HTMLElement>('#start-hero-copy');
    const ctaKickerEl = this.rootEl.querySelector<HTMLElement>('#start-cta-kicker');
    const statBoxEl = this.rootEl.querySelector<HTMLElement>('#start-stat-box');
    const statLabelEl = this.rootEl.querySelector<HTMLElement>('#start-stat-label');
    const statSupEl = this.rootEl.querySelector<HTMLElement>('#start-stat-sup');
    const spendValEl = this.rootEl.querySelector<HTMLElement>('#start-spend-val');
    const openBtnEl = this.rootEl.querySelector<HTMLButtonElement>('#start-open-btn');

    if (topLeftEl) {
      topLeftEl.textContent = `${bundle.plan.person_name.toUpperCase()} · ${bizMeta?.archetype_label?.toUpperCase() ?? 'FINANCE STORY'}`;
    }
    if (topRightEl) {
      topRightEl.textContent = `${txnsFact?.formatted ?? String(bundle.transactions.length)} RECORDS · ${bizMeta?.fiscal_period_label ?? yearStr}`;
    }
    if (heroKickerEl) {
      heroKickerEl.textContent = bizMeta
        ? `${bizMeta.entity_name.toUpperCase()} · ${bizMeta.fiscal_period_label}`
        : 'EXECUTIVE INTELLIGENCE';
    }
    if (heroTitleEl) {
      heroTitleEl.textContent = 'Finance Story.';
    }
    if (heroCopyEl) {
      heroCopyEl.textContent = this.resolveCopy(bundle.plan.one_line);
    }
    if (ctaKickerEl) {
      ctaKickerEl.textContent = 'LEDGER ANALYSIS · READY TO PLAY';
    }
    if (statBoxEl) {
      statBoxEl.style.display = 'block';
    }
    if (statLabelEl && bizMeta?.outflow_label) {
      statLabelEl.textContent = bizMeta.outflow_label.toUpperCase();
    }
    const currencySym = bizMeta?.currency_symbol ?? 'US$';
    if (statSupEl) {
      statSupEl.textContent = currencySym === 'US$' ? 'US' : currencySym;
    }
    if (spendValEl) {
      const rawFormatted = spendFact?.formatted ?? '';
      spendValEl.textContent =
        currencySym === 'US$' ? rawFormatted : rawFormatted.replace(/^\$/, '');
    }
    if (openBtnEl) {
      openBtnEl.innerHTML = `Open Finance Story <span class="start-cta-arrow" style="display:inline-block">→</span>`;
    }

    this.rootEl.dataset.ready = 'true';
    this.rootEl.dataset.transactions = String(bundle.transactions.length);
    this.rootEl.dataset.chapters = String(bundle.plan.chapters.length);
    this.rootEl.dataset.person = bundle.plan.person_name;

    this.grid.stepAndDraw(0);
    this.timeline.logEvent('dataset.load', {
      person: bundle.plan.person_name,
      year: bundle.plan.year,
      transactions: bundle.transactions.length,
    });

    if (autoStart) {
      this.startStory();
    }
  }

  private buildDynamicAskSampleQuestions(bundle: DatasetBundle): string[] {
    const topMerchant = this.factMap.get('top_merchant_name')?.formatted;
    const yearStr = String(bundle.plan.year);
    const questions: string[] = [];
    if (topMerchant) {
      questions.push(`How much did we spend at ${topMerchant}?`);
    }
    questions.push(`Show spending by month in ${yearStr}`);
    questions.push(`Show spending by category`);
    questions.push(`What was the biggest single payment?`);
    questions.push(`How much did we spend in Q1?`);
    questions.push(`What are our top vendors?`);
    return questions.slice(0, 6);
  }

  /**
   * Re-opens the Data Source screen on `#start-screen` at any time.
   */
  public openDataIngestion(): void {
    this.timeline.pause();
    this.updatePauseButtonLabel();
    if (this.mode === 'explore') {
      this.exploreOverlay.close();
    }
    if (this.mode === 'ask') {
      gsap.set(this.askLayerEl, { autoAlpha: 0 });
    }
    this.mode = 'start';
    this.byoMode = true;
    const topLeftEl = this.rootEl.querySelector<HTMLElement>('#start-top-left-label');
    const topRightEl = this.rootEl.querySelector<HTMLElement>('#start-top-right-label');
    if (topLeftEl) {
      topLeftEl.textContent = 'FINANCE STORY · INTERACTIVE SUMMARY';
    }
    if (topRightEl) {
      topRightEl.textContent = 'LEDGER ANALYSIS';
    }
    this.updateByoProgress(null);
    this.setByoStatusMessage('Upload a file or paste a Google Drive link to load a new dataset.');
    this.startScreenEl.style.display = 'flex';
    gsap.to(this.startScreenEl, {
      autoAlpha: 1,
      duration: this.timeline.isReducedMotion() ? 0.1 : 0.25,
      ease: 'power2.out',
    });
    const chlEl = this.rootEl.querySelector<HTMLElement>('#chl');
    if (chlEl) {
      chlEl.textContent = 'FINANCE STORY · SOURCE';
    }
    this.updateNavigationState();
  }

  private bindEvents(): void {
    // Google Drive URL Import & Deep Agent Skip
    const driveInput = this.rootEl.querySelector<HTMLInputElement>('#byo-drive-input');
    const driveFetchBtn = this.rootEl.querySelector<HTMLButtonElement>('#byo-drive-fetch-btn');
    const skipAgentBtn = this.rootEl.querySelector<HTMLButtonElement>('#byo-skip-agent-btn');

    skipAgentBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.deepAgentAbortController?.abort();
    });

    driveFetchBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      void this.handleByoDriveFetch();
    });
    driveInput?.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        void this.handleByoDriveFetch();
      }
    });

    // Start Screen button
    const startBtn = this.rootEl.querySelector<HTMLButtonElement>('#start-open-btn');
    startBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.fileUploadInput?.hasPreparedFiles()) {
        void this.processPreparedUploadFiles(this.fileUploadInput.getPreparedFiles());
        return;
      }
      if (this.byoMode && !this.byoLoaded) {
        const pendingDriveUrl = driveInput?.value.trim() ?? '';
        if (pendingDriveUrl.length > 0) {
          void this.handleByoDriveFetch();
          return;
        }
        this.setByoStatusMessage(
          'Select a CSV (.csv) or Excel (.xlsx, .xls) file or paste a Google Drive link to launch your Finance Story.',
          true
        );
        this.fileUploadInput?.openFilePicker();
        return;
      }

      if (
        typeof navigator !== 'undefined' &&
        !navigator.webdriver &&
        typeof document !== 'undefined' &&
        !document.fullscreenElement &&
        typeof document.documentElement?.requestFullscreen === 'function'
      ) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
      this.startStory();
    });

    const openCurrentChapterReceipts = (): void => {
      const ch = this.data.plan.chapters[Math.max(0, this.currentChapterIdx)];
      if (ch) {
        this.openReceipts(this.resolveCopy(ch.headline), ch.txn_ids);
      }
    };

    // GitHub Header & UnderlineNav controls
    this.rootEl
      .querySelector('#nav-tab-data')
      ?.addEventListener('click', () => this.openDataIngestion());
    this.rootEl.querySelector('#nav-tab-story')?.addEventListener('click', () => {
      if (this.mode === 'explore') {
        this.closeExplore();
      } else if (this.mode === 'ask') {
        this.closeAsk();
      } else if (this.mode === 'start') {
        if (this.fileUploadInput?.hasPreparedFiles()) {
          void this.processPreparedUploadFiles(this.fileUploadInput.getPreparedFiles());
        } else {
          this.startStory();
        }
      }
    });
    this.rootEl.querySelector('#nav-prev-btn')?.addEventListener('click', () => this.prevChapter());
    this.rootEl.querySelector('#nav-next-btn')?.addEventListener('click', () => this.nextChapter());
    this.rootEl
      .querySelector('#nav-pause-btn')
      ?.addEventListener('click', () => this.togglePause());
    this.rootEl
      .querySelector('#nav-explore-btn')
      ?.addEventListener('click', () => this.openExplore());
    this.rootEl.querySelector('#nav-ask-btn')?.addEventListener('click', () => this.openAsk());
    this.rootEl
      .querySelector('#nav-receipts-btn')
      ?.addEventListener('click', openCurrentChapterReceipts);
    this.rootEl.querySelector('#nav-share-btn')?.addEventListener('click', () => {
      void this.exportShareCard('1080x1350');
    });
    this.rootEl
      .querySelector('#nav-data-btn')
      ?.addEventListener('click', () => this.openDataIngestion());

    // On-stage HUD controls (#stage-hud-nav)
    this.rootEl.querySelector('#hud-prev-btn')?.addEventListener('click', () => this.prevChapter());
    this.rootEl.querySelector('#hud-next-btn')?.addEventListener('click', () => this.nextChapter());
    this.rootEl
      .querySelector('#hud-pause-btn')
      ?.addEventListener('click', () => this.togglePause());
    this.rootEl
      .querySelector('#hud-explore-btn')
      ?.addEventListener('click', () => this.openExplore());
    this.rootEl.querySelector('#hud-ask-btn')?.addEventListener('click', () => this.openAsk());
    this.rootEl
      .querySelector('#hud-receipts-btn')
      ?.addEventListener('click', openCurrentChapterReceipts);
    this.rootEl.querySelector('#hud-share-btn')?.addEventListener('click', () => {
      void this.exportShareCard('1080x1350');
    });
    this.rootEl
      .querySelector('#hud-data-btn')
      ?.addEventListener('click', () => this.openDataIngestion());

    const rmInput = this.rootEl.querySelector<HTMLInputElement>('#rmtog');
    rmInput?.addEventListener('change', () => {
      this.setReducedMotion(Boolean(rmInput.checked));
    });

    // Chapter nav buttons & progress bar segments
    this.bindChapterNavButtons();

    // Stage pointer interactions (Explore + Phone gestures)
    let touchStartX = 0;
    let touchStartY = 0;
    let holdTimer: ReturnType<typeof setTimeout> | null = null;
    let heldPause = false;

    const toStageCoords = (e: PointerEvent): [number, number] => {
      const r = this.stageEl.getBoundingClientRect();
      const s = this.stageScale || 1;
      return [(e.clientX - r.left) / s, (e.clientY - r.top) / s];
    };

    this.stageEl.addEventListener('pointermove', (e) => {
      if (this.mode === 'explore') {
        const [x, y] = toStageCoords(e);
        this.exploreOverlay.handlePointerMove(x, y);
      }
    });

    this.stageEl.addEventListener('pointerleave', () => {
      if (this.mode === 'explore') {
        this.grid.clearHover();
        this.exploreOverlay.hideTooltip();
      }
    });

    this.stageEl.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button, input, aside')) return;
      const [x, y] = toStageCoords(e);
      if (this.mode === 'explore') {
        this.exploreOverlay.handlePointerDown(x, y);
        return;
      }

      if (this.viewportMode === 'phone' && this.mode === 'story') {
        touchStartX = e.clientX;
        touchStartY = e.clientY;
        heldPause = false;
        holdTimer = setTimeout(() => {
          heldPause = true;
          this.timeline.pause();
          this.updatePauseButtonLabel();
        }, 280);
      }
    });

    this.stageEl.addEventListener('pointerup', (e) => {
      if (this.mode === 'explore') {
        this.exploreOverlay.handlePointerUp();
        return;
      }

      if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }

      if (this.viewportMode === 'phone' && this.mode === 'story') {
        if (heldPause) {
          this.timeline.play();
          this.updatePauseButtonLabel();
          return;
        }
        const dy = e.clientY - touchStartY;
        const dx = e.clientX - touchStartX;
        if (dy < -50 && Math.abs(dy) > Math.abs(dx)) {
          this.openExplore();
          return;
        }
        if (Math.abs(dx) < 25 && Math.abs(dy) < 25) {
          const rect = this.stageEl.getBoundingClientRect();
          if (e.clientX - rect.left > rect.width / 2) {
            this.nextChapter();
          } else {
            this.prevChapter();
          }
        }
      }
    });

    // Keyboard navigation
    this.keydownBound = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key === 'Escape') {
        if (this.receiptsDrawer.isOpen()) {
          this.receiptsDrawer.close();
        } else if (this.exploreOverlay.flipCard.isOpen()) {
          this.exploreOverlay.flipCard.close();
        } else if (this.mode === 'ask') {
          this.closeAsk();
        } else if (this.mode === 'explore') {
          this.closeExplore();
        } else if (this.mode === 'start' && this.started) {
          this.startStory();
        }
        return;
      }
      if (!this.started && (e.key === 'Enter' || e.key === ' ')) {
        if (this.byoMode && !this.byoLoaded) {
          return;
        }
        e.preventDefault();
        this.startStory();
        return;
      }
      if (e.key === 'ArrowRight') {
        this.nextChapter();
      } else if (e.key === 'ArrowLeft') {
        this.prevChapter();
      } else if (e.key === ' ') {
        e.preventDefault();
        this.togglePause();
      } else if (e.key === 'e' || e.key === 'E') {
        if (this.mode === 'explore') this.closeExplore();
        else this.openExplore();
      } else if (e.key === 'a' || e.key === 'A') {
        if (this.mode === 'ask') this.closeAsk();
        else this.openAsk();
      }
    };
    window.addEventListener('keydown', this.keydownBound);

    this.resizeBound = () => this.fitViewport();
    window.addEventListener('resize', this.resizeBound);

    // GSAP 60fps ticker loop
    this.lastFrameMs = typeof performance !== 'undefined' ? performance.now() : 0;
    this.tickerBound = () => {
      const nowMs =
        typeof performance !== 'undefined' ? performance.now() : this.lastFrameMs + 16.67;
      const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      if (!this.manualStepping) {
        this.exploreOverlay.step(dtSec);
        this.grid.stepAndDraw(dtSec);
      }
      this.updateChromeHud();
    };
    gsap.ticker.add(this.tickerBound);
  }

  private playStartScreenIntro(): void {
    if (this.timeline.isReducedMotion()) return;
    const heroBlock = this.startScreenEl.querySelector<HTMLElement>('#start-hero-block');
    const heroTitle = this.startScreenEl.querySelector<HTMLElement>('#start-hero-title');
    const heroCopy = this.startScreenEl.querySelector<HTMLElement>('#start-hero-copy');
    const ctaCard = this.startScreenEl.querySelector<HTMLElement>('#start-cta-card');
    const ctaArrow = this.startScreenEl.querySelector<HTMLElement>('.start-cta-arrow');
    const bgTiles = Array.from(
      this.startScreenEl.querySelectorAll<HTMLElement>('#start-bg-grid .start-bg-tile')
    );

    if (bgTiles.length > 0) {
      gsap.fromTo(
        bgTiles,
        { scale: 0 },
        {
          scale: 1,
          duration: 0.45,
          ease: 'back.out(1.4)',
          stagger: 0.02,
        }
      );
      gsap.to(bgTiles, {
        y: -10,
        scale: 1.08,
        duration: MOTION_TOKENS.beat,
        ease: 'sine.inOut',
        yoyo: true,
        repeat: -1,
        stagger: {
          each: 0.04,
          from: 'random',
        },
      });
    }

    if (heroBlock) {
      gsap.fromTo(heroBlock, { scaleY: 0 }, { scaleY: 1, duration: 0.52, ease: 'back.out(1.25)' });
    }
    if (heroTitle) {
      gsap.fromTo(
        heroTitle,
        { y: 28, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.48, delay: 0.14, ease: 'power3.out' }
      );
    }
    if (heroCopy) {
      gsap.fromTo(
        heroCopy,
        { y: 18, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.42, delay: 0.24, ease: 'power3.out' }
      );
    }
    if (ctaCard) {
      gsap.fromTo(
        ctaCard,
        { scaleY: 0 },
        { scaleY: 1, duration: 0.54, delay: 0.1, ease: 'back.out(1.25)' }
      );
    }
    if (ctaArrow) {
      gsap.to(ctaArrow, {
        x: 7,
        duration: MOTION_TOKENS.beat,
        ease: 'sine.inOut',
        yoyo: true,
        repeat: -1,
      });
    }
  }

  public fitViewport(): void {
    const isFilm = document.body.classList.contains('film');
    const barEl = this.rootEl.querySelector<HTMLElement>('#bar');
    const barH = isFilm || !barEl ? 0 : barEl.offsetHeight;
    const availW = Math.max(320, document.documentElement.clientWidth);
    const availH = Math.max(320, window.innerHeight - barH);

    this.viewportMode = document.documentElement.clientWidth < 768 ? 'phone' : 'desktop';
    const hasNativePhoneStage =
      this.viewportMode === 'phone' &&
      this.started &&
      this.mode === 'story' &&
      Boolean(this.chapterHostEl?.querySelector('[data-viewport="phone"]'));

    this.stageEl.classList.toggle('phone-layout', this.viewportMode === 'phone');
    this.stageWrapEl.classList.toggle('native-phone', hasNativePhoneStage);
    this.stageEl.classList.toggle('native-phone', hasNativePhoneStage);

    const baseW = hasNativePhoneStage ? 390 : 1920;
    const baseH = hasNativePhoneStage ? 844 : 1080;

    this.stageScale = isFilm
      ? Math.min(availW / baseW, availH / baseH)
      : Math.max(0.18, Math.min(availW / baseW, availH / baseH));

    this.stageWrapEl.style.setProperty('--s', String(this.stageScale));
    this.stageEl.style.setProperty('--s', String(this.stageScale));

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const bs = Math.min(2, Math.max(1, this.stageScale * dpr));
    this.grid.backingScale = bs;
    const targetW = Math.round(1920 * bs);
    const targetH = Math.round(1080 * bs);
    if (this.grid.canvas.width !== targetW || this.grid.canvas.height !== targetH) {
      this.grid.canvas.width = targetW;
      this.grid.canvas.height = targetH;
    }
  }

  public startStory(): void {
    if (!this.started) {
      this.started = true;
      this.audioCue.unlock();
      this.timeline.logEvent('start_open', { year: this.data.plan.year });
    }
    gsap.killTweensOf(this.startScreenEl.querySelectorAll('*'));
    if (this.timeline.isReducedMotion()) {
      gsap.set(this.startScreenEl, { autoAlpha: 0 });
      this.startScreenEl.style.display = 'none';
    } else {
      gsap.to(this.startScreenEl, {
        autoAlpha: 0,
        duration: 0.28,
        ease: 'power2.out',
        onComplete: () => {
          this.startScreenEl.style.display = 'none';
        },
      });
    }
    this.goToChapter(0);
  }

  public goToChapter(indexOrId: number | string): void {
    if (!this.started) {
      this.started = true;
      this.audioCue.unlock();
      this.timeline.logEvent('start_open', { year: this.data.plan.year });
      this.startScreenEl.style.display = 'none';
    }

    const chapters = this.data.plan.chapters;
    let targetIdx = 0;
    if (typeof indexOrId === 'number') {
      targetIdx = Math.max(0, Math.min(chapters.length - 1, indexOrId));
    } else {
      const found = chapters.findIndex((c) => c.id === indexOrId || c.type === indexOrId);
      targetIdx = found >= 0 ? found : 0;
    }

    if (this.mode === 'explore') {
      this.exploreOverlay.close();
    }
    if (this.mode === 'ask') {
      gsap.set(this.askLayerEl, { autoAlpha: 0 });
    }

    this.mode = 'story';
    const prevIdx = this.currentChapterIdx;
    this.currentChapterIdx = targetIdx;
    const chapter = chapters[targetIdx]!;

    // Interrupt immediately within 1 frame
    if (this.activeChapterModule) {
      this.activeChapterModule.unmount();
      this.activeChapterModule = null;
    }

    gsap.set(this.chapterHostEl, { autoAlpha: 1 });
    const tl = this.timeline.resetTimeline(chapter.id);
    this.timeline.play(1);
    this.updatePauseButtonLabel();

    const mod = this.resolveChapterModule(chapter);
    this.activeChapterModule = mod;

    const ctx = this.createChapterContext(chapter);
    mod.mount(this.chapterHostEl, ctx);
    this.fitChapterLayout(this.chapterHostEl);
    this.fitViewport();
    mod.play(this.timeline);

    this.timeline.logEvent('chapter.go', {
      from: prevIdx >= 0 ? (chapters[prevIdx]?.id ?? null) : null,
      to: chapter.id,
    });
    this.audioCue.triggerCue(`chapter.${chapter.id}`, Math.round(tl.time() * 1000), 0);
    this.updateNavigationState();
  }

  private fitChapterLayout(stageGroup: HTMLElement): void {
    if (!stageGroup || typeof stageGroup.querySelectorAll !== 'function') return;

    // 1. Auto-Fit .blk .num (and #swtot, #swloudv, #asknum)
    const numElements = new Set<HTMLElement>(
      Array.from(
        stageGroup.querySelectorAll<HTMLElement>(
          '.blk .num, [data-testid="sweep-running-total"], #swtot, #swloudv, #asknum'
        )
      )
    );

    numElements.forEach((el) => {
      const numEl =
        el.id === 'swtot' && el.parentElement?.classList.contains('num') ? el.parentElement : el;
      const blk = numEl.closest<HTMLElement>('.blk');
      const parentWidth = blk
        ? blk.clientWidth || Number.parseFloat(blk.style.width) || 0
        : numEl.id === 'asknum'
          ? 1368
          : 968;
      const availWidth = parentWidth - 48;
      if (availWidth <= 0) return;

      const inlinePx = Number.parseFloat(numEl.style.fontSize);
      const computedPx =
        typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
          ? Number.parseFloat(window.getComputedStyle(numEl).fontSize)
          : NaN;
      let currentPx = !Number.isNaN(inlinePx) && inlinePx > 0 ? inlinePx : computedPx || 64;

      const supText = Array.from(numEl.querySelectorAll('sup'))
        .map((s) => s.textContent ?? '')
        .join('');

      if (numEl.dataset.target !== undefined) {
        const finalStr =
          (numEl.dataset.prefix ?? '') +
          Number(numEl.dataset.target).toLocaleString('en-US') +
          (numEl.dataset.suffix ?? '') +
          supText;
        const estimatedWidth = finalStr.length * 0.56 * currentPx;
        if (estimatedWidth > availWidth) {
          currentPx = Math.max(24, Math.floor(currentPx * (availWidth / estimatedWidth) * 0.94));
          numEl.style.fontSize = `${currentPx}px`;
        }
      } else {
        const odoOrValEl = numEl.querySelector<HTMLElement>('.od, #swtot, #askodo');
        const odoText = odoOrValEl ? (odoOrValEl.dataset.v ?? odoOrValEl.textContent ?? '') : '';
        let siblingText = '';
        if (odoOrValEl && numEl.childNodes && typeof numEl.childNodes.length === 'number') {
          siblingText = Array.from(numEl.childNodes)
            .filter(
              (n) =>
                n !== odoOrValEl &&
                !(n.nodeType === 1 && (n as HTMLElement).tagName?.toUpperCase() === 'SUP') &&
                !(
                  n.nodeType === 1 &&
                  typeof (n as HTMLElement).contains === 'function' &&
                  (n as HTMLElement).contains(odoOrValEl)
                )
            )
            .map((n) => n.textContent ?? '')
            .join('')
            .trim();
        } else if (odoOrValEl) {
          const suffixMatch = /([×%]+)\s*$/.exec(numEl.textContent ?? '');
          if (suffixMatch && !odoText.endsWith(suffixMatch[1]!)) {
            siblingText = suffixMatch[1]!;
          }
        }
        const valText = odoText + siblingText;
        if (valText.length > 0) {
          const estimatedWidth = (valText.length + supText.length * 0.35) * 0.62 * currentPx;
          if (estimatedWidth > availWidth) {
            currentPx = Math.max(24, Math.floor(currentPx * (availWidth / estimatedWidth) * 0.94));
            numEl.style.fontSize = `${currentPx}px`;
          }
        }
      }

      for (let pass = 0; pass < 4; pass++) {
        if (numEl.scrollWidth <= availWidth) break;
        const cur = Number.parseFloat(numEl.style.fontSize) || currentPx;
        if (cur <= 20) break;
        const scaled = Math.max(
          20,
          Math.min(cur - 2, Math.floor(cur * (availWidth / numEl.scrollWidth) * 0.92))
        );
        numEl.style.fontSize = `${scaled}px`;
        currentPx = scaled;
      }
    });

    // 2. Auto-Fit .ch-header-stack Headlines
    const stacks = Array.from(stageGroup.querySelectorAll<HTMLElement>('.ch-header-stack'));
    const headlines = new Set<HTMLElement>(
      Array.from(stageGroup.querySelectorAll<HTMLElement>('[data-testid="chapter-headline"]'))
    );
    stacks.forEach((stack) => {
      const h = stack.querySelector<HTMLElement>('[data-testid="chapter-headline"]');
      if (h) headlines.add(h);
    });

    headlines.forEach((headlineEl) => {
      const stack = headlineEl.closest<HTMLElement>('.ch-header-stack');
      for (let step = 0; step < 5; step++) {
        const inlinePx = Number.parseFloat(headlineEl.style.fontSize);
        const computedStyle =
          typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
            ? window.getComputedStyle(headlineEl)
            : null;
        const currentPx =
          !Number.isNaN(inlinePx) && inlinePx > 0
            ? inlinePx
            : Number.parseFloat(computedStyle?.fontSize ?? '88') || 88;
        const rawLh = Number.parseFloat(computedStyle?.lineHeight ?? '');
        const lineHeight = !Number.isNaN(rawLh) && rawLh > 0 ? rawLh : currentPx * 0.98;

        const stackOverflows = Boolean(
          stack && stack.clientHeight > 0 && stack.scrollHeight > stack.clientHeight
        );
        const headlineOverflows = headlineEl.scrollHeight > lineHeight * 2.4;

        if (!stackOverflows && !headlineOverflows) {
          break;
        }
        if (currentPx <= 24) {
          break;
        }
        const nextPx = Math.max(24, Math.floor(currentPx * 0.85));
        headlineEl.style.fontSize = `${nextPx}px`;
        if (nextPx <= 24) break;
      }

      if (stack && stack.clientHeight > 0 && stack.scrollHeight > stack.clientHeight) {
        const bodyEl = stack.querySelector<HTMLElement>('[data-testid="chapter-body"]');
        if (bodyEl) {
          for (let step = 0; step < 3; step++) {
            if (stack.scrollHeight <= stack.clientHeight) break;
            const bodyInlinePx = Number.parseFloat(bodyEl.style.fontSize);
            const bodyComputed =
              typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
                ? window.getComputedStyle(bodyEl)
                : null;
            const bodyPx =
              !Number.isNaN(bodyInlinePx) && bodyInlinePx > 0
                ? bodyInlinePx
                : Number.parseFloat(bodyComputed?.fontSize ?? '16') || 16;
            const nextBodyPx = Math.max(12, Math.floor(bodyPx * 0.88));
            bodyEl.style.fontSize = `${nextBodyPx}px`;
            if (nextBodyPx <= 12) break;
          }
        }
      }
    });
  }

  public nextChapter(): void {
    if (!this.started) {
      this.startStory();
      return;
    }
    if (this.currentChapterIdx < this.data.plan.chapters.length - 1) {
      this.goToChapter(this.currentChapterIdx + 1);
    }
  }

  public prevChapter(): void {
    if (!this.started) return;
    if (this.currentChapterIdx > 0) {
      this.goToChapter(this.currentChapterIdx - 1);
    }
  }

  public togglePause(): void {
    if (this.timeline.isPlaying()) {
      this.timeline.pause();
    } else {
      this.timeline.play();
    }
    this.updatePauseButtonLabel();
  }

  private updatePauseButtonLabel(): void {
    const label = this.timeline.isPlaying() ? '❚❚ Pause' : '▶ Play';
    const btn = this.rootEl.querySelector<HTMLButtonElement>('#nav-pause-btn');
    if (btn) {
      btn.textContent = label;
    }
    const hudBtn = this.rootEl.querySelector<HTMLButtonElement>('#hud-pause-btn');
    if (hudBtn) {
      hudBtn.textContent = label;
    }
  }

  public openExplore(initialCategory?: Category): void {
    if (!this.started) {
      this.started = true;
      this.startScreenEl.style.display = 'none';
    }
    if (this.mode === 'ask') {
      gsap.set(this.askLayerEl, { autoAlpha: 0 });
    }
    this.timeline.pause();
    this.updatePauseButtonLabel();
    gsap.set(this.chapterHostEl, { autoAlpha: 0 });
    this.mode = 'explore';
    if (this.stageEl.classList.contains('native-phone')) {
      this.fitViewport();
    }
    this.exploreOverlay.open(initialCategory);
    this.updateNavigationState();
  }

  public closeExplore(): void {
    if (this.mode !== 'explore') return;
    this.exploreOverlay.close();
    this.mode = 'story';
    gsap.set(this.chapterHostEl, { autoAlpha: 1 });
    if (this.currentChapterIdx < 0) {
      this.goToChapter(0);
    } else {
      this.goToChapter(this.currentChapterIdx);
    }
  }

  public openAsk(prefillQuestion?: string): void {
    if (!this.started) {
      this.started = true;
      this.startScreenEl.style.display = 'none';
    }
    if (this.mode === 'explore') {
      this.exploreOverlay.close();
    }
    this.timeline.pause();
    this.updatePauseButtonLabel();
    gsap.set(this.chapterHostEl, { autoAlpha: 0 });
    this.mode = 'ask';
    if (this.stageEl.classList.contains('native-phone')) {
      this.fitViewport();
    }

    this.grid.hideAllParticles();
    this.grid.daysVisible = true;
    this.grid.setGridGeometry(GRID_PRESETS.ask, { dur: 0.45 });
    this.grid.resetToBaseColors();

    gsap.set(this.askLayerEl, { autoAlpha: 1 });
    const tl = this.manualStepping ? this.timeline.resetTimeline('ask') : gsap.timeline();
    enterStageGroup(this.askLayerEl, tl, 0, this.timeline.isReducedMotion());

    const inputEl = this.askLayerEl.querySelector<HTMLInputElement>('#askin');
    if (inputEl) {
      if (prefillQuestion) {
        inputEl.value = prefillQuestion;
        void this.submitAskQuestion(prefillQuestion);
      } else {
        inputEl.focus({ preventScroll: true });
      }
    }
    this.timeline.logEvent('ask.open', prefillQuestion ?? null);
    this.updateNavigationState();
  }

  public closeAsk(): void {
    if (this.mode !== 'ask') return;
    const tl = gsap.timeline({
      onComplete: () => {
        gsap.set(this.askLayerEl, { autoAlpha: 0 });
      },
    });
    exitStageGroup(this.askLayerEl, tl, 0, this.timeline.isReducedMotion());
    this.mode = 'story';
    gsap.set(this.chapterHostEl, { autoAlpha: 1 });
    if (this.currentChapterIdx < 0) {
      this.goToChapter(0);
    } else {
      this.goToChapter(this.currentChapterIdx);
    }
  }

  public async submitAskQuestion(question: string, sourceEl?: HTMLElement): Promise<void> {
    const q = question.trim();
    if (!q) return;

    let ox = 960;
    let oy = 200;
    if (sourceEl) {
      const r = sourceEl.getBoundingClientRect();
      const sr = this.stageEl.getBoundingClientRect();
      const s = this.stageScale || 1;
      ox = (r.left + r.width / 2 - sr.left) / s;
      oy = (r.top + r.height / 2 - sr.top) / s;
    }

    let result: AskQueryResult;
    if (this.customAskExecutor) {
      const maybePromise = this.customAskExecutor(q);
      result = maybePromise instanceof Promise ? await maybePromise : maybePromise;
    } else {
      result = this.executeBuiltInAskQuery(q);
    }

    this.renderAskResult(result, ox, oy);
  }

  private executeBuiltInAskQuery(question: string): AskQueryResult {
    return answerQuestionDeterministically(question, this.data.transactions);
  }

  public renderAskResult(res: AskQueryResult, ox: number, oy: number): void {
    const ansEl = this.askLayerEl.querySelector<HTMLElement>('#askans')!;
    const numEl = this.askLayerEl.querySelector<HTMLElement>('#asknum')!;
    const intEl = this.askLayerEl.querySelector<HTMLElement>('#askint')!;
    const intTextEl = this.askLayerEl.querySelector<HTMLElement>('#askintt')!;
    const metaEl = this.askLayerEl.querySelector<HTMLElement>('#askmeta')!;
    const rcBlockEl = this.askLayerEl.querySelector<HTMLElement>('#askrc')!;
    const rcContentEl = this.askLayerEl.querySelector<HTMLElement>('#askrct')!;

    if (!res.answerable) {
      numEl.innerHTML = `<span style="font-size:0.48em;letter-spacing:-0.03em">Can’t tell</span>`;
      intTextEl.textContent = res.reason_if_not ?? 'This question cannot be answered from the CSV.';
      const alt = res.suggested_question ?? 'Eating out on weekends';
      metaEl.innerHTML = `Try instead: <button type="button" id="ask-alt-btn" style="text-decoration:underline;cursor:pointer;color:var(--c1);pointer-events:auto;">${this.escapeHtml(alt)}</button>`;
      gsap.fromTo([ansEl, intEl], { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: 0.35 });
      gsap.to(rcBlockEl, { scaleY: 0, duration: 0.25 });
      this.grid.resetToBaseColors();

      this.askLayerEl.querySelector('#ask-alt-btn')?.addEventListener('click', () => {
        const inputEl = this.askLayerEl.querySelector<HTMLInputElement>('#askin');
        if (inputEl) inputEl.value = alt;
        void this.submitAskQuestion(alt);
      });
      this.timeline.logEvent('ask.unanswerable', res.question);
      return;
    }

    const matchDateSet = new Set(res.matching_dates);
    const catColor = res.query.filters.categories[0]
      ? hexToRgb(CATEGORY_COLORS[res.query.filters.categories[0]] ?? '#F2D7EE')
      : RGB_PALETTE.c1;

    this.grid.applyHighlightDatesWave(matchDateSet, catColor, ox, oy);

    const isMoney = res.formatted_answer.startsWith('$');
    const cleanVal = res.formatted_answer.replace(/^\$/, '');
    const askCurrencySup = this.escapeHtml(this.data.plan.business_meta?.currency_symbol ?? 'US$');
    numEl.style.fontSize = '240px';
    numEl.innerHTML = `${isMoney ? `<sup>${askCurrencySup}</sup>` : ''}<span id="askodo" data-v="${this.escapeHtml(cleanVal)}">${this.escapeHtml(cleanVal)}</span>${!isMoney ? `<sup class="aft">${this.escapeHtml(res.unit_label)}</sup>` : ''}`;
    const odoEl = numEl.querySelector<HTMLElement>('#askodo')!;
    const odo = new Odometer(odoEl, cleanVal);
    this.fitChapterLayout(this.askLayerEl);

    intTextEl.textContent = res.interpretation;
    metaEl.textContent = `${res.matching_txn_ids.length} purchase${res.matching_txn_ids.length === 1 ? '' : 's'} on ${matchDateSet.size} day${matchDateSet.size === 1 ? '' : 's'} · computed deterministically by code`;

    const topRows = res.receipts
      .slice()
      .sort((a, b) => b.amount_minor - a.amount_minor)
      .slice(0, 11);

    rcContentEl.innerHTML = `
      <div class="lab" style="position:static;display:flex;justify-content:space-between;align-items:center;padding-bottom:12px;border-bottom:1.5px solid #D3BCC0;color:#0E103D;">
        <span>RECEIPTS (${res.matching_txn_ids.length})</span>
        <button type="button" id="ask-open-drawer-btn" class="fs-btn fs-btn-primary" style="font-size:12px;min-height:36px;padding:6px 12px;cursor:pointer;">Full Drawer →</button>
      </div>
      <div style="margin-top:10px">
        ${topRows
          .map(
            (t) =>
              `<div class="rc ar" style="font:500 13.5px/1.25 'JetBrains Mono',monospace;display:flex;gap:8px;padding:8px 0;align-items:baseline;border-bottom:1px solid #D3BCC0;color:#0E103D;">
                <span style="color:#69306D;">${this.escapeHtml(t.date.slice(5))}</span>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:170px">${this.escapeHtml(t.merchant)}</span>
                <span class="ld" style="flex:1;border-bottom:1px dotted #A5668B;"></span>
                <span style="color:#0E103D;font-weight:700;">${formatMoneyMinor(t.amount_minor, { showCents: true, prefix: '' })}</span>
              </div>`
          )
          .join('')}
      </div>
    `;

    rcContentEl.querySelector('#ask-open-drawer-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openReceipts(`Ask: "${res.question}"`, res.matching_txn_ids);
    });

    const tl = this.manualStepping ? this.timeline.gsapTimeline : gsap.timeline();
    const baseAt = this.manualStepping ? 0.25 : 0;
    tl.fromTo(
      rcBlockEl,
      { scaleY: 0, autoAlpha: 1 },
      { scaleY: 1, duration: MOTION_TOKENS.tr.blockIn, ease: EASE.soft },
      baseAt
    );
    tl.set(ansEl, { autoAlpha: 1, y: 0 }, baseAt + 0.15);
    if (this.manualStepping) {
      odo.roll({ tl, at: baseAt + 0.15, reducedMotion: this.timeline.isReducedMotion() });
    } else {
      tl.call(
        () => odo.roll({ reducedMotion: this.timeline.isReducedMotion() }),
        [],
        baseAt + 0.15
      );
    }
    tl.fromTo(
      intEl,
      { autoAlpha: 0, y: 14 },
      { autoAlpha: 1, y: 0, duration: MOTION_TOKENS.tr.textIn, ease: 'power3.out' },
      baseAt + 0.35
    );

    this.timeline.logEvent('ask.answer', {
      question: res.question,
      formatted: res.formatted_answer,
      days: matchDateSet.size,
    });
  }

  public openReceipts(title: string, txnIds: readonly string[]): void {
    this.receiptsDrawer.open(title, txnIds);
  }

  public async exportShareCard(size: ShareCardSize = '1080x1350'): Promise<string> {
    const ch =
      this.currentChapterIdx >= 0 ? this.data.plan.chapters[this.currentChapterIdx] : undefined;
    const dataUrl = await ShareExporter.downloadShareCard({
      size,
      plan: this.data.plan,
      facts: this.factMap,
      days: this.data.days,
      resolveCopy: (tpl) => this.resolveCopy(tpl),
      chapter: ch,
    });
    this.timeline.logEvent('share.export', size);
    return dataUrl;
  }

  public setReducedMotion(enabled: boolean): void {
    this.timeline.setReducedMotion(enabled);
    this.grid.reducedMotion = enabled;
    this.receiptsDrawer.reducedMotion = enabled;
    this.exploreOverlay.flipCard.reducedMotion = enabled;
    const rmInput = this.rootEl.querySelector<HTMLInputElement>('#rmtog');
    if (rmInput) rmInput.checked = enabled;
    if (this.started && this.mode === 'story' && this.currentChapterIdx >= 0) {
      this.goToChapter(this.currentChapterIdx);
    }
  }

  public setFakeCursor(x: number, y: number, clicking = false): void {
    const fcur = this.stageEl.querySelector<HTMLElement>('#fcur');
    const fclick = this.stageEl.querySelector<HTMLElement>('#fclick');
    if (fcur) {
      gsap.set(fcur, { autoAlpha: 1, x: x - 4, y: y - 3 });
    }
    if (clicking && fclick) {
      gsap.fromTo(
        fclick,
        { x, y, scale: 0.3, autoAlpha: 0.9 },
        { scale: 1, autoAlpha: 0, duration: 0.42, ease: 'power2.out' }
      );
    }
    if (this.mode === 'explore') {
      this.exploreOverlay.handlePointerMove(x, y);
    }
  }

  private resolveChapterModule(chapter: Chapter): ChapterModule {
    if (chapter.bespoke_module && this.customChapterRegistry.has(chapter.bespoke_module)) {
      return this.customChapterRegistry.get(chapter.bespoke_module)!();
    }
    if (this.customChapterRegistry.has(chapter.id)) {
      return this.customChapterRegistry.get(chapter.id)!();
    }
    return createCoreChapterModule(chapter.type);
  }

  private createChapterContext(chapter: Chapter): ExtendedChapterContext {
    const palette = DEFAULT_PALETTES[chapter.palette_id] ?? DEFAULT_PALETTES.ink_solar!;
    const allowedSet = new Set(chapter.txn_ids);
    const chapterTxns = this.data.transactions.filter((t) => allowedSet.has(t.id));

    return {
      chapter,
      plan: this.data.plan,
      palette,
      facts: this.factMap,
      days: this.data.days,
      transactions: chapterTxns,
      allTransactions: this.data.transactions,
      resolveCopy: (tpl) => this.resolveCopy(tpl),
      getFact: (fid) => this.getFact(fid),
      openReceipts: (title, ids) => this.openReceipts(title, ids),
      openExplore: (cat) => this.openExplore(cat),
      openAsk: (q) => this.openAsk(q),
      exportShareCard: (size) => this.exportShareCard(size),
      viewport: this.viewportMode,
      reducedMotion: this.timeline.isReducedMotion(),
      grid: this.grid,
      onReplayStory: () => this.goToChapter(0),
    };
  }

  private updateNavigationState(): void {
    const total = this.data.plan.chapters.length;
    const cur = Math.max(0, this.currentChapterIdx);
    const ch = this.data.plan.chapters[cur];

    const chlEl = this.rootEl.querySelector<HTMLElement>('#chl');
    if (chlEl) {
      if (this.mode === 'explore') {
        chlEl.textContent = 'EXPLORE MODE · 365 DAYS';
      } else if (this.mode === 'ask') {
        chlEl.textContent = 'ASK YOUR YEAR · QUERY DSL';
      } else if (ch) {
        const badge =
          !this.data.plan.business_meta && ch.params.badge
            ? ` · [${ch.params.badge.toUpperCase()}]`
            : '';
        const kickerClean = (ch.params.kicker ?? ch.type).replace(
          /^\d+\s*(?:\/\s*\d+\s*)?·\s*/,
          ''
        );
        chlEl.textContent = `${String(cur + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')} · ${kickerClean.toUpperCase()}${badge}`;
      }
    }

    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-ch-index]').forEach((btn) => {
      const idx = Number(btn.dataset.chIndex);
      btn.setAttribute(
        'aria-current',
        this.mode === 'story' && idx === this.currentChapterIdx ? 'true' : 'false'
      );
    });

    const tabMap: Array<[string, boolean]> = [
      ['#nav-tab-data', this.mode === 'start'],
      ['#nav-tab-story', this.mode === 'story'],
      ['#nav-explore-btn', this.mode === 'explore'],
      ['#nav-ask-btn', this.mode === 'ask'],
    ];
    tabMap.forEach(([selector, active]) => {
      const tab = this.rootEl.querySelector<HTMLElement>(selector);
      if (!tab) return;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-current', active ? 'page' : 'false');
    });
  }

  private updateChromeHud(): void {
    const progSegments = Array.from(this.rootEl.querySelectorAll<HTMLElement>('#prog button i'));
    const p = this.timeline.progress();
    progSegments.forEach((el, k) => {
      const scale = k < this.currentChapterIdx ? 1 : k === this.currentChapterIdx ? p : 0;
      el.style.transform = `scaleX(${scale.toFixed(3)})`;
    });

    const beat = Math.floor(this.grid.clockSec / MOTION_TOKENS.beat);
    const beatEl = this.rootEl.querySelector<HTMLElement>('#beatn');
    const dotEl = this.rootEl.querySelector<HTMLElement>('#beatdot');
    if (beatEl) {
      beatEl.textContent = String(beat % 1000).padStart(3, '0');
    }
    if (dotEl) {
      dotEl.style.opacity = beat % 2 === 0 ? '1' : '0.35';
    }
  }

  public getState(): {
    started: boolean;
    chapterIndex: number;
    chapterId: string | null;
    mode: 'start' | 'story' | 'explore' | 'ask';
    reducedMotion: boolean;
    paused: boolean;
  } {
    const ch = this.currentChapterIdx >= 0 ? this.data.plan.chapters[this.currentChapterIdx] : null;
    return {
      started: this.started,
      chapterIndex: this.currentChapterIdx,
      chapterId: ch?.id ?? null,
      mode: this.mode,
      reducedMotion: this.timeline.isReducedMotion(),
      paused: !this.timeline.isPlaying(),
    };
  }

  public getMotionEvents(): readonly MotionEvent[] {
    return this.timeline.getEvents();
  }

  public destroy(): void {
    this.stopByoElapsedTimer();
    if (this.tickerBound) {
      gsap.ticker.remove(this.tickerBound);
      this.tickerBound = null;
    }
    if (this.resizeBound) {
      window.removeEventListener('resize', this.resizeBound);
      this.resizeBound = null;
    }
    if (this.keydownBound) {
      window.removeEventListener('keydown', this.keydownBound);
      this.keydownBound = null;
    }
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
