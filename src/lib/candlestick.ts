/**
 * TradeZella Pro — Zero-Dependency High-DPI TradingView-Style Candlestick Engine
 *
 * Interactive HTML5 Canvas 2D charting engine featuring:
 * - Retina/HiDPI crisp rendering with `ResizeObserver`
 * - Smooth drag-to-pan, cursor-anchored wheel zoom, and price-axis vertical scaling
 * - Dynamic bar replay (`setVisibleCount`) with zero look-ahead indicator calculation
 * - Built-in EMA 20/50/200, SMA 20, daily-reset VWAP, Bollinger Bands, RSI 14 sub-pane,
 *   volume histogram, and ICT Fair Value Gap (FVG) detection
 * - Execution arrow markers & Entry/SL/TP dashed price lines with live P&L tags
 * - Full interactive drawing toolkit: Trendline, Ray, Horizontal Line, Fibonacci
 *   Retracement, Rectangle/Zone, Long & Short Position R:R Tool, Text, and Eraser
 * - Light & dark TradingView-matched palettes with zero external npm dependencies
 */

/* -------------------------------------------------------------------------- */
/*                                Public Types                                */
/* -------------------------------------------------------------------------- */

/** Structural OHLCV bar interface compatible with `OHLCVBar`. */
export interface Bar {
  time: number; // Unix timestamp in seconds (UTC)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type DrawingTool =
  | 'cursor'
  | 'trendline'
  | 'ray'
  | 'hline'
  | 'fib'
  | 'rect'
  | 'longPos'
  | 'shortPos'
  | 'text'
  | 'erase';

export interface DrawingPoint {
  time: number;
  price: number;
}

export interface ChartDrawing {
  id: string;
  type: Exclude<DrawingTool, 'cursor' | 'erase'>;
  points: DrawingPoint[];
  color?: string;
  text?: string;
  label?: string;
  /** Optional explicit Long/Short position levels for exact R:R boxes. */
  entryPrice?: number;
  stopPrice?: number;
  targetPrice?: number;
  locked?: boolean;
}

export interface ChartMarker {
  time: number;
  position?: 'aboveBar' | 'belowBar' | 'atPrice';
  price?: number;
  color?: string;
  shape?: 'arrowUp' | 'arrowDown' | 'circle';
  text?: string;
  size?: number;
}

export interface PriceLine {
  id?: string;
  price: number;
  color: string;
  label?: string;
  pnlText?: string;
  lineStyle?: 'dashed' | 'dotted' | 'solid';
  lineWidth?: number;
  axisTag?: boolean;
}

export interface IndicatorConfig {
  ema20: boolean;
  ema50: boolean;
  ema200: boolean;
  sma20: boolean;
  vwap: boolean;
  bb: boolean;
  rsi: boolean;
  fvg: boolean;
}

export interface CrosshairEvent {
  bar: Bar | null;
  index: number;
  price: number;
  time: number;
  x: number;
  y: number;
}

export interface ChartOptions {
  /** Ticker symbol shown in the floating OHLCV legend (e.g. "NQ"). */
  symbol?: string;
  /** Timeframe badge shown in the legend (e.g. "5m"). */
  timeframe?: string;
  /** Theme mode; defaults to auto-detecting `[data-theme="dark"]` on document. */
  theme?: 'light' | 'dark' | 'auto';
  /** Decimal precision for price axis and crosshair pills (auto-detected if omitted). */
  decimals?: number;
  /** Show volume histogram at bottom of main pane. Defaults to true. */
  showVolume?: boolean;
  /** Show top-left OHLCV + indicator legend overlay. Defaults to true. */
  showLegend?: boolean;
  /** Initial visible bar window count (defaults to ~110). */
  initialVisibleBars?: number;
  /** Initial indicator flags. */
  indicators?: Partial<IndicatorConfig>;
  /** Optional minimum bar spacing in px when zooming out. Defaults to 2. */
  minBarSpacing?: number;
  /** Optional maximum bar spacing in px when zooming in. Defaults to 44. */
  maxBarSpacing?: number;
  /** Callback invoked as crosshair moves across chart. */
  onCrosshairMove?: (event: CrosshairEvent) => void;
  /** Callback invoked whenever drawings are added, removed, or cleared. */
  onDrawingsChange?: (drawings: ChartDrawing[]) => void;
  /** Callback invoked when clicking a candle while in cursor mode. */
  onBarClick?: (bar: Bar, index: number) => void;
}

/* -------------------------------------------------------------------------- */
/*                               Color Palettes                               */
/* -------------------------------------------------------------------------- */

interface Palette {
  bg: string;
  grid: string;
  border: string;
  axisText: string;
  axisBg: string;
  crosshair: string;
  pillBg: string;
  pillText: string;
  up: string;
  down: string;
  upVol: string;
  downVol: string;
  legendBg: string;
  legendText: string;
  legendMuted: string;
  ema20: string;
  ema50: string;
  ema200: string;
  sma20: string;
  vwap: string;
  bbLine: string;
  bbFill: string;
  rsiLine: string;
  rsiBand: string;
  rsiGuide: string;
  fvgBullFill: string;
  fvgBullStroke: string;
  fvgBearFill: string;
  fvgBearStroke: string;
  drawingDefault: string;
  eraseHighlight: string;
  longWinFill: string;
  longWinStroke: string;
  longLossFill: string;
  longLossStroke: string;
}

const LIGHT_PALETTE: Palette = {
  bg: '#FFFFFF',
  grid: 'rgba(148, 163, 184, 0.16)',
  border: '#E5E7EB',
  axisText: '#6B7280',
  axisBg: '#FFFFFF',
  crosshair: '#64748B',
  pillBg: '#111827',
  pillText: '#FFFFFF',
  up: '#089981',
  down: '#F23645',
  upVol: 'rgba(8, 153, 129, 0.24)',
  downVol: 'rgba(242, 54, 69, 0.24)',
  legendBg: 'rgba(255, 255, 255, 0.88)',
  legendText: '#111827',
  legendMuted: '#6B7280',
  ema20: '#3B82F6',
  ema50: '#F59E0B',
  ema200: '#8B5CF6',
  sma20: '#06B6D4',
  vwap: '#EC4899',
  bbLine: 'rgba(91, 74, 246, 0.65)',
  bbFill: 'rgba(91, 74, 246, 0.06)',
  rsiLine: '#5B4AF6',
  rsiBand: 'rgba(91, 74, 246, 0.06)',
  rsiGuide: 'rgba(100, 116, 139, 0.35)',
  fvgBullFill: 'rgba(8, 153, 129, 0.11)',
  fvgBullStroke: 'rgba(8, 153, 129, 0.42)',
  fvgBearFill: 'rgba(242, 54, 69, 0.11)',
  fvgBearStroke: 'rgba(242, 54, 69, 0.42)',
  drawingDefault: '#5B4AF6',
  eraseHighlight: '#EF4444',
  longWinFill: 'rgba(8, 153, 129, 0.16)',
  longWinStroke: '#089981',
  longLossFill: 'rgba(242, 54, 69, 0.16)',
  longLossStroke: '#F23645',
};

const DARK_PALETTE: Palette = {
  bg: '#11151F',
  grid: 'rgba(148, 163, 184, 0.09)',
  border: '#252B3B',
  axisText: '#8A94A6',
  axisBg: '#11151F',
  crosshair: '#8A94A6',
  pillBg: '#2D3548',
  pillText: '#F3F4F6',
  up: '#089981',
  down: '#F23645',
  upVol: 'rgba(8, 153, 129, 0.28)',
  downVol: 'rgba(242, 54, 69, 0.28)',
  legendBg: 'rgba(17, 21, 31, 0.84)',
  legendText: '#F1F5F9',
  legendMuted: '#8A94A6',
  ema20: '#60A5FA',
  ema50: '#FBBF24',
  ema200: '#A78BFA',
  sma20: '#22D3EE',
  vwap: '#F472B6',
  bbLine: 'rgba(139, 128, 255, 0.65)',
  bbFill: 'rgba(109, 94, 247, 0.09)',
  rsiLine: '#8B80FF',
  rsiBand: 'rgba(109, 94, 247, 0.08)',
  rsiGuide: 'rgba(148, 163, 184, 0.28)',
  fvgBullFill: 'rgba(8, 153, 129, 0.14)',
  fvgBullStroke: 'rgba(8, 153, 129, 0.48)',
  fvgBearFill: 'rgba(242, 54, 69, 0.14)',
  fvgBearStroke: 'rgba(242, 54, 69, 0.48)',
  drawingDefault: '#7C6FFF',
  eraseHighlight: '#F87171',
  longWinFill: 'rgba(8, 153, 129, 0.18)',
  longWinStroke: '#089981',
  longLossFill: 'rgba(242, 54, 69, 0.18)',
  longLossStroke: '#F23645',
};

const FIB_LEVELS = [
  { ratio: 0, color: '#64748B', fill: 'rgba(100,116,139,0.04)' },
  { ratio: 0.236, color: '#EF4444', fill: 'rgba(239,68,68,0.045)' },
  { ratio: 0.382, color: '#F59E0B', fill: 'rgba(245,158,11,0.05)' },
  { ratio: 0.5, color: '#10B981', fill: 'rgba(16,185,129,0.055)' },
  { ratio: 0.618, color: '#06B6D4', fill: 'rgba(6,182,212,0.065)' },
  { ratio: 0.786, color: '#3B82F6', fill: 'rgba(59,130,246,0.055)' },
  { ratio: 1, color: '#5B4AF6', fill: 'rgba(91,74,246,0.04)' },
];

const DEFAULT_INDICATORS: IndicatorConfig = {
  ema20: false,
  ema50: false,
  ema200: false,
  sma20: false,
  vwap: false,
  bb: false,
  rsi: false,
  fvg: false,
};

const FONT_MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";
const FONT_SANS = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

/* -------------------------------------------------------------------------- */
/*                          Internal Indicator Math                           */
/* -------------------------------------------------------------------------- */

interface ComputedIndicators {
  ema20: (number | null)[];
  ema50: (number | null)[];
  ema200: (number | null)[];
  sma20: (number | null)[];
  vwap: (number | null)[];
  bbUpper: (number | null)[];
  bbMid: (number | null)[];
  bbLower: (number | null)[];
  rsi: (number | null)[];
  fvgs: {
    type: 'bull' | 'bear';
    startIdx: number;
    endIdx: number;
    high: number;
    low: number;
    mid: number;
    mitigated: boolean;
  }[];
}

function calcEMA(bars: Bar[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null);
  if (period <= 0 || bars.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += bars[i].close;
  let ema = sum / period;
  out[period - 1] = ema;
  for (let i = period; i < bars.length; i += 1) {
    ema = bars[i].close * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function calcSMA(bars: Bar[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null);
  if (period <= 0 || bars.length < period) return out;
  let sum = 0;
  for (let i = 0; i < bars.length; i += 1) {
    sum += bars[i].close;
    if (i >= period) sum -= bars[i - period].close;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

const ET_FORMATTER: Intl.DateTimeFormat | null = (() => {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return null;
  }
})();

function getETParts(unix: number): { year: string; mon: string; day: string; hh: string; mm: string; dayKey: string } {
  const fmt = ET_FORMATTER;
  if (fmt) {
    const parts = fmt.formatToParts(new Date(unix * 1000));
    let year = '';
    let mon = '';
    let day = '';
    let hh = '00';
    let mm = '00';
    for (const p of parts) {
      if (p.type === 'year') year = p.value;
      else if (p.type === 'month') mon = p.value;
      else if (p.type === 'day') day = p.value;
      else if (p.type === 'hour') hh = p.value === '24' ? '00' : p.value.padStart(2, '0');
      else if (p.type === 'minute') mm = p.value.padStart(2, '0');
    }
    return { year, mon, day, hh, mm, dayKey: `${year}-${mon}-${day}` };
  }
  const et = new Date((unix - 5 * 3600) * 1000);
  const year = String(et.getUTCFullYear());
  const mon = MONTHS_SHORT[et.getUTCMonth()];
  const day = String(et.getUTCDate());
  const hh = String(et.getUTCHours()).padStart(2, '0');
  const mm = String(et.getUTCMinutes()).padStart(2, '0');
  return { year, mon, day, hh, mm, dayKey: `${year}-${mon}-${day}` };
}

function calcVWAP(bars: Bar[]): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null);
  let cumPV = 0;
  let cumVol = 0;
  let lastDayKey = '';
  for (let i = 0; i < bars.length; i += 1) {
    const b = bars[i];
    const dayKey = getETParts(b.time).dayKey;
    if (dayKey !== lastDayKey) {
      cumPV = 0;
      cumVol = 0;
      lastDayKey = dayKey;
    }
    const tp = (b.high + b.low + b.close) / 3;
    cumPV += tp * b.volume;
    cumVol += b.volume;
    out[i] = cumVol > 0 ? cumPV / cumVol : tp;
  }
  return out;
}

function calcBollinger(bars: Bar[], period = 20, mult = 2) {
  const upper: (number | null)[] = new Array(bars.length).fill(null);
  const mid: (number | null)[] = new Array(bars.length).fill(null);
  const lower: (number | null)[] = new Array(bars.length).fill(null);
  if (bars.length < period) return { upper, mid, lower };
  for (let i = period - 1; i < bars.length; i += 1) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j += 1) sum += bars[j].close;
    const m = sum / period;
    let varSum = 0;
    for (let j = i - period + 1; j <= i; j += 1) {
      const diff = bars[j].close - m;
      varSum += diff * diff;
    }
    const sd = Math.sqrt(varSum / period);
    mid[i] = m;
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
  }
  return { upper, mid, lower };
}

function calcRSI(bars: Bar[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null);
  if (bars.length <= period) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = bars[i].close - bars[i - 1].close;
    if (diff >= 0) gainSum += diff;
    else lossSum += -diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < bars.length; i += 1) {
    const diff = bars[i].close - bars[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function detectFVGs(bars: Bar[], minGapRatio = 0.00035): ComputedIndicators['fvgs'] {
  const gaps: ComputedIndicators['fvgs'] = [];
  for (let i = 2; i < bars.length; i += 1) {
    const c1 = bars[i - 2];
    const c3 = bars[i];
    const ref = Math.max(1e-6, c3.close);
    if (c3.low > c1.high && (c3.low - c1.high) / ref >= minGapRatio) {
      let endIdx = bars.length - 1;
      let mitigated = false;
      for (let j = i + 1; j < bars.length; j += 1) {
        if (bars[j].low <= c1.high) {
          endIdx = j;
          mitigated = true;
          break;
        }
      }
      gaps.push({
        type: 'bull',
        startIdx: i - 2,
        endIdx,
        high: c3.low,
        low: c1.high,
        mid: (c3.low + c1.high) / 2,
        mitigated,
      });
    } else if (c1.low > c3.high && (c1.low - c3.high) / ref >= minGapRatio) {
      let endIdx = bars.length - 1;
      let mitigated = false;
      for (let j = i + 1; j < bars.length; j += 1) {
        if (bars[j].high >= c1.low) {
          endIdx = j;
          mitigated = true;
          break;
        }
      }
      gaps.push({
        type: 'bear',
        startIdx: i - 2,
        endIdx,
        high: c1.low,
        low: c3.high,
        mid: (c1.low + c3.high) / 2,
        mitigated,
      });
    }
  }
  return gaps;
}

/* -------------------------------------------------------------------------- */
/*                               Helper Utils                                 */
/* -------------------------------------------------------------------------- */

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function niceStep(range: number, targetSteps: number): number {
  const rough = Math.max(1e-9, range) / Math.max(2, targetSteps);
  const mag = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / mag;
  if (norm <= 1) return mag;
  if (norm <= 2) return 2 * mag;
  if (norm <= 2.5) return 2.5 * mag;
  if (norm <= 5) return 5 * mag;
  return 10 * mag;
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function distToRay(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, ((px - x1) * dx + (py - y1) * dy) / lenSq);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function formatVolume(vol: number): string {
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(1)}K`;
  return String(Math.round(vol));
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function normalizeDrawingType(raw: string): ChartDrawing['type'] {
  switch (raw) {
    case 'horizontal':
      return 'hline';
    case 'rectangle':
      return 'rect';
    case 'long_position':
      return 'longPos';
    case 'short_position':
      return 'shortPos';
    case 'trendline':
    case 'ray':
    case 'hline':
    case 'fib':
    case 'rect':
    case 'longPos':
    case 'shortPos':
    case 'text':
      return raw;
    default:
      return 'trendline';
  }
}

let drawingSeq = 0;
function nextDrawingId(prefix: string): string {
  drawingSeq += 1;
  return `drw-${prefix}-${Date.now().toString(36)}-${drawingSeq}`;
}

/* -------------------------------------------------------------------------- */
/*                         CandlestickChart Engine                            */
/* -------------------------------------------------------------------------- */

interface LayoutMetrics {
  width: number;
  height: number;
  plotLeft: number;
  plotTop: number;
  plotWidth: number;
  priceHeight: number;
  rsiTop: number;
  rsiHeight: number;
  axisLeft: number;
  axisWidth: number;
  timeAxisTop: number;
  timeAxisHeight: number;
}

/**
 * Interactive high-DPI HTML5 Canvas candlestick chart with indicators,
 * execution markers, price lines, bar replay, and full drawing tools.
 */
export class CandlestickChart {
  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly resizeObserver: ResizeObserver | null = null;
  private readonly themeObserver: MutationObserver | null = null;

  private options: ChartOptions;
  private themeMode: 'light' | 'dark' | 'auto';
  private palette: Palette;
  private indicators: IndicatorConfig;

  private allBars: Bar[] = [];
  private visibleCount: number | null = null;
  private markers: ChartMarker[] = [];
  private priceLines: PriceLine[] = [];
  private drawings: ChartDrawing[] = [];

  private decimals = 2;
  private intervalSec = 300;
  private barSpacing = 9;
  private rightOffsetBars = 5;
  private viewEndIndex = 0; // Fractional index at right edge of plot
  private yZoomFactor = 1; // 1 = auto-scale, >1 = zoomed in vertically, <1 = zoomed out

  private tool: DrawingTool = 'cursor';
  private hoveredDrawingId: string | null = null;
  private draftDrawing: ChartDrawing | null = null;
  private isDraggingDraft = false;
  private textInputEl: HTMLInputElement | null = null;
  private textInputFocusTimer: ReturnType<typeof setTimeout> | null = null;
  private textInputBlurHandler: (() => void) | null = null;

  // Pointer & pan state
  private pointerX: number | null = null;
  private pointerY: number | null = null;
  private crosshairActive = false;
  private isPanning = false;
  private isScalingY = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragStartViewEnd = 0;
  private dragStartYZoom = 1;
  private movedDuringDrag = false;

  // Cached layout & scale bounds for accurate pointer inverse transforms
  private layout: LayoutMetrics = {
    width: 600,
    height: 400,
    plotLeft: 0,
    plotTop: 0,
    plotWidth: 528,
    priceHeight: 374,
    rsiTop: 0,
    rsiHeight: 0,
    axisLeft: 528,
    axisWidth: 72,
    timeAxisTop: 374,
    timeAxisHeight: 26,
  };
  private currentPriceMin = 0;
  private currentPriceMax = 100;

  // Indicator memoization cache
  private barsVersion = 0;
  private cachedIndKey = '';
  private cachedInd: ComputedIndicators | null = null;

  private rafId: number | null = null;
  private destroyed = false;

  // Bound event listeners
  private readonly handleMouseDown = (ev: MouseEvent) => this.onMouseDown(ev);
  private readonly handleMouseMove = (ev: MouseEvent) => this.onMouseMove(ev);
  private readonly handleMouseUp = (ev: MouseEvent) => this.onMouseUp(ev);
  private readonly handleMouseLeave = () => this.onMouseLeave();
  private readonly handleWheel = (ev: WheelEvent) => this.onWheel(ev);
  private readonly handleDoubleClick = (ev: MouseEvent) => this.onDoubleClick(ev);
  private readonly handleKeyDown = (ev: KeyboardEvent) => this.onKeyDown(ev);

  constructor(container: HTMLElement, options: ChartOptions = {}) {
    this.container = container;
    this.options = { ...options };
    this.themeMode = options.theme ?? 'auto';
    this.palette = this.resolvePalette();
    this.indicators = { ...DEFAULT_INDICATORS, ...(options.indicators ?? {}) };
    if (options.decimals !== undefined) this.decimals = options.decimals;

    // Ensure container anchors overlays cleanly
    const pos = typeof getComputedStyle === 'function' ? getComputedStyle(container).position : 'static';
    if (pos === 'static') {
      container.style.position = 'relative';
    }
    container.style.overflow = 'hidden';

    this.canvas = document.createElement('canvas');
    Object.assign(this.canvas.style, {
      display: 'block',
      width: '100%',
      height: '100%',
      cursor: 'crosshair',
      userSelect: 'none',
      touchAction: 'none',
    });
    container.innerHTML = '';
    container.appendChild(this.canvas);

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to acquire 2D canvas context');
    this.ctx = ctx;

    // Bind events
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    this.canvas.addEventListener('mouseleave', this.handleMouseLeave);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    this.canvas.addEventListener('dblclick', this.handleDoubleClick);
    window.addEventListener('keydown', this.handleKeyDown);

    // Observe container resizing
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(container);
    }

    // Auto-follow document `[data-theme]` switches when theme === 'auto'
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
      this.themeObserver = new MutationObserver(() => {
        if (this.themeMode === 'auto') {
          this.palette = this.resolvePalette();
          this.scheduleRender();
        }
      });
      this.themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });
      const themed = this.container.closest('[data-theme]');
      if (themed && themed !== document.documentElement) {
        this.themeObserver.observe(themed, {
          attributes: true,
          attributeFilter: ['data-theme'],
        });
      }
    }

    this.resize();
  }

  /* ------------------------------------------------------------------------ */
  /*                               Public API                                 */
  /* ------------------------------------------------------------------------ */

  /**
   * Loads the full bar array into the chart. Resets view to the trailing edge
   * when replacing a dataset of different symbol/length.
   */
  public setBars(bars: Bar[]): void {
    const prevLen = this.allBars.length;
    this.allBars = (bars ?? [])
      .filter(
        (b) =>
          Number.isFinite(b.time) &&
          Number.isFinite(b.open) &&
          Number.isFinite(b.high) &&
          Number.isFinite(b.low) &&
          Number.isFinite(b.close),
      )
      .map((b) => ({
        time: b.time,
        open: b.open,
        high: Math.max(b.high, b.open, b.close),
        low: Math.min(b.low, b.open, b.close),
        close: b.close,
        volume: Number.isFinite(b.volume) ? Math.max(0, b.volume) : 0,
      }));
    this.barsVersion += 1;
    this.cachedIndKey = '';

    // Estimate median bar interval
    if (this.allBars.length >= 2) {
      const diffs: number[] = [];
      const sampleEnd = Math.min(this.allBars.length - 1, 60);
      for (let i = 1; i <= sampleEnd; i += 1) {
        const d = this.allBars[i].time - this.allBars[i - 1].time;
        if (d > 0) diffs.push(d);
      }
      if (diffs.length > 0) {
        diffs.sort((a, b) => a - b);
        this.intervalSec = diffs[Math.floor(diffs.length / 2)];
      }
    }

    // Auto-detect decimals if caller did not pin them
    if (this.options.decimals === undefined && this.allBars.length > 0) {
      const samplePrice = this.allBars[this.allBars.length - 1].close;
      this.decimals = samplePrice < 2 ? 5 : samplePrice < 20 ? 4 : samplePrice < 500 ? 2 : 2;
    }

    this.computeLayout();

    const eff = this.getVisibleBars();
    if (prevLen === 0 || this.viewEndIndex <= 0 || this.viewEndIndex > eff.length + 60) {
      this.resetView();
    } else {
      this.scheduleRender();
    }
  }

  /**
   * Limits rendered bars to the first `count` entries for zero-leakage Bar Replay.
   * Pass `null` to display all bars.
   */
  public setVisibleCount(count: number | null): void {
    const prevEffLen = this.getEffectiveLength();
    const wasAtEnd = this.viewEndIndex >= prevEffLen - 3;

    if (count === null || !Number.isFinite(count)) {
      this.visibleCount = null;
    } else {
      this.visibleCount =
        this.allBars.length === 0
          ? 0
          : Math.max(1, Math.min(this.allBars.length, Math.round(count)));
    }

    const nextEffLen = this.getEffectiveLength();
    if (wasAtEnd || this.viewEndIndex > nextEffLen + this.rightOffsetBars + 20) {
      this.viewEndIndex = nextEffLen - 1 + this.rightOffsetBars;
    }
    this.cachedIndKey = '';
    this.scheduleRender();
  }

  /**
   * Sets Buy/Sell execution arrow markers pinned to timestamps/prices.
   */
  public setMarkers(markers: ChartMarker[]): void {
    this.markers = (markers ?? [])
      .filter((m) => Number.isFinite(m.time))
      .map((m) => ({ ...m }));
    this.scheduleRender();
  }

  /**
   * Sets horizontal Entry / Stop Loss / Take Profit price lines with right-axis tags.
   */
  public setPriceLines(lines: PriceLine[]): void {
    this.priceLines = (lines ?? []).map((l) => ({ ...l }));
    this.scheduleRender();
  }

  /**
   * Updates active indicator overlays and optional RSI 14 sub-pane.
   */
  public setIndicators(config: Partial<IndicatorConfig>): void {
    this.indicators = { ...this.indicators, ...config };
    this.cachedIndKey = '';
    this.computeLayout();
    this.scheduleRender();
  }

  /**
   * Selects the active mouse interaction or drawing tool.
   */
  public setDrawingTool(tool: DrawingTool): void {
    this.tool = tool;
    this.draftDrawing = null;
    this.isDraggingDraft = false;
    this.hoveredDrawingId = null;
    this.closeTextInput();
    this.updateCursor();
    this.scheduleRender();
  }

  /**
   * Returns a cloned array of all persisted drawings.
   */
  public getDrawings(): ChartDrawing[] {
    return this.drawings.map((d) => ({
      ...d,
      points: d.points.map((p) => ({ ...p })),
    }));
  }

  /**
   * Replaces all drawings (accepts canonical `ChartDrawing` or `BacktestDrawing`-style type names).
   */
  public setDrawings(list: ChartDrawing[]): void {
    this.drawings = (list ?? []).map((d) => ({
      ...d,
      id: d.id || nextDrawingId(String(d.type)),
      type: normalizeDrawingType(d.type),
      points: (d.points ?? []).map((p) => ({ ...p })),
    }));
    this.scheduleRender();
  }

  /**
   * Removes all drawings and notifies `onDrawingsChange`.
   */
  public clearDrawings(): void {
    if (this.drawings.length === 0) return;
    this.drawings = [];
    this.draftDrawing = null;
    this.hoveredDrawingId = null;
    this.options.onDrawingsChange?.(this.getDrawings());
    this.scheduleRender();
  }

  /** Zooms the time axis in (wider candles). */
  public zoomIn(): void {
    this.zoomAroundX(this.layout.plotWidth * 0.65, 1.25);
  }

  /** Zooms the time axis out (more bars visible). */
  public zoomOut(): void {
    this.zoomAroundX(this.layout.plotWidth * 0.65, 0.8);
  }

  /** Resets bar spacing, vertical auto-scale, and scrolls to the latest bar. */
  public resetView(): void {
    const targetBars = this.options.initialVisibleBars ?? 110;
    const effLen = this.getEffectiveLength();
    const minSpacing = this.options.minBarSpacing ?? 2;
    const maxSpacing = this.options.maxBarSpacing ?? 44;
    if (effLen > 0 && this.layout.plotWidth > 40) {
      const count = Math.min(effLen + this.rightOffsetBars, targetBars);
      this.barSpacing = clamp(this.layout.plotWidth / Math.max(18, count), minSpacing, Math.min(18, maxSpacing));
    } else {
      this.barSpacing = 9;
    }
    this.yZoomFactor = 1;
    this.scrollToEnd();
  }

  /** Scrolls the viewport so the latest visible bar rests cleanly near the right edge. */
  public scrollToEnd(): void {
    const effLen = this.getEffectiveLength();
    this.viewEndIndex = Math.max(0, effLen - 1) + this.rightOffsetBars;
    this.scheduleRender();
  }

  /** Switches light/dark palette immediately. */
  public setTheme(theme: 'light' | 'dark'): void {
    this.themeMode = theme;
    this.palette = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
    this.scheduleRender();
  }

  /** Updates symbol/timeframe legend metadata without recreating the chart. */
  public setSymbol(symbol: string, timeframe?: string, decimals?: number): void {
    this.options.symbol = symbol;
    if (timeframe !== undefined) this.options.timeframe = timeframe;
    if (decimals !== undefined) this.decimals = decimals;
    this.computeLayout();
    this.scheduleRender();
  }

  /** Detaches all observers, timers, and listeners and cleans up DOM elements. */
  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.closeTextInput();
    this.resizeObserver?.disconnect();
    this.themeObserver?.disconnect();
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.canvas.removeEventListener('mouseleave', this.handleMouseLeave);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    this.canvas.removeEventListener('dblclick', this.handleDoubleClick);
    window.removeEventListener('keydown', this.handleKeyDown);
    this.canvas.remove();
  }

  /* ------------------------------------------------------------------------ */
  /*                         Internal Geometry & Cache                        */
  /* ------------------------------------------------------------------------ */

  private resolvePalette(): Palette {
    if (this.themeMode === 'dark') return DARK_PALETTE;
    if (this.themeMode === 'light') return LIGHT_PALETTE;
    if (typeof document !== 'undefined') {
      const themed = this.container.closest('[data-theme]') ?? document.documentElement;
      if (themed.getAttribute('data-theme') === 'dark') return DARK_PALETTE;
    }
    return LIGHT_PALETTE;
  }

  private getEffectiveLength(): number {
    if (this.visibleCount === null) return this.allBars.length;
    return Math.min(this.allBars.length, Math.max(0, this.visibleCount));
  }

  private getVisibleBars(): Bar[] {
    const n = this.getEffectiveLength();
    return n === this.allBars.length ? this.allBars : this.allBars.slice(0, n);
  }

  private getIndicators(bars: Bar[]): ComputedIndicators {
    const key = `${this.barsVersion}:${bars.length}:${this.indicators.ema20 ? 1 : 0}${
      this.indicators.ema50 ? 1 : 0
    }${this.indicators.ema200 ? 1 : 0}${this.indicators.sma20 ? 1 : 0}${
      this.indicators.vwap ? 1 : 0
    }${this.indicators.bb ? 1 : 0}${this.indicators.rsi ? 1 : 0}${
      this.indicators.fvg ? 1 : 0
    }`;

    if (this.cachedInd && this.cachedIndKey === key) return this.cachedInd;

    const bb = this.indicators.bb
      ? calcBollinger(bars, 20, 2)
      : { upper: [], mid: [], lower: [] };

    this.cachedInd = {
      ema20: this.indicators.ema20 ? calcEMA(bars, 20) : [],
      ema50: this.indicators.ema50 ? calcEMA(bars, 50) : [],
      ema200: this.indicators.ema200 ? calcEMA(bars, 200) : [],
      sma20: this.indicators.sma20 ? calcSMA(bars, 20) : [],
      vwap: this.indicators.vwap ? calcVWAP(bars) : [],
      bbUpper: bb.upper,
      bbMid: bb.mid,
      bbLower: bb.lower,
      rsi: this.indicators.rsi ? calcRSI(bars, 14) : [],
      fvgs: this.indicators.fvg ? detectFVGs(bars) : [],
    };
    this.cachedIndKey = key;
    return this.cachedInd;
  }

  private resize(): void {
    if (this.destroyed) return;
    const rect = this.container.getBoundingClientRect();
    const rawW = rect.width || this.container.clientWidth;
    const rawH = rect.height || this.container.clientHeight;
    if (rawW <= 0 || rawH <= 0) {
      this.canvas.style.width = '100%';
      this.canvas.style.height = '100%';
      return;
    }
    const w = Math.max(160, Math.round(rawW));
    const h = Math.max(160, Math.round(rawH));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);

    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.layout.width = w;
    this.layout.height = h;
    this.computeLayout();
    this.scheduleRender();
  }

  private computeLayout(): void {
    const w = this.layout.width;
    const h = this.layout.height;
    const samplePrice = this.allBars.length > 0 ? this.allBars[this.allBars.length - 1].close : 1000;
    const priceStrLen = samplePrice.toFixed(this.decimals).length;
    const axisWidth = clamp(Math.round(priceStrLen * 7.6 + 22), 68, 96);
    const timeAxisHeight = 26;
    const bodyHeight = Math.max(100, h - timeAxisHeight);
    const minPriceHeight = 60;
    const maxRsiHeight = Math.max(0, bodyHeight - minPriceHeight);
    const rsiHeight = this.indicators.rsi
      ? Math.min(maxRsiHeight, Math.max(76, Math.round(bodyHeight * 0.21)))
      : 0;
    const priceHeight = Math.max(minPriceHeight, bodyHeight - rsiHeight);

    this.layout = {
      width: w,
      height: h,
      plotLeft: 0,
      plotTop: 0,
      plotWidth: Math.max(80, w - axisWidth),
      priceHeight,
      rsiTop: priceHeight,
      rsiHeight,
      axisLeft: Math.max(80, w - axisWidth),
      axisWidth,
      timeAxisTop: bodyHeight,
      timeAxisHeight,
    };
  }

  private indexToX(idx: number): number {
    const rightEdge = this.layout.plotLeft + this.layout.plotWidth;
    return rightEdge - (this.viewEndIndex - idx) * this.barSpacing;
  }

  private xToIndex(x: number): number {
    const rightEdge = this.layout.plotLeft + this.layout.plotWidth;
    return this.viewEndIndex - (rightEdge - x) / this.barSpacing;
  }

  private priceToY(price: number): number {
    const span = Math.max(1e-8, this.currentPriceMax - this.currentPriceMin);
    return this.layout.plotTop + ((this.currentPriceMax - price) / span) * this.layout.priceHeight;
  }

  private yToPrice(y: number): number {
    const span = Math.max(1e-8, this.currentPriceMax - this.currentPriceMin);
    return this.currentPriceMax - ((y - this.layout.plotTop) / this.layout.priceHeight) * span;
  }

  private timeToIndex(time: number, bars: Bar[]): number {
    if (!Number.isFinite(time)) return NaN;
    if (bars.length === 0) return 0;
    if (bars.length === 1) return (time - bars[0].time) / Math.max(1, this.intervalSec);
    if (time <= bars[0].time) {
      return (time - bars[0].time) / Math.max(1, this.intervalSec);
    }
    const last = bars.length - 1;
    if (time >= bars[last].time) {
      return last + (time - bars[last].time) / Math.max(1, this.intervalSec);
    }
    // Binary search
    let lo = 0;
    let hi = last;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].time === time) return mid;
      if (bars[mid].time < time) lo = mid + 1;
      else hi = mid - 1;
    }
    const i1 = Math.max(0, hi);
    const i2 = Math.min(last, lo);
    const dt = bars[i2].time - bars[i1].time || 1;
    return i1 + (time - bars[i1].time) / dt;
  }

  private indexToTime(idx: number, bars: Bar[]): number {
    if (bars.length === 0) return Math.floor(Date.now() / 1000);
    const r = Math.round(idx);
    if (r >= 0 && r < bars.length) return bars[r].time;
    if (r < 0) return bars[0].time + r * this.intervalSec;
    return bars[bars.length - 1].time + (r - (bars.length - 1)) * this.intervalSec;
  }

  private formatPrice(price: number): string {
    if (!Number.isFinite(price)) return '—';
    return price.toFixed(this.decimals);
  }

  private getETParts(unix: number): { year: string; mon: string; day: string; hh: string; mm: string; dayKey: string } {
    return getETParts(unix);
  }

  private formatTimeTick(unix: number, showDate: boolean): string {
    const et = this.getETParts(unix);
    if (this.intervalSec >= 86400) {
      return `${et.mon} ${et.day}`;
    }
    if (showDate) {
      return `${et.mon} ${et.day} ${et.hh}:${et.mm}`;
    }
    return `${et.hh}:${et.mm}`;
  }

  private formatFullTimestamp(unix: number): string {
    const et = this.getETParts(unix);
    return `${et.mon} ${et.day}, ${et.year} ${et.hh}:${et.mm} ET`;
  }

  private scheduleRender(): void {
    if (this.destroyed || this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.render();
    });
  }

  private updateCursor(): void {
    if (this.isScalingY) {
      this.canvas.style.cursor = 'ns-resize';
      return;
    }
    if (this.isPanning) {
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (this.tool === 'erase') {
      this.canvas.style.cursor = this.hoveredDrawingId ? 'pointer' : 'not-allowed';
      return;
    }
    if (this.tool === 'cursor') {
      this.canvas.style.cursor = 'crosshair';
      return;
    }
    if (this.tool === 'text') {
      this.canvas.style.cursor = 'text';
      return;
    }
    this.canvas.style.cursor = 'crosshair';
  }

  /* ------------------------------------------------------------------------ */
  /*                               Rendering                                  */
  /* ------------------------------------------------------------------------ */

  private render(): void {
    if (this.destroyed) return;
    const ctx = this.ctx;
    const p = this.palette;
    const L = this.layout;
    const bars = this.getVisibleBars();

    // Clear full canvas
    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, L.width, L.height);

    if (bars.length === 0) {
      ctx.fillStyle = p.axisText;
      ctx.font = `500 13px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('No market bars loaded', L.plotWidth / 2, L.priceHeight / 2);
      this.drawBorders(ctx, p, L);
      return;
    }

    const ind = this.getIndicators(bars);

    // Determine visible index window
    const minIdx = Math.max(0, Math.floor(this.xToIndex(L.plotLeft) - 1));
    const maxIdx = Math.min(bars.length - 1, Math.ceil(this.xToIndex(L.plotLeft + L.plotWidth) + 1));

    // Auto-scale Y across visible bars + active overlays
    let minP = Infinity;
    let maxP = -Infinity;
    let maxVol = 0;

    for (let i = minIdx; i <= maxIdx; i += 1) {
      const b = bars[i];
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
      if (b.volume > maxVol) maxVol = b.volume;

      if (this.indicators.bb) {
        const u = ind.bbUpper[i];
        const l = ind.bbLower[i];
        if (u !== null && u > maxP) maxP = u;
        if (l !== null && l < minP) minP = l;
      }
      if (this.indicators.ema20 && ind.ema20[i] !== null) {
        minP = Math.min(minP, ind.ema20[i]!);
        maxP = Math.max(maxP, ind.ema20[i]!);
      }
      if (this.indicators.ema50 && ind.ema50[i] !== null) {
        minP = Math.min(minP, ind.ema50[i]!);
        maxP = Math.max(maxP, ind.ema50[i]!);
      }
      if (this.indicators.vwap && ind.vwap[i] !== null) {
        minP = Math.min(minP, ind.vwap[i]!);
        maxP = Math.max(maxP, ind.vwap[i]!);
      }
    }

    // Include priceLines if reasonably close so entry/SL/TP stay visible
    for (const pl of this.priceLines) {
      if (Number.isFinite(minP) && Number.isFinite(maxP)) {
        const rawSpan = Math.max(1e-6, maxP - minP);
        if (pl.price >= minP - rawSpan * 0.65 && pl.price <= maxP + rawSpan * 0.65) {
          minP = Math.min(minP, pl.price);
          maxP = Math.max(maxP, pl.price);
        }
      }
    }

    if (!Number.isFinite(minP) || !Number.isFinite(maxP)) {
      const ref = bars[bars.length - 1].close;
      minP = ref * 0.99;
      maxP = ref * 1.01;
    }
    if (maxP - minP < 1e-6) {
      const pad = Math.abs(minP) * 0.005 || 1;
      minP -= pad;
      maxP += pad;
    }

    // Apply breathing padding + user Y-zoom factor around midpoint
    const mid = (minP + maxP) / 2;
    const baseHalf = ((maxP - minP) / 2) * (this.options.showVolume !== false ? 1.24 : 1.14);
    const half = baseHalf / Math.max(0.2, Math.min(6, this.yZoomFactor));
    this.currentPriceMin = mid - half;
    this.currentPriceMax = mid + half;

    // Draw gridlines & axes
    this.drawGridAndAxes(ctx, p, L, bars, minIdx, maxIdx);

    // Clip to price plot region
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.plotLeft, L.plotTop, L.plotWidth, L.priceHeight);
    ctx.clip();

    // 1. Fair Value Gaps (behind candles)
    if (this.indicators.fvg) {
      this.drawFVGs(ctx, p, ind.fvgs, minIdx, maxIdx);
    }

    // 2. Bollinger Bands shaded fill
    if (this.indicators.bb) {
      this.drawBollingerBands(ctx, p, ind, minIdx, maxIdx);
    }

    // 3. Translucent Volume histogram
    if (this.options.showVolume !== false && maxVol > 0) {
      this.drawVolume(ctx, p, L, bars, minIdx, maxIdx, maxVol);
    }

    // 4. Candlesticks
    this.drawCandles(ctx, p, bars, minIdx, maxIdx);

    // 5. Line indicator overlays
    if (this.indicators.ema200) this.drawSeriesLine(ctx, ind.ema200, p.ema200, 1.8, minIdx, maxIdx);
    if (this.indicators.ema50) this.drawSeriesLine(ctx, ind.ema50, p.ema50, 1.6, minIdx, maxIdx);
    if (this.indicators.ema20) this.drawSeriesLine(ctx, ind.ema20, p.ema20, 1.6, minIdx, maxIdx);
    if (this.indicators.sma20) this.drawSeriesLine(ctx, ind.sma20, p.sma20, 1.5, minIdx, maxIdx, [4, 3]);
    if (this.indicators.vwap) this.drawSeriesLine(ctx, ind.vwap, p.vwap, 1.7, minIdx, maxIdx);

    // 6. User drawings & active draft
    for (const drw of this.drawings) {
      this.drawSingleDrawing(ctx, p, drw, bars, drw.id === this.hoveredDrawingId);
    }
    if (this.draftDrawing) {
      this.drawSingleDrawing(ctx, p, this.draftDrawing, bars, false, true);
    }

    // 7. Last price dashed horizontal line
    const lastBar = bars[bars.length - 1];
    const lastY = this.priceToY(lastBar.close);
    const lastColor = lastBar.close >= lastBar.open ? p.up : p.down;
    ctx.save();
    ctx.strokeStyle = lastColor;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(L.plotLeft, Math.round(lastY) + 0.5);
    ctx.lineTo(L.plotLeft + L.plotWidth, Math.round(lastY) + 0.5);
    ctx.stroke();
    ctx.restore();

    // 8. Price lines (Entry / SL / TP)
    this.drawPriceLines(ctx, L);

    // 9. Execution Markers (Buy/Sell arrows + pills)
    this.drawMarkers(ctx, p, bars, minIdx, maxIdx);

    ctx.restore();

    // Draw right-axis tags for last price, priceLines & hline drawings (unclipped on axis)
    this.drawAxisTag(ctx, L, lastY, this.formatPrice(lastBar.close), lastColor, '#FFFFFF');
    for (const pl of this.priceLines) {
      if (pl.axisTag === false) continue;
      const py = this.priceToY(pl.price);
      if (py >= L.plotTop + 6 && py <= L.plotTop + L.priceHeight - 6) {
        this.drawAxisTag(ctx, L, py, this.formatPrice(pl.price), pl.color, '#FFFFFF');
      }
    }
    for (const drw of this.drawings) {
      if (drw.type !== 'hline' || drw.points.length === 0) continue;
      const py = this.priceToY(drw.points[0].price);
      if (py >= L.plotTop + 6 && py <= L.plotTop + L.priceHeight - 6) {
        const stroke = drw.id === this.hoveredDrawingId ? p.eraseHighlight : drw.color ?? p.drawingDefault;
        this.drawAxisTag(ctx, L, py, this.formatPrice(drw.points[0].price), stroke, '#FFFFFF');
      }
    }
    if (this.draftDrawing && this.draftDrawing.type === 'hline' && this.draftDrawing.points.length > 0) {
      const py = this.priceToY(this.draftDrawing.points[0].price);
      if (py >= L.plotTop + 6 && py <= L.plotTop + L.priceHeight - 6) {
        this.drawAxisTag(
          ctx,
          L,
          py,
          this.formatPrice(this.draftDrawing.points[0].price),
          this.draftDrawing.color ?? p.drawingDefault,
          '#FFFFFF',
        );
      }
    }

    // RSI 14 Sub-Pane
    if (this.indicators.rsi && L.rsiHeight > 0) {
      this.drawRSIPane(ctx, p, L, ind.rsi, minIdx, maxIdx);
    }

    // Borders
    this.drawBorders(ctx, p, L);

    // Interactive crosshair + axis pills
    let activeBarIdx = bars.length - 1;
    if (
      this.pointerX !== null &&
      this.pointerY !== null &&
      this.pointerX >= L.plotLeft &&
      this.pointerX <= L.plotLeft + L.plotWidth &&
      this.pointerY >= L.plotTop &&
      this.pointerY <= L.timeAxisTop
    ) {
      activeBarIdx = clamp(Math.round(this.xToIndex(this.pointerX)), 0, bars.length - 1);
      this.drawCrosshair(ctx, p, L, bars, ind.rsi);
    }

    // Top-left OHLCV + indicator legend
    if (this.options.showLegend !== false) {
      this.drawLegend(ctx, p, bars, activeBarIdx, ind);
    }
  }

  private drawGridAndAxes(
    ctx: CanvasRenderingContext2D,
    p: Palette,
    L: LayoutMetrics,
    bars: Bar[],
    minIdx: number,
    maxIdx: number,
  ): void {
    ctx.save();
    ctx.strokeStyle = p.grid;
    ctx.lineWidth = 1;
    ctx.font = `500 10.5px ${FONT_MONO}`;

    // Horizontal price grid + right labels
    const pSpan = this.currentPriceMax - this.currentPriceMin;
    const pStep = niceStep(pSpan, Math.max(4, Math.floor(L.priceHeight / 52)));
    const pStart = Math.ceil(this.currentPriceMin / pStep) * pStep;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let v = pStart, iter = 0; v <= this.currentPriceMax && iter < 200; iter += 1) {
      const y = Math.round(this.priceToY(v)) + 0.5;
      if (y >= L.plotTop + 10 && y <= L.plotTop + L.priceHeight - 10) {
        ctx.beginPath();
        ctx.moveTo(L.plotLeft, y);
        ctx.lineTo(L.plotLeft + L.plotWidth, y);
        ctx.stroke();

        ctx.fillStyle = p.axisText;
        ctx.fillText(this.formatPrice(v), L.axisLeft + 8, y);
      }
      if (v + pStep <= v) break;
      v += pStep;
    }

    // Vertical time grid + bottom labels
    const minPxGap = 86;
    const stepBars = Math.max(1, Math.ceil(minPxGap / this.barSpacing));
    const niceBarStep =
      stepBars <= 2
        ? stepBars
        : stepBars <= 5
          ? 5
          : stepBars <= 10
            ? 10
            : stepBars <= 15
              ? 15
              : stepBars <= 30
                ? 30
                : Math.ceil(stepBars / 20) * 20;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let lastDayKey = '';
    const firstTick = Math.max(0, Math.floor(minIdx / niceBarStep) * niceBarStep);
    for (let i = firstTick; i <= maxIdx; i += niceBarStep) {
      const x = Math.round(this.indexToX(i)) + 0.5;
      const t = bars[i].time;
      const dayKey = this.getETParts(t).dayKey;
      const showDate = dayKey !== lastDayKey;
      const tickText = this.formatTimeTick(t, showDate && this.intervalSec < 86400);
      const halfW = ctx.measureText(tickText).width / 2;
      if (x - halfW < L.plotLeft + 4 || x + halfW > L.plotLeft + L.plotWidth - 4) continue;
      lastDayKey = dayKey;

      ctx.beginPath();
      ctx.moveTo(x, L.plotTop);
      ctx.lineTo(x, L.timeAxisTop);
      ctx.stroke();

      ctx.fillStyle = p.axisText;
      ctx.fillText(tickText, x, L.timeAxisTop + L.timeAxisHeight / 2);
    }
    ctx.restore();
  }

  private drawBorders(ctx: CanvasRenderingContext2D, p: Palette, L: LayoutMetrics): void {
    ctx.save();
    ctx.strokeStyle = p.border;
    ctx.lineWidth = 1;
    // Right axis divider
    ctx.beginPath();
    ctx.moveTo(Math.round(L.axisLeft) + 0.5, 0);
    ctx.lineTo(Math.round(L.axisLeft) + 0.5, L.height);
    ctx.stroke();
    // Bottom time axis divider
    ctx.beginPath();
    ctx.moveTo(0, Math.round(L.timeAxisTop) + 0.5);
    ctx.lineTo(L.width, Math.round(L.timeAxisTop) + 0.5);
    ctx.stroke();
    // RSI pane top divider
    if (this.indicators.rsi && L.rsiHeight > 0) {
      ctx.beginPath();
      ctx.moveTo(0, Math.round(L.rsiTop) + 0.5);
      ctx.lineTo(L.width, Math.round(L.rsiTop) + 0.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawVolume(
    ctx: CanvasRenderingContext2D,
    p: Palette,
    L: LayoutMetrics,
    bars: Bar[],
    minIdx: number,
    maxIdx: number,
    maxVol: number,
  ): void {
    const volMaxH = Math.max(24, L.priceHeight * 0.19);
    const baseLineY = L.plotTop + L.priceHeight;
    const bodyW = Math.max(1, Math.floor(this.barSpacing * 0.72));

    for (let i = minIdx; i <= maxIdx; i += 1) {
      const b = bars[i];
      const h = (b.volume / maxVol) * volMaxH;
      if (h <= 0.5) continue;
      const cx = this.indexToX(i);
      ctx.fillStyle = b.close >= b.open ? p.upVol : p.downVol;
      ctx.fillRect(Math.round(cx - bodyW / 2), baseLineY - h, bodyW, h);
    }
  }

  private drawCandles(
    ctx: CanvasRenderingContext2D,
    p: Palette,
    bars: Bar[],
    minIdx: number,
    maxIdx: number,
  ): void {
    const bodyW = Math.max(1, Math.round(this.barSpacing * 0.7));
    const halfW = bodyW / 2;

    for (let i = minIdx; i <= maxIdx; i += 1) {
      const b = bars[i];
      const isUp = b.close >= b.open;
      const color = isUp ? p.up : p.down;
      const cx = Math.round(this.indexToX(i));
      const yHigh = this.priceToY(b.high);
      const yLow = this.priceToY(b.low);
      const yOpen = this.priceToY(b.open);
      const yClose = this.priceToY(b.close);

      // Wick
      ctx.fillStyle = color;
      ctx.fillRect(cx, Math.min(yHigh, yLow), 1, Math.max(1, Math.abs(yLow - yHigh)));

      // Body
      const top = Math.min(yOpen, yClose);
      const bodyH = Math.max(1, Math.abs(yClose - yOpen));
      if (bodyW <= 2) {
        ctx.fillRect(cx, top, 1, bodyH);
      } else {
        ctx.fillRect(Math.round(cx - halfW + 0.5), top, bodyW, bodyH);
      }
    }
  }

  private drawSeriesLine(
    ctx: CanvasRenderingContext2D,
    values: (number | null)[],
    color: string,
    width: number,
    minIdx: number,
    maxIdx: number,
    dash?: number[],
  ): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash);

    ctx.beginPath();
    let started = false;
    const from = Math.max(0, minIdx - 1);
    const to = Math.min(values.length - 1, maxIdx + 1);
    for (let i = from; i <= to; i += 1) {
      const v = values[i];
      if (v === null || v === undefined) {
        started = false;
        continue;
      }
      const x = this.indexToX(i);
      const y = this.priceToY(v);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawBollingerBands(
    ctx: CanvasRenderingContext2D,
    p: Palette,
    ind: ComputedIndicators,
    minIdx: number,
    maxIdx: number,
  ): void {
    const from = Math.max(0, minIdx - 1);
    const to = Math.min(ind.bbUpper.length - 1, maxIdx + 1);
    const ptsUpper: { x: number; y: number }[] = [];
    const ptsLower: { x: number; y: number }[] = [];
    for (let i = from; i <= to; i += 1) {
      const u = ind.bbUpper[i];
      const l = ind.bbLower[i];
      if (u !== null && l !== null) {
        const x = this.indexToX(i);
        ptsUpper.push({ x, y: this.priceToY(u) });
        ptsLower.push({ x, y: this.priceToY(l) });
      }
    }
    if (ptsUpper.length >= 2) {
      ctx.save();
      ctx.fillStyle = p.bbFill;
      ctx.beginPath();
      ctx.moveTo(ptsUpper[0].x, ptsUpper[0].y);
      for (let i = 1; i < ptsUpper.length; i += 1) ctx.lineTo(ptsUpper[i].x, ptsUpper[i].y);
      for (let i = ptsLower.length - 1; i >= 0; i -= 1) ctx.lineTo(ptsLower[i].x, ptsLower[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    this.drawSeriesLine(ctx, ind.bbUpper, p.bbLine, 1.15, minIdx, maxIdx);
    this.drawSeriesLine(ctx, ind.bbMid, p.bbLine, 1, minIdx, maxIdx, [3, 3]);
    this.drawSeriesLine(ctx, ind.bbLower, p.bbLine, 1.15, minIdx, maxIdx);
  }

  private drawFVGs(
    ctx: CanvasRenderingContext2D,
    p: Palette,
    fvgs: ComputedIndicators['fvgs'],
    minIdx: number,
    maxIdx: number,
  ): void {
    for (const gap of fvgs) {
      if (gap.endIdx < minIdx || gap.startIdx > maxIdx) continue;
      const x1 = this.indexToX(gap.startIdx);
      const x2 = gap.mitigated
        ? this.indexToX(gap.endIdx)
        : Math.max(this.indexToX(gap.endIdx) + this.barSpacing * 2, this.layout.plotLeft + this.layout.plotWidth * 0.99);
      const y1 = this.priceToY(gap.high);
      const y2 = this.priceToY(gap.low);
      const h = Math.max(2, Math.abs(y2 - y1));

      ctx.save();
      ctx.globalAlpha = gap.mitigated ? 0.35 : 1;
      ctx.fillStyle = gap.type === 'bull' ? p.fvgBullFill : p.fvgBearFill;
      ctx.fillRect(x1, Math.min(y1, y2), Math.max(4, x2 - x1), h);
      ctx.strokeStyle = gap.type === 'bull' ? p.fvgBullStroke : p.fvgBearStroke;
      ctx.lineWidth = 0.9;
      ctx.strokeRect(x1, Math.min(y1, y2), Math.max(4, x2 - x1), h);

      // Consequent encroachment midpoint line
      const ym = this.priceToY(gap.mid);
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(x1, ym);
      ctx.lineTo(x2, ym);
      ctx.stroke();

      if (h > 10 && x2 - x1 > 40 && !gap.mitigated) {
        ctx.setLineDash([]);
        ctx.fillStyle = gap.type === 'bull' ? p.up : p.down;
        ctx.font = `700 8.5px ${FONT_SANS}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(gap.type === 'bull' ? 'FVG +' : 'FVG −', x1 + 4, Math.min(y1, y2) + 2);
      }
      ctx.restore();
    }
  }

  private drawRSIPane(
    ctx: CanvasRenderingContext2D,
    p: Palette,
    L: LayoutMetrics,
    rsi: (number | null)[],
    minIdx: number,
    maxIdx: number,
  ): void {
    const padTop = 10;
    const padBot = 10;
    const innerH = Math.max(20, L.rsiHeight - padTop - padBot);
    const yOf = (val: number) => L.rsiTop + padTop + ((100 - val) / 100) * innerH;

    // 30-70 translucent band
    ctx.save();
    ctx.fillStyle = p.rsiBand;
    ctx.fillRect(L.plotLeft, yOf(70), L.plotWidth, yOf(30) - yOf(70));

    // Guide lines 70 / 50 / 30
    ctx.font = `500 9.5px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const lvl of [70, 50, 30]) {
      const y = Math.round(yOf(lvl)) + 0.5;
      ctx.strokeStyle = p.rsiGuide;
      ctx.lineWidth = 1;
      ctx.setLineDash(lvl === 50 ? [2, 4] : [4, 3]);
      ctx.beginPath();
      ctx.moveTo(L.plotLeft, y);
      ctx.lineTo(L.plotLeft + L.plotWidth, y);
      ctx.stroke();

      ctx.fillStyle = p.axisText;
      ctx.fillText(String(lvl), L.axisLeft + 8, y);
    }

    // RSI curve
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.plotLeft, L.rsiTop, L.plotWidth, L.rsiHeight);
    ctx.clip();
    ctx.setLineDash([]);
    ctx.strokeStyle = p.rsiLine;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    let started = false;
    let lastVal: number | null = null;
    for (let i = Math.max(0, minIdx - 1); i <= Math.min(rsi.length - 1, maxIdx + 1); i += 1) {
      const v = rsi[i];
      if (v === null) {
        started = false;
        continue;
      }
      lastVal = v;
      const x = this.indexToX(i);
      const y = yOf(v);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.restore();

    // Label top-left
    const latestRsi = rsi[rsi.length - 1] ?? lastVal;
    ctx.font = `600 10px ${FONT_SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.legendMuted;
    ctx.fillText('RSI (14)', 10, L.rsiTop + 5);
    if (latestRsi !== null) {
      ctx.fillStyle = latestRsi >= 70 ? p.down : latestRsi <= 30 ? p.up : p.rsiLine;
      ctx.font = `700 10px ${FONT_MONO}`;
      ctx.fillText(latestRsi.toFixed(1), 56, L.rsiTop + 5);
      this.drawAxisTag(ctx, L, yOf(latestRsi), latestRsi.toFixed(1), p.rsiLine, '#FFFFFF');
    }

    ctx.restore();
  }

  private drawPriceLines(ctx: CanvasRenderingContext2D, L: LayoutMetrics): void {
    for (const pl of this.priceLines) {
      const y = Math.round(this.priceToY(pl.price)) + 0.5;
      if (y < L.plotTop - 10 || y > L.plotTop + L.priceHeight + 10) continue;

      ctx.save();
      ctx.strokeStyle = pl.color;
      ctx.lineWidth = pl.lineWidth ?? 1.25;
      if (pl.lineStyle === 'dotted') ctx.setLineDash([2, 3]);
      else if (pl.lineStyle !== 'solid') ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(L.plotLeft, y);
      ctx.lineTo(L.plotLeft + L.plotWidth, y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Floating badge pill inside right edge of plot
      const labelText = [pl.label, pl.pnlText].filter(Boolean).join(' · ');
      if (labelText) {
        ctx.font = `700 10px ${FONT_SANS}`;
        const tw = ctx.measureText(labelText).width;
        const bw = tw + 12;
        const bh = 18;
        const bx = L.plotLeft + L.plotWidth - bw - 8;
        const by = y - bh / 2;

        ctx.fillStyle = pl.color;
        roundRectPath(ctx, bx, by, bw, bh, 4);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(labelText, bx + bw / 2, y);
      }
      ctx.restore();
    }
  }

  private drawMarkers(
    ctx: CanvasRenderingContext2D,
    p: Palette,
    bars: Bar[],
    minIdx: number,
    maxIdx: number,
  ): void {
    for (const m of this.markers) {
      const idx = Math.round(this.timeToIndex(m.time, bars));
      if (!Number.isFinite(idx) || idx < minIdx - 2 || idx > maxIdx + 2 || idx < 0 || idx >= bars.length) continue;
      const bar = bars[idx];
      const cx = this.indexToX(idx);
      const shape = m.shape ?? 'arrowUp';
      const pos = m.position ?? (shape === 'arrowDown' ? 'aboveBar' : 'belowBar');
      const color = m.color ?? (shape === 'arrowDown' ? p.down : p.up);
      const sz = m.size ?? 6;

      let cy: number;
      if (pos === 'atPrice' && m.price !== undefined) cy = this.priceToY(m.price);
      else if (pos === 'aboveBar') cy = this.priceToY(bar.high) - 12;
      else cy = this.priceToY(bar.low) + 12;

      ctx.save();
      ctx.fillStyle = color;
      ctx.strokeStyle = p.bg;
      ctx.lineWidth = 1.2;

      if (shape === 'circle') {
        ctx.beginPath();
        ctx.arc(cx, cy, sz * 0.72, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (shape === 'arrowUp') {
        ctx.beginPath();
        ctx.moveTo(cx, cy - sz);
        ctx.lineTo(cx - sz * 0.9, cy + sz * 0.65);
        ctx.lineTo(cx + sz * 0.9, cy + sz * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(cx, cy + sz);
        ctx.lineTo(cx - sz * 0.9, cy - sz * 0.65);
        ctx.lineTo(cx + sz * 0.9, cy - sz * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      if (m.text) {
        const L = this.layout;
        ctx.font = `700 9.5px ${FONT_SANS}`;
        const tw = ctx.measureText(m.text).width;
        const pw = tw + 8;
        const ph = 15;
        const rawPy = pos === 'aboveBar' ? cy - sz - ph - 3 : cy + sz + 3;
        const py = clamp(rawPy, L.plotTop + 4, Math.max(L.plotTop + 4, L.plotTop + L.priceHeight - ph - 4));
        const px = clamp(cx - pw / 2, L.plotLeft + 4, Math.max(L.plotLeft + 4, L.plotLeft + L.plotWidth - pw - 4));

        ctx.fillStyle = color;
        roundRectPath(ctx, px, py, pw, ph, 4);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(m.text, px + pw / 2, py + ph / 2 + 0.5);
      }
      ctx.restore();
    }
  }

  private drawAxisTag(
    ctx: CanvasRenderingContext2D,
    L: LayoutMetrics,
    y: number,
    text: string,
    bg: string,
    fg: string,
  ): void {
    const tagH = 18;
    const ty = clamp(y - tagH / 2, 0, L.height - tagH);
    ctx.save();
    ctx.fillStyle = bg;
    roundRectPath(ctx, L.axisLeft + 1, ty, L.axisWidth - 4, tagH, 3);
    ctx.fill();

    ctx.fillStyle = fg;
    ctx.font = `600 10.5px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, L.axisLeft + 7, ty + tagH / 2 + 0.5);
    ctx.restore();
  }

  private drawCrosshair(
    ctx: CanvasRenderingContext2D,
    p: Palette,
    L: LayoutMetrics,
    bars: Bar[],
    rsi: (number | null)[],
  ): void {
    if (this.pointerX === null || this.pointerY === null) return;
    const rawIdx = this.xToIndex(this.pointerX);
    const snapIdx = clamp(Math.round(rawIdx), 0, bars.length - 1);
    const cx = Math.round(this.indexToX(snapIdx)) + 0.5;
    const cy = Math.round(this.pointerY) + 0.5;

    ctx.save();
    ctx.strokeStyle = p.crosshair;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);

    // Vertical line across both panes
    ctx.beginPath();
    ctx.moveTo(cx, L.plotTop);
    ctx.lineTo(cx, L.timeAxisTop);
    ctx.stroke();

    // Horizontal line
    ctx.beginPath();
    ctx.moveTo(L.plotLeft, cy);
    ctx.lineTo(L.plotLeft + L.plotWidth, cy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Right-axis price pill (or RSI pill)
    if (this.pointerY <= L.priceHeight) {
      const hoverPrice = this.yToPrice(this.pointerY);
      this.drawAxisTag(ctx, L, this.pointerY, this.formatPrice(hoverPrice), p.pillBg, p.pillText);
    } else if (this.indicators.rsi && L.rsiHeight > 0) {
      const innerH = Math.max(20, L.rsiHeight - 20);
      const rsiVal = clamp(100 - ((this.pointerY - (L.rsiTop + 10)) / innerH) * 100, 0, 100);
      this.drawAxisTag(ctx, L, this.pointerY, rsiVal.toFixed(1), p.pillBg, p.pillText);
      void rsi;
    }

    // Bottom X timestamp pill
    const barTime = this.indexToTime(snapIdx, bars);
    const tsLabel = this.formatFullTimestamp(barTime);
    ctx.font = `600 10px ${FONT_MONO}`;
    const tw = ctx.measureText(tsLabel).width + 14;
    const tx = clamp(cx - tw / 2, L.plotLeft + 4, Math.max(L.plotLeft + 4, L.plotLeft + L.plotWidth - tw - 4));
    const ty = L.timeAxisTop + 3;
    ctx.fillStyle = p.pillBg;
    roundRectPath(ctx, tx, ty, tw, 20, 4);
    ctx.fill();
    ctx.fillStyle = p.pillText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tsLabel, tx + tw / 2, ty + 10.5);

    ctx.restore();
  }

  private drawLegend(
    ctx: CanvasRenderingContext2D,
    p: Palette,
    bars: Bar[],
    barIdx: number,
    ind: ComputedIndicators,
  ): void {
    const b = bars[clamp(barIdx, 0, bars.length - 1)];
    if (!b) return;
    const isUp = b.close >= b.open;
    const delta = b.close - b.open;
    const pct = b.open !== 0 ? (delta / b.open) * 100 : 0;
    const sign = delta >= 0 ? '+' : '';
    const chgColor = isUp ? p.up : p.down;

    ctx.save();
    const x0 = 10;
    let y0 = 10;

    // Subtle frosted backdrop behind OHLC row for readability over candles
    const title = [this.options.symbol, this.options.timeframe].filter(Boolean).join(' · ');
    const ohlcParts: { label: string; val: string; color: string }[] = [
      { label: 'O', val: this.formatPrice(b.open), color: chgColor },
      { label: 'H', val: this.formatPrice(b.high), color: chgColor },
      { label: 'L', val: this.formatPrice(b.low), color: chgColor },
      { label: 'C', val: this.formatPrice(b.close), color: chgColor },
      { label: '', val: `${sign}${this.formatPrice(delta)} (${sign}${pct.toFixed(2)}%)`, color: chgColor },
      { label: 'V', val: formatVolume(b.volume), color: p.legendMuted },
    ];

    ctx.font = `600 11px ${FONT_MONO}`;
    const totalEstW = Math.min(this.layout.plotWidth - 20, 480 + (title ? 90 : 0));
    ctx.fillStyle = p.legendBg;
    roundRectPath(ctx, x0 - 4, y0 - 3, totalEstW, 20, 4);
    ctx.fill();

    let cursorX = x0;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    if (title) {
      ctx.font = `700 11.5px ${FONT_SANS}`;
      ctx.fillStyle = p.legendText;
      ctx.fillText(title, cursorX, y0 + 1);
      cursorX += ctx.measureText(title).width + 12;
    }

    for (const part of ohlcParts) {
      if (cursorX > this.layout.plotWidth - 50) break;
      ctx.font = `500 10.5px ${FONT_SANS}`;
      if (part.label) {
        ctx.fillStyle = p.legendMuted;
        ctx.fillText(part.label, cursorX, y0 + 1.5);
        cursorX += ctx.measureText(part.label).width + 2;
      }
      ctx.font = `600 10.5px ${FONT_MONO}`;
      ctx.fillStyle = part.color;
      ctx.fillText(part.val, cursorX, y0 + 1.5);
      cursorX += ctx.measureText(part.val).width + 8;
    }

    // Second compact row: active indicator readouts
    y0 += 19;
    const indChips: { label: string; color: string }[] = [];
    const pushChip = (label: string, v: number | null | undefined, color: string) => {
      if (v !== null && v !== undefined) indChips.push({ label: `${label} ${this.formatPrice(v)}`, color });
    };
    if (this.indicators.ema20) pushChip('EMA20', ind.ema20[barIdx], p.ema20);
    if (this.indicators.ema50) pushChip('EMA50', ind.ema50[barIdx], p.ema50);
    if (this.indicators.ema200) pushChip('EMA200', ind.ema200[barIdx], p.ema200);
    if (this.indicators.sma20) pushChip('SMA20', ind.sma20[barIdx], p.sma20);
    if (this.indicators.vwap) pushChip('VWAP', ind.vwap[barIdx], p.vwap);
    if (this.indicators.bb) pushChip('BB', ind.bbMid[barIdx], p.bbLine);

    if (indChips.length > 0) {
      let ix = x0;
      ctx.font = `600 10px ${FONT_MONO}`;
      for (const chip of indChips) {
        if (ix > this.layout.plotWidth - 70) break;
        const tw = ctx.measureText(chip.label).width + 6;
        ctx.fillStyle = p.legendBg;
        roundRectPath(ctx, ix - 2, y0 - 1, tw, 15, 3);
        ctx.fill();
        ctx.fillStyle = chip.color;
        ctx.fillText(chip.label, ix + 1, y0 + 1.5);
        ix += tw + 5;
      }
    }

    ctx.restore();
  }

  /* ------------------------------------------------------------------------ */
  /*                           Drawing Renderers                              */
  /* ------------------------------------------------------------------------ */

  private pointToXY(pt: DrawingPoint, bars: Bar[]): { x: number; y: number } {
    return {
      x: this.indexToX(this.timeToIndex(pt.time, bars)),
      y: this.priceToY(pt.price),
    };
  }

  private getPositionLevels(drw: ChartDrawing): { entry: number; stop: number; target: number } {
    const p1 = drw.points[0]?.price ?? 0;
    const p2 = drw.points[1]?.price ?? p1;
    if (drw.entryPrice !== undefined && drw.stopPrice !== undefined && drw.targetPrice !== undefined) {
      return { entry: drw.entryPrice, stop: drw.stopPrice, target: drw.targetPrice };
    }
    const isLong = drw.type === 'longPos';
    const diff = Math.abs(p2 - p1) || Math.max(this.decimals >= 4 ? 0.002 : 1, Math.abs(p1) * 0.0025);
    if (isLong) {
      if (p2 >= p1) {
        return { entry: p1, target: p1 + diff, stop: p1 - diff * 0.5 };
      }
      return { entry: p1, stop: p1 - diff, target: p1 + diff * 2 };
    }
    if (p2 <= p1) {
      return { entry: p1, target: p1 - diff, stop: p1 + diff * 0.5 };
    }
    return { entry: p1, stop: p1 + diff, target: p1 - diff * 2 };
  }

  private drawSingleDrawing(
    ctx: CanvasRenderingContext2D,
    p: Palette,
    drw: ChartDrawing,
    bars: Bar[],
    highlighted: boolean,
    isDraft = false,
  ): void {
    if (drw.points.length === 0) return;
    const L = this.layout;
    const stroke = highlighted ? p.eraseHighlight : drw.color ?? p.drawingDefault;
    const a = this.pointToXY(drw.points[0], bars);
    const b = drw.points[1] ? this.pointToXY(drw.points[1], bars) : a;

    ctx.save();
    if (isDraft) ctx.globalAlpha = 0.85;

    switch (drw.type) {
      case 'hline': {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = highlighted ? 2.4 : 1.5;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(L.plotLeft, a.y);
        ctx.lineTo(L.plotLeft + L.plotWidth, a.y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (drw.label || drw.text) {
          ctx.font = `600 10.5px ${FONT_SANS}`;
          ctx.fillStyle = stroke;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(drw.label ?? drw.text ?? '', L.plotLeft + 10, a.y - 4);
        }
        break;
      }

      case 'trendline': {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = highlighted ? 2.6 : 1.9;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        this.drawAnchorDot(ctx, a.x, a.y, stroke, p.bg);
        this.drawAnchorDot(ctx, b.x, b.y, stroke, p.bg);
        break;
      }

      case 'ray': {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        let ex = L.plotLeft + L.plotWidth;
        let ey = a.y;
        if (len > 1) {
          const farDist = Math.max(
            Math.hypot(a.x, a.y),
            Math.hypot(L.width - a.x, a.y),
            Math.hypot(a.x, L.height - a.y),
            Math.hypot(L.width - a.x, L.height - a.y),
          );
          const scale = (farDist + 16) / len;
          ex = a.x + dx * scale;
          ey = a.y + dy * scale;
        }
        ctx.strokeStyle = stroke;
        ctx.lineWidth = highlighted ? 2.6 : 1.9;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        this.drawAnchorDot(ctx, a.x, a.y, stroke, p.bg);
        this.drawAnchorDot(ctx, b.x, b.y, stroke, p.bg);
        break;
      }

      case 'rect': {
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const w = Math.max(4, Math.abs(b.x - a.x));
        const h = Math.max(4, Math.abs(b.y - a.y));
        ctx.fillStyle = highlighted ? 'rgba(239,68,68,0.18)' : 'rgba(91,74,246,0.13)';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = stroke;
        ctx.lineWidth = highlighted ? 2.2 : 1.3;
        ctx.strokeRect(x, y, w, h);
        // Subtle dashed midpoint
        ctx.setLineDash([4, 4]);
        ctx.globalAlpha = 0.55;
        ctx.beginPath();
        ctx.moveTo(x, y + h / 2);
        ctx.lineTo(x + w, y + h / 2);
        ctx.stroke();
        break;
      }

      case 'fib': {
        const xLeft = Math.min(a.x, b.x);
        const xRight = Math.max(a.x, b.x, xLeft + 60);
        const pHigh = drw.points[0].price;
        const pLow = drw.points[1]?.price ?? pHigh;
        const diff = pLow - pHigh;
        const boxW = xRight - xLeft;

        // Soft alternating shaded level zones
        for (let i = 0; i < FIB_LEVELS.length - 1; i += 1) {
          const y1 = this.priceToY(pHigh + diff * FIB_LEVELS[i].ratio);
          const y2 = this.priceToY(pHigh + diff * FIB_LEVELS[i + 1].ratio);
          ctx.fillStyle = highlighted ? 'rgba(239,68,68,0.12)' : FIB_LEVELS[i].fill;
          ctx.fillRect(xLeft, Math.min(y1, y2), boxW, Math.abs(y2 - y1));
        }

        // Level lines + right labels
        ctx.font = `600 10px ${FONT_MONO}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        for (const lvl of FIB_LEVELS) {
          const price = pHigh + diff * lvl.ratio;
          const y = Math.round(this.priceToY(price)) + 0.5;
          ctx.strokeStyle = highlighted ? p.eraseHighlight : lvl.color;
          ctx.lineWidth = lvl.ratio === 0 || lvl.ratio === 1 || lvl.ratio === 0.618 ? 1.5 : 1;
          ctx.beginPath();
          ctx.moveTo(xLeft, y);
          ctx.lineTo(xRight, y);
          ctx.stroke();

          ctx.fillStyle = highlighted ? p.eraseHighlight : lvl.color;
          ctx.fillText(`${lvl.ratio.toFixed(3)} (${this.formatPrice(price)})`, xLeft + 6, y - 2);
        }

        // Diagonal anchor line
        ctx.strokeStyle = highlighted ? p.eraseHighlight : p.legendMuted;
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        break;
      }

      case 'longPos':
      case 'shortPos': {
        const isLong = drw.type === 'longPos';
        const { entry, stop, target } = this.getPositionLevels(drw);
        const x1 = Math.min(a.x, b.x);
        const x2 = Math.max(a.x, b.x, x1 + 88);
        const w = x2 - x1;

        const yEntry = this.priceToY(entry);
        const yTarget = this.priceToY(target);
        const yStop = this.priceToY(stop);

        const risk = Math.max(1e-8, Math.abs(entry - stop));
        const reward = Math.abs(target - entry);
        const rr = reward / risk;
        const absEntry = Math.abs(entry);
        const rewardPct = absEntry !== 0 ? (reward / absEntry) * 100 : 0;
        const riskPct = absEntry !== 0 ? (risk / absEntry) * 100 : 0;

        // Profit target translucent green box
        const winTop = Math.min(yEntry, yTarget);
        const winH = Math.max(2, Math.abs(yTarget - yEntry));
        ctx.fillStyle = highlighted ? 'rgba(239,68,68,0.16)' : p.longWinFill;
        ctx.fillRect(x1, winTop, w, winH);
        ctx.strokeStyle = highlighted ? p.eraseHighlight : p.longWinStroke;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(x1, winTop, w, winH);

        // Stop loss translucent coral box
        const lossTop = Math.min(yEntry, yStop);
        const lossH = Math.max(2, Math.abs(yStop - yEntry));
        ctx.fillStyle = highlighted ? 'rgba(239,68,68,0.22)' : p.longLossFill;
        ctx.fillRect(x1, lossTop, w, lossH);
        ctx.strokeStyle = highlighted ? p.eraseHighlight : p.longLossStroke;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(x1, lossTop, w, lossH);

        // Bold entry baseline
        ctx.strokeStyle = p.legendText;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x1, yEntry);
        ctx.lineTo(x2, yEntry);
        ctx.stroke();

        // Target & Stop micro-labels
        ctx.font = `600 9.5px ${FONT_MONO}`;
        ctx.textAlign = 'left';
        ctx.fillStyle = p.longWinStroke;
        ctx.textBaseline = isLong ? 'top' : 'bottom';
        ctx.fillText(
          `TP ${this.formatPrice(target)} (+${rewardPct.toFixed(2)}%)`,
          x1 + 5,
          isLong ? winTop + 3 : winTop + winH - 3,
        );

        ctx.fillStyle = p.longLossStroke;
        ctx.textBaseline = isLong ? 'bottom' : 'top';
        ctx.fillText(
          `SL ${this.formatPrice(stop)} (-${riskPct.toFixed(2)}%)`,
          x1 + 5,
          isLong ? lossTop + lossH - 3 : lossTop + 3,
        );

        // Center Risk:Reward badge pill
        const badgeText = `${isLong ? 'LONG' : 'SHORT'}  R:R 1:${rr.toFixed(2)}`;
        ctx.font = `700 10px ${FONT_MONO}`;
        const bw = ctx.measureText(badgeText).width + 14;
        const bh = 19;
        const bx = x1 + w / 2 - bw / 2;
        const by = yEntry - bh / 2;

        ctx.fillStyle = highlighted ? p.eraseHighlight : isLong ? p.longWinStroke : p.longLossStroke;
        roundRectPath(ctx, bx, by, bw, bh, 4);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, bx + bw / 2, yEntry + 0.5);
        break;
      }

      case 'text': {
        const content = drw.text ?? drw.label ?? 'Note';
        ctx.font = `600 11.5px ${FONT_SANS}`;
        const tw = ctx.measureText(content).width;
        const pw = tw + 14;
        const ph = 22;
        ctx.fillStyle = highlighted ? p.eraseHighlight : p.pillBg;
        roundRectPath(ctx, a.x, a.y - ph / 2, pw, ph, 5);
        ctx.fill();
        ctx.fillStyle = p.pillText;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(content, a.x + 7, a.y + 0.5);
        break;
      }
    }

    ctx.restore();
  }

  private drawAnchorDot(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    color: string,
    bg: string,
  ): void {
    ctx.save();
    ctx.fillStyle = bg;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(x, y, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private hitTestDrawings(x: number, y: number, bars: Bar[]): ChartDrawing | null {
    const tol = 9;
    for (let i = this.drawings.length - 1; i >= 0; i -= 1) {
      const drw = this.drawings[i];
      if (drw.locked || drw.points.length === 0) continue;
      const a = this.pointToXY(drw.points[0], bars);
      const b = drw.points[1] ? this.pointToXY(drw.points[1], bars) : a;

      switch (drw.type) {
        case 'hline':
          if (Math.abs(y - a.y) <= tol) return drw;
          break;
        case 'trendline':
          if (distToSegment(x, y, a.x, a.y, b.x, b.y) <= tol) return drw;
          break;
        case 'ray':
          if (distToRay(x, y, a.x, a.y, b.x, b.y) <= tol) return drw;
          break;
        case 'rect': {
          const minX = Math.min(a.x, b.x) - 4;
          const maxX = Math.max(a.x, b.x) + 4;
          const minY = Math.min(a.y, b.y) - 4;
          const maxY = Math.max(a.y, b.y) + 4;
          if (x >= minX && x <= maxX && y >= minY && y <= maxY) return drw;
          break;
        }
        case 'fib': {
          const minX = Math.min(a.x, b.x) - 4;
          const maxX = Math.max(a.x, b.x, minX + 64) + 4;
          const minY = Math.min(a.y, b.y) - 6;
          const maxY = Math.max(a.y, b.y) + 6;
          if (x >= minX && x <= maxX && y >= minY && y <= maxY) return drw;
          break;
        }
        case 'longPos':
        case 'shortPos': {
          const { entry, stop, target } = this.getPositionLevels(drw);
          const yEntry = this.priceToY(entry);
          const yStop = this.priceToY(stop);
          const yTarget = this.priceToY(target);
          const minX = Math.min(a.x, b.x) - 4;
          const maxX = Math.max(a.x, b.x, minX + 92) + 4;
          const minY = Math.min(yEntry, yStop, yTarget) - 6;
          const maxY = Math.max(yEntry, yStop, yTarget) + 6;
          if (x >= minX && x <= maxX && y >= minY && y <= maxY) return drw;
          break;
        }
        case 'text': {
          const content = drw.text ?? drw.label ?? 'Note';
          this.ctx.save();
          this.ctx.font = `600 11.5px ${FONT_SANS}`;
          const tw = this.ctx.measureText(content).width;
          this.ctx.restore();
          const pw = tw + 14;
          if (x >= a.x - 4 && x <= a.x + pw + 4 && y >= a.y - 14 && y <= a.y + 14) return drw;
          break;
        }
      }
    }
    return null;
  }

  /* ------------------------------------------------------------------------ */
  /*                       Pointer, Wheel & Keyboard Events                   */
  /* ------------------------------------------------------------------------ */

  private getLocalXY(ev: MouseEvent | WheelEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  private openTextInput(x: number, y: number, pt: DrawingPoint): void {
    this.closeTextInput();
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = 'Add note...';
    Object.assign(input.style, {
      position: 'absolute',
      left: `${clamp(x, 8, Math.max(8, this.layout.plotWidth - 150))}px`,
      top: `${clamp(y - 14, 8, Math.max(8, this.layout.priceHeight - 30))}px`,
      width: '148px',
      padding: '4px 8px',
      fontSize: '12px',
      fontFamily: FONT_SANS,
      fontWeight: '600',
      borderRadius: '6px',
      border: `1.5px solid ${this.palette.drawingDefault}`,
      background: this.palette.bg,
      color: this.palette.legendText,
      boxShadow: '0 6px 18px rgba(15, 23, 42, 0.18)',
      outline: 'none',
      zIndex: '20',
    });

    let committed = false;
    const commit = () => {
      if (committed) return;
      committed = true;
      const val = input.value.trim();
      this.closeTextInput();
      if (val) {
        this.drawings.push({
          id: nextDrawingId('text'),
          type: 'text',
          points: [pt],
          text: val,
          color: this.palette.pillBg,
        });
        this.options.onDrawingsChange?.(this.getDrawings());
        this.scheduleRender();
      }
    };

    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') commit();
      else if (e.key === 'Escape') {
        committed = true;
        this.closeTextInput();
      }
    });
    input.addEventListener('blur', commit);

    this.container.appendChild(input);
    this.textInputEl = input;
    this.textInputBlurHandler = commit;
    this.textInputFocusTimer = setTimeout(() => {
      this.textInputFocusTimer = null;
      if (!this.destroyed && this.textInputEl === input) {
        input.focus();
      }
    }, 0);
  }

  private closeTextInput(): void {
    if (this.textInputFocusTimer !== null) {
      clearTimeout(this.textInputFocusTimer);
      this.textInputFocusTimer = null;
    }
    if (this.textInputEl) {
      if (this.textInputBlurHandler) {
        this.textInputEl.removeEventListener('blur', this.textInputBlurHandler);
        this.textInputBlurHandler = null;
      }
      this.textInputEl.remove();
      this.textInputEl = null;
    }
  }

  private emitCrosshairClear(): void {
    if (!this.crosshairActive) return;
    this.crosshairActive = false;
    this.options.onCrosshairMove?.({ bar: null, index: -1, price: NaN, time: 0, x: -1, y: -1 });
  }

  private clampViewEnd(viewEnd: number, barsLength: number): number {
    if (barsLength <= 0) return viewEnd;
    const maxEnd = barsLength + Math.max(25, Math.round((this.layout.plotWidth / this.barSpacing) * 0.7));
    const minEnd = Math.min(barsLength - 1, 5);
    return clamp(viewEnd, minEnd, maxEnd);
  }

  private onMouseDown(ev: MouseEvent): void {
    if (ev.button !== 0) return;
    const { x, y } = this.getLocalXY(ev);
    const L = this.layout;
    const bars = this.getVisibleBars();
    if (bars.length === 0) return;

    // Right price axis vertical drag-to-scale
    if (x >= L.axisLeft && y <= L.priceHeight) {
      this.isScalingY = true;
      this.dragStartY = y;
      this.dragStartYZoom = this.yZoomFactor;
      this.pointerX = null;
      this.pointerY = null;
      this.emitCrosshairClear();
      this.updateCursor();
      this.scheduleRender();
      return;
    }

    if (x > L.plotWidth || y > L.priceHeight) return;

    const pt: DrawingPoint = {
      time: this.indexToTime(Math.round(this.xToIndex(x)), bars),
      price: Number(this.yToPrice(y).toFixed(this.decimals + 1)),
    };

    if (this.tool === 'cursor') {
      this.isPanning = true;
      this.movedDuringDrag = false;
      this.dragStartX = x;
      this.dragStartViewEnd = this.viewEndIndex;
      this.pointerX = null;
      this.pointerY = null;
      this.emitCrosshairClear();
      this.updateCursor();
      this.scheduleRender();
      return;
    }

    if (this.tool === 'erase') {
      const hit = this.hitTestDrawings(x, y, bars);
      if (hit) {
        this.drawings = this.drawings.filter((d) => d.id !== hit.id);
        this.hoveredDrawingId = null;
        this.options.onDrawingsChange?.(this.getDrawings());
        this.scheduleRender();
      }
      return;
    }

    if (this.tool === 'hline') {
      this.drawings.push({
        id: nextDrawingId('hline'),
        type: 'hline',
        points: [pt],
        color: this.palette.drawingDefault,
      });
      this.options.onDrawingsChange?.(this.getDrawings());
      this.scheduleRender();
      return;
    }

    if (this.tool === 'text') {
      this.openTextInput(x, y, pt);
      return;
    }

    // Two-point drawing tools (trendline, ray, fib, rect, longPos, shortPos)
    if (this.draftDrawing && !this.isDraggingDraft) {
      // Second click completes click-move-click placement
      this.finalizeDraft(pt);
      return;
    }

    this.draftDrawing = {
      id: nextDrawingId(this.tool),
      type: this.tool,
      points: [pt, { ...pt }],
      color:
        this.tool === 'longPos'
          ? this.palette.up
          : this.tool === 'shortPos'
            ? this.palette.down
            : this.palette.drawingDefault,
    };
    this.isDraggingDraft = true;
    this.dragStartX = x;
    this.dragStartY = y;
    this.scheduleRender();
  }

  private finalizeDraft(endPt: DrawingPoint): void {
    if (!this.draftDrawing) return;
    const finalized: ChartDrawing = {
      ...this.draftDrawing,
      points: [this.draftDrawing.points[0], endPt],
    };
    if (finalized.type === 'longPos' || finalized.type === 'shortPos') {
      const lvls = this.getPositionLevels(finalized);
      finalized.entryPrice = Number(lvls.entry.toFixed(this.decimals + 1));
      finalized.stopPrice = Number(lvls.stop.toFixed(this.decimals + 1));
      finalized.targetPrice = Number(lvls.target.toFixed(this.decimals + 1));
    }
    this.drawings.push(finalized);
    this.draftDrawing = null;
    this.isDraggingDraft = false;
    this.options.onDrawingsChange?.(this.getDrawings());
    this.scheduleRender();
  }

  private onMouseMove(ev: MouseEvent): void {
    if (this.destroyed) return;
    const { x, y } = this.getLocalXY(ev);
    const L = this.layout;
    const bars = this.getVisibleBars();

    if (this.isScalingY) {
      const dy = y - this.dragStartY;
      this.yZoomFactor = clamp(this.dragStartYZoom * Math.exp(-dy * 0.008), 0.25, 6);
      this.pointerX = null;
      this.pointerY = null;
      this.emitCrosshairClear();
      this.scheduleRender();
      return;
    }

    if (this.isPanning) {
      const dx = x - this.dragStartX;
      if (Math.abs(dx) > 4) this.movedDuringDrag = true;
      const barDelta = dx / this.barSpacing;
      this.viewEndIndex = this.clampViewEnd(this.dragStartViewEnd - barDelta, bars.length);
      this.pointerX = null;
      this.pointerY = null;
      this.emitCrosshairClear();
      this.scheduleRender();
      return;
    }

    // Track pointer inside canvas bounds for crosshair & draft preview
    const inside = x >= 0 && x <= L.width && y >= 0 && y <= L.height;
    if (!inside && !this.draftDrawing) {
      this.emitCrosshairClear();
      return;
    }

    this.pointerX = x;
    this.pointerY = y;

    if (bars.length > 0 && this.draftDrawing && y <= L.priceHeight) {
      const pt: DrawingPoint = {
        time: this.indexToTime(Math.round(this.xToIndex(clamp(x, 0, L.plotWidth))), bars),
        price: Number(this.yToPrice(clamp(y, 0, L.priceHeight)).toFixed(this.decimals + 1)),
      };
      this.draftDrawing.points[1] = pt;
      this.scheduleRender();
    } else if (this.tool === 'erase' && bars.length > 0) {
      const hit = this.hitTestDrawings(x, y, bars);
      const nextId = hit?.id ?? null;
      if (nextId !== this.hoveredDrawingId) {
        this.hoveredDrawingId = nextId;
        this.updateCursor();
      }
      this.scheduleRender();
    } else {
      this.scheduleRender();
    }

    // Emit crosshair callback (avoid bogus extrapolated price in RSI pane; clear on axes)
    const inPlot =
      bars.length > 0 &&
      x >= L.plotLeft &&
      x <= L.plotLeft + L.plotWidth &&
      y >= L.plotTop &&
      y <= L.timeAxisTop;
    if (inPlot) {
      this.crosshairActive = true;
      if (this.options.onCrosshairMove) {
        const idx = clamp(Math.round(this.xToIndex(x)), 0, bars.length - 1);
        const price = y <= L.priceHeight ? this.yToPrice(y) : NaN;
        this.options.onCrosshairMove({
          bar: bars[idx] ?? null,
          index: idx,
          price,
          time: this.indexToTime(idx, bars),
          x,
          y,
        });
      }
    } else {
      this.emitCrosshairClear();
    }
  }

  private onMouseUp(ev: MouseEvent): void {
    const { x, y } = this.getLocalXY(ev);
    const bars = this.getVisibleBars();

    if (this.isScalingY) {
      this.isScalingY = false;
      this.updateCursor();
      return;
    }

    if (this.isPanning) {
      this.isPanning = false;
      this.updateCursor();
      if (!this.movedDuringDrag && bars.length > 0 && x <= this.layout.plotWidth && y <= this.layout.priceHeight) {
        const idx = clamp(Math.round(this.xToIndex(x)), 0, bars.length - 1);
        this.options.onBarClick?.(bars[idx], idx);
      }
      return;
    }

    if (this.isDraggingDraft && this.draftDrawing && bars.length > 0) {
      const dist = Math.hypot(x - this.dragStartX, y - this.dragStartY);
      if (dist > 6) {
        const endPt: DrawingPoint = {
          time: this.indexToTime(Math.round(this.xToIndex(clamp(x, 0, this.layout.plotWidth))), bars),
          price: Number(this.yToPrice(clamp(y, 0, this.layout.priceHeight)).toFixed(this.decimals + 1)),
        };
        this.finalizeDraft(endPt);
      } else {
        // Stay in click-move-click mode until second click
        this.isDraggingDraft = false;
      }
    }
  }

  private onMouseLeave(): void {
    if (this.isPanning || this.isScalingY) return;
    this.pointerX = null;
    this.pointerY = null;
    this.hoveredDrawingId = null;
    this.crosshairActive = false;
    this.options.onCrosshairMove?.({ bar: null, index: -1, price: NaN, time: 0, x: -1, y: -1 });
    this.scheduleRender();
  }

  private onWheel(ev: WheelEvent): void {
    ev.preventDefault();
    const { x } = this.getLocalXY(ev);
    const factor = ev.deltaY < 0 ? 1.14 : 0.87;
    this.zoomAroundX(clamp(x, 0, this.layout.plotWidth), factor);
  }

  private zoomAroundX(anchorX: number, factor: number): void {
    const minSpacing = this.options.minBarSpacing ?? 2;
    const maxSpacing = this.options.maxBarSpacing ?? 44;
    const anchorIdx = this.xToIndex(anchorX);
    this.barSpacing = clamp(this.barSpacing * factor, minSpacing, maxSpacing);
    const rightEdge = this.layout.plotLeft + this.layout.plotWidth;
    const nextViewEnd = anchorIdx + (rightEdge - anchorX) / this.barSpacing;
    const bars = this.getVisibleBars();
    this.viewEndIndex = bars.length > 0 ? this.clampViewEnd(nextViewEnd, bars.length) : nextViewEnd;
    this.scheduleRender();
  }

  private onDoubleClick(ev: MouseEvent): void {
    const { x } = this.getLocalXY(ev);
    if (x >= this.layout.axisLeft) {
      this.yZoomFactor = 1;
      this.scheduleRender();
    } else if (this.tool === 'cursor') {
      this.resetView();
    }
  }

  private onKeyDown(ev: KeyboardEvent): void {
    if (ev.key === 'Escape' && (this.draftDrawing || this.textInputEl)) {
      this.draftDrawing = null;
      this.isDraggingDraft = false;
      this.closeTextInput();
      this.scheduleRender();
    }
  }
}
