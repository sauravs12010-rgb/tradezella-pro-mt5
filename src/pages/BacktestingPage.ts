/* ==========================================================================
   TradeZella Pro — TradingView-Style Backtesting Studio
   Zero-lookahead bar replay, multi-timeframe candlesticks, 8 indicators,
   full drawing tool rail, live simulated order execution (SL/TP auto-triggers),
   R:R calculator, equity curve, saved session manager & economic calendar.
   ========================================================================== */

import {
  SYMBOL_PROFILES,
  generateBars,
  getSymbolProfile,
} from '../data/marketBars';
import {
  CandlestickChart,
  type ChartDrawing,
  type ChartMarker,
  type DrawingTool,
  type IndicatorConfig,
  type PriceLine,
} from '../lib/candlestick';
import { renderAreaChart, type ChartHandle } from '../lib/charts';
import { clsx, h, mountModal, toast, type OverlayHandle } from '../lib/dom';
import { icon } from '../lib/icons';
import { getState, updateState } from '../lib/store';
import type {
  AssetClass,
  BacktestDrawing,
  BacktestIndicatorConfig,
  BacktestSession,
  BacktestTrade,
  OHLCVBar,
  Timeframe,
  TradeSide,
} from '../types/trading';
import {
  formatCurrency,
  formatPercent,
  formatPrice,
  formatProfitFactor,
  formatR,
} from '../utils/formatters';

/* -------------------------------------------------------------------------- */
/*                                 Constants                                  */
/* -------------------------------------------------------------------------- */

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1D'];
const SPEEDS = [0.5, 1, 2, 5, 10];
const SPEED_INTERVAL_MS: Record<number, number> = {
  0.5: 1200,
  1: 680,
  2: 340,
  5: 150,
  10: 70,
};
const DEFAULT_BAR_COUNT = 300;
const MIN_CURSOR = 25;

type RightTab = 'order' | 'positions' | 'trades' | 'sessions' | 'econ';

interface IndicatorMeta {
  key: keyof IndicatorConfig;
  label: string;
  desc: string;
  type: BacktestIndicatorConfig['type'];
  period?: number;
  stdDev?: number;
  color: string;
}

const INDICATOR_LIST: IndicatorMeta[] = [
  { key: 'ema20', label: 'EMA 20', desc: 'Fast trend bias', type: 'EMA', period: 20, color: '#3B82F6' },
  { key: 'ema50', label: 'EMA 50', desc: 'Intraday trend', type: 'EMA', period: 50, color: '#F59E0B' },
  { key: 'ema200', label: 'EMA 200', desc: 'Macro baseline', type: 'EMA', period: 200, color: '#8B5CF6' },
  { key: 'sma20', label: 'SMA 20', desc: 'Simple mean', type: 'SMA', period: 20, color: '#06B6D4' },
  { key: 'vwap', label: 'VWAP', desc: 'Daily session fair value', type: 'VWAP', color: '#EC4899' },
  { key: 'bb', label: 'Bollinger Bands', desc: '20, 2σ volatility envelope', type: 'BB', period: 20, stdDev: 2, color: '#5B4AF6' },
  { key: 'rsi', label: 'RSI 14', desc: 'Momentum oscillator pane', type: 'RSI', period: 14, color: '#5B4AF6' },
  { key: 'fvg', label: 'ICT FVG', desc: '3-candle fair value gaps', type: 'FVG', color: '#10B981' },
];

const DRAWING_TOOLS: Array<{ id: DrawingTool; label: string; iconName: string; tint?: string }> = [
  { id: 'cursor', label: 'Cursor / Crosshair (Esc)', iconName: 'crosshair' },
  { id: 'trendline', label: 'Trendline', iconName: 'trending-tool' },
  { id: 'ray', label: 'Ray Line', iconName: 'ray' },
  { id: 'hline', label: 'Horizontal Line', iconName: 'hline' },
  { id: 'fib', label: 'Fibonacci Retracement', iconName: 'fib' },
  { id: 'rect', label: 'Rectangle / Zone', iconName: 'square' },
  { id: 'longPos', label: 'Long Position R:R Tool', iconName: 'arrow-up-right', tint: 'var(--profit-strong)' },
  { id: 'shortPos', label: 'Short Position R:R Tool', iconName: 'arrow-down-right', tint: 'var(--loss-strong)' },
  { id: 'text', label: 'Text Annotation', iconName: 'type' },
  { id: 'erase', label: 'Eraser (click drawing)', iconName: 'eraser' },
];

const ASSET_CLASSES: AssetClass[] = ['Futures', 'Stocks', 'Options', 'Forex', 'Crypto'];
const SYMBOL_KEYS = Object.keys(SYMBOL_PROFILES);

function inferAssetClass(symbol: string): AssetClass {
  const s = symbol.toUpperCase();
  if (['NQ', 'MNQ', 'ES', 'MES', 'NIFTY'].includes(s)) return 'Futures';
  if (['EURUSD', 'GBPUSD', 'XAUUSD'].includes(s)) return 'Forex';
  if (['BTCUSD', 'ETHUSD'].includes(s)) return 'Crypto';
  return 'Stocks';
}

/* -------------------------------------------------------------------------- */
/*                      Module-Level Preserved UI State                       */
/* -------------------------------------------------------------------------- */

let persistedActiveSessionId: string | null = null;
let persistedRightTab: RightTab = 'order';
const sessionBarCountCache = new Map<string, number>();

/* -------------------------------------------------------------------------- */
/*                          Scoped Studio Stylesheet                          */
/* -------------------------------------------------------------------------- */

function injectBacktestStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('tz-backtest-studio-styles')) return;
  const style = document.createElement('style');
  style.id = 'tz-backtest-studio-styles';
  style.textContent = `
    .bt-hud-strip {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .bt-hud-pill {
      display: flex;
      flex-direction: column;
      padding: 3px 9px;
      border-radius: var(--radius-sm);
      background: var(--bg-subtle);
      border: 1px solid var(--border-subtle);
      min-width: 74px;
    }
    .bt-hud-label {
      font-size: 9px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-subtle);
      line-height: 1.2;
    }
    .bt-hud-val {
      font-family: var(--font-mono);
      font-size: 12px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: var(--text-primary);
      line-height: 1.3;
    }
    .bt-canvas-overlay-badge {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 5px 12px;
      min-height: 30px;
      background: var(--bg-subtle);
      border-bottom: 1px solid var(--border);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      flex-shrink: 0;
    }
    .bt-live-dot {
      width: 7px;
      height: 7px;
      border-radius: 9999px;
      background: var(--text-subtle);
    }
    .bt-live-dot.playing {
      background: var(--profit);
      box-shadow: 0 0 0 3px var(--profit-soft);
      animation: bt-pulse 1.3s ease-in-out infinite;
    }
    @keyframes bt-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.45; }
    }
    .bt-side-tabs {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      border-bottom: 1px solid var(--border);
      background: var(--bg-surface);
      flex-shrink: 0;
    }
    .bt-side-tab {
      border: 0;
      background: transparent;
      color: var(--text-muted);
      font-size: 10.5px;
      font-weight: 600;
      padding: 9px 2px;
      text-align: center;
      position: relative;
      cursor: pointer;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      transition: color var(--transition-fast), background-color var(--transition-fast);
    }
    .bt-side-tab:hover {
      color: var(--text-primary);
      background: var(--bg-hover);
    }
    .bt-side-tab.active {
      color: var(--brand-text);
      background: var(--brand-soft);
    }
    .bt-side-tab.active::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 2px;
      background: var(--brand);
    }
    .bt-order-side-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      padding: 3px;
      border-radius: var(--radius-md);
      background: var(--bg-subtle);
      border: 1px solid var(--border-subtle);
    }
    .bt-side-btn {
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-muted);
      border-radius: var(--radius-sm);
      padding: 8px 6px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      transition: all var(--transition-fast);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
    }
    .bt-side-btn.long.active {
      background: var(--profit);
      color: #fff;
      box-shadow: var(--shadow-xs);
    }
    .bt-side-btn.short.active {
      background: var(--loss);
      color: #fff;
      box-shadow: var(--shadow-xs);
    }
    .bt-place-btn {
      width: 100%;
      height: 40px;
      border: 0;
      border-radius: var(--radius-md);
      color: #fff;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: filter var(--transition-fast), transform 80ms ease;
    }
    .bt-place-btn:hover { filter: brightness(1.06); }
    .bt-place-btn:active { transform: translateY(1px); }
    .bt-place-btn.long { background: var(--profit-strong); }
    .bt-place-btn.short { background: var(--loss-strong); }
    .bt-rr-card {
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .bt-rr-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11.5px;
    }
    .bt-rr-bar {
      display: flex;
      height: 6px;
      border-radius: var(--radius-full);
      overflow: hidden;
      background: var(--border);
      gap: 1px;
    }
    .bt-popover-wrap {
      position: relative;
      display: inline-flex;
    }
    .bt-popover {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      width: 248px;
      padding: 8px;
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-lg);
      z-index: var(--z-dropdown);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .bt-ind-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px;
      border-radius: var(--radius-sm);
      cursor: pointer;
      transition: background-color var(--transition-fast);
    }
    .bt-ind-row:hover { background: var(--bg-hover); }
    .bt-kbd {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 22px;
      height: 20px;
      padding: 2px 5px;
      border-radius: 4px;
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      font-family: var(--font-sans);
      font-size: 11px;
      font-weight: 600;
      line-height: 1.2;
      white-space: nowrap;
      color: var(--text-muted);
    }
    .bt-panel-card {
      background: var(--bg-subtle);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .bt-tool-divider {
      width: 24px;
      height: 1px;
      background: var(--border);
      margin: 4px 0;
      flex-shrink: 0;
    }
    .bt-speed-btn {
      border: 0;
      background: transparent;
      color: var(--text-muted);
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 600;
      padding: 4px 7px;
      border-radius: var(--radius-sm);
      cursor: pointer;
    }
    .bt-speed-btn:hover { color: var(--text-primary); }
    .bt-speed-btn.active {
      background: var(--bg-surface);
      color: var(--brand-text);
      box-shadow: var(--shadow-xs);
    }
    .bt-quick-chip {
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-secondary);
      border-radius: var(--radius-xs);
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 600;
      padding: 2px 6px;
      cursor: pointer;
      transition: all var(--transition-fast);
    }
    .bt-quick-chip:hover {
      border-color: var(--brand-border);
      background: var(--brand-soft);
      color: var(--brand-text);
    }
    .bt-session-item {
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: var(--bg-surface);
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .bt-session-item.active {
      border-color: var(--brand);
      background: var(--brand-soft);
    }
    @media (max-width: 1200px) {
      .bt-hud-strip { gap: 6px; }
      .bt-hud-pill { min-width: 62px; padding: 2px 7px; }
    }
  `;
  document.head.appendChild(style);
}

/* -------------------------------------------------------------------------- */
/*                      Indicator & Drawing Conversion Helpers                */
/* -------------------------------------------------------------------------- */

function sessionIndicatorsToChartConfig(list: BacktestIndicatorConfig[]): IndicatorConfig {
  const cfg: IndicatorConfig = {
    ema20: false,
    ema50: false,
    ema200: false,
    sma20: false,
    vwap: false,
    bb: false,
    rsi: false,
    fvg: false,
  };
  for (const ind of list ?? []) {
    if (!ind.visible) continue;
    if (ind.type === 'EMA' && (ind.period === 20 || !ind.period)) cfg.ema20 = true;
    else if (ind.type === 'EMA' && ind.period === 50) cfg.ema50 = true;
    else if (ind.type === 'EMA' && ind.period === 200) cfg.ema200 = true;
    else if (ind.type === 'SMA') cfg.sma20 = true;
    else if (ind.type === 'VWAP') cfg.vwap = true;
    else if (ind.type === 'BB') cfg.bb = true;
    else if (ind.type === 'RSI') cfg.rsi = true;
    else if (ind.type === 'FVG') cfg.fvg = true;
  }
  return cfg;
}

function chartConfigToSessionIndicators(cfg: IndicatorConfig): BacktestIndicatorConfig[] {
  return INDICATOR_LIST.map((m) => ({
    id: `ind-${m.key}`,
    type: m.type,
    period: m.period,
    stdDev: m.stdDev,
    color: m.color,
    visible: cfg[m.key],
  }));
}

function chartDrawingToBacktest(d: ChartDrawing): BacktestDrawing {
  let type: BacktestDrawing['type'] = 'trendline';
  switch (d.type) {
    case 'hline':
      type = 'horizontal';
      break;
    case 'rect':
      type = 'rectangle';
      break;
    case 'longPos':
      type = 'long_position';
      break;
    case 'shortPos':
      type = 'short_position';
      break;
    case 'trendline':
    case 'ray':
    case 'fib':
    case 'text':
      type = d.type;
      break;
  }
  return {
    id: d.id,
    type,
    color: d.color || '#5B4AF6',
    points: d.points.map((p) => ({ time: p.time, price: p.price })),
    label: d.text ?? d.label,
    locked: d.locked,
  };
}

function backtestDrawingToChart(d: BacktestDrawing): ChartDrawing {
  let type: ChartDrawing['type'] = 'trendline';
  switch (d.type) {
    case 'horizontal':
      type = 'hline';
      break;
    case 'rectangle':
      type = 'rect';
      break;
    case 'long_position':
      type = 'longPos';
      break;
    case 'short_position':
      type = 'shortPos';
      break;
    case 'trendline':
    case 'ray':
    case 'fib':
    case 'text':
      type = d.type;
      break;
  }
  return {
    id: d.id,
    type,
    color: d.color,
    points: d.points.map((p) => ({ time: p.time, price: p.price })),
    text: d.label,
    label: d.label,
    locked: d.locked,
  };
}

const BT_ET_FMT: Intl.DateTimeFormat | null = (() => {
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

function formatBarTimestamp(unixSec: number, tf: Timeframe): string {
  if (BT_ET_FMT) {
    const parts = BT_ET_FMT.formatToParts(new Date(unixSec * 1000));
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
    if (tf === '1D') return `${mon} ${day}, ${year}`;
    return `${mon} ${day}, ${hh}:${mm} ET`;
  }
  const d = new Date((unixSec - 5 * 3600) * 1000);
  const mon = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const day = d.getUTCDate();
  if (tf === '1D') return `${mon} ${day}, ${d.getUTCFullYear()}`;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${mon} ${day}, ${hh}:${mm} ET`;
}

function calcTradePnl(
  side: TradeSide,
  entryPrice: number,
  exitPrice: number,
  quantity: number,
  multiplier: number,
): number {
  const dir = side === 'Long' ? 1 : -1;
  return Number(((exitPrice - entryPrice) * dir * quantity * multiplier).toFixed(2));
}

function calcRealizedR(
  side: TradeSide,
  entryPrice: number,
  exitPrice: number,
  stopLoss: number | undefined,
  quantity: number,
  multiplier: number,
  initialRiskUsd?: number,
): number {
  const pnl = calcTradePnl(side, entryPrice, exitPrice, quantity, multiplier);
  if (initialRiskUsd !== undefined && Number.isFinite(initialRiskUsd) && initialRiskUsd > 0) {
    return Number((pnl / initialRiskUsd).toFixed(2));
  }
  if (!stopLoss || !Number.isFinite(stopLoss)) return 0;
  const riskPerUnit = Math.abs(entryPrice - stopLoss);
  if (riskPerUnit <= 1e-8) return 0;
  const riskUsd = riskPerUnit * quantity * multiplier;
  return riskUsd > 0 ? Number((pnl / riskUsd).toFixed(2)) : 0;
}

function hasTradeInitialRisk(t: BacktestTrade): boolean {
  if (typeof t.initialRisk === 'number' && Number.isFinite(t.initialRisk) && t.initialRisk > 0) {
    return true;
  }
  const initSl = t.initialStopLoss ?? t.stopLoss;
  return (
    typeof initSl === 'number' &&
    Number.isFinite(initSl) &&
    initSl > 0 &&
    Math.abs(t.entryPrice - initSl) > 1e-8
  );
}

function snapPrice(raw: number, tickSize: number, decimals: number): number {
  const snapped = Math.round(raw / tickSize) * tickSize;
  return Number(snapped.toFixed(decimals));
}

function computeStats(session: BacktestSession, trades: BacktestTrade[]) {
  const closed = trades.filter((t) => t.status === 'Closed');
  const wins = closed.filter((t) => t.pnl > 0);
  const losses = closed.filter((t) => t.pnl < 0);
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  const netPnl = closed.reduce((s, t) => s + t.pnl, 0);
  const winRate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
  const riskTrades = closed.filter(hasTradeInitialRisk);
  const avgR =
    riskTrades.length > 0
      ? riskTrades.reduce((s, t) => s + t.realizedR, 0) / riskTrades.length
      : 0;
  const balance = Number((session.initialBalance + netPnl).toFixed(2));
  return {
    closed,
    wins,
    losses,
    grossProfit,
    grossLoss,
    netPnl,
    winRate,
    profitFactor,
    avgR,
    riskTradeCount: riskTrades.length,
    balance,
  };
}

/* -------------------------------------------------------------------------- */
/*                               Page Renderer                                */
/* -------------------------------------------------------------------------- */

export function renderBacktestingPage(container: HTMLElement): (() => void) | void {
  injectBacktestStyles();
  container.innerHTML = '';

  const state = getState();
  const currency = state.settings.currency;
  const privacy = state.settings.privacyMode;

  const fmtMoney = (v: number, signed = false, compact = false) =>
    formatCurrency(v, currency, { signed, compact, privacy });

  const createFallbackSession = (): BacktestSession => ({
    id: `bt-${Date.now().toString(36)}`,
    name: 'NQ 5m Practice Session',
    symbol: 'NQ',
    assetClass: 'Futures',
    timeframe: '5m',
    startDate: '2026-10-01',
    endDate: '2026-12-22',
    initialBalance: 50000,
    currentBalance: 50000,
    currentBarIndex: 120,
    barCount: DEFAULT_BAR_COUNT,
    speed: 1,
    trades: [],
    indicators: [
      { id: 'ind-ema20', type: 'EMA', period: 20, color: '#3B82F6', visible: true },
      { id: 'ind-vwap', type: 'VWAP', color: '#EC4899', visible: true },
    ],
    drawings: [],
    status: 'Active',
    updatedAt: new Date().toISOString(),
  });

  // Resolve active session safely
  let sessions = state.backtestSessions;
  let activeSession: BacktestSession;
  const found =
    sessions.find((s) => s.id === persistedActiveSessionId) ??
    sessions.find((s) => s.status === 'Active') ??
    sessions[0];

  if (found) {
    activeSession = {
      ...found,
      trades: found.trades.map((t) => ({ ...t })),
      indicators: found.indicators.map((i) => ({ ...i })),
      drawings: found.drawings.map((d) => ({ ...d, points: d.points.map((p) => ({ ...p })) })),
    };
  } else {
    activeSession = createFallbackSession();
    sessions = [activeSession];
    const fallbackSnapshot: BacktestSession = {
      ...activeSession,
      trades: [],
      indicators: activeSession.indicators.map((i) => ({ ...i })),
      drawings: [],
    };
    updateState(
      (s) => {
        if (s.backtestSessions.length === 0) {
          s.backtestSessions.push(fallbackSnapshot);
        }
      },
      { skipNotify: true },
    );
  }
  persistedActiveSessionId = activeSession.id;

  // Working local studio state (prevents re-render flicker during playback)
  let barCount = activeSession.barCount ?? sessionBarCountCache.get(activeSession.id) ?? DEFAULT_BAR_COUNT;
  let bars: OHLCVBar[] = [];
  let cursor = MIN_CURSOR;
  let speed = SPEEDS.includes(activeSession.speed) ? activeSession.speed : 1;
  let playing = false;
  let playTimer: ReturnType<typeof setInterval> | null = null;
  let activeTool: DrawingTool = 'cursor';
  let indicators: IndicatorConfig = sessionIndicatorsToChartConfig(activeSession.indicators);
  let indicatorsMenuOpen = false;
  let rightTab: RightTab = persistedRightTab;
  let econFilter: 'All' | 'High' | 'Medium' | 'Low' = 'All';

  // Order ticket state
  let orderSide: TradeSide = 'Long';
  let orderQty = 1;
  let orderSl = 0;
  let orderTp = 0;
  let slDirty = false;
  let tpDirty = false;

  // Active handles for strict cleanup
  let chart: CandlestickChart | null = null;
  let equityChartHandle: ChartHandle | null = null;
  let activeModalHandle: OverlayHandle | null = null;
  let destroyed = false;

  const getCurrentBar = (): OHLCVBar =>
    bars[Math.max(0, Math.min(bars.length - 1, cursor - 1))] ?? {
      time: Math.floor(Date.now() / 1000),
      open: 100,
      high: 100,
      low: 100,
      close: 100,
      volume: 100,
    };

  const getProfile = () => getSymbolProfile(activeSession.symbol, getCurrentBar().close);

  const loadSessionBars = (keepCursor = false) => {
    barCount = activeSession.barCount ?? sessionBarCountCache.get(activeSession.id) ?? DEFAULT_BAR_COUNT;
    activeSession.barCount = barCount;
    sessionBarCountCache.set(activeSession.id, barCount);
    const seed = `${activeSession.id}-${activeSession.symbol}`;
    bars = generateBars(activeSession.symbol, activeSession.timeframe, barCount, seed);
    if (!keepCursor) {
      cursor = Math.max(MIN_CURSOR, Math.min(bars.length, activeSession.currentBarIndex || 120));
    } else {
      cursor = Math.max(MIN_CURSOR, Math.min(bars.length, cursor));
    }
    suggestDefaultSlTp(true);
  };

  const suggestDefaultSlTp = (force = false) => {
    const bar = getCurrentBar();
    const prof = getProfile();
    const defaultRiskDist = Math.max(prof.tickSize * 8, bar.close * Math.max(prof.volatilityPct * 6, 0.0022));
    const dir = orderSide === 'Long' ? 1 : -1;
    if (force || !slDirty) {
      orderSl = snapPrice(bar.close - dir * defaultRiskDist, prof.tickSize, prof.decimals);
      slDirty = false;
    }
    if (force || !tpDirty) {
      orderTp = snapPrice(bar.close + dir * defaultRiskDist * 2.2, prof.tickSize, prof.decimals);
      tpDirty = false;
    }
  };

  const defaultQtyForSymbol = (symbol: string): number => {
    const prof = getSymbolProfile(symbol);
    if (prof.multiplier >= 1000) return 0.5;
    if (prof.multiplier >= 10) return 2;
    if (prof.basePrice < 500) return 50;
    return 1;
  };

  const getVisibleOpenTrades = () => {
    const curTime = getCurrentBar().time;
    return activeSession.trades.filter((t) => t.status === 'Open' && t.entryTime <= curTime);
  };

  const getFloatingPnl = (): number => {
    const curBar = getCurrentBar();
    const cur = curBar.close;
    const prof = getProfile();
    return activeSession.trades
      .filter((t) => t.status === 'Open' && t.entryTime <= curBar.time)
      .reduce((sum, t) => sum + calcTradePnl(t.side, t.entryPrice, cur, t.quantity, prof.multiplier), 0);
  };

  const persistSessionToStore = (notify = false) => {
    activeSession.currentBarIndex = cursor;
    activeSession.barCount = barCount;
    activeSession.speed = speed;
    activeSession.indicators = chartConfigToSessionIndicators(indicators);
    if (chart) {
      activeSession.drawings = chart.getDrawings().map(chartDrawingToBacktest);
    }
    const stats = computeStats(activeSession, activeSession.trades);
    activeSession.currentBalance = stats.balance;
    activeSession.updatedAt = new Date().toISOString();
    activeSession.status = cursor >= bars.length ? 'Completed' : playing ? 'Active' : 'Paused';

    const snapshot: BacktestSession = {
      ...activeSession,
      trades: activeSession.trades.map((t) => ({ ...t })),
      indicators: activeSession.indicators.map((i) => ({ ...i })),
      drawings: activeSession.drawings.map((d) => ({ ...d, points: d.points.map((p) => ({ ...p })) })),
    };

    updateState(
      (s) => {
        const idx = s.backtestSessions.findIndex((item) => item.id === snapshot.id);
        if (idx >= 0) s.backtestSessions[idx] = snapshot;
        else s.backtestSessions.unshift(snapshot);
      },
      { skipNotify: !notify },
    );
  };

  loadSessionBars(false);
  orderQty = defaultQtyForSymbol(activeSession.symbol);

  /* ------------------------- DOM Shell References ------------------------- */

  const shell = h('div', { className: 'tz-studio-shell' });

  // Top Toolbar elements
  const sessionSelect = h('select', {
    className: 'tz-select tz-select-sm',
    style: { width: '320px', minWidth: '220px', maxWidth: '360px', paddingRight: '32px', fontWeight: '600' },
    'aria-label': 'Select backtest session',
  }) as HTMLSelectElement;

  const symbolSelect = h('select', {
    className: 'tz-select tz-select-sm',
    style: { width: '98px', fontWeight: '700' },
    'aria-label': 'Switch symbol',
  }) as HTMLSelectElement;

  for (const sym of SYMBOL_KEYS) {
    symbolSelect.appendChild(h('option', { value: sym }, sym));
  }
  const ensureSymbolOption = (sym: string) => {
    if (!sym) return;
    const exists = Array.from(symbolSelect.options).some((opt) => opt.value === sym);
    if (!exists) {
      symbolSelect.appendChild(h('option', { value: sym }, sym));
    }
  };
  ensureSymbolOption(activeSession.symbol);
  symbolSelect.value = activeSession.symbol;

  const tfGroup = h('div', { className: 'tz-segmented' });
  const tfButtons = new Map<Timeframe, HTMLButtonElement>();
  for (const tf of TIMEFRAMES) {
    const btn = h(
      'button',
      {
        type: 'button',
        className: clsx(tf === activeSession.timeframe && 'active'),
        onClick: () => switchTimeframe(tf),
      },
      tf,
    ) as HTMLButtonElement;
    tfButtons.set(tf, btn);
    tfGroup.appendChild(btn);
  }

  // Indicators Popover
  const indBtnCount = h('span', { className: 'tz-badge tz-badge-brand', style: { padding: '0 5px', fontSize: '10px' } }, '0');
  const indTriggerBtn = h(
    'button',
    {
      type: 'button',
      className: 'tz-btn tz-btn-secondary tz-btn-sm',
      onClick: (e: Event) => {
        e.stopPropagation();
        indicatorsMenuOpen = !indicatorsMenuOpen;
        indPopover.style.display = indicatorsMenuOpen ? 'flex' : 'none';
      },
    },
    icon('activity', 13),
    'Indicators',
    indBtnCount,
  );
  const indPopover = h('div', { className: 'bt-popover', style: { display: 'none' } });
  const indCheckboxes = new Map<keyof IndicatorConfig, HTMLInputElement>();

  for (const meta of INDICATOR_LIST) {
    const cb = h('input', {
      type: 'checkbox',
      className: 'tz-checkbox',
      checked: indicators[meta.key],
      onChange: () => {
        indicators = { ...indicators, [meta.key]: cb.checked };
        chart?.setIndicators({ [meta.key]: cb.checked });
        syncIndicatorCount();
        persistSessionToStore(false);
      },
    }) as HTMLInputElement;
    indCheckboxes.set(meta.key, cb);

    indPopover.appendChild(
      h(
        'label',
        { className: 'bt-ind-row' },
        h(
          'div',
          { className: 'flex items-center gap-2 min-w-0' },
          h('span', {
            style: {
              width: '8px',
              height: '8px',
              borderRadius: '9999px',
              background: meta.color,
              flexShrink: '0',
            },
          }),
          h(
            'div',
            { className: 'flex-col', style: { lineHeight: '1.2' } },
            h('span', { className: 'text-xs font-semibold' }, meta.label),
            h('span', { className: 'text-2xs text-subtle' }, meta.desc),
          ),
        ),
        cb,
      ),
    );
  }
  indPopover.addEventListener('click', (e) => e.stopPropagation());

  const indWrap = h('div', { className: 'bt-popover-wrap' }, indTriggerBtn, indPopover);

  // HUD metrics
  const hudBalance = h('span', { className: 'bt-hud-val' }, '$0');
  const hudEquity = h('span', { className: 'bt-hud-val' }, '$0');
  const hudFloating = h('span', { className: 'bt-hud-val' }, '$0');
  const hudSessionPnl = h('span', { className: 'bt-hud-val' }, '$0');
  const hudWinRate = h('span', { className: 'bt-hud-val' }, '0%');
  const hudTrades = h('span', { className: 'bt-hud-val' }, '0');

  const hudStrip = h(
    'div',
    { className: 'bt-hud-strip' },
    h('div', { className: 'bt-hud-pill' }, h('span', { className: 'bt-hud-label' }, 'Balance'), hudBalance),
    h('div', { className: 'bt-hud-pill' }, h('span', { className: 'bt-hud-label' }, 'Equity'), hudEquity),
    h('div', { className: 'bt-hud-pill' }, h('span', { className: 'bt-hud-label' }, 'Floating'), hudFloating),
    h('div', { className: 'bt-hud-pill' }, h('span', { className: 'bt-hud-label' }, 'Session P&L'), hudSessionPnl),
    h('div', { className: 'bt-hud-pill' }, h('span', { className: 'bt-hud-label' }, 'Win %'), hudWinRate),
    h('div', { className: 'bt-hud-pill', style: { minWidth: '52px' } }, h('span', { className: 'bt-hud-label' }, 'Trades'), hudTrades),
  );

  const newSessionBtn = h(
    'button',
    {
      type: 'button',
      className: 'tz-btn tz-btn-primary tz-btn-sm',
      onClick: () => openNewSessionModal(),
    },
    icon('plus', 14),
    'New Session',
  );

  const toolbar = h(
    'div',
    { className: 'tz-studio-toolbar' },
    h(
      'div',
      { className: 'flex items-center gap-2 flex-wrap' },
      sessionSelect,
      newSessionBtn,
      symbolSelect,
      tfGroup,
      indWrap,
    ),
    hudStrip,
  );

  // Left Drawing Tool Rail
  const toolRail = h('div', { className: 'tz-studio-tool-rail', role: 'toolbar', 'aria-label': 'Chart drawing tools' });
  const toolButtons = new Map<DrawingTool, HTMLButtonElement>();

  for (const t of DRAWING_TOOLS) {
    const btn = h(
      'button',
      {
        type: 'button',
        className: clsx('tz-studio-tool-btn', t.id === activeTool && 'active'),
        title: t.label,
        'aria-label': t.label,
        style: t.tint ? { color: t.tint } : undefined,
        onClick: () => selectTool(t.id),
      },
      icon(t.iconName, 15),
    ) as HTMLButtonElement;
    toolButtons.set(t.id, btn);
    toolRail.appendChild(btn);
  }

  toolRail.appendChild(h('div', { className: 'bt-tool-divider' }));
  toolRail.appendChild(
    h(
      'button',
      {
        type: 'button',
        className: 'tz-studio-tool-btn',
        title: 'Clear All Drawings',
        'aria-label': 'Clear all drawings',
        onClick: () => {
          chart?.clearDrawings();
          activeSession.drawings = [];
          persistSessionToStore(false);
          toast('Cleared all chart drawings', 'info', 2000);
        },
      },
      icon('trash-2', 14),
    ),
  );
  toolRail.appendChild(h('div', { className: 'bt-tool-divider' }));
  toolRail.appendChild(
    h(
      'button',
      {
        type: 'button',
        className: 'tz-studio-tool-btn',
        title: 'Zoom In',
        'aria-label': 'Zoom in',
        onClick: () => chart?.zoomIn(),
      },
      icon('zoom-in', 15),
    ),
  );
  toolRail.appendChild(
    h(
      'button',
      {
        type: 'button',
        className: 'tz-studio-tool-btn',
        title: 'Zoom Out',
        'aria-label': 'Zoom out',
        onClick: () => chart?.zoomOut(),
      },
      icon('zoom-out', 15),
    ),
  );
  toolRail.appendChild(
    h(
      'button',
      {
        type: 'button',
        className: 'tz-studio-tool-btn',
        title: 'Reset Chart View',
        'aria-label': 'Reset chart view',
        onClick: () => chart?.resetView(),
      },
      icon('rotate-ccw', 14),
    ),
  );

  // Center Chart Container + Live Badge
  const chartContainer = h('div', { style: { flex: '1 1 0%', minHeight: '320px', width: '100%' } });
  const overlayDot = h('span', { className: 'bt-live-dot' });
  const overlayStatus = h('span', { className: 'font-semibold' }, 'PAUSED');
  const overlayPrice = h('span', { className: 'font-mono font-bold' }, '—');
  const overlayOpenBadge = h('span', { className: 'tz-badge tz-badge-info', style: { display: 'none', padding: '0 6px' } }, '0 open');

  const canvasOverlayBadge = h(
    'div',
    { className: 'bt-canvas-overlay-badge' },
    h(
      'div',
      { className: 'flex items-center gap-2' },
      overlayDot,
      overlayStatus,
      h('span', { className: 'text-subtle' }, '·'),
      overlayPrice,
    ),
    h(
      'div',
      { className: 'flex items-center gap-2' },
      overlayOpenBadge,
    ),
  );

  const canvasWrap = h('div', { className: 'tz-studio-canvas-wrap' }, canvasOverlayBadge, chartContainer);

  // Right Side Panel (310px)
  const sidePanel = h('aside', {
    className: 'tz-studio-sidepanel',
    style: { width: '312px', overflow: 'hidden' },
  });

  const sideTabsBar = h('div', { className: 'bt-side-tabs' });
  const sideTabButtons = new Map<RightTab, HTMLButtonElement>();
  const SIDE_TABS: Array<{ id: RightTab; label: string }> = [
    { id: 'order', label: 'Order' },
    { id: 'positions', label: 'Pos' },
    { id: 'trades', label: 'Trades' },
    { id: 'sessions', label: 'Sessions' },
    { id: 'econ', label: 'Econ Cal' },
  ];

  for (const tab of SIDE_TABS) {
    const btn = h(
      'button',
      {
        type: 'button',
        className: clsx('bt-side-tab', tab.id === rightTab && 'active'),
        onClick: () => {
          rightTab = tab.id;
          persistedRightTab = tab.id;
          syncSideTabButtons();
          renderSidePanelContent();
        },
      },
      tab.label,
    ) as HTMLButtonElement;
    sideTabButtons.set(tab.id, btn);
    sideTabsBar.appendChild(btn);
  }

  const sidePanelBody = h('div', {
    style: {
      flex: '1 1 0%',
      overflowY: 'auto',
      padding: '12px',
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
    },
  });

  sidePanel.appendChild(sideTabsBar);
  sidePanel.appendChild(sidePanelBody);

  // Bottom Transport Bar
  const playBtnIcon = h('span', { className: 'flex items-center' }, icon('play', 14));
  const playBtnLabel = h('span', null, 'Play');
  const playBtn = h(
    'button',
    {
      type: 'button',
      className: 'tz-btn tz-btn-primary tz-btn-sm',
      style: { minWidth: '82px' },
      title: 'Play / Pause Replay (Space)',
      onClick: () => togglePlay(),
    },
    playBtnIcon,
    playBtnLabel,
  );

  const speedGroup = h('div', { className: 'tz-segmented', style: { padding: '2px' } });
  const speedButtons = new Map<number, HTMLButtonElement>();
  for (const s of SPEEDS) {
    const btn = h(
      'button',
      {
        type: 'button',
        className: clsx('bt-speed-btn', s === speed && 'active'),
        onClick: () => setSpeed(s),
      },
      `${s}x`,
    ) as HTMLButtonElement;
    speedButtons.set(s, btn);
    speedGroup.appendChild(btn);
  }

  const scrubber = h('input', {
    type: 'range',
    className: 'tz-replay-scrubber',
    min: String(MIN_CURSOR),
    max: String(bars.length),
    value: String(cursor),
    'aria-label': 'Replay bar scrubber',
    onInput: () => {
      const next = Number(scrubber.value);
      if (Number.isFinite(next)) {
        jumpToCursor(next);
      }
    },
  }) as HTMLInputElement;

  const barCounterText = h('span', { className: 'font-mono text-xs font-semibold', style: { whiteSpace: 'nowrap' } }, 'Bar 0 / 0');
  const barTimeText = h('span', { className: 'font-mono text-xs text-muted', style: { whiteSpace: 'nowrap' } }, '—');

  const transportBar = h(
    'div',
    { className: 'tz-replay-controls', style: { flexWrap: 'wrap' } },
    h(
      'div',
      { className: 'flex items-center gap-1' },
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-secondary tz-btn-icon tz-btn-sm',
          title: 'Jump to Start',
          onClick: () => {
            pause();
            jumpToCursor(MIN_CURSOR);
          },
        },
        icon('skip-back', 14),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-secondary tz-btn-icon tz-btn-sm',
          title: 'Step Back (←)',
          onClick: () => stepBack(),
        },
        icon('rewind', 14),
      ),
      playBtn,
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-secondary tz-btn-icon tz-btn-sm',
          title: 'Step Forward (→)',
          onClick: () => stepForward(),
        },
        icon('fast-forward', 14),
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-secondary tz-btn-icon tz-btn-sm',
          title: 'Jump to End',
          onClick: () => {
            pause();
            jumpToCursor(bars.length);
          },
        },
        icon('skip-forward', 14),
      ),
    ),
    speedGroup,
    scrubber,
    h(
      'div',
      { className: 'flex items-center gap-2' },
      barCounterText,
      h('span', { className: 'text-subtle' }, '·'),
      barTimeText,
    ),
    h(
      'div',
      { className: 'flex items-center gap-1' },
      h('span', { className: 'bt-kbd' }, 'Space'),
      h('span', { className: 'bt-kbd' }, '←'),
      h('span', { className: 'bt-kbd' }, '→'),
    ),
  );

  // Assemble Shell
  const body = h('div', { className: 'tz-studio-body' }, toolRail, canvasWrap, sidePanel);
  shell.appendChild(toolbar);
  shell.appendChild(body);
  shell.appendChild(transportBar);
  container.appendChild(shell);

  /* -------------------------- Live Ref Helpers ---------------------------- */

  // Order tab dynamic refs (updated without clobbering focused inputs)
  let orderRefs: {
    priceEl: HTMLElement;
    changeEl: HTMLElement;
    slInput: HTMLInputElement;
    tpInput: HTMLInputElement;
    qtyInput: HTMLInputElement;
    riskUsdEl: HTMLElement;
    rewardUsdEl: HTMLElement;
    rrRatioEl: HTMLElement;
    riskPctEl: HTMLElement;
    rrBarRisk: HTMLElement;
    rrBarReward: HTMLElement;
    placeBtn: HTMLButtonElement;
    longBtn: HTMLButtonElement;
    shortBtn: HTMLButtonElement;
    miniPosWrap: HTMLElement;
  } | null = null;

  function syncIndicatorCount() {
    const active = Object.values(indicators).filter(Boolean).length;
    indBtnCount.textContent = String(active);
    indBtnCount.style.display = active > 0 ? 'inline-flex' : 'none';
    for (const [k, cb] of indCheckboxes) cb.checked = indicators[k];
  }

  function populateSessionSelect() {
    sessionSelect.innerHTML = '';
    const all = getState().backtestSessions;
    if (all.length === 0) {
      sessionSelect.appendChild(h('option', { value: activeSession.id }, activeSession.name));
      return;
    }
    for (const s of all) {
      sessionSelect.appendChild(
        h('option', { value: s.id }, `${s.name} (${s.symbol} ${s.timeframe})`),
      );
    }
    sessionSelect.value = activeSession.id;
  }

  function syncSideTabButtons() {
    const openCount = getVisibleOpenTrades().length;
    const closedCount = activeSession.trades.filter((t) => t.status === 'Closed').length;
    const posBtn = sideTabButtons.get('positions');
    if (posBtn) posBtn.textContent = openCount > 0 ? `Pos (${openCount})` : 'Pos';
    const trBtn = sideTabButtons.get('trades');
    if (trBtn) trBtn.textContent = closedCount > 0 ? `Trades (${closedCount})` : 'Trades';

    for (const [id, btn] of sideTabButtons) {
      btn.classList.toggle('active', id === rightTab);
    }
  }

  function selectTool(tool: DrawingTool) {
    activeTool = tool;
    chart?.setDrawingTool(tool);
    for (const [id, btn] of toolButtons) {
      btn.classList.toggle('active', id === tool);
    }
  }

  function updateHUD() {
    const stats = computeStats(activeSession, activeSession.trades);
    const floating = getFloatingPnl();
    const equity = stats.balance + floating;
    const sessionPnl = stats.netPnl + floating;
    const openCount = getVisibleOpenTrades().length;

    hudBalance.textContent = fmtMoney(stats.balance, false, true);
    hudEquity.textContent = fmtMoney(equity, false, true);

    hudFloating.textContent = openCount > 0 ? fmtMoney(floating, true) : fmtMoney(0);
    hudFloating.style.color =
      openCount === 0
        ? 'var(--text-muted)'
        : floating > 0
          ? 'var(--profit-strong)'
          : floating < 0
            ? 'var(--loss-strong)'
            : 'var(--text-primary)';

    hudSessionPnl.textContent = fmtMoney(sessionPnl, true, true);
    hudSessionPnl.style.color =
      sessionPnl > 0
        ? 'var(--profit-strong)'
        : sessionPnl < 0
          ? 'var(--loss-strong)'
          : 'var(--text-primary)';

    hudWinRate.textContent = stats.closed.length > 0 ? `${stats.winRate.toFixed(1)}%` : '—';
    hudTrades.textContent = String(stats.closed.length);

    const bar = getCurrentBar();
    overlayDot.classList.toggle('playing', playing);
    overlayStatus.textContent = playing ? 'REPLAYING' : 'PAUSED';
    overlayPrice.textContent = `${activeSession.symbol} ${formatPrice(bar.close, activeSession.symbol)}`;
    if (openCount > 0) {
      overlayOpenBadge.style.display = 'inline-flex';
      overlayOpenBadge.textContent = `${openCount} open · ${fmtMoney(floating, true)}`;
      overlayOpenBadge.className = clsx('tz-badge', floating >= 0 ? 'tz-badge-win' : 'tz-badge-loss');
    } else {
      overlayOpenBadge.style.display = 'none';
    }
  }

  function updateTransport() {
    scrubber.max = String(bars.length);
    scrubber.value = String(cursor);
    barCounterText.textContent = `Bar ${cursor} / ${bars.length}`;
    barTimeText.textContent = formatBarTimestamp(getCurrentBar().time, activeSession.timeframe);

    playBtnIcon.innerHTML = '';
    playBtnIcon.appendChild(icon(playing ? 'pause' : 'play', 14));
    playBtnLabel.textContent = playing ? 'Pause' : 'Play';

    for (const [s, btn] of speedButtons) {
      btn.classList.toggle('active', s === speed);
    }
  }

  function syncChartOverlays() {
    if (!chart) return;
    const minBarTime = bars[0]?.time ?? 0;
    const maxBarTime = getCurrentBar().time;
    const prof = getProfile();
    const curClose = getCurrentBar().close;

    const markers: ChartMarker[] = [];
    const lines: PriceLine[] = [];

    for (const t of activeSession.trades) {
      const inRangeEntry = t.entryTime >= minBarTime && t.entryTime <= maxBarTime;
      if (inRangeEntry) {
        markers.push({
          time: t.entryTime,
          position: t.side === 'Long' ? 'belowBar' : 'aboveBar',
          color: t.side === 'Long' ? '#089981' : '#F23645',
          shape: t.side === 'Long' ? 'arrowUp' : 'arrowDown',
          text: `${t.side === 'Long' ? 'BUY' : 'SELL'} ${t.quantity}`,
          size: 1.15,
        });
      }
      if (t.status === 'Closed' && t.exitTime && t.exitTime >= minBarTime && t.exitTime <= maxBarTime) {
        markers.push({
          time: t.exitTime,
          position: t.side === 'Long' ? 'aboveBar' : 'belowBar',
          color: t.pnl >= 0 ? '#10B981' : '#EF4444',
          shape: 'circle',
          text: `EXIT ${t.pnl >= 0 ? '+' : ''}${formatCurrency(t.pnl, currency, { compact: true, privacy })}`,
          size: 1,
        });
      }

      if (t.status === 'Open' && t.entryTime <= maxBarTime) {
        const upnl = calcTradePnl(t.side, t.entryPrice, curClose, t.quantity, prof.multiplier);
        lines.push({
          id: `entry-${t.id}`,
          price: t.entryPrice,
          color: '#5B4AF6',
          label: `${t.side.toUpperCase()} ${t.quantity}`,
          pnlText: fmtMoney(upnl, true),
          lineStyle: 'dashed',
          lineWidth: 1.5,
          axisTag: true,
        });
        if (t.stopLoss && t.stopLoss > 0) {
          const slPnl = calcTradePnl(t.side, t.entryPrice, t.stopLoss, t.quantity, prof.multiplier);
          lines.push({
            id: `sl-${t.id}`,
            price: t.stopLoss,
            color: '#EF4444',
            label: 'SL',
            pnlText: fmtMoney(slPnl, true),
            lineStyle: 'dotted',
            lineWidth: 1.4,
            axisTag: true,
          });
        }
        if (t.takeProfit && t.takeProfit > 0) {
          const tpPnl = calcTradePnl(t.side, t.entryPrice, t.takeProfit, t.quantity, prof.multiplier);
          lines.push({
            id: `tp-${t.id}`,
            price: t.takeProfit,
            color: '#10B981',
            label: 'TP',
            pnlText: fmtMoney(tpPnl, true),
            lineStyle: 'dotted',
            lineWidth: 1.4,
            axisTag: true,
          });
        }
      }
    }

    chart.setMarkers(markers);
    chart.setPriceLines(lines);
  }

  function evaluateTriggersOnBar(bar: OHLCVBar, opts?: { deferSideEffects?: boolean }): boolean {
    const prof = getProfile();
    let triggeredAny = false;

    for (const t of activeSession.trades) {
      if (t.status !== 'Open') continue;
      if (t.entryTime >= bar.time) continue; // never trigger on entry candle itself

      let hitPrice: number | null = null;
      let reason: 'TP' | 'SL' | null = null;
      let gapFill = false;

      const hasSL = t.stopLoss !== undefined && t.stopLoss > 0;
      const hasTP = t.takeProfit !== undefined && t.takeProfit > 0;

      if (t.side === 'Long') {
        // Check gap fills at bar open first
        if (hasSL && bar.open <= t.stopLoss!) {
          hitPrice = bar.open;
          reason = 'SL';
          gapFill = true;
        } else if (hasTP && bar.open >= t.takeProfit!) {
          hitPrice = bar.open;
          reason = 'TP';
          gapFill = true;
        } else {
          const hitSL = hasSL && bar.low <= t.stopLoss!;
          const hitTP = hasTP && bar.high >= t.takeProfit!;
          // Conservative ordering: stop loss triggers first if both levels print inside same candle
          if (hitSL) {
            hitPrice = t.stopLoss!;
            reason = 'SL';
          } else if (hitTP) {
            hitPrice = t.takeProfit!;
            reason = 'TP';
          }
        }
      } else {
        // Check gap fills at bar open first
        if (hasSL && bar.open >= t.stopLoss!) {
          hitPrice = bar.open;
          reason = 'SL';
          gapFill = true;
        } else if (hasTP && bar.open <= t.takeProfit!) {
          hitPrice = bar.open;
          reason = 'TP';
          gapFill = true;
        } else {
          const hitSL = hasSL && bar.high >= t.stopLoss!;
          const hitTP = hasTP && bar.low <= t.takeProfit!;
          if (hitSL) {
            hitPrice = t.stopLoss!;
            reason = 'SL';
          } else if (hitTP) {
            hitPrice = t.takeProfit!;
            reason = 'TP';
          }
        }
      }

      if (hitPrice !== null && reason) {
        const sym = t.symbol || activeSession.symbol;
        const pnl = calcTradePnl(t.side, t.entryPrice, hitPrice, t.quantity, prof.multiplier);
        const r = calcRealizedR(
          t.side,
          t.entryPrice,
          hitPrice,
          t.initialStopLoss ?? t.stopLoss,
          t.quantity,
          prof.multiplier,
          t.initialRisk,
        );
        t.status = 'Closed';
        t.exitPrice = hitPrice;
        t.exitTime = bar.time;
        t.pnl = pnl;
        t.realizedR = r;
        t.notes = `${reason}${gapFill ? ' gap fill' : ' hit'} @ ${formatPrice(hitPrice, sym)}`;
        triggeredAny = true;

        toast(
          `${reason === 'TP' ? 'Take Profit' : 'Stop Loss'} ${gapFill ? 'Gap Fill' : 'Hit'} · ${sym} ${t.side} ${fmtMoney(pnl, true)} (${formatR(r)})`,
          pnl >= 0 ? 'success' : 'error',
          4200,
        );
      }
    }

    if (triggeredAny && !opts?.deferSideEffects) {
      activeSession.currentBalance = computeStats(activeSession, activeSession.trades).balance;
      persistSessionToStore(false);
      syncSideTabButtons();
      if (rightTab === 'positions' || rightTab === 'trades') {
        renderSidePanelContent();
      }
    }

    return triggeredAny;
  }

  /* ----------------------- Order Execution Actions ------------------------ */

  function placeMarketOrder() {
    const stats = computeStats(activeSession, activeSession.trades);
    const floating = getFloatingPnl();
    if (stats.balance + floating <= 0) {
      toast('Insufficient equity to open a new order.', 'error');
      return;
    }

    const bar = getCurrentBar();
    const prof = getProfile();
    const qty = Math.max(0.01, Number(orderQty) || 1);
    const entry = bar.close;

    const validSl = Number.isFinite(orderSl) && orderSl > 0 ? orderSl : undefined;
    const validTp = Number.isFinite(orderTp) && orderTp > 0 ? orderTp : undefined;

    if (validSl !== undefined) {
      if (orderSide === 'Long' && validSl >= entry) {
        toast('For Long orders, Stop Loss must be below entry price.', 'warning');
        return;
      }
      if (orderSide === 'Short' && validSl <= entry) {
        toast('For Short orders, Stop Loss must be above entry price.', 'warning');
        return;
      }
    }
    if (validTp !== undefined) {
      if (orderSide === 'Long' && validTp <= entry) {
        toast('For Long orders, Take Profit must be above entry price.', 'warning');
        return;
      }
      if (orderSide === 'Short' && validTp >= entry) {
        toast('For Short orders, Take Profit must be below entry price.', 'warning');
        return;
      }
    }

    const initialRisk =
      validSl !== undefined
        ? Number((Math.abs(entry - validSl) * qty * prof.multiplier).toFixed(2))
        : undefined;

    const trade: BacktestTrade = {
      id: `btt-${Date.now().toString(36)}-${Math.floor(Math.random() * 1000)}`,
      symbol: activeSession.symbol,
      side: orderSide,
      entryTime: bar.time,
      entryPrice: entry,
      stopLoss: validSl,
      initialStopLoss: validSl,
      initialRisk,
      takeProfit: validTp,
      quantity: qty,
      pnl: 0,
      realizedR: 0,
      status: 'Open',
      notes: `Market ${orderSide} @ ${formatPrice(entry, activeSession.symbol)}`,
    };

    activeSession.trades.push(trade);
    persistSessionToStore(false);
    syncSideTabButtons();
    syncChartOverlays();
    updateHUD();
    if (rightTab === 'order' && orderRefs) {
      renderMiniOpenPositions(orderRefs.miniPosWrap);
    } else if (rightTab === 'positions') {
      renderSidePanelContent();
    }

    toast(
      `Opened ${orderSide} ${qty} ${activeSession.symbol} @ ${formatPrice(entry, activeSession.symbol)} (${prof.multiplier}x)`,
      orderSide === 'Long' ? 'success' : 'info',
    );
  }

  function moveStopToBreakeven(tradeId: string) {
    const t = activeSession.trades.find((x) => x.id === tradeId && x.status === 'Open');
    if (!t) return;
    const sym = t.symbol || activeSession.symbol;
    const cur = getCurrentBar().close;
    if ((t.side === 'Long' && cur <= t.entryPrice) || (t.side === 'Short' && cur >= t.entryPrice)) {
      toast(
        `Cannot move SL to breakeven: price (${formatPrice(cur, sym)}) is at or worse than entry (${formatPrice(t.entryPrice, sym)}).`,
        'warning',
      );
      return;
    }
    if (t.initialStopLoss === undefined && t.stopLoss !== undefined && t.stopLoss > 0) {
      t.initialStopLoss = t.stopLoss;
    }
    if (t.initialRisk === undefined && t.initialStopLoss !== undefined && t.initialStopLoss > 0) {
      const riskPerUnit = Math.abs(t.entryPrice - t.initialStopLoss);
      if (riskPerUnit > 1e-8) {
        const tradeProf = getSymbolProfile(sym, t.entryPrice);
        t.initialRisk = Number((riskPerUnit * t.quantity * tradeProf.multiplier).toFixed(2));
      }
    }
    t.stopLoss = t.entryPrice;
    persistSessionToStore(false);
    syncChartOverlays();
    refreshLivePanelValues();
    toast(`Moved Stop Loss to breakeven (${formatPrice(t.entryPrice, sym)})`, 'info', 2600);
  }

  function closePosition(tradeId: string) {
    const t = activeSession.trades.find((x) => x.id === tradeId && x.status === 'Open');
    if (!t) return;
    const sym = t.symbol || activeSession.symbol;
    const bar = getCurrentBar();
    const prof = getProfile();
    const pnl = calcTradePnl(t.side, t.entryPrice, bar.close, t.quantity, prof.multiplier);
    const r = calcRealizedR(
      t.side,
      t.entryPrice,
      bar.close,
      t.initialStopLoss ?? t.stopLoss,
      t.quantity,
      prof.multiplier,
      t.initialRisk,
    );
    t.status = 'Closed';
    t.exitPrice = bar.close;
    t.exitTime = bar.time;
    t.pnl = pnl;
    t.realizedR = r;
    t.notes = 'Manual market close';

    activeSession.currentBalance = computeStats(activeSession, activeSession.trades).balance;
    persistSessionToStore(false);
    syncSideTabButtons();
    syncChartOverlays();
    updateHUD();
    renderSidePanelContent();
    toast(`Closed ${sym} ${t.side} · ${fmtMoney(pnl, true)} (${formatR(r)})`, pnl >= 0 ? 'success' : 'error');
  }

  function closeAllPositions() {
    const opens = getVisibleOpenTrades();
    if (opens.length === 0) return;
    const bar = getCurrentBar();
    const prof = getProfile();
    let total = 0;
    for (const t of opens) {
      const pnl = calcTradePnl(t.side, t.entryPrice, bar.close, t.quantity, prof.multiplier);
      const r = calcRealizedR(
        t.side,
        t.entryPrice,
        bar.close,
        t.initialStopLoss ?? t.stopLoss,
        t.quantity,
        prof.multiplier,
        t.initialRisk,
      );
      t.status = 'Closed';
      t.exitPrice = bar.close;
      t.exitTime = bar.time;
      t.pnl = pnl;
      t.realizedR = r;
      t.notes = 'Flatten all';
      total += pnl;
    }
    activeSession.currentBalance = computeStats(activeSession, activeSession.trades).balance;
    persistSessionToStore(false);
    syncSideTabButtons();
    syncChartOverlays();
    updateHUD();
    renderSidePanelContent();
    toast(`Flattened ${opens.length} position${opens.length > 1 ? 's' : ''} · ${fmtMoney(total, true)}`, total >= 0 ? 'success' : 'warning');
  }

  /* ------------------------ Order Calculator Updates ---------------------- */

  function updateOrderCalculator() {
    if (!orderRefs) return;
    const bar = getCurrentBar();
    const prev = bars[Math.max(0, cursor - 2)];
    const prof = getProfile();
    const stats = computeStats(activeSession, activeSession.trades);

    orderRefs.priceEl.textContent = formatPrice(bar.close, activeSession.symbol);
    const pct = prev && prev.close > 0 ? ((bar.close - prev.close) / prev.close) * 100 : 0;
    orderRefs.changeEl.textContent = formatPercent(pct, 2, true);
    orderRefs.changeEl.style.color = pct >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)';

    const qty = Math.max(0, Number(orderQty) || 0);
    const slDist = orderSl > 0 ? Math.abs(bar.close - orderSl) : 0;
    const tpDist = orderTp > 0 ? Math.abs(orderTp - bar.close) : 0;
    const slValid = orderSide === 'Long' ? orderSl < bar.close && orderSl > 0 : orderSl > bar.close;
    const tpValid = orderSide === 'Long' ? orderTp > bar.close : orderTp < bar.close && orderTp > 0;

    const riskUsd = slValid ? slDist * qty * prof.multiplier : 0;
    const rewardUsd = tpValid ? tpDist * qty * prof.multiplier : 0;
    const rr = riskUsd > 0 ? rewardUsd / riskUsd : 0;
    const riskPct = stats.balance > 0 ? (riskUsd / stats.balance) * 100 : 0;

    orderRefs.riskUsdEl.textContent = slValid ? `-${fmtMoney(riskUsd)}` : 'Invalid SL';
    orderRefs.riskUsdEl.style.color = slValid ? 'var(--loss-strong)' : 'var(--warning-strong)';

    orderRefs.rewardUsdEl.textContent = tpValid ? `+${fmtMoney(rewardUsd)}` : 'Invalid TP';
    orderRefs.rewardUsdEl.style.color = tpValid ? 'var(--profit-strong)' : 'var(--warning-strong)';

    orderRefs.rrRatioEl.textContent = rr > 0 ? `1 : ${rr.toFixed(2)}` : '—';
    orderRefs.rrRatioEl.className = clsx(
      'tz-badge',
      rr >= 2 ? 'tz-badge-win' : rr >= 1 ? 'tz-badge-warn' : 'tz-badge-loss',
    );

    orderRefs.riskPctEl.textContent = slValid ? `${riskPct.toFixed(2)}%` : '—';
    orderRefs.riskPctEl.style.color =
      riskPct > 2.5 ? 'var(--loss-strong)' : riskPct > 1.5 ? 'var(--warning-strong)' : 'var(--text-primary)';

    const totalBar = riskUsd + rewardUsd;
    const riskShare = totalBar > 0 ? (riskUsd / totalBar) * 100 : 50;
    orderRefs.rrBarRisk.style.width = `${riskShare.toFixed(1)}%`;
    orderRefs.rrBarReward.style.width = `${(100 - riskShare).toFixed(1)}%`;

    orderRefs.placeBtn.className = clsx('bt-place-btn', orderSide === 'Long' ? 'long' : 'short');
    orderRefs.placeBtn.textContent = `${orderSide === 'Long' ? 'Buy / Long' : 'Sell / Short'} ${qty} ${activeSession.symbol} @ Mkt`;

    orderRefs.longBtn.classList.toggle('active', orderSide === 'Long');
    orderRefs.shortBtn.classList.toggle('active', orderSide === 'Short');
  }

  function refreshLivePanelValues() {
    if (rightTab === 'order' && orderRefs) {
      if (!slDirty || !tpDirty) {
        suggestDefaultSlTp(false);
        if (!slDirty && document.activeElement !== orderRefs.slInput) {
          orderRefs.slInput.value = String(orderSl);
        }
        if (!tpDirty && document.activeElement !== orderRefs.tpInput) {
          orderRefs.tpInput.value = String(orderTp);
        }
      }
      updateOrderCalculator();
      renderMiniOpenPositions(orderRefs.miniPosWrap);
    } else if (rightTab === 'positions') {
      renderSidePanelContent();
    }
  }

  /* ------------------------ Right Panel Renderers ------------------------- */

  function renderMiniOpenPositions(target: HTMLElement) {
    target.innerHTML = '';
    const opens = getVisibleOpenTrades();
    if (opens.length === 0) return;

    const bar = getCurrentBar();
    const prof = getProfile();

    target.appendChild(
      h(
        'div',
        { className: 'flex items-center justify-between', style: { marginTop: '4px' } },
        h('span', { className: 'text-2xs font-bold uppercase text-muted', style: { letterSpacing: '0.05em' } }, `Open Positions (${opens.length})`),
        opens.length > 1
          ? h(
              'button',
              { type: 'button', className: 'tz-btn tz-btn-ghost tz-btn-sm', style: { height: '22px', padding: '0 6px' }, onClick: closeAllPositions },
              'Close All',
            )
          : null,
      ),
    );

    for (const t of opens) {
      const sym = t.symbol || activeSession.symbol;
      const upnl = calcTradePnl(t.side, t.entryPrice, bar.close, t.quantity, prof.multiplier);
      const hasRisk = hasTradeInitialRisk(t);
      const ur = calcRealizedR(
        t.side,
        t.entryPrice,
        bar.close,
        t.initialStopLoss ?? t.stopLoss,
        t.quantity,
        prof.multiplier,
        t.initialRisk,
      );
      target.appendChild(
        h(
          'div',
          { className: 'bt-panel-card', style: { padding: '8px 10px', gap: '5px' } },
          h(
            'div',
            { className: 'flex items-center justify-between' },
            h(
              'div',
              { className: 'flex items-center gap-1' },
              h('span', { className: t.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, t.side),
              h('span', { className: 'font-mono text-xs font-semibold' }, `${t.quantity} @ ${formatPrice(t.entryPrice, sym)}`),
            ),
            h(
              'span',
              {
                className: 'font-mono text-xs font-bold',
                style: { color: upnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)' },
              },
              `${fmtMoney(upnl, true)}${hasRisk ? ` (${formatR(ur, 1)})` : ''}`,
            ),
          ),
          h(
            'div',
            { className: 'flex items-center gap-1' },
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-secondary tz-btn-sm flex-1',
                style: { height: '24px', fontSize: '11px' },
                onClick: () => moveStopToBreakeven(t.id),
              },
              'BE',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-danger tz-btn-sm flex-1',
                style: { height: '24px', fontSize: '11px' },
                onClick: () => closePosition(t.id),
              },
              'Close',
            ),
          ),
        ),
      );
    }
  }

  function renderOrderTab() {
    const prof = getProfile();
    const bar = getCurrentBar();

    const priceEl = h('span', { className: 'font-mono font-bold', style: { fontSize: '16px' } }, formatPrice(bar.close, activeSession.symbol));
    const changeEl = h('span', { className: 'font-mono text-xs font-semibold' }, '+0.00%');

    const longBtn = h(
      'button',
      {
        type: 'button',
        className: clsx('bt-side-btn long', orderSide === 'Long' && 'active'),
        onClick: () => {
          orderSide = 'Long';
          slDirty = false;
          tpDirty = false;
          suggestDefaultSlTp(true);
          if (orderRefs) {
            orderRefs.slInput.value = String(orderSl);
            orderRefs.tpInput.value = String(orderTp);
          }
          updateOrderCalculator();
        },
      },
      '▲ Long',
    ) as HTMLButtonElement;

    const shortBtn = h(
      'button',
      {
        type: 'button',
        className: clsx('bt-side-btn short', orderSide === 'Short' && 'active'),
        onClick: () => {
          orderSide = 'Short';
          slDirty = false;
          tpDirty = false;
          suggestDefaultSlTp(true);
          if (orderRefs) {
            orderRefs.slInput.value = String(orderSl);
            orderRefs.tpInput.value = String(orderTp);
          }
          updateOrderCalculator();
        },
      },
      '▼ Short',
    ) as HTMLButtonElement;

    const qtyInput = h('input', {
      type: 'number',
      className: 'tz-input tz-input-sm font-mono',
      min: '0.01',
      step: prof.multiplier >= 1000 ? '0.1' : '1',
      value: String(orderQty),
      onInput: () => {
        orderQty = Math.max(0.01, Number(qtyInput.value) || 0.01);
        updateOrderCalculator();
      },
    }) as HTMLInputElement;

    const qtyPresets = prof.multiplier >= 1000 ? [0.25, 0.5, 1, 2] : prof.multiplier >= 10 ? [1, 2, 5, 10] : [10, 50, 100, 250];
    const qtyChips = h(
      'div',
      { className: 'flex items-center gap-1' },
      ...qtyPresets.map((q) =>
        h(
          'button',
          {
            type: 'button',
            className: 'bt-quick-chip',
            onClick: () => {
              orderQty = q;
              qtyInput.value = String(q);
              updateOrderCalculator();
            },
          },
          String(q),
        ),
      ),
    );

    const slInput = h('input', {
      type: 'number',
      className: 'tz-input tz-input-sm font-mono',
      step: String(prof.tickSize),
      value: String(orderSl),
      onInput: () => {
        orderSl = Number(slInput.value);
        slDirty = true;
        updateOrderCalculator();
      },
    }) as HTMLInputElement;

    const tpInput = h('input', {
      type: 'number',
      className: 'tz-input tz-input-sm font-mono',
      step: String(prof.tickSize),
      value: String(orderTp),
      onInput: () => {
        orderTp = Number(tpInput.value);
        tpDirty = true;
        updateOrderCalculator();
      },
    }) as HTMLInputElement;

    const setRTarget = (mult: number) => {
      const curProf = getProfile();
      const cur = getCurrentBar().close;
      if (!Number.isFinite(cur) || cur <= 0) return;
      if (!Number.isFinite(orderSl) || orderSl <= 0) {
        toast('Enter a valid positive Stop Loss first.', 'warning');
        return;
      }
      if ((orderSide === 'Long' && orderSl >= cur) || (orderSide === 'Short' && orderSl <= cur)) {
        toast(
          orderSide === 'Long'
            ? 'For Long orders, Stop Loss must be below current price.'
            : 'For Short orders, Stop Loss must be above current price.',
          'warning',
        );
        return;
      }
      const dist = Math.abs(cur - orderSl);
      if (!Number.isFinite(dist) || dist <= 0) return;
      const dir = orderSide === 'Long' ? 1 : -1;
      const rawTp = cur + dir * dist * mult;
      if (!Number.isFinite(rawTp)) return;
      const clampedTp = Math.max(curProf.tickSize, rawTp);
      const snapped = snapPrice(clampedTp, curProf.tickSize, curProf.decimals);
      if (!Number.isFinite(snapped) || snapped <= 0) return;
      orderTp = snapped;
      tpDirty = true;
      tpInput.value = String(orderTp);
      updateOrderCalculator();
    };

    const riskUsdEl = h('span', { className: 'font-mono font-semibold' }, '$0');
    const rewardUsdEl = h('span', { className: 'font-mono font-semibold' }, '$0');
    const rrRatioEl = h('span', { className: 'tz-badge tz-badge-win' }, '1 : 2.20');
    const riskPctEl = h('span', { className: 'font-mono font-semibold' }, '0.00%');
    const rrBarRisk = h('div', { style: { background: 'var(--loss)', height: '100%', width: '31%' } });
    const rrBarReward = h('div', { style: { background: 'var(--profit)', height: '100%', width: '69%' } });

    const placeBtn = h(
      'button',
      {
        type: 'button',
        className: clsx('bt-place-btn', orderSide === 'Long' ? 'long' : 'short'),
        onClick: () => placeMarketOrder(),
      },
      'Place Order',
    ) as HTMLButtonElement;

    const miniPosWrap = h('div', { className: 'flex-col gap-2' });

    orderRefs = {
      priceEl,
      changeEl,
      slInput,
      tpInput,
      qtyInput,
      riskUsdEl,
      rewardUsdEl,
      rrRatioEl,
      riskPctEl,
      rrBarRisk,
      rrBarReward,
      placeBtn,
      longBtn,
      shortBtn,
      miniPosWrap,
    };

    sidePanelBody.appendChild(
      h(
        'div',
        { className: 'bt-panel-card', style: { gap: '2px' } },
        h(
          'div',
          { className: 'flex items-center justify-between' },
          h('span', { className: 'text-xs font-bold' }, `${activeSession.symbol} · Market Price`),
          h('span', { className: 'tz-pill-asset' }, `×${prof.multiplier}`),
        ),
        h('div', { className: 'flex items-baseline justify-between' }, priceEl, changeEl),
      ),
    );

    sidePanelBody.appendChild(h('div', { className: 'bt-order-side-grid' }, longBtn, shortBtn));

    sidePanelBody.appendChild(
      h(
        'div',
        { className: 'tz-field' },
        h('div', { className: 'flex items-center justify-between' }, h('label', { className: 'tz-label' }, 'Quantity'), qtyChips),
        qtyInput,
      ),
    );

    sidePanelBody.appendChild(
      h(
        'div',
        { className: 'tz-field' },
        h(
          'div',
          { className: 'flex items-center justify-between' },
          h('label', { className: 'tz-label' }, 'Stop Loss'),
          h(
            'button',
            {
              type: 'button',
              className: 'bt-quick-chip',
              onClick: () => {
                suggestDefaultSlTp(true);
                slInput.value = String(orderSl);
                tpInput.value = String(orderTp);
                updateOrderCalculator();
              },
            },
            'Auto-Snap',
          ),
        ),
        slInput,
      ),
    );

    sidePanelBody.appendChild(
      h(
        'div',
        { className: 'tz-field' },
        h(
          'div',
          { className: 'flex items-center justify-between' },
          h('label', { className: 'tz-label' }, 'Take Profit'),
          h(
            'div',
            { className: 'flex items-center gap-1' },
            ...[1.5, 2, 3].map((m) =>
              h('button', { type: 'button', className: 'bt-quick-chip', onClick: () => setRTarget(m) }, `${m}R`),
            ),
          ),
        ),
        tpInput,
      ),
    );

    sidePanelBody.appendChild(
      h(
        'div',
        { className: 'bt-rr-card' },
        h('div', { className: 'bt-rr-row' }, h('span', { className: 'text-muted' }, 'Risk $'), riskUsdEl),
        h('div', { className: 'bt-rr-row' }, h('span', { className: 'text-muted' }, 'Reward $'), rewardUsdEl),
        h('div', { className: 'bt-rr-row' }, h('span', { className: 'text-muted' }, 'R:R Ratio'), rrRatioEl),
        h('div', { className: 'bt-rr-row' }, h('span', { className: 'text-muted' }, 'Account Risk'), riskPctEl),
        h('div', { className: 'bt-rr-bar' }, rrBarRisk, rrBarReward),
      ),
    );

    sidePanelBody.appendChild(placeBtn);
    sidePanelBody.appendChild(miniPosWrap);

    updateOrderCalculator();
    renderMiniOpenPositions(miniPosWrap);
  }

  function renderPositionsTab() {
    const opens = getVisibleOpenTrades();
    if (opens.length === 0) {
      sidePanelBody.appendChild(
        h(
          'div',
          { className: 'tz-empty', style: { padding: '28px 12px' } },
          h('div', { className: 'tz-empty-icon' }, icon('layers', 20)),
          h('div', { className: 'tz-empty-title', style: { fontSize: '14px' } }, 'No open positions'),
          h('div', { className: 'tz-empty-desc', style: { fontSize: '12px' } }, 'Switch to Order to place a simulated Long or Short market entry.'),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-primary tz-btn-sm',
              onClick: () => {
                rightTab = 'order';
                persistedRightTab = 'order';
                syncSideTabButtons();
                renderSidePanelContent();
              },
            },
            'Go to Order Ticket',
          ),
        ),
      );
      return;
    }

    const bar = getCurrentBar();
    const prof = getProfile();
    const totalFloating = getFloatingPnl();

    sidePanelBody.appendChild(
      h(
        'div',
        { className: 'flex items-center justify-between' },
        h(
          'span',
          {
            className: 'font-mono text-xs font-bold',
            style: { color: totalFloating >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)' },
          },
          `Floating: ${fmtMoney(totalFloating, true)}`,
        ),
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-danger tz-btn-sm', style: { height: '24px' }, onClick: closeAllPositions },
          'Close All',
        ),
      ),
    );

    for (const t of opens) {
      const sym = t.symbol || activeSession.symbol;
      const upnl = calcTradePnl(t.side, t.entryPrice, bar.close, t.quantity, prof.multiplier);
      const hasRisk = hasTradeInitialRisk(t);
      const ur = calcRealizedR(
        t.side,
        t.entryPrice,
        bar.close,
        t.initialStopLoss ?? t.stopLoss,
        t.quantity,
        prof.multiplier,
        t.initialRisk,
      );
      sidePanelBody.appendChild(
        h(
          'div',
          { className: 'bt-panel-card' },
          h(
            'div',
            { className: 'flex items-center justify-between' },
            h(
              'div',
              { className: 'flex items-center gap-2' },
              h('span', { className: t.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, t.side),
              h('strong', { className: 'text-xs' }, `${sym} × ${t.quantity}`),
            ),
            h(
              'span',
              {
                className: 'font-mono text-xs font-bold',
                style: { color: upnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)' },
              },
              fmtMoney(upnl, true),
            ),
          ),
          h(
            'div',
            { className: 'grid-cols-2', style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', fontSize: '11px' } },
            h('div', { className: 'text-muted' }, 'Entry: ', h('span', { className: 'font-mono text-primary' }, formatPrice(t.entryPrice, sym))),
            h('div', { className: 'text-muted' }, 'Mark: ', h('span', { className: 'font-mono text-primary' }, formatPrice(bar.close, sym))),
            h('div', { className: 'text-muted' }, 'SL: ', h('span', { className: 'font-mono', style: { color: 'var(--loss-strong)' } }, t.stopLoss ? formatPrice(t.stopLoss, sym) : '—')),
            h('div', { className: 'text-muted' }, 'TP: ', h('span', { className: 'font-mono', style: { color: 'var(--profit-strong)' } }, t.takeProfit ? formatPrice(t.takeProfit, sym) : '—')),
          ),
          h(
            'div',
            { className: 'flex items-center justify-between text-2xs text-muted' },
            h('span', null, `Unrealized R: ${hasRisk ? formatR(ur) : 'N/A'}`),
            h('span', { className: 'font-mono' }, formatBarTimestamp(t.entryTime, activeSession.timeframe)),
          ),
          h(
            'div',
            { className: 'flex items-center gap-2', style: { marginTop: '2px' } },
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-secondary tz-btn-sm flex-1',
                title: 'Move Stop Loss to Entry (Breakeven)',
                onClick: () => moveStopToBreakeven(t.id),
              },
              'Move SL → BE',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-danger tz-btn-sm flex-1',
                onClick: () => closePosition(t.id),
              },
              'Close Mkt',
            ),
          ),
        ),
      );
    }
  }

  function renderTradesTab() {
    const stats = computeStats(activeSession, activeSession.trades);

    sidePanelBody.appendChild(
      h(
        'div',
        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' } },
        h(
          'div',
          { className: 'bt-panel-card', style: { padding: '8px' } },
          h('span', { className: 'bt-hud-label' }, 'Net P&L'),
          h(
            'span',
            {
              className: 'font-mono text-xs font-bold',
              style: { color: stats.netPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)' },
            },
            fmtMoney(stats.netPnl, true),
          ),
        ),
        h(
          'div',
          { className: 'bt-panel-card', style: { padding: '8px' } },
          h('span', { className: 'bt-hud-label' }, 'Win Rate'),
          h('span', { className: 'font-mono text-xs font-bold' }, stats.closed.length ? `${stats.winRate.toFixed(1)}%` : '—'),
        ),
        h(
          'div',
          { className: 'bt-panel-card', style: { padding: '8px' } },
          h('span', { className: 'bt-hud-label' }, 'Profit Factor'),
          h('span', { className: 'font-mono text-xs font-bold' }, formatProfitFactor(stats.profitFactor)),
        ),
        h(
          'div',
          { className: 'bt-panel-card', style: { padding: '8px' } },
          h('span', { className: 'bt-hud-label' }, 'Avg R'),
          h(
            'span',
            {
              className: 'font-mono text-xs font-bold',
              style: { color: stats.avgR >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)' },
            },
            stats.riskTradeCount > 0 ? formatR(stats.avgR) : '—',
          ),
        ),
      ),
    );

    const chartBox = h('div', {
      className: 'bt-panel-card',
      style: { padding: '8px', gap: '4px' },
    });
    chartBox.appendChild(h('span', { className: 'bt-hud-label' }, 'Session Equity Curve'));
    const eqContainer = h('div', { style: { width: '100%', minHeight: '132px' } });
    chartBox.appendChild(eqContainer);
    sidePanelBody.appendChild(chartBox);

    if (stats.closed.length > 0) {
      let running = activeSession.initialBalance;
      const pts = [
        { label: 'Start', value: running, tooltipLines: ['Starting balance'] },
        ...stats.closed.map((t, i) => {
          running = Number((running + t.pnl).toFixed(2));
          return {
            label: `#${i + 1}`,
            value: running,
            tooltipLines: [`${t.side} · ${fmtMoney(t.pnl, true)} (${formatR(t.realizedR)})`],
          };
        }),
      ];
      equityChartHandle = renderAreaChart(eqContainer, pts, {
        height: 132,
        strokeColor: stats.netPnl >= 0 ? 'var(--profit)' : 'var(--loss)',
        showAxes: false,
        showZeroLine: false,
        valueFormatter: (v) => fmtMoney(v, false, true),
        padding: { top: 8, right: 8, bottom: 8, left: 8 },
      });
    } else {
      eqContainer.appendChild(
        h('div', { className: 'text-xs text-muted', style: { padding: '42px 0', textAlign: 'center' } }, 'Close a trade to plot equity'),
      );
    }

    if (stats.closed.length === 0) {
      sidePanelBody.appendChild(
        h('div', { className: 'text-xs text-muted', style: { textAlign: 'center', padding: '12px' } }, 'No closed backtest trades yet.'),
      );
      return;
    }

    const tableWrap = h('div', { className: 'tz-table-wrap', style: { borderRadius: 'var(--radius-md)' } });
    const tbody = h('tbody');
    for (const t of [...stats.closed].reverse()) {
      const sym = t.symbol || activeSession.symbol;
      tbody.appendChild(
        h(
          'tr',
          { title: t.notes ?? '' },
          h('td', null, h('span', { className: t.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, t.side === 'Long' ? 'L' : 'S')),
          h('td', { className: 'font-mono text-2xs' }, `${formatPrice(t.entryPrice, sym)} → ${t.exitPrice ? formatPrice(t.exitPrice, sym) : '—'}`),
          h(
            'td',
            {
              className: 'font-mono font-bold text-2xs',
              style: { color: t.pnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)', textAlign: 'right' },
            },
            fmtMoney(t.pnl, true, true),
          ),
          h(
            'td',
            {
              className: 'font-mono text-2xs',
              style: { color: t.realizedR >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)', textAlign: 'right' },
            },
            formatR(t.realizedR, 1),
          ),
        ),
      );
    }
    tableWrap.appendChild(
      h(
        'table',
        { className: 'tz-table tz-table-compact' },
        h(
          'thead',
          null,
          h(
            'tr',
            null,
            h('th', null, 'Side'),
            h('th', null, 'Fill'),
            h('th', { style: { textAlign: 'right' } }, 'P&L'),
            h('th', { style: { textAlign: 'right' } }, 'R'),
          ),
        ),
        tbody,
      ),
    );
    sidePanelBody.appendChild(tableWrap);
  }

  function renderSessionsTab() {
    sidePanelBody.appendChild(
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-primary tz-btn-sm',
          style: { width: '100%' },
          onClick: () => openNewSessionModal(),
        },
        icon('plus', 14),
        'Create New Session',
      ),
    );

    const storeSessions = getState().backtestSessions;
    const allSessions = storeSessions.length > 0 ? storeSessions : [activeSession];
    for (const s of allSessions) {
      const isCurrent = s.id === activeSession.id;
      const src = isCurrent ? activeSession : s;
      const st = computeStats(src, src.trades);
      sidePanelBody.appendChild(
        h(
          'div',
          { className: clsx('bt-session-item', isCurrent && 'active') },
          h(
            'div',
            { className: 'flex items-center justify-between gap-2' },
            h('strong', { className: 'text-xs', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, src.name),
            h('span', { className: clsx('tz-badge', isCurrent ? 'tz-badge-brand' : 'tz-badge-neutral') }, isCurrent ? 'Active' : src.status),
          ),
          h(
            'div',
            { className: 'flex items-center justify-between text-2xs text-muted' },
            h('span', null, `${src.symbol} · ${src.timeframe} · ${src.assetClass}`),
            h('span', { className: 'font-mono' }, `${st.closed.length} trades`),
          ),
          h(
            'div',
            { className: 'flex items-center justify-between text-xs' },
            h('span', { className: 'font-mono font-semibold' }, fmtMoney(st.balance, false, true)),
            h(
              'span',
              {
                className: 'font-mono font-bold',
                style: { color: st.netPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)' },
              },
              `${fmtMoney(st.netPnl, true, true)} · ${st.closed.length ? `${st.winRate.toFixed(0)}%` : '—'}`,
            ),
          ),
          h(
            'div',
            { className: 'flex items-center gap-1', style: { marginTop: '2px' } },
            !isCurrent
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-secondary tz-btn-sm flex-1',
                    style: { height: '24px', fontSize: '11px' },
                    onClick: () => switchSession(s.id),
                  },
                  'Load',
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-secondary tz-btn-sm flex-1',
                style: { height: '24px', fontSize: '11px' },
                onClick: () => resetSession(s.id),
              },
              'Reset',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-danger tz-btn-sm',
                style: { height: '24px', padding: '0 8px' },
                title: 'Delete session',
                onClick: () => deleteSession(s.id),
              },
              icon('trash-2', 12),
            ),
          ),
        ),
      );
    }
  }

  function renderEconTab() {
    const filterRow = h('div', { className: 'flex items-center gap-1 flex-wrap' });
    for (const f of ['All', 'High', 'Medium', 'Low'] as const) {
      filterRow.appendChild(
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-chip', econFilter === f && 'tz-chip-active'),
            style: { height: '24px', padding: '0 8px', fontSize: '11px' },
            onClick: () => {
              econFilter = f;
              renderSidePanelContent();
            },
          },
          f,
        ),
      );
    }
    sidePanelBody.appendChild(filterRow);

    const events = getState().economicEvents.filter((ev) => econFilter === 'All' || ev.impact === econFilter);
    if (events.length === 0) {
      sidePanelBody.appendChild(h('div', { className: 'text-xs text-muted', style: { padding: '20px', textAlign: 'center' } }, 'No economic events match filter.'));
      return;
    }

    for (const ev of events) {
      const impactClass =
        ev.impact === 'High' ? 'tz-badge-loss' : ev.impact === 'Medium' ? 'tz-badge-warn' : 'tz-badge-neutral';
      sidePanelBody.appendChild(
        h(
          'div',
          { className: 'bt-panel-card', style: { gap: '4px', padding: '9px 10px' } },
          h(
            'div',
            { className: 'flex items-center justify-between gap-2' },
            h('span', { className: 'font-mono text-2xs text-muted' }, `${ev.date.slice(5)} · ${ev.time}`),
            h(
              'div',
              { className: 'flex items-center gap-1' },
              h('span', { className: 'tz-pill-asset' }, ev.currency),
              h('span', { className: clsx('tz-badge', impactClass), style: { padding: '0 6px', fontSize: '10px' } }, ev.impact),
            ),
          ),
          h('div', { className: 'text-xs font-semibold' }, ev.title),
          h(
            'div',
            { className: 'flex items-center justify-between text-2xs font-mono text-muted' },
            h('span', null, `Fcst: ${ev.forecast}`),
            h('span', null, `Prev: ${ev.previous}`),
            ev.actual ? h('span', { className: 'font-bold text-primary' }, `Act: ${ev.actual}`) : null,
          ),
        ),
      );
    }
  }

  function renderSidePanelContent() {
    if (equityChartHandle) {
      equityChartHandle.destroy();
      equityChartHandle = null;
    }
    orderRefs = null;
    sidePanelBody.innerHTML = '';

    switch (rightTab) {
      case 'order':
        renderOrderTab();
        break;
      case 'positions':
        renderPositionsTab();
        break;
      case 'trades':
        renderTradesTab();
        break;
      case 'sessions':
        renderSessionsTab();
        break;
      case 'econ':
        renderEconTab();
        break;
    }
  }

  /* ------------------------ Playback & Navigation ------------------------- */

  function tickAdvance() {
    if (destroyed) {
      pause();
      return;
    }
    if (cursor >= bars.length) {
      pause();
      toast('Reached end of backtest bar history', 'info', 2600);
      return;
    }
    cursor += 1;
    const newBar = getCurrentBar();
    chart?.setVisibleCount(cursor);
    evaluateTriggersOnBar(newBar);
    syncChartOverlays();
    updateHUD();
    updateTransport();
    refreshLivePanelValues();
  }

  function play() {
    if (playing) return;
    if (cursor >= bars.length) {
      cursor = MIN_CURSOR;
      chart?.setVisibleCount(cursor);
      syncChartOverlays();
      refreshLivePanelValues();
    }
    playing = true;
    const interval = SPEED_INTERVAL_MS[speed] ?? 650;
    playTimer = setInterval(tickAdvance, interval);
    updateHUD();
    updateTransport();
  }

  function pause() {
    if (!playing && !playTimer) return;
    playing = false;
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
    persistSessionToStore(false);
    updateHUD();
    updateTransport();
  }

  function togglePlay() {
    if (playing) pause();
    else play();
  }

  function setSpeed(next: number) {
    speed = next;
    activeSession.speed = next;
    if (playing) {
      if (playTimer) clearInterval(playTimer);
      playTimer = setInterval(tickAdvance, SPEED_INTERVAL_MS[speed] ?? 650);
    }
    updateTransport();
    persistSessionToStore(false);
  }

  function stepForward() {
    pause();
    if (cursor < bars.length) {
      cursor += 1;
      const newBar = getCurrentBar();
      chart?.setVisibleCount(cursor);
      evaluateTriggersOnBar(newBar);
      syncChartOverlays();
      updateHUD();
      updateTransport();
      refreshLivePanelValues();
      persistSessionToStore(false);
    }
  }

  function stepBack() {
    pause();
    if (cursor > MIN_CURSOR) {
      jumpToCursor(cursor - 1);
    }
  }

  function jumpToCursor(next: number) {
    const clamped = Math.max(MIN_CURSOR, Math.min(bars.length, Math.round(next)));
    if (clamped === cursor) return;

    const prevCursor = cursor;
    let triggeredAny = false;

    if (clamped < prevCursor) {
      const targetTime = bars[clamped - 1]?.time ?? 0;
      const hasFutureTrades = activeSession.trades.some(
        (t) => t.entryTime > targetTime || (t.exitTime !== undefined && t.exitTime > targetTime),
      );
      if (hasFutureTrades) {
        const confirmed = window.confirm(
          'Jumping backward past existing trade timestamps may hide future entries and exits during replay. Continue?',
        );
        if (!confirmed) {
          scrubber.value = String(prevCursor);
          return;
        }
      }
      cursor = clamped;
    } else {
      for (let i = prevCursor; i < clamped; i += 1) {
        if (bars[i] && evaluateTriggersOnBar(bars[i], { deferSideEffects: true })) {
          triggeredAny = true;
        }
      }
      cursor = clamped;
      if (triggeredAny) {
        activeSession.currentBalance = computeStats(activeSession, activeSession.trades).balance;
      }
    }

    chart?.setVisibleCount(cursor);
    syncChartOverlays();
    syncSideTabButtons();
    updateHUD();
    updateTransport();
    if (triggeredAny && (rightTab === 'positions' || rightTab === 'trades' || rightTab === 'sessions')) {
      renderSidePanelContent();
    } else {
      refreshLivePanelValues();
    }
    if (!playing || triggeredAny) persistSessionToStore(false);
  }

  function switchSymbol(nextSymbol: string) {
    if (nextSymbol === activeSession.symbol) return;
    pause();
    const currentDrawings = chart ? chart.getDrawings() : activeSession.drawings;
    const hasTrades = activeSession.trades.length > 0;
    const hasDrawings = currentDrawings.length > 0;
    if (hasTrades || hasDrawings) {
      const parts: string[] = [];
      if (hasTrades) parts.push(`reset ${activeSession.trades.length} trade${activeSession.trades.length > 1 ? 's' : ''}`);
      if (hasDrawings) parts.push(`clear ${currentDrawings.length} drawing${currentDrawings.length > 1 ? 's' : ''}`);
      const confirmed = window.confirm(
        `Switching symbol from ${activeSession.symbol} to ${nextSymbol} will ${parts.join(' and ')} on this session. Continue?`,
      );
      if (!confirmed) {
        symbolSelect.value = activeSession.symbol;
        return;
      }
      activeSession.trades = [];
      activeSession.currentBalance = activeSession.initialBalance;
      activeSession.drawings = [];
      chart?.clearDrawings();
    }
    activeSession.symbol = nextSymbol;
    activeSession.assetClass = inferAssetClass(nextSymbol);
    ensureSymbolOption(nextSymbol);
    symbolSelect.value = nextSymbol;
    orderQty = defaultQtyForSymbol(nextSymbol);
    slDirty = false;
    tpDirty = false;
    loadSessionBars(false);
    const prof = getProfile();
    chart?.setSymbol(nextSymbol, activeSession.timeframe, prof.decimals);
    chart?.setBars(bars);
    chart?.setVisibleCount(cursor);
    chart?.resetView();
    syncSideTabButtons();
    syncChartOverlays();
    updateHUD();
    updateTransport();
    renderSidePanelContent();
    populateSessionSelect();
    persistSessionToStore(false);
  }

  function switchTimeframe(tf: Timeframe) {
    if (tf === activeSession.timeframe) return;
    pause();
    const prevBarTime = getCurrentBar().time;
    activeSession.timeframe = tf;
    for (const [k, b] of tfButtons) b.classList.toggle('active', k === tf);
    slDirty = false;
    tpDirty = false;
    loadSessionBars(true);
    let mappedIdx = -1;
    for (let i = bars.length - 1; i >= 0; i -= 1) {
      if (bars[i].time <= prevBarTime) {
        mappedIdx = i + 1;
        break;
      }
    }
    cursor = mappedIdx >= 0 ? Math.max(MIN_CURSOR, Math.min(bars.length, mappedIdx)) : MIN_CURSOR;
    suggestDefaultSlTp(true);
    const prof = getProfile();
    chart?.setSymbol(activeSession.symbol, tf, prof.decimals);
    chart?.setBars(bars);
    chart?.setVisibleCount(cursor);
    chart?.resetView();
    syncSideTabButtons();
    syncChartOverlays();
    updateHUD();
    updateTransport();
    if (rightTab === 'sessions' || rightTab === 'trades') {
      renderSidePanelContent();
    } else {
      refreshLivePanelValues();
    }
    populateSessionSelect();
    persistSessionToStore(false);
  }

  function switchSession(sessionId: string, opts?: { persist?: boolean }) {
    const persist = opts?.persist ?? true;
    pause();
    if (persist) persistSessionToStore(false);
    const next = getState().backtestSessions.find((s) => s.id === sessionId);
    if (!next) return;
    activeSession = {
      ...next,
      trades: next.trades.map((t) => ({ ...t })),
      indicators: next.indicators.map((i) => ({ ...i })),
      drawings: next.drawings.map((d) => ({ ...d, points: d.points.map((p) => ({ ...p })) })),
    };
    persistedActiveSessionId = activeSession.id;
    speed = SPEEDS.includes(activeSession.speed) ? activeSession.speed : 1;
    indicators = sessionIndicatorsToChartConfig(activeSession.indicators);
    orderQty = defaultQtyForSymbol(activeSession.symbol);
    slDirty = false;
    tpDirty = false;
    loadSessionBars(false);

    ensureSymbolOption(activeSession.symbol);
    symbolSelect.value = activeSession.symbol;
    for (const [k, b] of tfButtons) b.classList.toggle('active', k === activeSession.timeframe);
    syncIndicatorCount();
    const prof = getProfile();
    chart?.setSymbol(activeSession.symbol, activeSession.timeframe, prof.decimals);
    chart?.setIndicators(indicators);
    chart?.setDrawings(activeSession.drawings.map(backtestDrawingToChart));
    chart?.setBars(bars);
    chart?.setVisibleCount(cursor);
    chart?.resetView();
    populateSessionSelect();
    syncSideTabButtons();
    syncChartOverlays();
    updateHUD();
    updateTransport();
    renderSidePanelContent();
    toast(`Loaded "${activeSession.name}"`, 'info', 2000);
  }

  function resetSession(sessionId: string) {
    pause();
    const targetIsActive = sessionId === activeSession.id;
    if (targetIsActive) {
      activeSession.trades = [];
      activeSession.currentBalance = activeSession.initialBalance;
      activeSession.currentBarIndex = Math.min(80, Math.max(MIN_CURSOR, Math.floor(bars.length * 0.28)));
      activeSession.status = 'Paused';
      cursor = activeSession.currentBarIndex;
      slDirty = false;
      tpDirty = false;
      suggestDefaultSlTp(true);
      chart?.setVisibleCount(cursor);
      chart?.resetView();
      syncChartOverlays();
      syncSideTabButtons();
      updateHUD();
      updateTransport();
      renderSidePanelContent();
      persistSessionToStore(false);
    } else {
      updateState(
        (s) => {
          const foundSession = s.backtestSessions.find((x) => x.id === sessionId);
          if (foundSession) {
            const sessBarCount =
              foundSession.barCount ?? sessionBarCountCache.get(foundSession.id) ?? DEFAULT_BAR_COUNT;
            foundSession.trades = [];
            foundSession.currentBalance = foundSession.initialBalance;
            foundSession.currentBarIndex = Math.min(
              80,
              Math.max(MIN_CURSOR, Math.floor(sessBarCount * 0.28)),
            );
            foundSession.status = 'Paused';
            foundSession.updatedAt = new Date().toISOString();
          }
        },
        { skipNotify: true },
      );
      if (rightTab === 'sessions') {
        renderSidePanelContent();
      }
    }
    toast('Session reset to starting balance', 'success', 2400);
  }

  function deleteSession(sessionId: string) {
    const all = getState().backtestSessions;
    if (all.length <= 1) {
      toast('Keep at least one backtest session (use Reset instead).', 'warning');
      return;
    }
    pause();
    const removedName = all.find((x) => x.id === sessionId)?.name ?? 'Session';
    updateState(
      (s) => {
        s.backtestSessions = s.backtestSessions.filter((x) => x.id !== sessionId);
      },
      { skipNotify: true },
    );
    sessionBarCountCache.delete(sessionId);
    const remaining = getState().backtestSessions;
    if (sessionId === activeSession.id && remaining.length > 0) {
      switchSession(remaining[0].id, { persist: false });
    } else {
      populateSessionSelect();
      renderSidePanelContent();
    }
    toast(`Deleted "${removedName}"`, 'info', 2400);
  }

  function openNewSessionModal() {
    pause();
    if (activeModalHandle) {
      activeModalHandle.close();
      activeModalHandle = null;
    }
    const nameInput = h('input', {
      type: 'text',
      className: 'tz-input',
      placeholder: 'e.g. NQ 5m Opening Range Breakout',
      value: `NQ 5m Session ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
    }) as HTMLInputElement;

    const symSelect = h('select', { className: 'tz-select' }) as HTMLSelectElement;
    for (const sym of SYMBOL_KEYS) {
      symSelect.appendChild(h('option', { value: sym }, `${sym} — ${SYMBOL_PROFILES[sym].name}`));
    }

    const assetSelect = h('select', { className: 'tz-select' }) as HTMLSelectElement;
    for (const ac of ASSET_CLASSES) {
      assetSelect.appendChild(h('option', { value: ac }, ac));
    }
    assetSelect.value = 'Futures';

    symSelect.addEventListener('change', () => {
      assetSelect.value = inferAssetClass(symSelect.value);
    });

    const tfSelect = h('select', { className: 'tz-select' }) as HTMLSelectElement;
    for (const tf of TIMEFRAMES) {
      tfSelect.appendChild(h('option', { value: tf }, tf));
    }
    tfSelect.value = '5m';

    const balanceInput = h('input', {
      type: 'number',
      className: 'tz-input font-mono',
      min: '1000',
      step: '1000',
      value: '50000',
    }) as HTMLInputElement;

    const barCountInput = h('select', { className: 'tz-select' }) as HTMLSelectElement;
    for (const cnt of [180, 240, 300, 400, 500]) {
      barCountInput.appendChild(h('option', { value: String(cnt) }, `${cnt} bars`));
    }
    barCountInput.value = '300';

    const playbookSelect = h('select', { className: 'tz-select' }) as HTMLSelectElement;
    playbookSelect.appendChild(h('option', { value: '' }, 'None (Free practice)'));
    for (const pb of getState().playbooks) {
      playbookSelect.appendChild(h('option', { value: pb.id }, `${pb.emoji} ${pb.name}`));
    }

    const handle = mountModal({
      title: 'Create New Backtest Session',
      subtitle: 'Zero-lookahead simulated environment isolated from your live journal P&L.',
      size: 'md',
      onClose: () => {
        if (activeModalHandle === handle) activeModalHandle = null;
      },
      body: h(
        'div',
        { className: 'flex-col gap-3' },
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Session Name'), nameInput),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' } },
          h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Symbol'), symSelect),
          h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Asset Class'), assetSelect),
        ),
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' } },
          h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Timeframe'), tfSelect),
          h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Start Balance ($)'), balanceInput),
          h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'History Range'), barCountInput),
        ),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Link Playbook (Optional)'), playbookSelect),
      ),
      footer: h(
        'div',
        { className: 'flex items-center gap-2' },
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => handle.close() },
          'Cancel',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: () => {
              if (destroyed) return;
              const name = nameInput.value.trim() || `${symSelect.value} ${tfSelect.value} Session`;
              const initBal = Math.max(1000, Number(balanceInput.value) || 50000);
              const count = Number(barCountInput.value) || 300;
              const startIdx = Math.max(MIN_CURSOR, Math.floor(count * 0.3));
              const newSession: BacktestSession = {
                id: `bt-${Date.now().toString(36)}`,
                name,
                symbol: symSelect.value,
                assetClass: assetSelect.value as AssetClass,
                timeframe: tfSelect.value as Timeframe,
                startDate: '2026-10-01',
                endDate: '2026-12-22',
                initialBalance: initBal,
                currentBalance: initBal,
                currentBarIndex: startIdx,
                barCount: count,
                speed: 1,
                trades: [],
                indicators: [
                  { id: 'ind-ema20', type: 'EMA', period: 20, color: '#3B82F6', visible: true },
                  { id: 'ind-vwap', type: 'VWAP', color: '#EC4899', visible: true },
                ],
                drawings: [],
                status: 'Active',
                playbookId: playbookSelect.value || undefined,
                updatedAt: new Date().toISOString(),
              };
              sessionBarCountCache.set(newSession.id, count);
              updateState(
                (s) => {
                  s.backtestSessions.unshift(newSession);
                },
                { skipNotify: true },
              );
              handle.close();
              switchSession(newSession.id);
              toast(`Created session "${name}"`, 'success');
            },
          },
          icon('plus', 14),
          'Start Backtesting',
        ),
      ),
    });
    activeModalHandle = handle;
  }

  /* ------------------------- Mount Chart & Events ------------------------- */

  const prof = getProfile();
  chart = new CandlestickChart(chartContainer, {
    symbol: activeSession.symbol,
    timeframe: activeSession.timeframe,
    theme: 'auto',
    decimals: prof.decimals,
    showVolume: true,
    showLegend: true,
    initialVisibleBars: 105,
    indicators,
    onDrawingsChange: (nextDrawings) => {
      activeSession.drawings = nextDrawings.map(chartDrawingToBacktest);
      persistSessionToStore(false);
    },
  });
  chart.setBars(bars);
  chart.setVisibleCount(cursor);
  chart.setDrawings(activeSession.drawings.map(backtestDrawingToChart));
  chart.resetView();

  sessionSelect.addEventListener('change', () => switchSession(sessionSelect.value));
  symbolSelect.addEventListener('change', () => switchSymbol(symbolSelect.value));

  const onDocClick = () => {
    if (indicatorsMenuOpen) {
      indicatorsMenuOpen = false;
      indPopover.style.display = 'none';
    }
  };
  document.addEventListener('click', onDocClick);

  const onKeyDown = (e: KeyboardEvent) => {
    const targetEl = e.target as HTMLElement | null;
    const tag = targetEl?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || targetEl?.isContentEditable) {
      return;
    }
    if (document.querySelector('.tz-modal-backdrop')) return;
    if (e.code === 'Space') {
      if (tag === 'BUTTON' || tag === 'A' || targetEl?.closest('button, a, [role="button"]')) {
        return;
      }
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepForward();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepBack();
    } else if (e.key === 'Escape' && activeTool !== 'cursor') {
      selectTool('cursor');
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // Initial Paint
  populateSessionSelect();
  syncIndicatorCount();
  syncSideTabButtons();
  syncChartOverlays();
  updateHUD();
  updateTransport();
  renderSidePanelContent();

  // Cleanup on route leave / unmount
  return () => {
    destroyed = true;
    if (activeModalHandle) {
      activeModalHandle.close();
      activeModalHandle = null;
    }
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
    playing = false;
    persistSessionToStore(false);
    document.removeEventListener('click', onDocClick);
    window.removeEventListener('keydown', onKeyDown);
    if (equityChartHandle) {
      equityChartHandle.destroy();
      equityChartHandle = null;
    }
    if (chart) {
      chart.destroy();
      chart = null;
    }
  };
}
