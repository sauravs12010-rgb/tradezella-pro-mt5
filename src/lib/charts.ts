/**
 * TradeZella Pro — Zero-Dependency Vector SVG Analytics Charting Library
 *
 * Pure TypeScript SVG visualization engine engineered for instant offline
 * bundling (`bun build` / Vite) with automatic light/dark theme switching via
 * CSS custom properties, `tabular-nums` alignment, responsive `ResizeObserver`
 * sizing, and a shared viewport-clamped floating tooltip portal.
 */

/* -------------------------------------------------------------------------- */
/*                                Public Types                                */
/* -------------------------------------------------------------------------- */

/** Returned by container-rendering charts for optional manual cleanup. */
export interface ChartHandle {
  destroy(): void;
}

/** Zella Score 6-axis breakdown (0..100 each), structurally compatible with `ZellaScoreComponents`. */
export interface ZellaScoreComponentsInput {
  winRateScore: number;
  profitFactorScore: number;
  avgWinLossScore: number;
  recoveryFactorScore: number;
  maxDrawdownScore: number;
  consistencyScore: number;
}

export interface ZellaRadarOptions {
  /** Chart height in pixels (excluding bottom progress bar). Defaults to 220. */
  height?: number;
  /** Show the horizontal red-to-green gradient Zella Score bar below the radar. Defaults to true. */
  showBar?: boolean;
  /** Optional custom score tier label override. */
  gradeLabel?: string;
  /** Optional compact styling for narrow dashboard cards. */
  compact?: boolean;
  /** Override axis labels if desired. */
  labels?: Partial<Record<keyof ZellaScoreComponentsInput, string>>;
}

export interface AreaPoint {
  label: string;
  value: number;
  tooltipLines?: string[];
}

export interface AreaChartOptions {
  /** Height in pixels. Defaults to 220. */
  height?: number;
  /** Line interpolation style. Defaults to 'smooth'. */
  curve?: 'smooth' | 'linear' | 'step';
  /** Format Y-axis ticks and tooltip values. Defaults to currency-like numeric formatting. */
  valueFormatter?: (value: number) => string;
  /** Compact Y-axis tick formatter. Defaults to valueFormatter or compact number. */
  yTickFormatter?: (value: number) => string;
  /** Override stroke color (disables automatic green/red zero-split). */
  strokeColor?: string;
  /** Override fill color tint when strokeColor is set. */
  fillColor?: string;
  /** Stroke width in px. Defaults to 2. */
  strokeWidth?: number;
  /** Render horizontal gridlines. Defaults to true. */
  showGrid?: boolean;
  /** Render dashed zero baseline when 0 is in range. Defaults to true. */
  showZeroLine?: boolean;
  /** Render X and Y axes. Defaults to true. */
  showAxes?: boolean;
  /** Render interactive crosshair & dots on hover. Defaults to true. */
  interactive?: boolean;
  /** Force Y minimum. */
  yMin?: number;
  /** Force Y maximum. */
  yMax?: number;
  /** Invert area fill to attach to zero from below (useful for drawdown curves). */
  drawdownMode?: boolean;
  /** Empty state message. */
  emptyMessage?: string;
  /** Optional chart padding overrides. */
  padding?: Partial<{ top: number; right: number; bottom: number; left: number }>;
}

export interface BarPoint {
  label: string;
  value: number;
  secondary?: string | number;
  tooltipLines?: string[];
  color?: string;
}

export interface BarChartOptions {
  /** Height in pixels. Defaults to 220. */
  height?: number;
  /** Value formatter for tooltip and ticks. */
  valueFormatter?: (value: number) => string;
  /** Compact Y-axis tick formatter. */
  yTickFormatter?: (value: number) => string;
  /** Optional label prefix for `bar.secondary` tooltip lines when `tooltipLines` is omitted. */
  secondaryLabel?: string;
  /** Show horizontal gridlines. Defaults to true. */
  showGrid?: boolean;
  /** Show X and Y axis labels. Defaults to true. */
  showAxes?: boolean;
  /** Maximum bar width in px. Defaults to 36. */
  maxBarWidth?: number;
  /** Corner radius on outer tip of bars. Defaults to 4. */
  radius?: number;
  /** Empty state message. */
  emptyMessage?: string;
  /** Optional padding overrides. */
  padding?: Partial<{ top: number; right: number; bottom: number; left: number }>;
}

export interface ComboPoint {
  label: string;
  barValue: number;
  lineValue: number;
  tooltipLines?: string[];
}

export interface ComboChartOptions {
  /** Height in pixels. Defaults to 240. */
  height?: number;
  /** Formatter for daily bar values. */
  barFormatter?: (value: number) => string;
  /** Formatter for cumulative line values. */
  lineFormatter?: (value: number) => string;
  /** Compact left Y-axis tick formatter for bar values. Falls back to barFormatter or defaultCompactFmt. */
  barTickFormatter?: (value: number) => string;
  /** Compact right Y-axis tick formatter for line values. Falls back to lineFormatter or defaultCompactFmt. */
  lineTickFormatter?: (value: number) => string;
  /** Label for bar series in tooltip & legend. Defaults to 'Daily P&L'. */
  barLabel?: string;
  /** Label for line series in tooltip & legend. Defaults to 'Cumulative'. */
  lineLabel?: string;
  /** Line stroke color. Defaults to var(--brand). */
  lineColor?: string;
  /** Show legend row at top. Defaults to true. */
  showLegend?: boolean;
  /** Empty state message. */
  emptyMessage?: string;
}

export interface WinRateGaugeOptions {
  /** Width in pixels (optional; responsive to container by default). */
  width?: number;
  /** Height in pixels. Defaults to 132 (or 68 when compact). */
  height?: number;
  /** Compact KPI-card mode (hides bottom pill bar unless requested). */
  compact?: boolean;
  /** Center subtitle below the percentage. Defaults to 'Win Rate'. */
  label?: string;
  /** Optional raw counts displayed below the arc. */
  counts?: { wins: number; losses: number; be: number };
  /** Show legend pills under the arc. Defaults to !compact. */
  showLegend?: boolean;
  /** Stroke width of the arc. Defaults to 13 (or 9 when compact). */
  thickness?: number;
}

export interface AvgWinLossOptions {
  /** Format dollar/R/unit numbers. */
  valueFormatter?: (value: number) => string;
  /** Compact KPI-card styling. */
  compact?: boolean;
  /** Labels for left and right segments. */
  winTitle?: string;
  lossTitle?: string;
  /** Show headline ratio row. Defaults to true. */
  showHeader?: boolean;
  /** Show value labels below bar. Defaults to true. */
  showValues?: boolean;
}

export interface ScatterPoint {
  x: number;
  y: number;
  label: string;
  color?: string;
  r?: number;
  tooltipLines?: string[];
}

export interface ScatterChartOptions {
  /** Height in pixels. Defaults to 240. */
  height?: number;
  /** X-axis tick & tooltip formatter. */
  xFormatter?: (x: number) => string;
  /** Y-axis tick & tooltip formatter. */
  yFormatter?: (y: number) => string;
  /** Explicit X-axis tick positions. */
  xTicks?: number[];
  /** Explicit X-axis lower bound. */
  xMin?: number;
  /** Explicit X-axis upper bound. */
  xMax?: number;
  /** Explicit Y-axis lower bound. */
  yMin?: number;
  /** Explicit Y-axis upper bound. */
  yMax?: number;
  /** X-axis caption. */
  xLabel?: string;
  /** Y-axis caption. */
  yLabel?: string;
  /** Highlight vertical line at x=0 when in range. Defaults to false. */
  showXZeroLine?: boolean;
  /** Highlight horizontal line at y=0 when in range. Defaults to true. */
  showYZeroLine?: boolean;
  /** Default dot radius. Defaults to 5.5. */
  defaultRadius?: number;
  /** Empty state message. */
  emptyMessage?: string;
  /** Optional click callback. */
  onPointClick?: (point: ScatterPoint, index: number) => void;
}

export interface HorizontalBarItem {
  label: string;
  value: number;
  secondary?: string;
  color?: string;
  tooltipLines?: string[];
}

export interface HorizontalBarOptions {
  /** Formatter for the primary numeric readout. */
  valueFormatter?: (value: number) => string;
  /** Maximum items to display (shows all when omitted). */
  maxItems?: number;
  /** Bar thickness in px. Defaults to 10. */
  barHeight?: number;
  /** Force left-aligned positive bars even if values are negative (using abs magnitude). */
  absoluteMode?: boolean;
  /** Show empty state message. */
  emptyMessage?: string;
  /** Optional click callback. */
  onItemClick?: (item: HorizontalBarItem, index: number) => void;
}

export interface ProgressHeatmapCell {
  date: string;
  score: number;
  label: string;
  /** Intensity bucket 0..4 (0 = inactive/missed, 4 = full adherence). */
  colorLevel: number;
}

export interface ProgressHeatmapOptions {
  /** Number of rows (defaults to 7 for weekday grid). */
  rows?: number;
  /** Square cell size in px. Defaults to 13. */
  cellSize?: number;
  /** Gap between cells in px. Defaults to 3. */
  gap?: number;
  /** Show legend footer. Defaults to true. */
  showLegend?: boolean;
  /** Show weekday labels on the left. Defaults to true when rows === 7. */
  showDayLabels?: boolean;
  /** Optional click callback. */
  onCellClick?: (cell: ProgressHeatmapCell) => void;
}

export interface YearlyHeatmapDay {
  date: string; // YYYY-MM-DD
  pnl: number;
  trades: number;
}

export interface YearlyHeatmapOptions {
  /** Square cell size in px. Defaults to 11. */
  cellSize?: number;
  /** Gap between squares in px. Defaults to 2.5. */
  gap?: number;
  /** Formatter for P&L readout in tooltip. */
  valueFormatter?: (value: number) => string;
  /** Show legend row. Defaults to true. */
  showLegend?: boolean;
  /** Optional click handler for navigating to a day journal. */
  onDayClick?: (day: YearlyHeatmapDay) => void;
}

export interface ZellaScaleOptions {
  /** Compact inline bar for Trades table cells. Defaults to false. */
  compact?: boolean;
  /** Show header captions and captured efficiency metric. Defaults to !compact. */
  showDetails?: boolean;
  /** Track height in px. Defaults to 10 (6 when compact). */
  trackHeight?: number;
}

export interface DualBarRow {
  label: string;
  winVal: number;
  lossVal: number;
  winLabel: string;
  lossLabel: string;
}

export interface DualBarComparisonOptions {
  /** Left header label. Defaults to 'Losses'. */
  lossHeader?: string;
  /** Right header label. Defaults to 'Wins'. */
  winHeader?: string;
  /** Bar thickness in px. Defaults to 9. */
  barHeight?: number;
}

/* -------------------------------------------------------------------------- */
/*                      Internal Registry, Colors & Tooltip                   */
/* -------------------------------------------------------------------------- */

const SVG_NS = 'http://www.w3.org/2000/svg';
const cleanupRegistry = new WeakMap<HTMLElement, () => void>();
let uidSeq = 0;

function nextId(prefix: string): string {
  uidSeq += 1;
  return `tz-${prefix}-${uidSeq}`;
}

/**
 * Escapes HTML special characters to prevent XSS in tooltip templates.
 */
export function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Reads a CSS custom property value from the given element (or document root).
 */
export function resolveCssVar(name: string, fallback: string, el?: HTMLElement | null): string {
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return fallback;
  const target = el ?? document.documentElement;
  const val = getComputedStyle(target).getPropertyValue(name).trim();
  return val || fallback;
}

const SAFE_HEX_RE = /^#[0-9a-fA-F]{3,8}$/;
const SAFE_NAMED_COLOR_RE = /^[a-zA-Z]{2,32}$/;
const SAFE_FUNC_COLOR_RE =
  /^(?:rgba?|hsla?)\(\s*[\d.+\-]+%?(?:[\s,]+[\d.+\-]+(?:%|deg|rad|grad|turn)?){2}(?:\s*[,/]\s*[\d.+\-]+%?)?\s*\)$/;
const SAFE_VAR_NAME_RE = /^--[a-zA-Z0-9_-]+$/;

function safeCssColor(color: string | undefined, fallback: string): string {
  if (!color || typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  if (
    SAFE_HEX_RE.test(trimmed) ||
    SAFE_NAMED_COLOR_RE.test(trimmed) ||
    SAFE_FUNC_COLOR_RE.test(trimmed)
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('var(') && trimmed.endsWith(')')) {
    const inner = trimmed.slice(4, -1);
    const commaIdx = inner.indexOf(',');
    if (commaIdx === -1) {
      if (SAFE_VAR_NAME_RE.test(inner.trim())) return trimmed;
    } else {
      const name = inner.slice(0, commaIdx).trim();
      const fb = inner.slice(commaIdx + 1).trim();
      if (
        SAFE_VAR_NAME_RE.test(name) &&
        (SAFE_HEX_RE.test(fb) || SAFE_NAMED_COLOR_RE.test(fb) || SAFE_FUNC_COLOR_RE.test(fb))
      ) {
        return trimmed;
      }
    }
  }
  return fallback;
}

function registerCleanup(container: HTMLElement, fn: () => void): void {
  const prev = cleanupRegistry.get(container);
  if (prev) prev();
  cleanupRegistry.set(container, fn);
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number | undefined> = {},
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined) el.setAttribute(k, String(v));
  }
  return el;
}

function defaultNumberFmt(value: number): string {
  const abs = Math.abs(value);
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  if (abs >= 1_000) return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function defaultCompactFmt(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs === 0) return '$0';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}K`;
  return `${sign}$${abs.toFixed(abs >= 100 ? 0 : 1)}`;
}

/* --------------------- Shared Floating Tooltip Portal --------------------- */

let tooltipEl: HTMLDivElement | null = null;

function applyTooltipBaseStyles(div: HTMLDivElement): void {
  Object.assign(div.style, {
    position: 'fixed',
    top: '0px',
    left: '0px',
    zIndex: '9999',
    pointerEvents: 'none',
    opacity: '0',
    transform: 'translate3d(-9999px, -9999px, 0)',
    transition: 'opacity 110ms ease',
    background: 'var(--bg-elevated, #ffffff)',
    color: 'var(--text-primary, #111827)',
    border: '1px solid var(--border, #e5e7eb)',
    borderRadius: '8px',
    padding: '8px 11px',
    boxShadow: 'var(--shadow-lg, 0 12px 28px rgba(16, 24, 40, 0.14))',
    fontFamily: "var(--font-sans, 'Inter', -apple-system, BlinkMacSystemFont, sans-serif)",
    fontSize: '12px',
    lineHeight: '1.45',
    fontVariantNumeric: 'tabular-nums',
    maxWidth: '280px',
    whiteSpace: 'nowrap',
    backdropFilter: 'blur(8px)',
  });
}

function ensureTooltip(): HTMLDivElement | null {
  if (typeof document === 'undefined') return null;
  if (tooltipEl && document.body.contains(tooltipEl)) return tooltipEl;
  const existing = document.querySelector<HTMLDivElement>('.tz-chart-tooltip');
  if (existing) {
    applyTooltipBaseStyles(existing);
    tooltipEl = existing;
    return tooltipEl;
  }
  const div = document.createElement('div');
  div.className = 'tz-chart-tooltip';
  div.setAttribute('role', 'tooltip');
  div.setAttribute('aria-hidden', 'true');
  applyTooltipBaseStyles(div);
  document.body.appendChild(div);
  tooltipEl = div;
  return div;
}

function showTooltip(clientX: number, clientY: number, html: string): void {
  const tip = ensureTooltip();
  if (!tip) return;
  tip.innerHTML = html;
  tip.classList?.add('visible');
  tip.style.opacity = '1';
  tip.setAttribute('aria-hidden', 'false');

  // Measure and clamp within viewport
  const pad = 12;
  const offset = 14;
  const rect = tip.getBoundingClientRect();
  let left = clientX + offset;
  let top = clientY - rect.height - offset;

  if (left + rect.width + pad > window.innerWidth) {
    left = clientX - rect.width - offset;
  }
  if (left < pad) left = pad;
  if (top < pad) top = clientY + offset;
  if (top + rect.height + pad > window.innerHeight) {
    top = Math.max(pad, window.innerHeight - rect.height - pad);
  }

  tip.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
}

/**
 * Explicitly hides the shared floating chart tooltip.
 */
export function hideChartTooltip(): void {
  if (!tooltipEl) return;
  tooltipEl.classList?.remove('visible');
  tooltipEl.style.opacity = '0';
  tooltipEl.setAttribute('aria-hidden', 'true');
  tooltipEl.style.transform = 'translate3d(-9999px, -9999px, 0)';
}

function buildTooltipHtml(
  title: string,
  primary?: { text: string; color?: string },
  lines?: string[],
): string {
  const parts: string[] = [];
  parts.push(
    `<div style="font-weight:600;color:var(--text-primary,#111827);margin-bottom:${
      primary || (lines && lines.length) ? '4px' : '0'
    };">${escapeHtml(title)}</div>`,
  );
  if (primary) {
    const safeColor = safeCssColor(primary.color, 'var(--text-primary,#111827)');
    parts.push(
      `<div style="font-weight:700;font-size:13px;font-variant-numeric:tabular-nums;color:${safeColor};">${escapeHtml(
        primary.text,
      )}</div>`,
    );
  }
  if (lines && lines.length > 0) {
    for (const line of lines) {
      parts.push(
        `<div style="color:var(--text-muted,#6b7280);font-size:11px;margin-top:2px;font-variant-numeric:tabular-nums;">${escapeHtml(
          line,
        )}</div>`,
      );
    }
  }
  return parts.join('');
}

/* ----------------------------- Numeric Helpers ---------------------------- */

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Generates clean human-friendly axis tick values spanning `[minVal, maxVal]`.
 */
export function niceTicks(minVal: number, maxVal: number, targetCount = 5): number[] {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return [0];
  if (minVal > maxVal) {
    const tmp = minVal;
    minVal = maxVal;
    maxVal = tmp;
  }
  if (minVal === maxVal) {
    if (minVal === 0) return [-1, 0, 1];
    const span = Math.abs(minVal) * 0.25 || 1;
    minVal -= span;
    maxVal += span;
  }
  const range = maxVal - minVal;
  const roughStep = range / Math.max(2, targetCount - 1);
  const mag = 10 ** Math.floor(Math.log10(Math.max(1e-12, roughStep)));
  const norm = roughStep / mag;
  let niceNorm = 10;
  if (norm <= 1) niceNorm = 1;
  else if (norm <= 2) niceNorm = 2;
  else if (norm <= 2.5) niceNorm = 2.5;
  else if (norm <= 5) niceNorm = 5;
  const step = niceNorm * mag;

  const start = Math.floor(minVal / step) * step;
  const end = Math.ceil(maxVal / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 0.001; v += step) {
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)));
    if (ticks.length > 20) break;
  }
  return ticks;
}

/**
 * Computes a monotone cubic Hermite SVG path that avoids overshoot artifacts.
 */
function buildMonotonePath(pts: { x: number; y: number }[]): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  if (n === 2) {
    return `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)} L ${pts[1].x.toFixed(2)} ${pts[1].y.toFixed(2)}`;
  }

  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const dxi = pts[i + 1].x - pts[i].x || 1e-6;
    const dyi = pts[i + 1].y - pts[i].y;
    dx.push(dxi);
    dy.push(dyi);
    slopes.push(dyi / dxi);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  // Fritsch-Carlson monotonicity clamp
  for (let i = 0; i < n - 1; i += 1) {
    if (Math.abs(slopes[i]) < 1e-9) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const sum = a * a + b * b;
      if (sum > 9) {
        const tau = 3 / Math.sqrt(sum);
        tangents[i] = tau * a * slopes[i];
        tangents[i + 1] = tau * b * slopes[i];
      }
    }
  }

  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const h = dx[i] / 3;
    const cp1x = pts[i].x + h;
    const cp1y = pts[i].y + tangents[i] * h;
    const cp2x = pts[i + 1].x - h;
    const cp2y = pts[i + 1].y - tangents[i + 1] * h;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${pts[i + 1].x.toFixed(2)} ${pts[i + 1].y.toFixed(2)}`;
  }
  return d;
}

function buildLinearPath(pts: { x: number; y: number }[]): string {
  return pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
    .join(' ');
}

function buildStepPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 1; i < pts.length; i += 1) {
    d += ` H ${pts[i].x.toFixed(2)} V ${pts[i].y.toFixed(2)}`;
  }
  return d;
}

function renderEmpty(container: HTMLElement, message: string, height: number): void {
  const prev = cleanupRegistry.get(container);
  if (prev) {
    cleanupRegistry.delete(container);
    prev();
  }
  hideChartTooltip();
  container.innerHTML = '';
  const box = document.createElement('div');
  box.textContent = message;
  Object.assign(box.style, {
    height: `${height}px`,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '12px',
    color: 'var(--text-muted, #6b7280)',
    fontFamily: "var(--font-sans, 'Inter', sans-serif)",
    borderRadius: '8px',
    background: 'transparent',
  });
  container.appendChild(box);
}

/**
 * Helper to mount a responsive chart that re-renders smoothly on container resize.
 */
function mountResponsive(
  container: HTMLElement,
  draw: (width: number) => (() => void) | void,
  minWidth = 120,
): ChartHandle {
  let innerCleanup: (() => void) | void;
  let lastWidth = 0;
  let hasRendered = false;
  let destroyed = false;

  const render = () => {
    if (destroyed) return;
    const rect = container.getBoundingClientRect();
    const rawW = Math.round(rect.width || container.clientWidth || 360);
    const w = Math.max(minWidth, rawW);
    if (hasRendered && w === lastWidth) return;
    lastWidth = w;
    hasRendered = true;
    if (innerCleanup) {
      innerCleanup();
      innerCleanup = undefined;
    }
    innerCleanup = draw(w);
  };

  render();

  let ro: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => {
      const rect = container.getBoundingClientRect();
      const rawW = Math.round(rect.width || 0);
      if (rawW <= 0) return;
      const w = Math.max(minWidth, rawW);
      if (Math.abs(w - lastWidth) >= 2) {
        render();
      }
    });
    ro.observe(container);
  }

  const cleanup = () => {
    if (destroyed) return;
    destroyed = true;
    hideChartTooltip();
    if (ro) ro.disconnect();
    if (innerCleanup) innerCleanup();
    if (cleanupRegistry.get(container) === cleanup) {
      cleanupRegistry.delete(container);
    }
  };

  registerCleanup(container, cleanup);
  return { destroy: cleanup };
}

function getZellaTier(score: number): { label: string; color: string } {
  if (score >= 85) return { label: 'Elite', color: 'var(--brand, #5b4af6)' };
  if (score >= 75) return { label: 'Strong', color: 'var(--profit-strong, #059669)' };
  if (score >= 60) return { label: 'Consistent', color: 'var(--info, #3b82f6)' };
  if (score >= 40) return { label: 'Developing', color: 'var(--warning, #f59e0b)' };
  return { label: 'Needs Work', color: 'var(--loss, #ef4444)' };
}

function pickTickIndices(count: number, maxTicks: number): number[] {
  if (count <= 0) return [];
  if (count <= maxTicks) return Array.from({ length: count }, (_, i) => i);
  const step = Math.ceil((count - 1) / Math.max(1, maxTicks - 1));
  const idxs: number[] = [];
  for (let i = 0; i < count; i += step) idxs.push(i);
  if (idxs[idxs.length - 1] !== count - 1) {
    if (count - 1 - idxs[idxs.length - 1] < step * 0.45 && idxs.length > 1) {
      idxs[idxs.length - 1] = count - 1;
    } else {
      idxs.push(count - 1);
    }
  }
  return idxs;
}

/* -------------------------------------------------------------------------- */
/*                       1. Zella Score Hexagonal Radar                       */
/* -------------------------------------------------------------------------- */

const ZELLA_AXES: {
  key: keyof ZellaScoreComponentsInput;
  label: string;
  weight: number;
  weightLabel: string;
}[] = [
  { key: 'profitFactorScore', label: 'Profit Factor', weight: 0.25, weightLabel: '25%' },
  { key: 'avgWinLossScore', label: 'Avg W/L', weight: 0.2, weightLabel: '20%' },
  { key: 'maxDrawdownScore', label: 'Max DD', weight: 0.2, weightLabel: '20%' },
  { key: 'winRateScore', label: 'Win %', weight: 0.15, weightLabel: '15%' },
  { key: 'recoveryFactorScore', label: 'Recovery', weight: 0.1, weightLabel: '10%' },
  { key: 'consistencyScore', label: 'Consistency', weight: 0.1, weightLabel: '10%' },
];

/**
 * Renders the iconic TradeZella 6-axis hexagonal Zella Score radar chart with
 * interactive vertex/axis breakdown tooltips and optional horizontal red-amber-green
 * score progress bar underneath.
 */
export function renderZellaRadar(
  container: HTMLElement,
  score: number,
  components: ZellaScoreComponentsInput,
  opts: ZellaRadarOptions = {},
): ChartHandle {
  const height = opts.height ?? (opts.compact ? 185 : 225);
  const showBar = opts.showBar ?? true;
  const clampedScore = clamp(Number.isFinite(score) ? score : 0, 0, 100);
  const tier = getZellaTier(clampedScore);

  return mountResponsive(container, (width) => {
    container.innerHTML = '';
    const wrapper = document.createElement('div');
    wrapper.style.width = '100%';
    wrapper.style.fontFamily = "var(--font-sans, 'Inter', sans-serif)";

    const svgW = Math.max(220, width);
    const svgH = height;
    const cx = svgW / 2;
    const labelOffset = opts.compact ? 14 : 18;
    const topPad = opts.compact ? 26 : 32;
    const bottomPad = opts.compact ? 42 : 46;
    const availH = Math.max(80, svgH - topPad - bottomPad);
    const labelMargin = opts.compact ? 54 : 68;
    const radius = Math.max(36, Math.min(cx - labelMargin, availH / 2));
    const cy = topPad + availH / 2;

    const gradFillId = nextId('radar-fill');
    const gradStrokeId = nextId('radar-stroke');

    const svg = svgEl('svg', {
      viewBox: `0 0 ${svgW} ${svgH}`,
      width: '100%',
      height: String(svgH),
      style: 'display:block;overflow:visible;',
      role: 'img',
      'aria-label': `Zella Score ${clampedScore.toFixed(1)} out of 100`,
    });

    const defs = svgEl('defs');
    const fillGrad = svgEl('linearGradient', {
      id: gradFillId,
      x1: '0%',
      y1: '0%',
      x2: '100%',
      y2: '100%',
    });
    fillGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#5b4af6', 'stop-opacity': '0.34' }));
    fillGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#06b6d4', 'stop-opacity': '0.18' }));

    const strokeGrad = svgEl('linearGradient', {
      id: gradStrokeId,
      x1: '0%',
      y1: '0%',
      x2: '100%',
      y2: '100%',
    });
    strokeGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': 'var(--brand, #5b4af6)' }));
    strokeGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#06b6d4' }));

    defs.appendChild(fillGrad);
    defs.appendChild(strokeGrad);
    svg.appendChild(defs);

    const pointAt = (axisIdx: number, ratio: number) => {
      const angle = -Math.PI / 2 + (axisIdx * Math.PI * 2) / 6;
      return {
        x: cx + Math.cos(angle) * radius * ratio,
        y: cy + Math.sin(angle) * radius * ratio,
        angle,
      };
    };

    // Concentric hex grid rings
    const rings = [0.25, 0.5, 0.75, 1.0];
    rings.forEach((r, ri) => {
      const pts = Array.from({ length: 6 }, (_, i) => {
        const p = pointAt(i, r);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      }).join(' ');
      svg.appendChild(
        svgEl('polygon', {
          points: pts,
          fill: ri === rings.length - 1 ? 'var(--bg-subtle, #f1f3f9)' : 'none',
          'fill-opacity': ri === rings.length - 1 ? '0.45' : '0',
          stroke: 'var(--border, #e5e7eb)',
          'stroke-width': ri === rings.length - 1 ? '1.2' : '1',
          'stroke-dasharray': ri < rings.length - 1 ? '2,2' : undefined,
        }),
      );
    });

    // Spokes
    const spokeEls: SVGLineElement[] = [];
    for (let i = 0; i < 6; i += 1) {
      const p = pointAt(i, 1);
      const line = svgEl('line', {
        x1: cx.toFixed(1),
        y1: cy.toFixed(1),
        x2: p.x.toFixed(1),
        y2: p.y.toFixed(1),
        stroke: 'var(--border, #e5e7eb)',
        'stroke-width': '1',
        style: 'transition: stroke 120ms ease;',
      });
      spokeEls.push(line);
      svg.appendChild(line);
    }

    // Score polygon
    const dataPts = ZELLA_AXES.map((axis, i) => {
      const num = Number(components[axis.key]);
      const raw = clamp(Number.isFinite(num) ? num : 0, 0, 100);
      return { axis, value: raw, pt: pointAt(i, Math.max(0.04, raw / 100)) };
    });

    const polyStr = dataPts.map((d) => `${d.pt.x.toFixed(1)},${d.pt.y.toFixed(1)}`).join(' ');
    svg.appendChild(
      svgEl('polygon', {
        points: polyStr,
        fill: `url(#${gradFillId})`,
        stroke: `url(#${gradStrokeId})`,
        'stroke-width': '2.2',
        'stroke-linejoin': 'round',
      }),
    );

    // Corner dots + axis labels + hover targets
    dataPts.forEach((d, i) => {
      const labelText = opts.labels?.[d.axis.key] ?? d.axis.label;
      const lp = pointAt(i, 1.0);
      const lx = lp.x + Math.cos(lp.angle) * labelOffset;
      const ly = lp.y + Math.sin(lp.angle) * labelOffset;
      const cos = Math.cos(lp.angle);
      const anchor = Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';
      const dy = Math.sin(lp.angle) < -0.5 ? -2 : Math.sin(lp.angle) > 0.5 ? 10 : 3;

      const labelEl = svgEl('text', {
        x: lx.toFixed(1),
        y: (ly + dy).toFixed(1),
        'text-anchor': anchor,
        fill: 'var(--text-secondary, #4b5563)',
        'font-size': opts.compact ? '10' : '11',
        'font-weight': '600',
        style: 'cursor:pointer;transition:fill 120ms ease;',
      });
      labelEl.textContent = labelText;
      svg.appendChild(labelEl);

      // Value sublabel
      const subEl = svgEl('text', {
        x: lx.toFixed(1),
        y: (ly + dy + 12).toFixed(1),
        'text-anchor': anchor,
        fill: 'var(--text-muted, #6b7280)',
        'font-size': '10',
        'font-weight': '500',
        style: 'font-variant-numeric:tabular-nums;pointer-events:none;',
      });
      subEl.textContent = `${d.value.toFixed(0)} · ${d.axis.weightLabel}`;
      svg.appendChild(subEl);

      // Outer halo & dot
      const halo = svgEl('circle', {
        cx: d.pt.x.toFixed(1),
        cy: d.pt.y.toFixed(1),
        r: '8',
        fill: 'var(--brand, #5b4af6)',
        opacity: '0',
        style: 'transition:opacity 120ms ease;pointer-events:none;',
      });
      svg.appendChild(halo);

      const dot = svgEl('circle', {
        cx: d.pt.x.toFixed(1),
        cy: d.pt.y.toFixed(1),
        r: opts.compact ? '3.5' : '4.2',
        fill: 'var(--brand, #5b4af6)',
        stroke: 'var(--bg-surface, #ffffff)',
        'stroke-width': '1.8',
        style: 'cursor:pointer;transition:r 120ms ease;',
      });
      svg.appendChild(dot);

      // Larger invisible hit area over vertex & label
      const hit = svgEl('circle', {
        cx: d.pt.x.toFixed(1),
        cy: d.pt.y.toFixed(1),
        r: '14',
        fill: 'transparent',
        style: 'cursor:pointer;',
      });
      svg.appendChild(hit);

      const weightedPts = d.value * d.axis.weight;
      const enter = (ev: MouseEvent) => {
        halo.setAttribute('opacity', '0.2');
        dot.setAttribute('r', opts.compact ? '5' : '6');
        spokeEls[i].setAttribute('stroke', 'var(--brand, #5b4af6)');
        labelEl.setAttribute('fill', 'var(--brand, #5b4af6)');
        showTooltip(
          ev.clientX,
          ev.clientY,
          buildTooltipHtml(
            `${labelText} (${d.axis.weightLabel} weight)`,
            {
              text: `${d.value.toFixed(1)} / 100`,
              color:
                d.value >= 70
                  ? 'var(--profit-strong, #059669)'
                  : d.value >= 45
                    ? 'var(--warning, #f59e0b)'
                    : 'var(--loss, #ef4444)',
            },
            [`Weighted contribution: +${weightedPts.toFixed(1)} pts`],
          ),
        );
      };
      const move = (ev: MouseEvent) => enter(ev);
      const leave = () => {
        halo.setAttribute('opacity', '0');
        dot.setAttribute('r', opts.compact ? '3.5' : '4.2');
        spokeEls[i].setAttribute('stroke', 'var(--border, #e5e7eb)');
        labelEl.setAttribute('fill', 'var(--text-secondary, #4b5563)');
        hideChartTooltip();
      };

      for (const target of [hit, dot, labelEl]) {
        target.addEventListener('mouseenter', enter);
        target.addEventListener('mousemove', move);
        target.addEventListener('mouseleave', leave);
      }
    });

    wrapper.appendChild(svg);

    // Horizontal TradeZella gradient progress bar
    if (showBar) {
      const barWrap = document.createElement('div');
      Object.assign(barWrap.style, {
        marginTop: opts.compact ? '6px' : '10px',
        paddingTop: '8px',
        borderTop: '1px solid var(--border-subtle, #f0f2f5)',
      });

      const meta = document.createElement('div');
      Object.assign(meta.style, {
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        marginBottom: '6px',
        gap: '8px',
      });

      const left = document.createElement('div');
      left.innerHTML = `<span style="font-size:11px;font-weight:600;color:var(--text-muted,#6b7280);">Your Zella Score</span>`;

      const right = document.createElement('div');
      Object.assign(right.style, {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        fontVariantNumeric: 'tabular-nums',
      });
      right.innerHTML =
        `<span style="font-size:${opts.compact ? '15px' : '18px'};font-weight:800;color:var(--text-primary,#111827);">${clampedScore.toFixed(1)}</span>` +
        `<span style="font-size:11px;color:var(--text-muted,#6b7280);">/ 100</span>` +
        `<span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:999px;background:var(--bg-subtle,#f1f3f9);color:${tier.color};">${escapeHtml(
          opts.gradeLabel ?? tier.label,
        )}</span>`;
      meta.appendChild(left);
      meta.appendChild(right);
      barWrap.appendChild(meta);

      const track = document.createElement('div');
      Object.assign(track.style, {
        position: 'relative',
        height: '8px',
        borderRadius: '999px',
        background:
          'linear-gradient(90deg, #ef4444 0%, #f59e0b 35%, #3b82f6 62%, #10b981 82%, #5b4af6 100%)',
        boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.08)',
      });

      const marker = document.createElement('div');
      Object.assign(marker.style, {
        position: 'absolute',
        left: `${clampedScore}%`,
        top: '50%',
        width: '14px',
        height: '14px',
        borderRadius: '50%',
        background: '#ffffff',
        border: `2.5px solid ${tier.color}`,
        boxShadow: '0 1px 4px rgba(15,23,42,0.28)',
        transform: 'translate(-50%, -50%)',
        transition: 'left 260ms cubic-bezier(0.16, 1, 0.3, 1)',
      });
      track.appendChild(marker);
      barWrap.appendChild(track);

      const scale = document.createElement('div');
      Object.assign(scale.style, {
        display: 'flex',
        justifyContent: 'space-between',
        fontSize: '10px',
        color: 'var(--text-subtle, #9ca3af)',
        marginTop: '4px',
        fontVariantNumeric: 'tabular-nums',
      });
      scale.innerHTML = '<span>0</span><span>25</span><span>50</span><span>75</span><span>100</span>';
      barWrap.appendChild(scale);

      wrapper.appendChild(barWrap);
    }

    container.appendChild(wrapper);
  });
}

/* -------------------------------------------------------------------------- */
/*             2. Smooth Equity / Cumulative P&L Zero-Split Area Chart        */
/* -------------------------------------------------------------------------- */

/**
 * Renders a smooth equity / cumulative P&L area chart with a zero-baseline-split
 * gradient fill (emerald above 0, coral below 0), dashed zero line, clean axes,
 * and interactive crosshair hover tooltip.
 */
export function renderAreaChart(
  container: HTMLElement,
  points: AreaPoint[],
  opts: AreaChartOptions = {},
): ChartHandle {
  const height = opts.height ?? 220;
  if (!points || points.length === 0) {
    renderEmpty(container, opts.emptyMessage ?? 'No data for selected range', height);
    return { destroy: () => undefined };
  }

  const fmt = opts.valueFormatter ?? defaultNumberFmt;
  const yFmt = opts.yTickFormatter ?? (opts.valueFormatter ? opts.valueFormatter : defaultCompactFmt);
  const showGrid = opts.showGrid ?? true;
  const showZero = opts.showZeroLine ?? true;
  const showAxes = opts.showAxes ?? true;
  const interactive = opts.interactive ?? true;
  const curve = opts.curve ?? 'smooth';
  const strokeWidth = opts.strokeWidth ?? 2;

  const customStroke = opts.strokeColor
    ? safeCssColor(opts.strokeColor, 'var(--brand, #5b4af6)')
    : undefined;
  const customFill = opts.fillColor
    ? safeCssColor(opts.fillColor, customStroke ?? 'var(--brand, #5b4af6)')
    : undefined;

  return mountResponsive(container, (width) => {
    container.innerHTML = '';

    const pad = {
      top: opts.padding?.top ?? 14,
      right: opts.padding?.right ?? 14,
      bottom: opts.padding?.bottom ?? (showAxes ? 26 : 8),
      left: opts.padding?.left ?? (showAxes ? 56 : 8),
    };
    const plotW = Math.max(40, width - pad.left - pad.right);
    const plotH = Math.max(40, height - pad.top - pad.bottom);

    let optYMin = opts.yMin !== undefined && Number.isFinite(opts.yMin) ? opts.yMin : undefined;
    let optYMax = opts.yMax !== undefined && Number.isFinite(opts.yMax) ? opts.yMax : undefined;
    if (optYMin !== undefined && optYMax !== undefined && optYMin > optYMax) {
      const tmp = optYMin;
      optYMin = optYMax;
      optYMax = tmp;
    }

    const values = points.map((p) => (Number.isFinite(p.value) ? p.value : 0));
    let dataMin = Math.min(...values, showZero || opts.drawdownMode ? 0 : Infinity);
    let dataMax = Math.max(...values, showZero || opts.drawdownMode ? 0 : -Infinity);
    if (optYMin !== undefined) dataMin = optYMin;
    if (optYMax !== undefined) dataMax = optYMax;
    if (dataMin > dataMax) {
      const tmp = dataMin;
      dataMin = dataMax;
      dataMax = tmp;
    }
    if (dataMin === dataMax) {
      if (opts.drawdownMode && dataMin === 0) {
        if (optYMin === undefined && optYMax === undefined) {
          dataMin = -100;
          dataMax = 0;
        } else if (optYMin === undefined) {
          dataMin = -100;
        } else if (optYMax === undefined) {
          dataMax = dataMin + 100;
        } else {
          dataMin -= 100;
        }
      } else {
        dataMin -= 100;
        dataMax += 100;
      }
    }

    const rawTicks = niceTicks(dataMin, dataMax, height < 140 ? 3 : 5);
    const ticks = rawTicks.length > 0 ? rawTicks : [dataMin, dataMax];
    const yMin = optYMin !== undefined ? optYMin : Math.min(ticks[0], dataMin);
    const yMax = optYMax !== undefined ? optYMax : Math.max(ticks[ticks.length - 1], dataMax);
    const ySpan = yMax - yMin || 1;

    const xOf = (i: number) =>
      points.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (points.length - 1)) * plotW;
    const yOf = (v: number) => pad.top + ((yMax - v) / ySpan) * plotH;
    const zeroY = clamp(yOf(0), pad.top, pad.top + plotH);
    const zeroOffset = clamp((yOf(0) - pad.top) / plotH, 0, 1);

    const gradFillId = nextId('area-fill');
    const gradStrokeId = nextId('area-stroke');
    const clipId = nextId('area-clip');

    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      width: '100%',
      height: String(height),
      style: 'display:block;overflow:visible;',
    });

    const defs = svgEl('defs');
    const clip = svgEl('clipPath', { id: clipId });
    clip.appendChild(svgEl('rect', { x: pad.left, y: pad.top - 4, width: plotW, height: plotH + 8 }));
    defs.appendChild(clip);

    const fillGrad = svgEl('linearGradient', {
      id: gradFillId,
      gradientUnits: 'userSpaceOnUse',
      x1: '0',
      y1: String(pad.top),
      x2: '0',
      y2: String(pad.top + plotH),
    });

    const strokeGrad = svgEl('linearGradient', {
      id: gradStrokeId,
      gradientUnits: 'userSpaceOnUse',
      x1: '0',
      y1: String(pad.top),
      x2: '0',
      y2: String(pad.top + plotH),
    });

    if (customStroke) {
      const baseColor = customFill ?? customStroke;
      fillGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': baseColor, 'stop-opacity': opts.drawdownMode ? '0.02' : '0.24' }));
      fillGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': baseColor, 'stop-opacity': opts.drawdownMode ? '0.28' : '0.01' }));
      strokeGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': customStroke }));
      strokeGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': customStroke }));
    } else if (dataMin >= 0) {
      // Strictly positive
      fillGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': 'var(--profit, #10b981)', 'stop-opacity': '0.26' }));
      fillGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': 'var(--profit, #10b981)', 'stop-opacity': '0.01' }));
      strokeGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': 'var(--profit, #10b981)' }));
      strokeGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': 'var(--profit, #10b981)' }));
    } else if (dataMax <= 0) {
      // Strictly negative / drawdown
      fillGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': 'var(--loss, #ef4444)', 'stop-opacity': '0.02' }));
      fillGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': 'var(--loss, #ef4444)', 'stop-opacity': '0.28' }));
      strokeGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': 'var(--loss, #ef4444)' }));
      strokeGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': 'var(--loss, #ef4444)' }));
    } else {
      // Split accurately at the zero baseline!
      const pct = (zeroOffset * 100).toFixed(2);
      fillGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': 'var(--profit, #10b981)', 'stop-opacity': '0.28' }));
      fillGrad.appendChild(svgEl('stop', { offset: `${pct}%`, 'stop-color': 'var(--profit, #10b981)', 'stop-opacity': '0.03' }));
      fillGrad.appendChild(svgEl('stop', { offset: `${pct}%`, 'stop-color': 'var(--loss, #ef4444)', 'stop-opacity': '0.03' }));
      fillGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': 'var(--loss, #ef4444)', 'stop-opacity': '0.28' }));

      strokeGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': 'var(--profit, #10b981)' }));
      strokeGrad.appendChild(svgEl('stop', { offset: `${pct}%`, 'stop-color': 'var(--profit, #10b981)' }));
      strokeGrad.appendChild(svgEl('stop', { offset: `${pct}%`, 'stop-color': 'var(--loss, #ef4444)' }));
      strokeGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': 'var(--loss, #ef4444)' }));
    }

    defs.appendChild(fillGrad);
    defs.appendChild(strokeGrad);
    svg.appendChild(defs);

    // Gridlines & Y labels
    for (const t of ticks) {
      if (t < yMin - ySpan * 0.01 || t > yMax + ySpan * 0.01) continue;
      const y = yOf(t);
      if (showGrid) {
        svg.appendChild(
          svgEl('line', {
            x1: pad.left,
            y1: y.toFixed(1),
            x2: pad.left + plotW,
            y2: y.toFixed(1),
            stroke: 'var(--chart-grid, #eceff4)',
            'stroke-width': '1',
            'stroke-dasharray': t === 0 ? '4,3' : undefined,
          }),
        );
      }
      if (showAxes) {
        const lbl = svgEl('text', {
          x: pad.left - 8,
          y: (y + 3.5).toFixed(1),
          'text-anchor': 'end',
          fill: 'var(--text-muted, #6b7280)',
          'font-size': '10.5',
          style: 'font-variant-numeric:tabular-nums;',
        });
        lbl.textContent = yFmt(t);
        svg.appendChild(lbl);
      }
    }

    // Prominent dashed zero baseline
    if (showZero && yMin <= 0 && yMax >= 0) {
      svg.appendChild(
        svgEl('line', {
          x1: pad.left,
          y1: zeroY.toFixed(1),
          x2: pad.left + plotW,
          y2: zeroY.toFixed(1),
          stroke: 'var(--text-subtle, #9ca3af)',
          'stroke-width': '1',
          'stroke-dasharray': '4,4',
          opacity: '0.85',
        }),
      );
    }

    const coords = points.map((_p, i) => ({ x: xOf(i), y: yOf(values[i]) }));
    const linePath =
      curve === 'linear'
        ? buildLinearPath(coords)
        : curve === 'step'
          ? buildStepPath(coords)
          : buildMonotonePath(coords);

    const anchorY = zeroY;
    const areaPath =
      coords.length === 1
        ? ''
        : `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${anchorY.toFixed(2)} L ${coords[0].x.toFixed(2)} ${anchorY.toFixed(2)} Z`;

    const chartG = svgEl('g', { 'clip-path': `url(#${clipId})` });
    if (areaPath) {
      chartG.appendChild(svgEl('path', { d: areaPath, fill: `url(#${gradFillId})` }));
    }
    chartG.appendChild(
      svgEl('path', {
        d: linePath,
        fill: 'none',
        stroke: `url(#${gradStrokeId})`,
        'stroke-width': String(strokeWidth),
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    svg.appendChild(chartG);

    // Terminal dot marker (outside clipPath so right half is never clipped)
    const lastPt = coords[coords.length - 1];
    const lastVal = values[values.length - 1];
    const endColor =
      customStroke ?? (lastVal >= 0 ? 'var(--profit, #10b981)' : 'var(--loss, #ef4444)');
    svg.appendChild(
      svgEl('circle', {
        cx: lastPt.x.toFixed(1),
        cy: lastPt.y.toFixed(1),
        r: '3.4',
        fill: endColor,
        stroke: 'var(--bg-surface, #ffffff)',
        'stroke-width': '1.6',
      }),
    );

    // X-axis ticks
    if (showAxes) {
      const maxX = Math.max(2, Math.floor(plotW / 72));
      const idxs = pickTickIndices(points.length, maxX);
      for (const idx of idxs) {
        const anchor =
          points.length === 1
            ? 'middle'
            : idx === 0
              ? 'start'
              : idx === points.length - 1
                ? 'end'
                : 'middle';
        const lbl = svgEl('text', {
          x: xOf(idx).toFixed(1),
          y: height - 6,
          'text-anchor': anchor,
          fill: 'var(--text-muted, #6b7280)',
          'font-size': '10.5',
          style: 'font-variant-numeric:tabular-nums;',
        });
        lbl.textContent = points[idx].label;
        svg.appendChild(lbl);
      }
    }

    // Interactive crosshair overlay
    if (interactive) {
      const crossLine = svgEl('line', {
        x1: 0,
        y1: pad.top,
        x2: 0,
        y2: pad.top + plotH,
        stroke: 'var(--text-subtle, #9ca3af)',
        'stroke-width': '1',
        'stroke-dasharray': '3,3',
        opacity: '0',
        style: 'pointer-events:none;',
      });
      const haloDot = svgEl('circle', {
        cx: 0,
        cy: 0,
        r: '9',
        fill: endColor,
        opacity: '0',
        style: 'pointer-events:none;',
      });
      const activeDot = svgEl('circle', {
        cx: 0,
        cy: 0,
        r: '4.5',
        fill: endColor,
        stroke: 'var(--bg-surface, #ffffff)',
        'stroke-width': '2',
        opacity: '0',
        style: 'pointer-events:none;',
      });
      svg.appendChild(crossLine);
      svg.appendChild(haloDot);
      svg.appendChild(activeDot);

      const overlay = svgEl('rect', {
        x: pad.left,
        y: pad.top,
        width: plotW,
        height: plotH,
        fill: 'transparent',
        style: 'cursor:crosshair;',
      });

      const onMove = (ev: MouseEvent) => {
        const rect = svg.getBoundingClientRect();
        const scaleX = rect.width > 0 ? width / rect.width : 1;
        const mx = (ev.clientX - rect.left) * scaleX;
        const frac = clamp((mx - pad.left) / plotW, 0, 1);
        const idx =
          points.length === 1 ? 0 : Math.round(frac * (points.length - 1));
        const pt = points[idx];
        const val = values[idx];
        const c = coords[idx];
        const ptColor =
          customStroke ??
          (val >= 0 ? 'var(--profit-strong, #059669)' : 'var(--loss-strong, #dc2626)');

        crossLine.setAttribute('x1', c.x.toFixed(1));
        crossLine.setAttribute('x2', c.x.toFixed(1));
        crossLine.setAttribute('opacity', '0.85');
        haloDot.setAttribute('cx', c.x.toFixed(1));
        haloDot.setAttribute('cy', c.y.toFixed(1));
        haloDot.setAttribute('fill', ptColor);
        haloDot.setAttribute('opacity', '0.2');
        activeDot.setAttribute('cx', c.x.toFixed(1));
        activeDot.setAttribute('cy', c.y.toFixed(1));
        activeDot.setAttribute('fill', ptColor);
        activeDot.setAttribute('opacity', '1');

        showTooltip(
          ev.clientX,
          ev.clientY,
          buildTooltipHtml(pt.label, { text: fmt(val), color: ptColor }, pt.tooltipLines),
        );
      };

      const onLeave = () => {
        crossLine.setAttribute('opacity', '0');
        haloDot.setAttribute('opacity', '0');
        activeDot.setAttribute('opacity', '0');
        hideChartTooltip();
      };

      overlay.addEventListener('mousemove', onMove);
      overlay.addEventListener('mouseleave', onLeave);
      svg.appendChild(overlay);
    }

    container.appendChild(svg);
  });
}

/* -------------------------------------------------------------------------- */
/*                     3. Vertical Daily / Grouped Bar Chart                  */
/* -------------------------------------------------------------------------- */

function roundedBarPath(
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  roundTop: boolean,
): string {
  const rad = Math.max(0, Math.min(r, w / 2, Math.abs(h)));
  if (h <= 0.5) return '';
  if (rad <= 0.2) {
    return `M ${x} ${y} H ${x + w} V ${y + h} H ${x} Z`;
  }
  if (roundTop) {
    return [
      `M ${x} ${y + h}`,
      `V ${y + rad}`,
      `Q ${x} ${y} ${x + rad} ${y}`,
      `H ${x + w - rad}`,
      `Q ${x + w} ${y} ${x + w} ${y + rad}`,
      `V ${y + h}`,
      'Z',
    ].join(' ');
  }
  return [
    `M ${x} ${y}`,
    `H ${x + w}`,
    `V ${y + h - rad}`,
    `Q ${x + w} ${y + h} ${x + w - rad} ${y + h}`,
    `H ${x + rad}`,
    `Q ${x} ${y + h} ${x} ${y + h - rad}`,
    'Z',
  ].join(' ');
}

/**
 * Renders a vertical P&L bar chart with automatic emerald/coral coloring around
 * the zero axis, rounded outer tips, hover highlight band, and rich tooltips.
 */
export function renderBarChart(
  container: HTMLElement,
  bars: BarPoint[],
  opts: BarChartOptions = {},
): ChartHandle {
  const height = opts.height ?? 220;
  if (!bars || bars.length === 0) {
    renderEmpty(container, opts.emptyMessage ?? 'No data for selected range', height);
    return { destroy: () => undefined };
  }

  const fmt = opts.valueFormatter ?? defaultNumberFmt;
  const yFmt = opts.yTickFormatter ?? (opts.valueFormatter ? opts.valueFormatter : defaultCompactFmt);
  const showGrid = opts.showGrid ?? true;
  const showAxes = opts.showAxes ?? true;
  const maxBarW = opts.maxBarWidth ?? 36;
  const radius = opts.radius ?? 4;

  return mountResponsive(container, (width) => {
    container.innerHTML = '';

    const pad = {
      top: opts.padding?.top ?? 14,
      right: opts.padding?.right ?? 14,
      bottom: opts.padding?.bottom ?? (showAxes ? 26 : 8),
      left: opts.padding?.left ?? (showAxes ? 56 : 8),
    };
    const plotW = Math.max(40, width - pad.left - pad.right);
    const plotH = Math.max(40, height - pad.top - pad.bottom);

    const vals = bars.map((b) => (Number.isFinite(b.value) ? b.value : 0));
    let dataMin = Math.min(0, ...vals);
    let dataMax = Math.max(0, ...vals);
    if (dataMin === dataMax) {
      dataMin = -100;
      dataMax = 100;
    }

    const ticks = niceTicks(dataMin, dataMax, height < 150 ? 3 : 5);
    const yMin = Math.min(ticks[0], dataMin);
    const yMax = Math.max(ticks[ticks.length - 1], dataMax);
    const ySpan = yMax - yMin || 1;
    const yOf = (v: number) => pad.top + ((yMax - v) / ySpan) * plotH;
    const zeroY = yOf(0);

    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      width: '100%',
      height: String(height),
      style: 'display:block;overflow:visible;',
    });

    for (const t of ticks) {
      const y = yOf(t);
      if (showGrid) {
        svg.appendChild(
          svgEl('line', {
            x1: pad.left,
            y1: y.toFixed(1),
            x2: pad.left + plotW,
            y2: y.toFixed(1),
            stroke: t === 0 ? 'var(--text-subtle, #9ca3af)' : 'var(--chart-grid, #eceff4)',
            'stroke-width': '1',
          }),
        );
      }
      if (showAxes) {
        const lbl = svgEl('text', {
          x: pad.left - 8,
          y: (y + 3.5).toFixed(1),
          'text-anchor': 'end',
          fill: 'var(--text-muted, #6b7280)',
          'font-size': '10.5',
          style: 'font-variant-numeric:tabular-nums;',
        });
        lbl.textContent = yFmt(t);
        svg.appendChild(lbl);
      }
    }

    const slotW = plotW / bars.length;
    const barW = Math.max(2, Math.min(maxBarW, slotW * 0.68));
    const xLabelIdxs = new Set(pickTickIndices(bars.length, Math.max(2, Math.floor(plotW / 66))));

    bars.forEach((b, i) => {
      const val = vals[i];
      const cx = pad.left + (i + 0.5) * slotW;
      const bx = cx - barW / 2;
      const by = val >= 0 ? yOf(val) : zeroY;
      const bh = Math.max(val === 0 ? 1.5 : 2, Math.abs(yOf(val) - zeroY));
      const defaultFill =
        val > 0
          ? 'var(--profit, #10b981)'
          : val < 0
            ? 'var(--loss, #ef4444)'
            : 'var(--text-subtle, #9ca3af)';
      const defaultText =
        val > 0
          ? 'var(--profit-strong, #059669)'
          : val < 0
            ? 'var(--loss-strong, #dc2626)'
            : 'var(--text-muted, #6b7280)';
      const fill = b.color ? safeCssColor(b.color, defaultFill) : defaultFill;
      const textColor = b.color ? safeCssColor(b.color, defaultText) : defaultText;

      const hoverBand = svgEl('rect', {
        x: (pad.left + i * slotW).toFixed(1),
        y: pad.top,
        width: slotW.toFixed(1),
        height: plotH,
        fill: 'var(--bg-subtle, #f1f3f9)',
        opacity: '0',
        style: 'transition:opacity 100ms ease;pointer-events:none;',
      });
      svg.appendChild(hoverBand);

      const barEl = svgEl('path', {
        d: roundedBarPath(
          bx,
          val === 0 ? zeroY - 0.75 : by,
          barW,
          bh,
          val === 0 ? 0 : radius,
          val >= 0,
        ),
        fill,
        opacity: '0.9',
        style: 'transition:opacity 100ms ease;',
      });
      svg.appendChild(barEl);

      if (showAxes && xLabelIdxs.has(i)) {
        const lbl = svgEl('text', {
          x: cx.toFixed(1),
          y: height - 6,
          'text-anchor': 'middle',
          fill: 'var(--text-muted, #6b7280)',
          'font-size': '10.5',
          style: 'font-variant-numeric:tabular-nums;',
        });
        lbl.textContent = b.label;
        svg.appendChild(lbl);
      }

      const hit = svgEl('rect', {
        x: (pad.left + i * slotW).toFixed(1),
        y: pad.top,
        width: slotW.toFixed(1),
        height: plotH,
        fill: 'transparent',
        style: 'cursor:pointer;',
      });
      const onMove = (ev: MouseEvent) => {
        hoverBand.setAttribute('opacity', '0.75');
        barEl.setAttribute('opacity', '1');
        let extraLines: string[] | undefined;
        if (b.tooltipLines && b.tooltipLines.length > 0) {
          extraLines = b.tooltipLines.map((line) =>
            line.replace(/^Secondary:\s*/i, opts.secondaryLabel ? `${opts.secondaryLabel}: ` : ''),
          );
        } else if (b.secondary !== undefined && b.secondary !== '') {
          const secVal = String(b.secondary);
          extraLines = [opts.secondaryLabel ? `${opts.secondaryLabel}: ${secVal}` : secVal];
        }
        showTooltip(
          ev.clientX,
          ev.clientY,
          buildTooltipHtml(b.label, { text: fmt(val), color: textColor }, extraLines),
        );
      };
      const onLeave = () => {
        hoverBand.setAttribute('opacity', '0');
        barEl.setAttribute('opacity', '0.9');
        hideChartTooltip();
      };
      hit.addEventListener('mouseenter', onMove);
      hit.addEventListener('mousemove', onMove);
      hit.addEventListener('mouseleave', onLeave);
      svg.appendChild(hit);
    });

    container.appendChild(svg);
  });
}

/* -------------------------------------------------------------------------- */
/*              4. Combo Daily Bars + Cumulative Equity Curve                 */
/* -------------------------------------------------------------------------- */

/**
 * Renders a dual-axis combo chart combining Daily Net P&L columns (left axis)
 * with a Cumulative Net P&L smooth curve overlay (right axis).
 */
export function renderComboBarAreaChart(
  container: HTMLElement,
  data: ComboPoint[],
  opts: ComboChartOptions = {},
): ChartHandle {
  const height = opts.height ?? 240;
  if (!data || data.length === 0) {
    renderEmpty(container, opts.emptyMessage ?? 'No data for selected range', height);
    return { destroy: () => undefined };
  }

  const barFmt = opts.barFormatter ?? defaultNumberFmt;
  const lineFmt = opts.lineFormatter ?? defaultNumberFmt;
  const barTickFmt = opts.barTickFormatter ?? opts.barFormatter ?? defaultCompactFmt;
  const lineTickFmt = opts.lineTickFormatter ?? opts.lineFormatter ?? defaultCompactFmt;
  const barLabel = opts.barLabel ?? 'Daily P&L';
  const lineLabel = opts.lineLabel ?? 'Cumulative';
  const lineColor = safeCssColor(opts.lineColor, 'var(--brand, #5b4af6)');
  const showLegend = opts.showLegend ?? true;

  return mountResponsive(container, (width) => {
    container.innerHTML = '';
    const wrapper = document.createElement('div');
    wrapper.style.width = '100%';

    if (showLegend) {
      const leg = document.createElement('div');
      Object.assign(leg.style, {
        display: 'flex',
        alignItems: 'center',
        gap: '14px',
        marginBottom: '6px',
        fontSize: '11px',
        fontWeight: '600',
        color: 'var(--text-muted, #6b7280)',
        fontFamily: "var(--font-sans, 'Inter', sans-serif)",
      });
      leg.innerHTML =
        `<span style="display:inline-flex;align-items:center;gap:5px;"><span style="width:9px;height:9px;border-radius:2px;background:var(--profit,#10b981);display:inline-block;"></span>${escapeHtml(barLabel)}</span>` +
        `<span style="display:inline-flex;align-items:center;gap:5px;"><span style="width:12px;height:2.5px;border-radius:2px;background:${lineColor};display:inline-block;"></span>${escapeHtml(lineLabel)}</span>`;
      wrapper.appendChild(leg);
    }

    const svgH = showLegend ? Math.max(120, height - 22) : height;
    const pad = { top: 12, right: 56, bottom: 26, left: 54 };
    const plotW = Math.max(40, width - pad.left - pad.right);
    const plotH = Math.max(40, svgH - pad.top - pad.bottom);

    const bVals = data.map((d) => (Number.isFinite(d.barValue) ? d.barValue : 0));
    const lVals = data.map((d) => (Number.isFinite(d.lineValue) ? d.lineValue : 0));
    const bTicks = niceTicks(Math.min(0, ...bVals), Math.max(0, ...bVals), 5);
    const bMin = Math.min(bTicks[0], ...bVals, 0);
    const bMax = Math.max(bTicks[bTicks.length - 1], ...bVals, 0);
    const bSpan = bMax - bMin || 1;

    const lTicks = niceTicks(Math.min(0, ...lVals), Math.max(0, ...lVals), 5);
    const lMin = Math.min(lTicks[0], ...lVals, 0);
    const lMax = Math.max(lTicks[lTicks.length - 1], ...lVals, 0);
    const lSpan = lMax - lMin || 1;

    const yBar = (v: number) => pad.top + ((bMax - v) / bSpan) * plotH;
    const yLine = (v: number) => pad.top + ((lMax - v) / lSpan) * plotH;
    const zeroBarY = yBar(0);
    const slotW = plotW / data.length;
    const barW = Math.max(2, Math.min(28, slotW * 0.6));

    const gradId = nextId('combo-area');
    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${svgH}`,
      width: '100%',
      height: String(svgH),
      style: 'display:block;overflow:visible;',
    });

    const defs = svgEl('defs');
    const g = svgEl('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' });
    g.appendChild(svgEl('stop', { offset: '0%', 'stop-color': lineColor, 'stop-opacity': '0.16' }));
    g.appendChild(svgEl('stop', { offset: '100%', 'stop-color': lineColor, 'stop-opacity': '0.0' }));
    defs.appendChild(g);
    svg.appendChild(defs);

    // Left grid & ticks
    for (const t of bTicks) {
      const y = yBar(t);
      svg.appendChild(
        svgEl('line', {
          x1: pad.left,
          y1: y.toFixed(1),
          x2: pad.left + plotW,
          y2: y.toFixed(1),
          stroke: t === 0 ? 'var(--text-subtle, #9ca3af)' : 'var(--chart-grid, #eceff4)',
          'stroke-width': '1',
          'stroke-dasharray': t === 0 ? '4,3' : undefined,
        }),
      );
      const lbl = svgEl('text', {
        x: pad.left - 7,
        y: (y + 3.5).toFixed(1),
        'text-anchor': 'end',
        fill: 'var(--text-muted, #6b7280)',
        'font-size': '10',
        style: 'font-variant-numeric:tabular-nums;',
      });
      lbl.textContent = barTickFmt(t);
      svg.appendChild(lbl);
    }

    // Right ticks (Cumulative)
    for (const t of lTicks) {
      const y = yLine(t);
      const lbl = svgEl('text', {
        x: pad.left + plotW + 7,
        y: (y + 3.5).toFixed(1),
        'text-anchor': 'start',
        fill: lineColor,
        'font-size': '10',
        style: 'font-variant-numeric:tabular-nums;',
      });
      lbl.textContent = lineTickFmt(t);
      svg.appendChild(lbl);
    }

    const hoverBands: SVGRectElement[] = [];
    const xLabelIdxs = new Set(pickTickIndices(data.length, Math.max(2, Math.floor(plotW / 68))));

    // Bars
    data.forEach((d, i) => {
      const bv = bVals[i];
      const cx = pad.left + (i + 0.5) * slotW;
      const band = svgEl('rect', {
        x: (pad.left + i * slotW).toFixed(1),
        y: pad.top,
        width: slotW.toFixed(1),
        height: plotH,
        fill: 'var(--bg-subtle, #f1f3f9)',
        opacity: '0',
        style: 'pointer-events:none;transition:opacity 90ms ease;',
      });
      hoverBands.push(band);
      svg.appendChild(band);

      const by = bv >= 0 ? yBar(bv) : zeroBarY;
      const bh = Math.max(1.5, Math.abs(yBar(bv) - zeroBarY));
      const fill =
        bv > 0
          ? 'var(--profit, #10b981)'
          : bv < 0
            ? 'var(--loss, #ef4444)'
            : 'var(--text-subtle, #9ca3af)';
      svg.appendChild(
        svgEl('path', {
          d: roundedBarPath(cx - barW / 2, by, barW, bh, 3, bv >= 0),
          fill,
          'fill-opacity': '0.58',
          style: 'pointer-events:none;',
        }),
      );

      if (xLabelIdxs.has(i)) {
        const lbl = svgEl('text', {
          x: cx.toFixed(1),
          y: svgH - 6,
          'text-anchor': 'middle',
          fill: 'var(--text-muted, #6b7280)',
          'font-size': '10',
          style: 'font-variant-numeric:tabular-nums;',
        });
        lbl.textContent = d.label;
        svg.appendChild(lbl);
      }
    });

    // Cumulative curve overlay
    const linePts = data.map((_d, i) => ({
      x: pad.left + (i + 0.5) * slotW,
      y: yLine(lVals[i]),
    }));
    const lineD = buildMonotonePath(linePts);
    const lZero = clamp(yLine(0), pad.top, pad.top + plotH);
    if (linePts.length > 1) {
      svg.appendChild(
        svgEl('path', {
          d: `${lineD} L ${linePts[linePts.length - 1].x.toFixed(2)} ${lZero.toFixed(2)} L ${linePts[0].x.toFixed(2)} ${lZero.toFixed(2)} Z`,
          fill: `url(#${gradId})`,
          style: 'pointer-events:none;',
        }),
      );
    }
    svg.appendChild(
      svgEl('path', {
        d: lineD,
        fill: 'none',
        stroke: lineColor,
        'stroke-width': '2.2',
        'stroke-linecap': 'round',
        style: 'pointer-events:none;',
      }),
    );

    const activeDot = svgEl('circle', {
      cx: 0,
      cy: 0,
      r: '4.5',
      fill: lineColor,
      stroke: 'var(--bg-surface, #ffffff)',
      'stroke-width': '2',
      opacity: '0',
      style: 'pointer-events:none;',
    });
    svg.appendChild(activeDot);

    data.forEach((d, i) => {
      const bv = bVals[i];
      const lv = lVals[i];
      const hit = svgEl('rect', {
        x: (pad.left + i * slotW).toFixed(1),
        y: pad.top,
        width: slotW.toFixed(1),
        height: plotH,
        fill: 'transparent',
        style: 'cursor:crosshair;',
      });
      const onMove = (ev: MouseEvent) => {
        hoverBands[i].setAttribute('opacity', '0.7');
        activeDot.setAttribute('cx', linePts[i].x.toFixed(1));
        activeDot.setAttribute('cy', linePts[i].y.toFixed(1));
        activeDot.setAttribute('opacity', '1');
        const barCol =
          bv >= 0 ? 'var(--profit-strong, #059669)' : 'var(--loss-strong, #dc2626)';
        const cumCol =
          lv >= 0 ? lineColor : 'var(--loss-strong, #dc2626)';
        const extra = (d.tooltipLines ?? [])
          .map((l) => `<div style="color:var(--text-muted,#6b7280);font-size:11px;margin-top:2px;">${escapeHtml(l)}</div>`)
          .join('');
        showTooltip(
          ev.clientX,
          ev.clientY,
          `<div style="font-weight:600;margin-bottom:4px;">${escapeHtml(d.label)}</div>` +
            `<div style="display:flex;justify-content:space-between;gap:14px;font-size:11.5px;">` +
            `<span style="color:var(--text-muted,#6b7280);">${escapeHtml(barLabel)}</span>` +
            `<strong style="color:${barCol};">${escapeHtml(barFmt(bv))}</strong></div>` +
            `<div style="display:flex;justify-content:space-between;gap:14px;font-size:11.5px;margin-top:2px;">` +
            `<span style="color:var(--text-muted,#6b7280);">${escapeHtml(lineLabel)}</span>` +
            `<strong style="color:${cumCol};">${escapeHtml(lineFmt(lv))}</strong></div>` +
            extra,
        );
      };
      const onLeave = () => {
        hoverBands[i].setAttribute('opacity', '0');
        activeDot.setAttribute('opacity', '0');
        hideChartTooltip();
      };
      hit.addEventListener('mouseenter', onMove);
      hit.addEventListener('mousemove', onMove);
      hit.addEventListener('mouseleave', onLeave);
      svg.appendChild(hit);
    });

    wrapper.appendChild(svg);
    container.appendChild(wrapper);
  });
}

/* -------------------------------------------------------------------------- */
/*                   5. Semi-Circular Win Rate Arc Gauge                      */
/* -------------------------------------------------------------------------- */

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
): string {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const x1 = cx + r * Math.cos(rad(startDeg));
  const y1 = cy + r * Math.sin(rad(startDeg));
  const x2 = cx + r * Math.cos(rad(endDeg));
  const y2 = cy + r * Math.sin(rad(endDeg));
  const large = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/**
 * Renders the iconic TradeZella semi-circular multi-segment arc gauge
 * (emerald wins, neutral gray breakevens, coral losses) with centered bold win %
 * and optional count badges below.
 */
export function renderWinRateGauge(
  container: HTMLElement,
  winPct: number,
  lossPct: number,
  bePct: number,
  opts: WinRateGaugeOptions = {},
): ChartHandle {
  const compact = opts.compact ?? false;
  const showLegend = opts.showLegend ?? !compact;
  const thickness = opts.thickness ?? (compact ? 9 : 13);

  const safeWin = Number.isFinite(winPct) ? Math.max(0, winPct) : 0;
  const safeLoss = Number.isFinite(lossPct) ? Math.max(0, lossPct) : 0;
  const safeBe = Number.isFinite(bePct) ? Math.max(0, bePct) : 0;
  const rawSum = safeWin + safeBe + safeLoss;
  const wNorm = rawSum > 0 ? (safeWin / rawSum) * 100 : 0;
  const bNorm = rawSum > 0 ? (safeBe / rawSum) * 100 : 0;
  const lNorm = rawSum > 0 ? (safeLoss / rawSum) * 100 : 0;

  return mountResponsive(
    container,
    (measuredW) => {
      container.innerHTML = '';
      const width = opts.width ?? (compact ? Math.min(126, Math.max(88, measuredW)) : Math.min(260, measuredW));
      const height = opts.height ?? Math.round(width * 0.56 + 10);
      const r = Math.max(24, Math.min(width / 2 - thickness, height - thickness - 10));
      const cx = width / 2;
      const cy = height - thickness * 0.55;

      const wrap = document.createElement('div');
      Object.assign(wrap.style, {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        width: '100%',
        fontFamily: "var(--font-sans, 'Inter', sans-serif)",
      });

      const svg = svgEl('svg', {
        viewBox: `0 0 ${width} ${height}`,
        width: String(width),
        height: String(height),
        style: 'display:block;overflow:visible;',
      });

      // Background track arc (180..360 deg in SVG coords = left to right over top)
      svg.appendChild(
        svgEl('path', {
          d: describeArc(cx, cy, r, 180, 360),
          fill: 'none',
          stroke: 'var(--bg-subtle, #f1f3f9)',
          'stroke-width': String(thickness),
          'stroke-linecap': 'round',
        }),
      );

      const segments = [
        {
          label: 'Wins',
          pct: wNorm,
          rawPct: safeWin,
          count: opts.counts?.wins,
          color: 'var(--profit, #10b981)',
        },
        {
          label: 'Breakeven',
          pct: bNorm,
          rawPct: safeBe,
          count: opts.counts?.be,
          color: 'var(--text-subtle, #9ca3af)',
        },
        {
          label: 'Losses',
          pct: lNorm,
          rawPct: safeLoss,
          count: opts.counts?.losses,
          color: 'var(--loss, #ef4444)',
        },
      ].filter((s) => s.pct > 0.25);

      const gapDeg = segments.length > 1 ? 2.4 : 0;
      let cursor = 180;
      segments.forEach((seg, idx) => {
        const span = (seg.pct / 100) * 180;
        const start = cursor + (idx === 0 ? 0 : gapDeg / 2);
        const end = cursor + span - (idx === segments.length - 1 ? 0 : gapDeg / 2);
        cursor += span;
        if (end <= start) return;

        const path = svgEl('path', {
          d: describeArc(cx, cy, r, start, end),
          fill: 'none',
          stroke: seg.color,
          'stroke-width': String(thickness),
          'stroke-linecap': 'butt',
          style: 'cursor:pointer;transition:stroke-width 120ms ease, opacity 120ms ease;',
        });

        const onMove = (ev: MouseEvent) => {
          path.setAttribute('stroke-width', String(thickness + 2.5));
          showTooltip(
            ev.clientX,
            ev.clientY,
            buildTooltipHtml(
              seg.label,
              { text: `${seg.rawPct.toFixed(1)}%`, color: seg.color },
              seg.count !== undefined ? [`${seg.count} trades`] : undefined,
            ),
          );
        };
        const onLeave = () => {
          path.setAttribute('stroke-width', String(thickness));
          hideChartTooltip();
        };
        path.addEventListener('mouseenter', onMove);
        path.addEventListener('mousemove', onMove);
        path.addEventListener('mouseleave', onLeave);
        svg.appendChild(path);
      });

      const pctText = svgEl('text', {
        x: cx.toFixed(1),
        y: (cy - (compact ? 6 : 16)).toFixed(1),
        'text-anchor': 'middle',
        fill: 'var(--text-primary, #111827)',
        'font-size': compact ? '14' : '22',
        'font-weight': '800',
        style: 'font-variant-numeric:tabular-nums;',
      });
      pctText.textContent = `${safeWin.toFixed(compact ? 0 : 1)}%`;
      svg.appendChild(pctText);

      if (!compact && opts.label !== '') {
        const sub = svgEl('text', {
          x: cx.toFixed(1),
          y: (cy - 1).toFixed(1),
          'text-anchor': 'middle',
          fill: 'var(--text-muted, #6b7280)',
          'font-size': '11',
          'font-weight': '600',
        });
        sub.textContent = opts.label ?? 'Win Rate';
        svg.appendChild(sub);
      }

      wrap.appendChild(svg);

      if (showLegend) {
        const leg = document.createElement('div');
        Object.assign(leg.style, {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          marginTop: '6px',
          flexWrap: 'wrap',
          fontSize: '11px',
          fontWeight: '600',
          fontVariantNumeric: 'tabular-nums',
        });
        const pill = (bg: string, fg: string, text: string) =>
          `<span style="padding:2px 8px;border-radius:999px;background:${bg};color:${fg};">${escapeHtml(text)}</span>`;
        const wText = opts.counts ? `${opts.counts.wins}W` : `${safeWin.toFixed(1)}% W`;
        const bText = opts.counts ? `${opts.counts.be}BE` : `${safeBe.toFixed(1)}% BE`;
        const lText = opts.counts ? `${opts.counts.losses}L` : `${safeLoss.toFixed(1)}% L`;
        leg.innerHTML =
          pill('var(--profit-bg, #ecfdf5)', 'var(--profit-strong, #059669)', wText) +
          pill('var(--bg-subtle, #f1f3f9)', 'var(--text-muted, #6b7280)', bText) +
          pill('var(--loss-bg, #fef2f2)', 'var(--loss-strong, #dc2626)', lText);
        wrap.appendChild(leg);
      }

      container.appendChild(wrap);
    },
    compact ? 70 : 120,
  );
}

/* -------------------------------------------------------------------------- */
/*                  6. Dual Horizontal Avg Win vs Loss Bar                    */
/* -------------------------------------------------------------------------- */

/**
 * Renders TradeZella's signature dual horizontal Avg Win vs Avg Loss ratio bar
 * with emerald left win proportion, coral right loss proportion, and ratio badge.
 */
export function renderAvgWinLossBar(
  container: HTMLElement,
  avgWin: number,
  avgLoss: number,
  ratioLabel?: string,
  opts: AvgWinLossOptions = {},
): ChartHandle {
  const fmt = opts.valueFormatter ?? defaultNumberFmt;
  const compact = opts.compact ?? false;
  const showHeader = opts.showHeader ?? true;
  const showValues = opts.showValues ?? true;
  const wVal = Number.isFinite(avgWin) ? Math.max(0, Math.abs(avgWin)) : 0;
  const lVal = Number.isFinite(avgLoss) ? Math.max(0, Math.abs(avgLoss)) : 0;
  const total = wVal + lVal;
  const wPct = total > 0 ? (wVal / total) * 100 : 50;
  const lPct = total > 0 ? (lVal / total) * 100 : 50;
  const computedRatio =
    ratioLabel ?? (lVal > 0 ? `${(wVal / lVal).toFixed(2)}x` : wVal > 0 ? '∞' : '0.00x');

  container.innerHTML = '';
  const wrap = document.createElement('div');
  Object.assign(wrap.style, {
    width: '100%',
    fontFamily: "var(--font-sans, 'Inter', sans-serif)",
    fontVariantNumeric: 'tabular-nums',
  });

  if (showHeader) {
    const hdr = document.createElement('div');
    Object.assign(hdr.style, {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      marginBottom: compact ? '4px' : '6px',
    });
    hdr.innerHTML =
      `<span style="font-size:${compact ? '10.5px' : '11.5px'};font-weight:600;color:var(--text-muted,#6b7280);">Win / Loss Ratio</span>` +
      `<span style="font-size:${compact ? '13px' : '15px'};font-weight:800;color:var(--text-primary,#111827);">${escapeHtml(computedRatio)}</span>`;
    wrap.appendChild(hdr);
  }

  const bar = document.createElement('div');
  Object.assign(bar.style, {
    display: 'flex',
    width: '100%',
    height: compact ? '8px' : '11px',
    borderRadius: '999px',
    overflow: 'hidden',
    background: 'var(--bg-subtle, #f1f3f9)',
    gap: '2px',
  });

  const winSeg = document.createElement('div');
  Object.assign(winSeg.style, {
    width: `${wPct.toFixed(2)}%`,
    background: 'var(--profit, #10b981)',
    borderRadius: '999px 2px 2px 999px',
    cursor: 'pointer',
    transition: 'filter 120ms ease',
  });

  const lossSeg = document.createElement('div');
  Object.assign(lossSeg.style, {
    width: `${lPct.toFixed(2)}%`,
    background: 'var(--loss, #ef4444)',
    borderRadius: '2px 999px 999px 2px',
    cursor: 'pointer',
    transition: 'filter 120ms ease',
  });

  const onWinMove = (ev: MouseEvent) => {
    winSeg.style.filter = 'brightness(1.08)';
    showTooltip(
      ev.clientX,
      ev.clientY,
      buildTooltipHtml(opts.winTitle ?? 'Avg Win', { text: fmt(wVal), color: 'var(--profit-strong, #059669)' }, [
        `${wPct.toFixed(1)}% of combined magnitude`,
      ]),
    );
  };
  const onLossMove = (ev: MouseEvent) => {
    lossSeg.style.filter = 'brightness(1.08)';
    showTooltip(
      ev.clientX,
      ev.clientY,
      buildTooltipHtml(opts.lossTitle ?? 'Avg Loss', { text: fmt(-lVal), color: 'var(--loss-strong, #dc2626)' }, [
        `${lPct.toFixed(1)}% of combined magnitude`,
      ]),
    );
  };
  const onLeave = () => {
    winSeg.style.filter = '';
    lossSeg.style.filter = '';
    hideChartTooltip();
  };

  winSeg.addEventListener('mouseenter', onWinMove);
  winSeg.addEventListener('mousemove', onWinMove);
  winSeg.addEventListener('mouseleave', onLeave);
  lossSeg.addEventListener('mouseenter', onLossMove);
  lossSeg.addEventListener('mousemove', onLossMove);
  lossSeg.addEventListener('mouseleave', onLeave);

  bar.appendChild(winSeg);
  bar.appendChild(lossSeg);
  wrap.appendChild(bar);

  if (showValues) {
    const valsRow = document.createElement('div');
    Object.assign(valsRow.style, {
      display: 'flex',
      justifyContent: 'space-between',
      marginTop: compact ? '4px' : '6px',
      fontSize: compact ? '10.5px' : '11.5px',
      fontWeight: '700',
    });
    valsRow.innerHTML =
      `<span style="color:var(--profit-strong,#059669);">${escapeHtml(fmt(wVal))}</span>` +
      `<span style="color:var(--loss-strong,#dc2626);">${escapeHtml(fmt(-lVal))}</span>`;
    wrap.appendChild(valsRow);
  }

  container.appendChild(wrap);
  const cleanup = () => {
    winSeg.removeEventListener('mouseenter', onWinMove);
    winSeg.removeEventListener('mousemove', onWinMove);
    winSeg.removeEventListener('mouseleave', onLeave);
    lossSeg.removeEventListener('mouseenter', onLossMove);
    lossSeg.removeEventListener('mousemove', onLossMove);
    lossSeg.removeEventListener('mouseleave', onLeave);
    hideChartTooltip();
  };
  registerCleanup(container, cleanup);
  return { destroy: cleanup };
}

/* -------------------------------------------------------------------------- */
/*                       7. Interactive Scatter Chart                         */
/* -------------------------------------------------------------------------- */

/**
 * Renders a Trade Time / Duration / MAE-MFE scatter plot with quadrant zero
 * lines, crisp axes, hover halo highlight, and interactive tooltips.
 */
export function renderScatterChart(
  container: HTMLElement,
  points: ScatterPoint[],
  opts: ScatterChartOptions = {},
): ChartHandle {
  const height = opts.height ?? 240;
  if (!points || points.length === 0) {
    renderEmpty(container, opts.emptyMessage ?? 'No points to display', height);
    return { destroy: () => undefined };
  }

  const xFmt = opts.xFormatter ?? ((x: number) => String(Number(x.toFixed(1))));
  const yFmt = opts.yFormatter ?? defaultNumberFmt;
  const defaultR = opts.defaultRadius ?? 5.5;
  const showXZero = opts.showXZeroLine ?? false;
  const showYZero = opts.showYZeroLine ?? true;

  return mountResponsive(container, (width) => {
    container.innerHTML = '';

    const pad = { top: 16, right: 34, bottom: opts.xLabel ? 40 : 28, left: opts.yLabel ? 72 : 56 };
    const plotW = Math.max(40, width - pad.left - pad.right);
    const plotH = Math.max(40, height - pad.top - pad.bottom);

    const safeDefaultR = Math.max(0, Number.isFinite(defaultR) ? defaultR : 5.5);
    const safePoints = points.map((p) => ({
      point: p,
      x: Number.isFinite(p.x) ? p.x : 0,
      y: Number.isFinite(p.y) ? p.y : 0,
      r: Math.max(0, p.r !== undefined && Number.isFinite(p.r) ? p.r : safeDefaultR),
    }));
    const xs = safePoints.map((sp) => sp.x);
    const ys = safePoints.map((sp) => sp.y);
    const allXNonNeg = xs.every((v) => v >= 0);
    const allYNonNeg = ys.every((v) => v >= 0);
    const rawXMin = Math.min(...xs, showXZero ? 0 : Infinity);
    const rawXMax = Math.max(...xs, showXZero ? 0 : -Infinity);
    const rawYMin = Math.min(...ys, showYZero ? 0 : Infinity);
    const rawYMax = Math.max(...ys, showYZero ? 0 : -Infinity);

    let optXMin = opts.xMin !== undefined && Number.isFinite(opts.xMin) ? opts.xMin : undefined;
    let optXMax = opts.xMax !== undefined && Number.isFinite(opts.xMax) ? opts.xMax : undefined;
    if (optXMin !== undefined && optXMax !== undefined && optXMin > optXMax) {
      const tmp = optXMin;
      optXMin = optXMax;
      optXMax = tmp;
    }
    let optYMin = opts.yMin !== undefined && Number.isFinite(opts.yMin) ? opts.yMin : undefined;
    let optYMax = opts.yMax !== undefined && Number.isFinite(opts.yMax) ? opts.yMax : undefined;
    if (optYMin !== undefined && optYMax !== undefined && optYMin > optYMax) {
      const tmp = optYMin;
      optYMin = optYMax;
      optYMax = tmp;
    }

    const xPad = (rawXMax - rawXMin || 2) * 0.08;
    const yPad = (rawYMax - rawYMin || 100) * 0.1;

    const looksLikeHourAxis =
      optXMax === undefined &&
      allXNonNeg &&
      rawXMax <= 24 &&
      (Boolean(opts.xLabel && /entry\s*time|hour|time\s*of\s*day/i.test(opts.xLabel)) ||
        /^\d{2}:\d{2}$/.test(xFmt(xs[0])));

    let xLo =
      optXMin !== undefined
        ? optXMin
        : allXNonNeg
          ? Math.max(0, rawXMin - xPad)
          : rawXMin - xPad;
    let xHi =
      optXMax !== undefined
        ? optXMax
        : looksLikeHourAxis
          ? Math.min(24, rawXMax + xPad)
          : rawXMax + xPad;
    if (xLo > xHi) {
      const tmp = xLo;
      xLo = xHi;
      xHi = tmp;
    }

    let xTicks: number[];
    if (opts.xTicks && opts.xTicks.length > 0) {
      xTicks = opts.xTicks.filter(
        (t) =>
          Number.isFinite(t) &&
          (optXMin === undefined || t >= optXMin - 1e-9) &&
          (optXMax === undefined || t <= optXMax + 1e-9),
      );
    } else {
      xTicks = niceTicks(xLo, xHi, Math.max(3, Math.floor(plotW / 80))).filter(
        (t) =>
          Number.isFinite(t) &&
          (!allXNonNeg || optXMin !== undefined || t >= -1e-9) &&
          (!looksLikeHourAxis || t <= 24 + 1e-9) &&
          (optXMin === undefined || t >= optXMin - 1e-9) &&
          (optXMax === undefined || t <= optXMax + 1e-9),
      );
    }
    if (xTicks.length === 0) {
      const lo = optXMin !== undefined ? Math.max(xLo, optXMin) : xLo;
      const hi = optXMax !== undefined ? Math.min(xHi, optXMax) : xHi;
      xTicks = lo === hi ? [lo] : [lo, hi];
    }

    let yLo =
      optYMin !== undefined
        ? optYMin
        : allYNonNeg
          ? Math.max(0, rawYMin - yPad)
          : rawYMin - yPad;
    let yHi = optYMax !== undefined ? optYMax : rawYMax + yPad;
    if (yLo > yHi) {
      const tmp = yLo;
      yLo = yHi;
      yHi = tmp;
    }

    let yTicks = niceTicks(yLo, yHi, 5).filter(
      (t) =>
        Number.isFinite(t) &&
        (!allYNonNeg || optYMin !== undefined || t >= -1e-9) &&
        (optYMin === undefined || t >= optYMin - 1e-9) &&
        (optYMax === undefined || t <= optYMax + 1e-9),
    );
    if (yTicks.length === 0) {
      const lo = optYMin !== undefined ? Math.max(yLo, optYMin) : yLo;
      const hi = optYMax !== undefined ? Math.min(yHi, optYMax) : yHi;
      yTicks = lo === hi ? [lo] : [lo, hi];
    }

    const xMin =
      optXMin !== undefined
        ? optXMin
        : allXNonNeg
          ? Math.max(0, Math.min(xTicks[0], rawXMin))
          : Math.min(xTicks[0], rawXMin);
    let xMax =
      optXMax !== undefined
        ? optXMax
        : looksLikeHourAxis
          ? Math.min(24, Math.max(xTicks[xTicks.length - 1], rawXMax))
          : Math.max(xTicks[xTicks.length - 1], rawXMax);
    if (xMax <= xMin) xMax = xMin + 1;

    const yMin =
      optYMin !== undefined
        ? optYMin
        : allYNonNeg
          ? Math.max(0, Math.min(yTicks[0], rawYMin))
          : Math.min(yTicks[0], rawYMin);
    let yMax =
      optYMax !== undefined ? optYMax : Math.max(yTicks[yTicks.length - 1], rawYMax);
    if (yMax <= yMin) yMax = yMin + 1;

    const xSpan = xMax - xMin || 1;
    const ySpan = yMax - yMin || 1;

    const xOf = (x: number) => pad.left + ((x - xMin) / xSpan) * plotW;
    const yOf = (y: number) => pad.top + ((yMax - y) / ySpan) * plotH;

    const svg = svgEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      width: '100%',
      height: String(height),
      style: 'display:block;overflow:visible;',
    });

    // Horizontal grid & Y labels
    for (const t of yTicks) {
      const y = yOf(t);
      svg.appendChild(
        svgEl('line', {
          x1: pad.left,
          y1: y.toFixed(1),
          x2: pad.left + plotW,
          y2: y.toFixed(1),
          stroke: 'var(--chart-grid, #eceff4)',
          'stroke-width': '1',
        }),
      );
      const lbl = svgEl('text', {
        x: pad.left - 8,
        y: (y + 3.5).toFixed(1),
        'text-anchor': 'end',
        fill: 'var(--text-muted, #6b7280)',
        'font-size': '10.5',
        style: 'font-variant-numeric:tabular-nums;',
      });
      lbl.textContent = defaultCompactFmt(t) === '$0' && !opts.yFormatter ? '0' : opts.yFormatter ? yFmt(t) : defaultCompactFmt(t);
      svg.appendChild(lbl);
    }

    // Vertical grid & deduplicated X labels
    const seenXLabels = new Set<string>();
    for (const t of xTicks) {
      const label = xFmt(t);
      if (seenXLabels.has(label)) continue;
      seenXLabels.add(label);
      const x = xOf(t);
      svg.appendChild(
        svgEl('line', {
          x1: x.toFixed(1),
          y1: pad.top,
          x2: x.toFixed(1),
          y2: pad.top + plotH,
          stroke: 'var(--chart-grid, #eceff4)',
          'stroke-width': '1',
          'stroke-dasharray': '2,3',
        }),
      );
      const lbl = svgEl('text', {
        x: x.toFixed(1),
        y: pad.top + plotH + 16,
        'text-anchor': 'middle',
        fill: 'var(--text-muted, #6b7280)',
        'font-size': '10.5',
        style: 'font-variant-numeric:tabular-nums;',
      });
      lbl.textContent = label;
      svg.appendChild(lbl);
    }

    // Quadrant zero lines
    if (showYZero && yMin <= 0 && yMax >= 0) {
      svg.appendChild(
        svgEl('line', {
          x1: pad.left,
          y1: yOf(0).toFixed(1),
          x2: pad.left + plotW,
          y2: yOf(0).toFixed(1),
          stroke: 'var(--text-subtle, #9ca3af)',
          'stroke-width': '1.2',
          'stroke-dasharray': '5,4',
        }),
      );
    }
    if (showXZero && xMin <= 0 && xMax >= 0) {
      svg.appendChild(
        svgEl('line', {
          x1: xOf(0).toFixed(1),
          y1: pad.top,
          x2: xOf(0).toFixed(1),
          y2: pad.top + plotH,
          stroke: 'var(--text-subtle, #9ca3af)',
          'stroke-width': '1.2',
          'stroke-dasharray': '5,4',
        }),
      );
    }

    if (opts.xLabel) {
      const xl = svgEl('text', {
        x: pad.left + plotW / 2,
        y: height - 6,
        'text-anchor': 'middle',
        fill: 'var(--text-muted, #6b7280)',
        'font-size': '11',
        'font-weight': '600',
      });
      xl.textContent = opts.xLabel;
      svg.appendChild(xl);
    }

    if (opts.yLabel) {
      const cyLabel = pad.top + plotH / 2;
      const yl = svgEl('text', {
        x: '14',
        y: cyLabel.toFixed(1),
        'text-anchor': 'middle',
        fill: 'var(--text-muted, #6b7280)',
        'font-size': '11',
        'font-weight': '600',
        transform: `rotate(-90 14 ${cyLabel.toFixed(1)})`,
      });
      yl.textContent = opts.yLabel;
      svg.appendChild(yl);
    }

    // Clip scatter points to plot rectangle
    const clipId = nextId('scatter-clip');
    const defs = svgEl('defs');
    const clip = svgEl('clipPath', { id: clipId });
    clip.appendChild(svgEl('rect', { x: pad.left, y: pad.top, width: plotW, height: plotH }));
    defs.appendChild(clip);
    svg.appendChild(defs);

    const pointsG = svgEl('g', { 'clip-path': `url(#${clipId})` });
    svg.appendChild(pointsG);

    // Points
    safePoints.forEach((sp, idx) => {
      const p = sp.point;
      const cx = xOf(sp.x);
      const cy = yOf(sp.y);
      const r = sp.r;
      const defaultColor = sp.y >= 0 ? 'var(--profit, #10b981)' : 'var(--loss, #ef4444)';
      const color = p.color ? safeCssColor(p.color, defaultColor) : defaultColor;

      const halo = svgEl('circle', {
        cx: cx.toFixed(1),
        cy: cy.toFixed(1),
        r: (r + 5).toFixed(1),
        fill: color,
        opacity: '0',
        style: 'pointer-events:none;transition:opacity 110ms ease;',
      });
      pointsG.appendChild(halo);

      const dot = svgEl('circle', {
        cx: cx.toFixed(1),
        cy: cy.toFixed(1),
        r: r.toFixed(1),
        fill: color,
        'fill-opacity': '0.78',
        stroke: 'var(--bg-surface, #ffffff)',
        'stroke-width': '1.4',
        style: `cursor:${opts.onPointClick ? 'pointer' : 'default'};transition:r 110ms ease, fill-opacity 110ms ease;`,
      });
      pointsG.appendChild(dot);

      const onMove = (ev: MouseEvent) => {
        halo.setAttribute('opacity', '0.22');
        dot.setAttribute('r', (r + 1.8).toFixed(1));
        dot.setAttribute('fill-opacity', '1');
        showTooltip(
          ev.clientX,
          ev.clientY,
          buildTooltipHtml(
            p.label,
            { text: yFmt(sp.y), color },
            [`X: ${xFmt(sp.x)}`, ...(p.tooltipLines ?? [])],
          ),
        );
      };
      const onLeave = () => {
        halo.setAttribute('opacity', '0');
        dot.setAttribute('r', r.toFixed(1));
        dot.setAttribute('fill-opacity', '0.78');
        hideChartTooltip();
      };
      dot.addEventListener('mouseenter', onMove);
      dot.addEventListener('mousemove', onMove);
      dot.addEventListener('mouseleave', onLeave);
      if (opts.onPointClick) {
        dot.addEventListener('click', () => opts.onPointClick?.(p, idx));
      }
    });

    container.appendChild(svg);
  });
}

/* -------------------------------------------------------------------------- */
/*                       8. Horizontal Bar Chart (Reports)                    */
/* -------------------------------------------------------------------------- */

/**
 * Renders clean horizontal comparison bars for Reports (setups, mistakes,
 * symbols, tags, sessions). Diverges cleanly from a center zero baseline when
 * both positive and negative values exist.
 */
export function renderHorizontalBarChart(
  container: HTMLElement,
  items: HorizontalBarItem[],
  opts: HorizontalBarOptions = {},
): ChartHandle {
  const sliced = !items
    ? []
    : opts.maxItems !== undefined
      ? items.slice(0, Math.max(0, opts.maxItems))
      : items;
  if (sliced.length === 0) {
    renderEmpty(container, opts.emptyMessage ?? 'No items to display', 140);
    return { destroy: () => undefined };
  }

  const fmt = opts.valueFormatter ?? defaultNumberFmt;
  const barH = opts.barHeight ?? 10;
  const normItems = sliced.map((item) => ({
    item,
    value: Number.isFinite(item.value) ? item.value : 0,
  }));
  const hasPos = normItems.some((n) => n.value > 0);
  const hasNeg = normItems.some((n) => n.value < 0);
  const diverging = hasPos && hasNeg && !opts.absoluteMode;
  const maxAbs = Math.max(1e-6, ...normItems.map((n) => Math.abs(n.value)));

  container.innerHTML = '';
  const list = document.createElement('div');
  Object.assign(list.style, {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    width: '100%',
    fontFamily: "var(--font-sans, 'Inter', sans-serif)",
    fontVariantNumeric: 'tabular-nums',
  });

  const cleanups: (() => void)[] = [];

  normItems.forEach(({ item, value }, idx) => {
    const row = document.createElement('div');
    Object.assign(row.style, {
      display: 'grid',
      gridTemplateColumns: 'minmax(90px, 1.15fr) minmax(100px, 2fr) minmax(76px, auto)',
      alignItems: 'center',
      gap: '12px',
      padding: '4px 6px',
      borderRadius: '6px',
      cursor: opts.onItemClick ? 'pointer' : 'default',
      transition: 'background 120ms ease',
    });

    const labelCol = document.createElement('div');
    Object.assign(labelCol.style, {
      minWidth: '0',
      display: 'flex',
      flexDirection: 'column',
      gap: '1px',
    });
    labelCol.innerHTML =
      `<span style="font-size:12.5px;font-weight:600;color:var(--text-primary,#111827);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
        item.label,
      )}</span>` +
      (item.secondary
        ? `<span style="font-size:10.5px;color:var(--text-muted,#6b7280);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
            item.secondary,
          )}</span>`
        : '');

    const barTrack = document.createElement('div');
    Object.assign(barTrack.style, {
      position: 'relative',
      height: `${barH}px`,
      borderRadius: '999px',
      background: 'var(--bg-subtle, #f1f3f9)',
      overflow: 'hidden',
    });

    const pct = value === 0 ? 0 : clamp((Math.abs(value) / maxAbs) * 100, 1.5, 100);
    const defaultBarColor = value >= 0 ? 'var(--profit, #10b981)' : 'var(--loss, #ef4444)';
    const defaultTextColor =
      value >= 0 ? 'var(--profit-strong, #059669)' : 'var(--loss-strong, #dc2626)';
    const barColor = item.color ? safeCssColor(item.color, defaultBarColor) : defaultBarColor;
    const textColor = item.color ? safeCssColor(item.color, defaultTextColor) : defaultTextColor;

    const fill = document.createElement('div');
    if (diverging) {
      const center = document.createElement('div');
      Object.assign(center.style, {
        position: 'absolute',
        left: '50%',
        top: '0',
        bottom: '0',
        width: '1px',
        background: 'var(--border-strong, #d1d5db)',
      });
      barTrack.appendChild(center);

      const halfPct = pct / 2;
      Object.assign(fill.style, {
        position: 'absolute',
        top: '0',
        bottom: '0',
        background: barColor,
        width: `${halfPct.toFixed(2)}%`,
        left: value >= 0 ? '50%' : `${(50 - halfPct).toFixed(2)}%`,
        borderRadius: value >= 0 ? '0 999px 999px 0' : '999px 0 0 999px',
      });
    } else {
      Object.assign(fill.style, {
        position: 'absolute',
        left: '0',
        top: '0',
        bottom: '0',
        width: `${pct.toFixed(2)}%`,
        background: barColor,
        borderRadius: '999px',
      });
    }
    barTrack.appendChild(fill);

    const valCol = document.createElement('div');
    Object.assign(valCol.style, {
      fontSize: '12.5px',
      fontWeight: '700',
      textAlign: 'right',
      color: textColor,
      whiteSpace: 'nowrap',
    });
    valCol.textContent = fmt(value);

    row.appendChild(labelCol);
    row.appendChild(barTrack);
    row.appendChild(valCol);

    const onMove = (ev: MouseEvent) => {
      row.style.background = 'var(--bg-hover, #f3f4f8)';
      showTooltip(
        ev.clientX,
        ev.clientY,
        buildTooltipHtml(
          item.label,
          { text: fmt(value), color: textColor },
          item.secondary ? [item.secondary, ...(item.tooltipLines ?? [])] : item.tooltipLines,
        ),
      );
    };
    const onLeave = () => {
      row.style.background = '';
      hideChartTooltip();
    };
    row.addEventListener('mouseenter', onMove);
    row.addEventListener('mousemove', onMove);
    row.addEventListener('mouseleave', onLeave);
    if (opts.onItemClick) {
      const clickHandler = () => opts.onItemClick?.(item, idx);
      row.addEventListener('click', clickHandler);
      cleanups.push(() => row.removeEventListener('click', clickHandler));
    }
    cleanups.push(() => {
      row.removeEventListener('mouseenter', onMove);
      row.removeEventListener('mousemove', onMove);
      row.removeEventListener('mouseleave', onLeave);
    });

    list.appendChild(row);
  });

  container.appendChild(list);
  const cleanup = () => {
    cleanups.forEach((fn) => fn());
    hideChartTooltip();
  };
  registerCleanup(container, cleanup);
  return { destroy: cleanup };
}

/* -------------------------------------------------------------------------- */
/*                     9. Inline Mini Sparkline SVG String                    */
/* -------------------------------------------------------------------------- */

/**
 * Returns a crisp inline SVG sparkline string suitable for embedding directly
 * inside Trades rows, Daily Journal headers, and Playbook cards.
 */
export function renderMiniSparkline(
  values: number[],
  width = 88,
  height = 28,
  color?: string,
): string {
  const safeW = Math.max(24, width);
  const safeH = Math.max(12, height);
  if (!values || values.length === 0) {
    return `<svg viewBox="0 0 ${safeW} ${safeH}" width="${safeW}" height="${safeH}" xmlns="${SVG_NS}" style="display:block;"><line x1="2" y1="${(safeH / 2).toFixed(1)}" x2="${safeW - 2}" y2="${(safeH / 2).toFixed(1)}" stroke="var(--border,#e5e7eb)" stroke-width="1.4" stroke-dasharray="2,2"/></svg>`;
  }

  const clean = values.map((v) => (Number.isFinite(v) ? v : 0));
  const last = clean[clean.length - 1];
  const first = clean[0];
  const defaultStroke =
    last > first || (last === first && last > 0)
      ? 'var(--profit, #10b981)'
      : last < first || last < 0
        ? 'var(--loss, #ef4444)'
        : 'var(--text-subtle, #9ca3af)';
  const stroke = safeCssColor(color, defaultStroke);

  const pad = 3;
  const innerW = safeW - pad * 2;
  const innerH = safeH - pad * 2;
  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const span = max - min || 1;

  const pts = clean.map((v, i) => ({
    x: clean.length === 1 ? safeW / 2 : pad + (i / (clean.length - 1)) * innerW,
    y: min === max ? safeH / 2 : pad + ((max - v) / span) * innerH,
  }));

  const gradId = nextId('sp');
  const lineD = buildMonotonePath(pts);
  const areaD =
    pts.length > 1
      ? `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${safeH - pad} L ${pts[0].x.toFixed(1)} ${safeH - pad} Z`
      : '';
  const lastPt = pts[pts.length - 1];

  return (
    `<svg viewBox="0 0 ${safeW} ${safeH}" width="${safeW}" height="${safeH}" xmlns="${SVG_NS}" style="display:block;overflow:visible;">` +
    `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0%" stop-color="${stroke}" stop-opacity="0.22"/>` +
    `<stop offset="100%" stop-color="${stroke}" stop-opacity="0"/>` +
    `</linearGradient></defs>` +
    (areaD ? `<path d="${areaD}" fill="url(#${gradId})"/>` : '') +
    `<path d="${lineD}" fill="none" stroke="${stroke}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle cx="${lastPt.x.toFixed(1)}" cy="${lastPt.y.toFixed(1)}" r="2.2" fill="${stroke}"/>` +
    `</svg>`
  );
}

/* -------------------------------------------------------------------------- */
/*                  10. Progress Tracker Rule-Adherence Heatmap               */
/* -------------------------------------------------------------------------- */

function getHeatmapLevelColor(level: number): string {
  const safeLevel = Number.isFinite(level) ? Math.round(level) : 0;
  const clamped = clamp(safeLevel, 0, 4);
  const defaults = ['#eef0f5', '#d7f3e6', '#8ee0bc', '#34c287', '#059669'];
  return `var(--heatmap-${clamped}, ${defaults[clamped]})`;
}

/**
 * Renders a TradeZella Progress Tracker GitHub-style rule-adherence heatmap
 * grid with hover tooltips and optional legend.
 */
export function renderProgressHeatmap(
  container: HTMLElement,
  cells: ProgressHeatmapCell[],
  opts: ProgressHeatmapOptions = {},
): ChartHandle {
  const rawRows = opts.rows ?? 7;
  const rows = Math.max(1, Number.isFinite(rawRows) ? Math.floor(rawRows) : 7);
  const cellSize = opts.cellSize ?? 13;
  const gap = opts.gap ?? 3;
  const showLegend = opts.showLegend ?? true;
  const showDayLabels = opts.showDayLabels ?? rows === 7;

  if (!cells || cells.length === 0) {
    renderEmpty(container, 'No adherence logs yet', 120);
    return { destroy: () => undefined };
  }

  container.innerHTML = '';
  const wrap = document.createElement('div');
  Object.assign(wrap.style, {
    width: '100%',
    overflowX: 'auto',
    fontFamily: "var(--font-sans, 'Inter', sans-serif)",
  });

  const cols = Math.ceil(cells.length / rows);
  const labelW = showDayLabels ? 28 : 0;
  const svgW = labelW + cols * (cellSize + gap);
  const svgH = rows * (cellSize + gap) + 4;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${svgW} ${svgH}`,
    width: String(svgW),
    height: String(svgH),
    style: 'display:block;',
  });

  if (showDayLabels) {
    const dayNames = ['Mon', '', 'Wed', '', 'Fri', '', ''];
    dayNames.forEach((d, r) => {
      if (!d) return;
      const txt = svgEl('text', {
        x: '0',
        y: (r * (cellSize + gap) + cellSize * 0.78).toFixed(1),
        fill: 'var(--text-subtle, #9ca3af)',
        'font-size': '9.5',
        'font-weight': '500',
      });
      txt.textContent = d;
      svg.appendChild(txt);
    });
  }

  const cleanups: (() => void)[] = [];

  cells.forEach((cell, i) => {
    const col = Math.floor(i / rows);
    const row = i % rows;
    const x = labelW + col * (cellSize + gap);
    const y = row * (cellSize + gap);

    const rect = svgEl('rect', {
      x: String(x),
      y: String(y),
      width: String(cellSize),
      height: String(cellSize),
      rx: '3',
      fill: getHeatmapLevelColor(cell.colorLevel),
      stroke: 'transparent',
      'stroke-width': '1.5',
      style: `cursor:${opts.onCellClick ? 'pointer' : 'default'};transition:stroke 100ms ease;`,
    });

    const onMove = (ev: MouseEvent) => {
      rect.setAttribute('stroke', 'var(--brand, #5b4af6)');
      const safeScore = Number.isFinite(cell.score) ? Math.round(cell.score) : 0;
      showTooltip(
        ev.clientX,
        ev.clientY,
        buildTooltipHtml(
          cell.date,
          {
            text: `${safeScore}% adherence`,
            color: cell.colorLevel >= 3 ? 'var(--profit-strong, #059669)' : 'var(--text-primary, #111827)',
          },
          [cell.label],
        ),
      );
    };
    const onLeave = () => {
      rect.setAttribute('stroke', 'transparent');
      hideChartTooltip();
    };
    rect.addEventListener('mouseenter', onMove);
    rect.addEventListener('mousemove', onMove);
    rect.addEventListener('mouseleave', onLeave);
    if (opts.onCellClick) {
      const click = () => opts.onCellClick?.(cell);
      rect.addEventListener('click', click);
      cleanups.push(() => rect.removeEventListener('click', click));
    }
    cleanups.push(() => {
      rect.removeEventListener('mouseenter', onMove);
      rect.removeEventListener('mousemove', onMove);
      rect.removeEventListener('mouseleave', onLeave);
    });
    svg.appendChild(rect);
  });

  wrap.appendChild(svg);

  if (showLegend) {
    const leg = document.createElement('div');
    Object.assign(leg.style, {
      display: 'flex',
      alignItems: 'center',
      gap: '4px',
      marginTop: '8px',
      fontSize: '10px',
      color: 'var(--text-muted, #6b7280)',
    });
    leg.innerHTML =
      `<span style="margin-right:2px;">Less</span>` +
      [0, 1, 2, 3, 4]
        .map(
          (lvl) =>
            `<span style="width:10px;height:10px;border-radius:2px;display:inline-block;background:${getHeatmapLevelColor(
              lvl,
            )};"></span>`,
        )
        .join('') +
      `<span style="margin-left:2px;">More</span>`;
    wrap.appendChild(leg);
  }

  container.appendChild(wrap);
  const cleanup = () => {
    cleanups.forEach((fn) => fn());
    hideChartTooltip();
  };
  registerCleanup(container, cleanup);
  return { destroy: cleanup };
}

/* -------------------------------------------------------------------------- */
/*                     11. 52-Week Full-Year P&L Heatmap                      */
/* -------------------------------------------------------------------------- */

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatIsoDateUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Renders a full 52/53-week yearly P&L heatmap calendar with diverging emerald/coral
 * intensity scaling, month headers, weekday labels, and interactive day tooltips.
 */
export function renderYearlyHeatmap(
  container: HTMLElement,
  days: YearlyHeatmapDay[],
  year: number,
  opts: YearlyHeatmapOptions = {},
): ChartHandle {
  const cellSize = opts.cellSize ?? 11;
  const gap = opts.gap ?? 2.5;
  const fmt = opts.valueFormatter ?? defaultNumberFmt;
  const showLegend = opts.showLegend ?? true;

  const map = new Map<string, YearlyHeatmapDay>();
  let maxAbsWin = 0;
  let maxAbsLoss = 0;
  for (const d of days ?? []) {
    const pnl = Number.isFinite(d.pnl) ? d.pnl : 0;
    const trades = Number.isFinite(d.trades) ? Math.max(0, Math.floor(d.trades)) : 0;
    map.set(d.date, { date: d.date, pnl, trades });
    if (pnl > maxAbsWin) maxAbsWin = pnl;
    if (pnl < 0 && Math.abs(pnl) > maxAbsLoss) maxAbsLoss = Math.abs(pnl);
  }

  const cellStyle = (entry?: YearlyHeatmapDay): { fill: string; fillOpacity?: string } => {
    if (!entry || entry.trades === 0) return { fill: 'var(--heatmap-0, #eef0f5)' };
    if (entry.pnl === 0) return { fill: 'var(--border-strong, #d1d5db)' };
    if (entry.pnl > 0) {
      const r = maxAbsWin > 0 ? entry.pnl / maxAbsWin : 0;
      if (r < 0.25) return { fill: 'var(--heatmap-1, #d7f3e6)' };
      if (r < 0.5) return { fill: 'var(--heatmap-2, #8ee0bc)' };
      if (r < 0.78) return { fill: 'var(--heatmap-3, #34c287)' };
      return { fill: 'var(--heatmap-4, #059669)' };
    }
    const r = maxAbsLoss > 0 ? Math.abs(entry.pnl) / maxAbsLoss : 0;
    if (r < 0.25) return { fill: 'var(--loss, #ef4444)', fillOpacity: '0.28' };
    if (r < 0.5) return { fill: 'var(--loss, #ef4444)', fillOpacity: '0.50' };
    if (r < 0.78) return { fill: 'var(--loss, #ef4444)', fillOpacity: '0.75' };
    return { fill: 'var(--loss-strong, #dc2626)' };
  };

  // Start at Sunday on or before Jan 1
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const dec31 = new Date(Date.UTC(year, 11, 31));
  const start = new Date(jan1);
  start.setUTCDate(start.getUTCDate() - jan1.getUTCDay());

  const totalDays = Math.round((dec31.getTime() - start.getTime()) / 86400000) + 1;
  const totalWeeks = Math.ceil(totalDays / 7);

  container.innerHTML = '';
  const wrap = document.createElement('div');
  Object.assign(wrap.style, {
    width: '100%',
    overflowX: 'auto',
    fontFamily: "var(--font-sans, 'Inter', sans-serif)",
  });

  const labelW = 28;
  const headerH = 16;
  const pitch = cellSize + gap;
  const svgW = labelW + totalWeeks * pitch + 2;
  const svgH = headerH + 7 * pitch + 2;

  const svg = svgEl('svg', {
    viewBox: `0 0 ${svgW} ${svgH}`,
    width: String(svgW),
    height: String(svgH),
    style: 'display:block;',
  });

  // Weekday axis labels
  ['', 'Mon', '', 'Wed', '', 'Fri', ''].forEach((label, row) => {
    if (!label) return;
    const t = svgEl('text', {
      x: '0',
      y: (headerH + row * pitch + cellSize * 0.82).toFixed(1),
      fill: 'var(--text-subtle, #9ca3af)',
      'font-size': '9.5',
    });
    t.textContent = label;
    svg.appendChild(t);
  });

  const seenMonths = new Set<number>();
  const cleanups: (() => void)[] = [];

  for (let w = 0; w < totalWeeks; w += 1) {
    for (let r = 0; r < 7; r += 1) {
      const cur = new Date(start);
      cur.setUTCDate(start.getUTCDate() + w * 7 + r);
      if (cur.getUTCFullYear() !== year) continue;

      const m = cur.getUTCMonth();
      if (!seenMonths.has(m) && cur.getUTCDate() <= 7) {
        seenMonths.add(m);
        const mt = svgEl('text', {
          x: (labelW + w * pitch).toFixed(1),
          y: '11',
          fill: 'var(--text-muted, #6b7280)',
          'font-size': '9.5',
          'font-weight': '600',
        });
        mt.textContent = MONTH_LABELS[m];
        svg.appendChild(mt);
      }

      const iso = formatIsoDateUtc(cur);
      const entry = map.get(iso);
      const style = cellStyle(entry);
      const rect = svgEl('rect', {
        x: (labelW + w * pitch).toFixed(1),
        y: (headerH + r * pitch).toFixed(1),
        width: String(cellSize),
        height: String(cellSize),
        rx: '2.5',
        fill: style.fill,
        'fill-opacity': style.fillOpacity,
        stroke: 'transparent',
        'stroke-width': '1.5',
        style: `cursor:${opts.onDayClick ? 'pointer' : 'default'};transition:stroke 90ms ease;`,
      });

      const onMove = (ev: MouseEvent) => {
        rect.setAttribute('stroke', 'var(--text-primary, #111827)');
        const pnl = entry?.pnl ?? 0;
        const trades = entry?.trades ?? 0;
        const col =
          trades === 0
            ? 'var(--text-muted, #6b7280)'
            : pnl > 0
              ? 'var(--profit-strong, #059669)'
              : pnl < 0
                ? 'var(--loss-strong, #dc2626)'
                : 'var(--text-primary, #111827)';
        showTooltip(
          ev.clientX,
          ev.clientY,
          buildTooltipHtml(
            iso,
            trades > 0 ? { text: fmt(pnl), color: col } : { text: 'No trades', color: col },
            trades > 0 ? [`${trades} trade${trades === 1 ? '' : 's'}`] : undefined,
          ),
        );
      };
      const onLeave = () => {
        rect.setAttribute('stroke', 'transparent');
        hideChartTooltip();
      };
      rect.addEventListener('mouseenter', onMove);
      rect.addEventListener('mousemove', onMove);
      rect.addEventListener('mouseleave', onLeave);
      if (opts.onDayClick) {
        const click = () => opts.onDayClick?.(entry ?? { date: iso, pnl: 0, trades: 0 });
        rect.addEventListener('click', click);
        cleanups.push(() => rect.removeEventListener('click', click));
      }
      cleanups.push(() => {
        rect.removeEventListener('mouseenter', onMove);
        rect.removeEventListener('mousemove', onMove);
        rect.removeEventListener('mouseleave', onLeave);
      });
      svg.appendChild(rect);
    }
  }

  wrap.appendChild(svg);

  if (showLegend) {
    const leg = document.createElement('div');
    Object.assign(leg.style, {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: '8px',
      fontSize: '10px',
      color: 'var(--text-muted, #6b7280)',
    });
    const swatches: { bg: string; opacity?: string }[] = [
      { bg: 'var(--loss-strong, #dc2626)' },
      { bg: 'var(--loss, #ef4444)', opacity: '0.50' },
      { bg: 'var(--heatmap-0, #eef0f5)' },
      { bg: 'var(--heatmap-2, #8ee0bc)' },
      { bg: 'var(--heatmap-4, #059669)' },
    ];
    leg.innerHTML =
      `<span>${year} Daily P&amp;L</span>` +
      `<span style="display:inline-flex;align-items:center;gap:3px;">` +
      `<span style="margin-right:2px;">Loss</span>` +
      swatches
        .map(
          (s) =>
            `<span style="width:10px;height:10px;border-radius:2px;display:inline-block;background:${s.bg};${s.opacity ? `opacity:${s.opacity};` : ''}"></span>`,
        )
        .join('') +
      `<span style="margin-left:2px;">Profit</span></span>`;
    wrap.appendChild(leg);
  }

  container.appendChild(wrap);
  const cleanup = () => {
    cleanups.forEach((fn) => fn());
    hideChartTooltip();
  };
  registerCleanup(container, cleanup);
  return { destroy: cleanup };
}

/* -------------------------------------------------------------------------- */
/*                     12. TradeZella MAE / MFE Zella Scale                   */
/* -------------------------------------------------------------------------- */

/**
 * Renders the iconic horizontal TradeZella MAE / MFE / Realized Exit Zella Scale
 * bar showing max adverse excursion (red), entry anchor (0), realized exit dot,
 * optional best exit marker, and max favorable excursion (emerald).
 */
export function renderZellaScale(
  container: HTMLElement,
  mae: number,
  mfe: number,
  netPnl: number,
  bestExitPnl?: number,
  formatter: (v: number) => string = defaultNumberFmt,
  opts: ZellaScaleOptions = {},
): ChartHandle {
  const compact = opts.compact ?? false;
  const showDetails = opts.showDetails ?? !compact;
  const trackH = opts.trackHeight ?? (compact ? 6 : 10);

  const safeNet = Number.isFinite(netPnl) ? netPnl : 0;
  const safeBest =
    bestExitPnl !== undefined && Number.isFinite(bestExitPnl) ? bestExitPnl : undefined;
  const safeMae = Math.min(0, Number.isFinite(mae) ? mae : 0, safeNet < 0 ? safeNet : 0);
  const safeMfe = Math.max(
    0,
    Number.isFinite(mfe) ? mfe : 0,
    safeNet > 0 ? safeNet : 0,
    safeBest !== undefined && safeBest > 0 ? safeBest : 0,
  );
  const span = Math.max(1e-6, safeMfe - safeMae);
  const toPct = (v: number) => clamp(((v - safeMae) / span) * 100, 0, 100);

  const entryPct = toPct(0);
  const exitPct = toPct(safeNet);
  const bestPct = safeBest !== undefined ? toPct(safeBest) : null;
  const exitColor =
    safeNet > 0
      ? 'var(--profit-strong, #059669)'
      : safeNet < 0
        ? 'var(--loss-strong, #dc2626)'
        : 'var(--brand, #5b4af6)';
  const efficiency =
    safeMfe > 0 ? clamp((safeNet / safeMfe) * 100, -100, 100) : null;

  container.innerHTML = '';
  const wrap = document.createElement('div');
  Object.assign(wrap.style, {
    width: '100%',
    fontFamily: "var(--font-sans, 'Inter', sans-serif)",
    fontVariantNumeric: 'tabular-nums',
  });

  if (showDetails) {
    const hdr = document.createElement('div');
    Object.assign(hdr.style, {
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      marginBottom: '8px',
      fontSize: '11px',
    });
    const effText =
      efficiency !== null && safeNet >= 0
        ? `Captured ${efficiency.toFixed(0)}% of MFE`
        : safeBest !== undefined && safeBest > safeNet
          ? `Left ${formatter(safeBest - safeNet)} on table`
          : 'Excursion Range';
    hdr.innerHTML =
      `<span style="font-weight:700;color:var(--text-primary,#111827);">Zella Scale</span>` +
      `<span style="font-weight:600;color:var(--text-muted,#6b7280);">${escapeHtml(effText)}</span>`;
    wrap.appendChild(hdr);
  }

  const trackWrap = document.createElement('div');
  Object.assign(trackWrap.style, {
    position: 'relative',
    width: '100%',
    height: `${trackH + (compact ? 6 : 10)}px`,
    display: 'flex',
    alignItems: 'center',
  });

  const track = document.createElement('div');
  Object.assign(track.style, {
    position: 'relative',
    width: '100%',
    height: `${trackH}px`,
    borderRadius: '999px',
    background: 'var(--bg-subtle, #f1f3f9)',
    overflow: 'visible',
  });

  // Adverse (red) segment: 0% -> entryPct
  if (entryPct > 0.5) {
    const redSeg = document.createElement('div');
    Object.assign(redSeg.style, {
      position: 'absolute',
      left: '0',
      width: `${entryPct.toFixed(2)}%`,
      top: '0',
      bottom: '0',
      background: 'var(--loss, #ef4444)',
      opacity: '0.28',
      borderRadius: entryPct >= 99 ? '999px' : '999px 0 0 999px',
    });
    track.appendChild(redSeg);
  }

  // Favorable (emerald) segment: entryPct -> 100%
  if (entryPct < 99.5) {
    const greenSeg = document.createElement('div');
    Object.assign(greenSeg.style, {
      position: 'absolute',
      left: `${entryPct.toFixed(2)}%`,
      right: '0',
      top: '0',
      bottom: '0',
      background: 'var(--profit, #10b981)',
      opacity: '0.28',
      borderRadius: entryPct <= 1 ? '999px' : '0 999px 999px 0',
    });
    track.appendChild(greenSeg);
  }

  // Solid realized fill from entry to exit
  const fillLeft = Math.min(entryPct, exitPct);
  const fillWidth = Math.abs(exitPct - entryPct);
  if (fillWidth > 0.5) {
    const realFill = document.createElement('div');
    Object.assign(realFill.style, {
      position: 'absolute',
      left: `${fillLeft.toFixed(2)}%`,
      width: `${fillWidth.toFixed(2)}%`,
      top: '0',
      bottom: '0',
      background: safeNet >= 0 ? 'var(--profit, #10b981)' : 'var(--loss, #ef4444)',
      borderRadius: '999px',
      opacity: '0.88',
    });
    track.appendChild(realFill);
  }

  // Entry anchor tick (0)
  const entryTick = document.createElement('div');
  Object.assign(entryTick.style, {
    position: 'absolute',
    left: `${entryPct.toFixed(2)}%`,
    top: compact ? '-2px' : '-4px',
    bottom: compact ? '-2px' : '-4px',
    width: '2px',
    background: 'var(--text-primary, #111827)',
    opacity: '0.55',
    transform: 'translateX(-50%)',
    borderRadius: '1px',
  });
  track.appendChild(entryTick);

  // Best exit diamond marker
  let bestDotCleanup: (() => void) | null = null;
  if (bestPct !== null && safeBest !== undefined && !compact) {
    const bestDot = document.createElement('div');
    Object.assign(bestDot.style, {
      position: 'absolute',
      left: `${bestPct.toFixed(2)}%`,
      top: '50%',
      width: '8px',
      height: '8px',
      background: 'var(--brand, #5b4af6)',
      border: '1.5px solid var(--bg-surface, #ffffff)',
      transform: 'translate(-50%, -50%) rotate(45deg)',
      boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
      cursor: 'pointer',
      zIndex: '2',
    });
    const onBestMove = (ev: MouseEvent) => {
      ev.stopPropagation();
      showTooltip(
        ev.clientX,
        ev.clientY,
        buildTooltipHtml('Best Exit', { text: formatter(safeBest), color: 'var(--brand, #5b4af6)' }),
      );
    };
    const onBestLeave = (ev: MouseEvent) => {
      ev.stopPropagation();
      hideChartTooltip();
    };
    bestDot.addEventListener('mouseenter', onBestMove);
    bestDot.addEventListener('mousemove', onBestMove);
    bestDot.addEventListener('mouseleave', onBestLeave);
    bestDotCleanup = () => {
      bestDot.removeEventListener('mouseenter', onBestMove);
      bestDot.removeEventListener('mousemove', onBestMove);
      bestDot.removeEventListener('mouseleave', onBestLeave);
    };
    track.appendChild(bestDot);
  }

  // Realized exit dot
  const dotSize = compact ? 9 : 14;
  const exitDot = document.createElement('div');
  Object.assign(exitDot.style, {
    position: 'absolute',
    left: `${exitPct.toFixed(2)}%`,
    top: '50%',
    width: `${dotSize}px`,
    height: `${dotSize}px`,
    borderRadius: '50%',
    background: exitColor,
    border: compact ? '1.5px solid var(--bg-surface, #ffffff)' : '2.5px solid var(--bg-surface, #ffffff)',
    boxShadow: '0 1px 4px rgba(15, 23, 42, 0.28)',
    transform: 'translate(-50%, -50%)',
    cursor: 'pointer',
    zIndex: '3',
  });
  track.appendChild(exitDot);

  const onTrackMove = (ev: MouseEvent) => {
    const lines = [
      `MAE (Worst): ${formatter(safeMae)}`,
      `MFE (Best): ${formatter(safeMfe)}`,
    ];
    if (safeBest !== undefined) {
      lines.push(`Best Exit: ${formatter(safeBest)}`);
    }
    showTooltip(
      ev.clientX,
      ev.clientY,
      buildTooltipHtml('Realized vs Excursion', { text: formatter(safeNet), color: exitColor }, lines),
    );
  };
  trackWrap.addEventListener('mouseenter', onTrackMove);
  trackWrap.addEventListener('mousemove', onTrackMove);
  trackWrap.addEventListener('mouseleave', hideChartTooltip);

  trackWrap.appendChild(track);
  wrap.appendChild(trackWrap);

  if (showDetails) {
    const labels = document.createElement('div');
    Object.assign(labels.style, {
      display: 'flex',
      justifyContent: 'space-between',
      marginTop: '6px',
      fontSize: '10.5px',
      fontWeight: '600',
    });
    labels.innerHTML =
      `<span style="color:var(--loss-strong,#dc2626);">MAE ${escapeHtml(formatter(safeMae))}</span>` +
      `<span style="color:${exitColor};">Exit ${escapeHtml(formatter(safeNet))}</span>` +
      `<span style="color:var(--profit-strong,#059669);">MFE ${escapeHtml(formatter(safeMfe))}</span>`;
    wrap.appendChild(labels);
  }

  container.appendChild(wrap);
  const cleanup = () => {
    bestDotCleanup?.();
    trackWrap.removeEventListener('mouseenter', onTrackMove);
    trackWrap.removeEventListener('mousemove', onTrackMove);
    trackWrap.removeEventListener('mouseleave', hideChartTooltip);
    hideChartTooltip();
  };
  registerCleanup(container, cleanup);
  return { destroy: cleanup };
}

/* -------------------------------------------------------------------------- */
/*                  13. Wins vs Losses Side-by-Side Comparison                */
/* -------------------------------------------------------------------------- */

/**
 * Renders a butterfly side-by-side Wins vs Losses comparison chart for Reports.
 */
export function renderDualBarComparison(
  container: HTMLElement,
  rows: DualBarRow[],
  opts: DualBarComparisonOptions = {},
): ChartHandle {
  if (!rows || rows.length === 0) {
    renderEmpty(container, 'No comparison data available', 140);
    return { destroy: () => undefined };
  }

  const lossHeader = opts.lossHeader ?? 'Losses';
  const winHeader = opts.winHeader ?? 'Wins';
  const barH = opts.barHeight ?? 9;

  container.innerHTML = '';
  const wrap = document.createElement('div');
  Object.assign(wrap.style, {
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    fontFamily: "var(--font-sans, 'Inter', sans-serif)",
    fontVariantNumeric: 'tabular-nums',
  });

  // Column header
  const head = document.createElement('div');
  Object.assign(head.style, {
    display: 'grid',
    gridTemplateColumns: '1fr minmax(110px, 140px) 1fr',
    alignItems: 'center',
    gap: '10px',
    fontSize: '11px',
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    paddingBottom: '4px',
    borderBottom: '1px solid var(--border-subtle, #f0f2f5)',
  });
  head.innerHTML =
    `<span style="text-align:right;color:var(--loss-strong,#dc2626);">${escapeHtml(lossHeader)}</span>` +
    `<span style="text-align:center;color:var(--text-muted,#6b7280);">Metric</span>` +
    `<span style="text-align:left;color:var(--profit-strong,#059669);">${escapeHtml(winHeader)}</span>`;
  wrap.appendChild(head);

  const cleanups: (() => void)[] = [];

  rows.forEach((r) => {
    const lAbs = Number.isFinite(r.lossVal) ? Math.max(0, Math.abs(r.lossVal)) : 0;
    const wAbs = Number.isFinite(r.winVal) ? Math.max(0, Math.abs(r.winVal)) : 0;
    const rowMax = Math.max(1e-6, lAbs, wAbs);
    const lPct = lAbs > 0 ? clamp((lAbs / rowMax) * 100, 3, 100) : 0;
    const wPct = wAbs > 0 ? clamp((wAbs / rowMax) * 100, 3, 100) : 0;

    const row = document.createElement('div');
    Object.assign(row.style, {
      display: 'grid',
      gridTemplateColumns: '1fr minmax(110px, 140px) 1fr',
      alignItems: 'center',
      gap: '10px',
      padding: '3px 4px',
      borderRadius: '6px',
      transition: 'background 110ms ease',
    });

    // Left (Loss) side
    const leftSide = document.createElement('div');
    Object.assign(leftSide.style, {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: '8px',
      minWidth: '0',
    });
    const lLabel = document.createElement('span');
    Object.assign(lLabel.style, {
      fontSize: '12px',
      fontWeight: '600',
      color: 'var(--loss-strong, #dc2626)',
      whiteSpace: 'nowrap',
    });
    lLabel.textContent = r.lossLabel;
    const lTrack = document.createElement('div');
    Object.assign(lTrack.style, {
      flex: '1',
      maxWidth: '220px',
      height: `${barH}px`,
      background: 'var(--bg-subtle, #f1f3f9)',
      borderRadius: '999px',
      display: 'flex',
      justifyContent: 'flex-end',
      overflow: 'hidden',
    });
    const lFill = document.createElement('div');
    Object.assign(lFill.style, {
      width: `${lPct.toFixed(2)}%`,
      height: '100%',
      background: 'var(--loss, #ef4444)',
      borderRadius: '999px 0 0 999px',
    });
    lTrack.appendChild(lFill);
    leftSide.appendChild(lLabel);
    leftSide.appendChild(lTrack);

    // Center label
    const center = document.createElement('div');
    Object.assign(center.style, {
      textAlign: 'center',
      fontSize: '11.5px',
      fontWeight: '600',
      color: 'var(--text-secondary, #4b5563)',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    });
    center.textContent = r.label;

    // Right (Win) side
    const rightSide = document.createElement('div');
    Object.assign(rightSide.style, {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'flex-start',
      gap: '8px',
      minWidth: '0',
    });
    const rTrack = document.createElement('div');
    Object.assign(rTrack.style, {
      flex: '1',
      maxWidth: '220px',
      height: `${barH}px`,
      background: 'var(--bg-subtle, #f1f3f9)',
      borderRadius: '999px',
      overflow: 'hidden',
    });
    const rFill = document.createElement('div');
    Object.assign(rFill.style, {
      width: `${wPct.toFixed(2)}%`,
      height: '100%',
      background: 'var(--profit, #10b981)',
      borderRadius: '0 999px 999px 0',
    });
    rTrack.appendChild(rFill);
    const wLabel = document.createElement('span');
    Object.assign(wLabel.style, {
      fontSize: '12px',
      fontWeight: '600',
      color: 'var(--profit-strong, #059669)',
      whiteSpace: 'nowrap',
    });
    wLabel.textContent = r.winLabel;
    rightSide.appendChild(rTrack);
    rightSide.appendChild(wLabel);

    row.appendChild(leftSide);
    row.appendChild(center);
    row.appendChild(rightSide);

    const onMove = (ev: MouseEvent) => {
      row.style.background = 'var(--bg-hover, #f3f4f8)';
      const ratio = lAbs > 0 ? `${(wAbs / lAbs).toFixed(2)}x` : wAbs > 0 ? '∞' : '—';
      showTooltip(
        ev.clientX,
        ev.clientY,
        `<div style="font-weight:600;margin-bottom:4px;">${escapeHtml(r.label)}</div>` +
          `<div style="display:flex;justify-content:space-between;gap:14px;font-size:11.5px;">` +
          `<span style="color:var(--profit-strong,#059669);">${escapeHtml(winHeader)}</span><strong>${escapeHtml(
            r.winLabel,
          )}</strong></div>` +
          `<div style="display:flex;justify-content:space-between;gap:14px;font-size:11.5px;margin-top:2px;">` +
          `<span style="color:var(--loss-strong,#dc2626);">${escapeHtml(lossHeader)}</span><strong>${escapeHtml(
            r.lossLabel,
          )}</strong></div>` +
          `<div style="color:var(--text-muted,#6b7280);font-size:11px;margin-top:4px;border-top:1px solid var(--border-subtle,#f0f2f5);padding-top:3px;">Win / Loss Ratio: ${ratio}</div>`,
      );
    };
    const onLeave = () => {
      row.style.background = '';
      hideChartTooltip();
    };
    row.addEventListener('mouseenter', onMove);
    row.addEventListener('mousemove', onMove);
    row.addEventListener('mouseleave', onLeave);
    cleanups.push(() => {
      row.removeEventListener('mouseenter', onMove);
      row.removeEventListener('mousemove', onMove);
      row.removeEventListener('mouseleave', onLeave);
    });

    wrap.appendChild(row);
  });

  container.appendChild(wrap);
  const cleanup = () => {
    cleanups.forEach((fn) => fn());
    hideChartTooltip();
  };
  registerCleanup(container, cleanup);
  return { destroy: cleanup };
}
