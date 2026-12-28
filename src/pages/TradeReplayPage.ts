/* ==========================================================================
   TradeZella Pro — Trade Replay 2.0 Player
   Tick/bar-by-bar replay synced around exact Entry, MAE, MFE & Exit,
   dual-chart HTF context view, simulated Level II DOM order book,
   scrolling Time & Sales tape, timestamped AI Insights, inline Tag & Notes
   editor saved live to store, and entry/exit pinned scrubber timeline.
   ========================================================================== */

import {
  generateBars,
  generateOrderBook,
  generateReplayTicks,
  generateTimeAndSales,
  getSymbolProfile,
} from '../data/marketBars';
import {
  CandlestickChart,
  type ChartMarker,
  type IndicatorConfig,
  type PriceLine,
} from '../lib/candlestick';
import { clsx, h, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import { getState, getUI, setRoute, updateState, updateUI } from '../lib/store';
import type { OHLCVBar, ReplayTick, Timeframe, Trade } from '../types/trading';
import {
  formatCurrency,
  formatDate,
  formatDuration,
  formatPercent,
  formatPrice,
  formatR,
} from '../utils/formatters';

/* -------------------------------------------------------------------------- */
/*                                 Constants                                  */
/* -------------------------------------------------------------------------- */

const SPEEDS = [0.5, 1, 2, 5, 10];
const SPEED_INTERVAL_MS: Record<number, number> = {
  0.5: 900,
  1: 520,
  2: 260,
  5: 115,
  10: 55,
};
const REPLAY_BAR_COUNT = 180;

const COMMON_MISTAKES = [
  'FOMO Entry',
  'Exited Too Early',
  'Moved Stop Loss',
  'Revenge Trade',
  'Oversized',
  'Chased Breakout',
  'No Stop Loss',
  'Boredom Trade',
];

type InspectorTab = 'dom' | 'tape' | 'insights' | 'notes';

/* -------------------------------------------------------------------------- */
/*                    Module-Level Preserved UI Preferences                   */
/* -------------------------------------------------------------------------- */

let persistedDualChart = false;
let persistedInspectorTab: InspectorTab = 'dom';
let persistedIndicators: Pick<IndicatorConfig, 'ema20' | 'vwap' | 'fvg' | 'rsi'> = {
  ema20: true,
  vwap: true,
  fvg: false,
  rsi: false,
};
const draftNotesByTradeId = new Map<string, string>();

/* -------------------------------------------------------------------------- */
/*                          Scoped Replay Stylesheet                          */
/* -------------------------------------------------------------------------- */

function injectReplayStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('tz-replay-studio-styles')) return;
  const style = document.createElement('style');
  style.id = 'tz-replay-studio-styles';
  style.textContent = `
    .rp-selector-wrap {
      position: relative;
      display: inline-flex;
    }
    .rp-selector-btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      height: 32px;
      padding: 0 10px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border);
      background: var(--bg-input);
      color: var(--text-primary);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      max-width: 280px;
      transition: border-color var(--transition-fast), background-color var(--transition-fast);
    }
    .rp-selector-btn:hover {
      border-color: var(--border-strong);
      background: var(--bg-hover);
    }
    .rp-selector-popover {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      width: 340px;
      max-height: 430px;
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-lg);
      z-index: var(--z-dropdown);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .rp-selector-list {
      overflow-y: auto;
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      max-height: 340px;
    }
    .rp-selector-group {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-subtle);
      padding: 6px 8px 3px;
    }
    .rp-selector-item {
      width: 100%;
      border: 0;
      background: transparent;
      border-radius: var(--radius-sm);
      padding: 7px 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      text-align: left;
      cursor: pointer;
      color: var(--text-primary);
      transition: background-color var(--transition-fast);
    }
    .rp-selector-item:hover { background: var(--bg-hover); }
    .rp-selector-item.active {
      background: var(--brand-soft);
      color: var(--brand-text);
    }
    .rp-meta-strip {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 12px;
      font-variant-numeric: tabular-nums;
    }
    .rp-charts-grid {
      flex: 1 1 0%;
      min-height: 320px;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 1px;
      background: var(--border);
      position: relative;
    }
    .rp-charts-grid.dual {
      grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    }
    .rp-chart-pane {
      position: relative;
      background: var(--bg-surface);
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
    }
    .rp-chart-pane-tag {
      position: absolute;
      bottom: 32px;
      left: 10px;
      z-index: 5;
      padding: 2px 7px;
      border-radius: var(--radius-xs);
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 700;
      color: var(--text-muted);
      pointer-events: none;
    }
    .rp-pnl-hud {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
      padding: 6px 14px;
      min-height: 34px;
      background: var(--bg-subtle);
      border-bottom: 1px solid var(--border);
      font-variant-numeric: tabular-nums;
      flex-shrink: 0;
    }
    .rp-hud-dot {
      width: 7px;
      height: 7px;
      border-radius: 9999px;
      background: var(--text-subtle);
      flex-shrink: 0;
    }
    .rp-hud-dot.live {
      background: var(--brand);
      box-shadow: 0 0 0 3px var(--brand-soft);
      animation: rp-pulse 1.25s ease-in-out infinite;
    }
    @keyframes rp-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.45; }
    }
    .rp-side-tabs {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      border-bottom: 1px solid var(--border);
      background: var(--bg-surface);
      flex-shrink: 0;
    }
    .rp-side-tab {
      border: 0;
      background: transparent;
      color: var(--text-muted);
      font-size: 11px;
      font-weight: 600;
      padding: 9px 4px;
      cursor: pointer;
      position: relative;
      white-space: nowrap;
      transition: color var(--transition-fast), background-color var(--transition-fast);
    }
    .rp-side-tab:hover {
      color: var(--text-primary);
      background: var(--bg-hover);
    }
    .rp-side-tab.active {
      color: var(--brand-text);
      background: var(--brand-soft);
    }
    .rp-side-tab.active::after {
      content: '';
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 2px;
      background: var(--brand);
    }
    .rp-dom-header-row {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      padding: 4px 8px;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-subtle);
      border-bottom: 1px solid var(--border-subtle);
    }
    .rp-dom-spread {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 5px 8px;
      margin: 2px 0;
      background: var(--bg-subtle);
      border-top: 1px solid var(--border);
      border-bottom: 1px solid var(--border);
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 700;
    }
    .rp-tape-row {
      display: grid;
      grid-template-columns: 1.1fr 1.1fr 0.7fr 0.6fr;
      padding: 3px 8px;
      border-radius: 3px;
      font-family: var(--font-mono);
      font-size: 11px;
      align-items: center;
      font-variant-numeric: tabular-nums;
    }
    .rp-tape-row.agg {
      font-weight: 700;
      background: var(--bg-subtle);
    }
    .rp-insight-card {
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      background: var(--bg-surface);
      padding: 10px 11px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      cursor: pointer;
      transition: all var(--transition-fast);
    }
    .rp-insight-card:hover {
      border-color: var(--brand-border);
    }
    .rp-insight-card.pending {
      opacity: 0.56;
    }
    .rp-insight-card.reached {
      border-color: var(--brand-border);
      background: var(--bg-subtle);
    }
    .rp-scrubber-wrap {
      position: relative;
      flex: 1 1 auto;
      display: flex;
      align-items: center;
      height: 30px;
      min-width: 140px;
    }
    .rp-scrubber-wrap input[type="range"] {
      width: 100%;
      height: 18px;
      position: relative;
      z-index: 2;
      accent-color: var(--brand);
      cursor: pointer;
      margin: 0;
      display: block;
      background: transparent;
    }
    .rp-scrub-pin {
      position: absolute;
      top: 50%;
      width: 9px;
      height: 9px;
      padding: 0;
      border-radius: 9999px;
      transform: translate(-50%, -50%);
      z-index: 3;
      border: 1.5px solid var(--bg-surface);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
      cursor: pointer;
      transition: transform 120ms ease;
    }
    .rp-scrub-pin:hover {
      transform: translate(-50%, -50%) scale(1.35);
    }
    .rp-scrub-pin.entry { background: var(--profit); }
    .rp-scrub-pin.exit { background: var(--loss); }
    .rp-scrub-pin.mae { background: var(--warning); }
    .rp-scrub-pin.mfe { background: var(--brand); }
    .rp-star-btn {
      border: 0;
      background: transparent;
      padding: 2px;
      cursor: pointer;
      color: var(--border-strong);
      transition: transform 100ms ease, color 120ms ease;
    }
    .rp-star-btn:hover { transform: scale(1.15); }
    .rp-star-btn.filled { color: var(--warning); }
    .rp-speed-btn {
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
    .rp-speed-btn:hover { color: var(--text-primary); }
    .rp-speed-btn.active {
      background: var(--bg-surface);
      color: var(--brand-text);
      box-shadow: var(--shadow-xs);
    }
    .rp-kbd {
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
    .rp-imbalance-bar {
      display: flex;
      height: 6px;
      border-radius: var(--radius-full);
      overflow: hidden;
      background: var(--border);
    }
    @media (max-width: 1100px) {
      .rp-charts-grid.dual {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: 1fr 240px;
      }
    }
  `;
  document.head.appendChild(style);
}

/* -------------------------------------------------------------------------- */
/*                                  Helpers                                   */
/* -------------------------------------------------------------------------- */

const RP_ET_FMT: Intl.DateTimeFormat | null = (() => {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return null;
  }
})();

function formatClockET(unixSec: number): string {
  if (RP_ET_FMT) {
    const parts = RP_ET_FMT.formatToParts(new Date(unixSec * 1000));
    let hh = '00';
    let mm = '00';
    let ss = '00';
    for (const p of parts) {
      if (p.type === 'hour') hh = p.value === '24' ? '00' : p.value.padStart(2, '0');
      else if (p.type === 'minute') mm = p.value.padStart(2, '0');
      else if (p.type === 'second') ss = p.value.padStart(2, '0');
    }
    return `${hh}:${mm}:${ss} ET`;
  }
  const et = new Date((unixSec - 5 * 3600) * 1000);
  const hh = String(et.getUTCHours()).padStart(2, '0');
  const mm = String(et.getUTCMinutes()).padStart(2, '0');
  const ss = String(et.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss} ET`;
}

function getHtfTimeframe(trade: Trade): Timeframe {
  if (trade.durationMinutes >= 240) return '1h';
  if (trade.durationMinutes >= 45) return '15m';
  return '5m';
}

function getBaseBarCountForTrade(trade: Trade): number {
  const d = trade.durationMinutes;
  if (d >= 120) return 200;
  if (d >= 30) return 180;
  return REPLAY_BAR_COUNT;
}

/* -------------------------------------------------------------------------- */
/*                               Page Renderer                                */
/* -------------------------------------------------------------------------- */

export function renderTradeReplayPage(container: HTMLElement): (() => void) | void {
  injectReplayStyles();
  container.innerHTML = '';

  const state = getState();
  const ui = getUI();
  const currency = state.settings.currency;
  const privacy = state.settings.privacyMode;

  const fmtMoney = (v: number, signed = false) => formatCurrency(v, currency, { signed, privacy });

  const allTrades = [...state.trades].sort(
    (a, b) => new Date(b.openTime).getTime() - new Date(a.openTime).getTime(),
  );

  if (allTrades.length === 0) {
    container.appendChild(
      h(
        'div',
        { className: 'page-container' },
        h(
          'div',
          { className: 'tz-card tz-empty' },
          h('div', { className: 'tz-empty-icon' }, icon('replay', 22)),
          h('div', { className: 'tz-empty-title' }, 'No trades to replay yet'),
          h('div', { className: 'tz-empty-desc' }, 'Import or log a trade to replay its tick-by-tick execution, DOM depth, and AI insights.'),
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-primary', onClick: () => setRoute('trades') },
            'Go to Trades Log',
          ),
        ),
      ),
    );
    return;
  }

  let activeTrade: Trade =
    allTrades.find((t) => t.id === ui.selectedReplayTradeId) ??
    allTrades.find((t) => t.status !== 'Open') ??
    allTrades[0];

  // Runtime state
  let ticks: ReplayTick[] = [];
  let bars: OHLCVBar[] = [];
  let htfBars: OHLCVBar[] = [];
  let htfTf: Timeframe = '15m';
  let entryIdx = 0;
  let exitIdx = 0;
  let maeIdx = 0;
  let mfeIdx = 0;

  let cursor = 1;
  let speed = 2;
  let playing = false;
  let playTimer: ReturnType<typeof setInterval> | null = null;
  let dualChart = persistedDualChart;
  let inspectorTab: InspectorTab = persistedInspectorTab;
  let indFlags = { ...persistedIndicators };
  let selectorOpen = false;
  let selectorQuery = '';
  let destroyed = false;

  let primaryChart: CandlestickChart | null = null;
  let htfChart: CandlestickChart | null = null;

  function loadTradeData(trade: Trade) {
    activeTrade = trade;
    const count = getBaseBarCountForTrade(trade);
    ticks = generateReplayTicks(trade, count);
    bars = ticks.map((t) => t.bar);

    if (ticks.length === 0) {
      entryIdx = 0;
      exitIdx = 0;
      maeIdx = 0;
      mfeIdx = 0;
    } else {
      entryIdx = ticks.findIndex((t) => t.phase === 'entry');
      if (entryIdx < 0) entryIdx = Math.floor(ticks.length * 0.16);
      exitIdx = ticks.findIndex((t) => t.phase === 'exit');
      if (exitIdx < 0) exitIdx = ticks.length - 1;
      maeIdx = ticks.findIndex((t) => t.eventLabel === 'MAE Low/High');
      mfeIdx = ticks.findIndex((t) => t.eventLabel === 'MFE Peak');
      if (maeIdx < 0) maeIdx = entryIdx + Math.floor((exitIdx - entryIdx) * 0.3);
      if (mfeIdx < 0) mfeIdx = entryIdx + Math.floor((exitIdx - entryIdx) * 0.7);

      entryIdx = Math.max(0, Math.min(ticks.length - 1, entryIdx));
      exitIdx = Math.max(0, Math.min(ticks.length - 1, exitIdx));
      maeIdx = Math.max(0, Math.min(ticks.length - 1, maeIdx));
      mfeIdx = Math.max(0, Math.min(ticks.length - 1, mfeIdx));
    }

    // Build higher-timeframe synchronized context chart
    htfTf = getHtfTimeframe(trade);
    htfBars = generateBars(
      trade.symbol,
      htfTf,
      150,
      `replay-htf-${trade.id}-${htfTf}`,
      trade.avgEntry,
      {
        entryPrice: trade.avgEntry,
        exitPrice: trade.avgExit ?? trade.marketPrice ?? trade.avgEntry,
        side: trade.side,
        entryTime: trade.openTime,
        exitTime: trade.closeTime,
      },
    );

    // Start shortly before entry so trader sees setup build-up immediately
    cursor = ticks.length === 0 ? 0 : Math.max(1, Math.min(ticks.length, entryIdx - 3));
  }

  loadTradeData(activeTrade);

  const getCurrentTick = (): ReplayTick | null => {
    if (ticks.length === 0) return null;
    return ticks[Math.max(0, Math.min(ticks.length - 1, cursor - 1))] ?? null;
  };

  const getProfile = () => getSymbolProfile(activeTrade.symbol, activeTrade.avgEntry);

  const computeHtfVisibleCount = (unixTime: number): number => {
    if (htfBars.length === 0) return 0;
    let count = 1;
    for (let i = 0; i < htfBars.length; i += 1) {
      if (htfBars[i].time <= unixTime) count = i + 1;
      else break;
    }
    return Math.max(1, Math.min(htfBars.length, count));
  };

  const findHtfBarForTime = (tickTime: number): OHLCVBar | undefined => {
    if (htfBars.length === 0) return undefined;
    for (let i = htfBars.length - 1; i >= 0; i -= 1) {
      if (htfBars[i].time <= tickTime) return htfBars[i];
    }
    return undefined;
  };

  /* --------------------------- DOM Construction --------------------------- */

  const shell = h('div', { className: 'tz-studio-shell' });

  // Top Bar: Searchable Trade Selector
  const selectorBtnLabel = h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, '');
  const selectorBtn = h(
    'button',
    {
      type: 'button',
      className: 'rp-selector-btn',
      onClick: (e: Event) => {
        e.stopPropagation();
        selectorOpen = !selectorOpen;
        selectorPopover.style.display = selectorOpen ? 'flex' : 'none';
        if (selectorOpen) {
          selectorSearchInput.focus();
          renderSelectorList();
        }
      },
    },
    icon('replay', 14),
    selectorBtnLabel,
    icon('chevron-down', 13),
  );

  const selectorSearchInput = h('input', {
    type: 'text',
    className: 'tz-input tz-input-sm',
    placeholder: 'Search symbol, setup, date...',
    onInput: () => {
      selectorQuery = selectorSearchInput.value.trim().toLowerCase();
      renderSelectorList();
    },
  }) as HTMLInputElement;

  const selectorListEl = h('div', { className: 'rp-selector-list' });
  const selectorPopover = h(
    'div',
    { className: 'rp-selector-popover', style: { display: 'none' } },
    h('div', { style: { padding: '8px', borderBottom: '1px solid var(--border)' } }, selectorSearchInput),
    selectorListEl,
  );
  selectorPopover.addEventListener('click', (e) => e.stopPropagation());

  const selectorWrap = h('div', { className: 'rp-selector-wrap' }, selectorBtn, selectorPopover);

  // Header metadata strip (re-synced when trade switches)
  const metaStrip = h('div', { className: 'rp-meta-strip' });

  // Dual-chart toggle
  const dualBtn = h(
    'button',
    {
      type: 'button',
      className: clsx('tz-btn tz-btn-sm', dualChart ? 'tz-btn-primary' : 'tz-btn-secondary'),
      title: 'Toggle synchronized higher-timeframe context chart',
      onClick: () => toggleDualChart(),
    },
    icon('columns', 13),
    dualChart ? 'Dual ON' : 'Dual Chart',
  );

  // Quick indicator toggles
  const indChipWrap = h('div', { className: 'flex items-center gap-1' });
  const indButtons = new Map<keyof typeof indFlags, HTMLButtonElement>();
  for (const [key, label] of [
    ['ema20', 'EMA 20'],
    ['vwap', 'VWAP'],
    ['fvg', 'FVG'],
    ['rsi', 'RSI'],
  ] as const) {
    const btn = h(
      'button',
      {
        type: 'button',
        className: clsx('tz-chip', indFlags[key] && 'tz-chip-active'),
        style: { height: '28px', padding: '0 9px', fontSize: '11px' },
        onClick: () => {
          indFlags[key] = !indFlags[key];
          persistedIndicators = { ...indFlags };
          btn.classList.toggle('tz-chip-active', indFlags[key]);
          primaryChart?.setIndicators({ [key]: indFlags[key] });
          htfChart?.setIndicators({ [key]: indFlags[key] });
        },
      },
      label,
    ) as HTMLButtonElement;
    indButtons.set(key, btn);
    indChipWrap.appendChild(btn);
  }

  const openDetailBtn = h(
    'button',
    {
      type: 'button',
      className: 'tz-btn tz-btn-secondary tz-btn-sm',
      onClick: () => setRoute('trade-detail', { tradeId: activeTrade.id }),
    },
    icon('external-link', 13),
    'Trade Detail',
  );

  const toolbar = h(
    'div',
    { className: 'tz-studio-toolbar' },
    h('div', { className: 'flex items-center gap-2 flex-wrap min-w-0' }, selectorWrap, metaStrip),
    h('div', { className: 'flex items-center gap-2 flex-wrap' }, indChipWrap, dualBtn, openDetailBtn),
  );

  // Main Charts Stage
  const primaryChartEl = h('div', { style: { flex: '1 1 0%', minHeight: '300px', width: '100%' } });
  const primaryPaneTag = h('div', { className: 'rp-chart-pane-tag' }, '1s / Tick Replay');

  // Live P&L Status Strip (mounted cleanly above chart stage — never overlaps candles or legend)
  const hudDot = h('span', { className: 'rp-hud-dot' });
  const hudPhaseText = h('span', { className: 'text-2xs font-bold uppercase', style: { letterSpacing: '0.05em', whiteSpace: 'nowrap' } }, 'Pre-Entry');
  const hudPnlVal = h('span', { className: 'font-mono font-bold', style: { fontSize: '13px', whiteSpace: 'nowrap' } }, '$0.00');
  const hudRBadge = h('span', { className: 'tz-badge tz-badge-neutral', style: { padding: '0 6px', fontSize: '10px' } }, '0.00R');
  const hudPosLine = h('span', { className: 'text-2xs text-muted font-mono', style: { whiteSpace: 'nowrap' } }, 'Flat');
  const hudPriceLine = h('span', { className: 'text-2xs text-muted font-mono', style: { whiteSpace: 'nowrap' } }, 'Price: —');

  const pnlHud = h(
    'div',
    { className: 'rp-pnl-hud' },
    h(
      'div',
      { className: 'flex items-center gap-2 flex-wrap' },
      hudDot,
      hudPhaseText,
      h('span', { className: 'text-subtle' }, '·'),
      hudPosLine,
      h('span', { className: 'text-subtle' }, '·'),
      hudPriceLine,
    ),
    h(
      'div',
      { className: 'flex items-center gap-2' },
      hudPnlVal,
      hudRBadge,
    ),
  );

  const primaryEmptyEl = h(
    'div',
    {
      className: 'tz-empty',
      style: {
        display: 'none',
        position: 'absolute',
        inset: '0',
        zIndex: '6',
        background: 'var(--bg-surface)',
        justifyContent: 'center',
      },
    },
    h('div', { className: 'tz-empty-icon' }, icon('replay', 20)),
    h('div', { className: 'tz-empty-title' }, 'No replay data available'),
    h('div', { className: 'tz-empty-desc' }, 'Could not generate replay ticks for this trade.'),
  );
  const primaryPane = h('div', { className: 'rp-chart-pane' }, primaryChartEl, primaryEmptyEl, primaryPaneTag);

  const htfChartEl = h('div', { style: { flex: '1 1 0%', minHeight: '220px', width: '100%' } });
  const htfPaneTag = h('div', { className: 'rp-chart-pane-tag' }, `${htfTf} Context`);
  const htfPane = h(
    'div',
    { className: 'rp-chart-pane', style: { display: dualChart ? 'flex' : 'none' } },
    htfChartEl,
    htfPaneTag,
  );

  const chartsGrid = h(
    'div',
    { className: clsx('rp-charts-grid', dualChart && 'dual') },
    primaryPane,
    htfPane,
  );

  const mainStage = h(
    'div',
    {
      style: {
        flex: '1 1 0%',
        minWidth: '0',
        minHeight: '0',
        display: 'flex',
        flexDirection: 'column',
      },
    },
    pnlHud,
    chartsGrid,
  );

  // Right Inspector Panel (320px)
  const sidePanel = h('aside', {
    className: 'tz-studio-sidepanel',
    style: { width: '322px', overflow: 'hidden' },
  });

  const sideTabsBar = h('div', { className: 'rp-side-tabs' });
  const sideTabButtons = new Map<InspectorTab, HTMLButtonElement>();
  for (const t of [
    { id: 'dom' as const, label: 'DOM (L2)' },
    { id: 'tape' as const, label: 'Tape' },
    { id: 'insights' as const, label: 'AI Insights' },
    { id: 'notes' as const, label: 'Tag & Notes' },
  ]) {
    const btn = h(
      'button',
      {
        type: 'button',
        className: clsx('rp-side-tab', inspectorTab === t.id && 'active'),
        onClick: () => {
          inspectorTab = t.id;
          persistedInspectorTab = t.id;
          for (const [id, b] of sideTabButtons) b.classList.toggle('active', id === inspectorTab);
          renderInspector();
        },
      },
      t.label,
    ) as HTMLButtonElement;
    sideTabButtons.set(t.id, btn);
    sideTabsBar.appendChild(btn);
  }

  const inspectorBody = h('div', {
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
  sidePanel.appendChild(inspectorBody);

  // Bottom Control Bar with Pinned Scrubber Markers
  const playBtnIcon = h('span', { className: 'flex items-center' }, icon('play', 14));
  const playBtnText = h('span', null, 'Play');
  const playBtn = h(
    'button',
    {
      type: 'button',
      className: 'tz-btn tz-btn-primary tz-btn-sm',
      style: { minWidth: '82px' },
      title: 'Play / Pause (Space)',
      onClick: () => togglePlay(),
    },
    playBtnIcon,
    playBtnText,
  );

  const speedGroup = h('div', { className: 'tz-segmented', style: { padding: '2px' } });
  const speedButtons = new Map<number, HTMLButtonElement>();
  for (const s of SPEEDS) {
    const btn = h(
      'button',
      {
        type: 'button',
        className: clsx('rp-speed-btn', s === speed && 'active'),
        onClick: () => setSpeed(s),
      },
      `${s}x`,
    ) as HTMLButtonElement;
    speedButtons.set(s, btn);
    speedGroup.appendChild(btn);
  }

  const scrubber = h('input', {
    type: 'range',
    min: ticks.length === 0 ? '0' : '1',
    max: String(ticks.length),
    value: String(cursor),
    'aria-label': 'Replay timeline scrubber',
    onInput: () => {
      pause();
      jumpToCursor(Number(scrubber.value));
    },
  }) as HTMLInputElement;

  const pinLayer = h('div', {
    style: {
      position: 'absolute',
      left: '7px',
      right: '7px',
      top: '0',
      bottom: '0',
      pointerEvents: 'none',
    },
  });

  const scrubberWrap = h('div', { className: 'rp-scrubber-wrap' }, scrubber, pinLayer);

  const clockReadout = h('span', { className: 'font-mono text-xs font-semibold', style: { whiteSpace: 'nowrap' } }, '—');
  const barReadout = h('span', { className: 'font-mono text-2xs text-muted', style: { whiteSpace: 'nowrap' } }, '0 / 0');

  const controlsBar = h(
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
          title: 'Restart Replay',
          onClick: () => {
            pause();
            jumpToCursor(1);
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
    ),
    speedGroup,
    scrubberWrap,
    h('div', { className: 'flex items-center gap-2' }, barReadout, h('span', { className: 'text-subtle' }, '·'), clockReadout),
    h(
      'div',
      { className: 'flex items-center gap-1' },
      h('span', { className: 'rp-kbd' }, 'Space'),
      h('span', { className: 'rp-kbd' }, '←'),
      h('span', { className: 'rp-kbd' }, '→'),
    ),
  );

  // Assemble Shell
  const body = h('div', { className: 'tz-studio-body' }, mainStage, sidePanel);
  shell.appendChild(toolbar);
  shell.appendChild(body);
  shell.appendChild(controlsBar);
  container.appendChild(shell);

  /* -------------------------- Header & Pins Sync -------------------------- */

  function renderSelectorList() {
    selectorListEl.innerHTML = '';
    const latestTrades = [...getState().trades].sort(
      (a, b) => new Date(b.openTime).getTime() - new Date(a.openTime).getTime(),
    );
    const filtered = latestTrades.filter((t) => {
      if (!selectorQuery) return true;
      const hay = `${t.symbol} ${t.setup ?? ''} ${t.assetClass} ${t.side} ${formatDate(t.openTime, 'short')}`.toLowerCase();
      return hay.includes(selectorQuery);
    });

    if (filtered.length === 0) {
      selectorListEl.appendChild(h('div', { className: 'text-xs text-muted text-center', style: { padding: '20px' } }, 'No trades match search.'));
      return;
    }

    const groups: Array<{ title: string; items: Trade[] }> = [
      { title: `Wins (${filtered.filter((t) => t.status === 'Win').length})`, items: filtered.filter((t) => t.status === 'Win') },
      { title: `Losses (${filtered.filter((t) => t.status === 'Loss').length})`, items: filtered.filter((t) => t.status === 'Loss') },
      { title: `Breakeven & Open (${filtered.filter((t) => t.status === 'Breakeven' || t.status === 'Open').length})`, items: filtered.filter((t) => t.status === 'Breakeven' || t.status === 'Open') },
    ];

    for (const g of groups) {
      if (g.items.length === 0) continue;
      selectorListEl.appendChild(h('div', { className: 'rp-selector-group' }, g.title));
      for (const t of g.items.slice(0, 45)) {
        const badgeCls = t.netPnl > 0 ? 'tz-badge-win' : t.netPnl < 0 ? 'tz-badge-loss' : 'tz-badge-be';
        selectorListEl.appendChild(
          h(
            'button',
            {
              type: 'button',
              className: clsx('rp-selector-item', t.id === activeTrade.id && 'active'),
              onClick: () => {
                selectorOpen = false;
                selectorPopover.style.display = 'none';
                switchTrade(t);
              },
            },
            h(
              'div',
              { className: 'flex items-center gap-2 min-w-0' },
              h('span', { className: t.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, t.side === 'Long' ? 'L' : 'S'),
              h(
                'div',
                { className: 'flex-col min-w-0' },
                h('span', { className: 'text-xs font-bold' }, t.symbol),
                h('span', { className: 'text-2xs text-muted' }, `${formatDate(t.openTime, 'short')}${t.setup ? ` · ${t.setup}` : ''}`),
              ),
            ),
            h(
              'div',
              { className: 'flex-col items-end', style: { flexShrink: '0' } },
              h('span', { className: clsx('tz-badge', badgeCls), style: { padding: '0 6px', fontSize: '10px' } }, fmtMoney(t.netPnl, true)),
              h('span', { className: 'font-mono text-2xs text-muted' }, formatR(t.realizedR)),
            ),
          ),
        );
      }
    }
  }

  function syncTopMeta() {
    selectorBtnLabel.textContent = `${activeTrade.symbol} · ${formatDate(activeTrade.openTime, 'short')} (${fmtMoney(activeTrade.netPnl, true)})`;
    metaStrip.innerHTML = '';

    const exitLabel = activeTrade.avgExit !== undefined ? formatPrice(activeTrade.avgExit, activeTrade.symbol) : 'Open';
    const pnlCls = activeTrade.netPnl > 0 ? 'tz-badge-win' : activeTrade.netPnl < 0 ? 'tz-badge-loss' : 'tz-badge-be';

    metaStrip.appendChild(h('span', { className: activeTrade.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, activeTrade.side));
    metaStrip.appendChild(h('span', { className: 'tz-pill-asset' }, activeTrade.assetClass));
    metaStrip.appendChild(
      h('span', { className: 'font-mono text-xs text-secondary' }, `${formatPrice(activeTrade.avgEntry, activeTrade.symbol)} → ${exitLabel}`),
    );
    metaStrip.appendChild(h('span', { className: clsx('tz-badge', pnlCls) }, fmtMoney(activeTrade.netPnl, true)));
    metaStrip.appendChild(h('span', { className: 'tz-badge tz-badge-brand' }, formatR(activeTrade.realizedR)));
    metaStrip.appendChild(
      h(
        'span',
        { className: 'text-xs text-muted flex items-center gap-1' },
        icon('clock', 12),
        formatDuration(activeTrade.durationMinutes),
      ),
    );

    htfPaneTag.textContent = `${htfTf} Context`;
    primaryPaneTag.textContent = `${activeTrade.symbol} Replay`;
  }

  function renderScrubberPins() {
    pinLayer.innerHTML = '';
    if (ticks.length === 0) return;
    const max = Math.max(1, ticks.length - 1);
    const pins: Array<{ idx: number; cls: string; title: string }> = [
      { idx: entryIdx, cls: 'entry', title: `Jump to Entry @ ${formatPrice(activeTrade.avgEntry, activeTrade.symbol)}` },
      { idx: maeIdx, cls: 'mae', title: `Jump to MAE (${fmtMoney(activeTrade.mae)})` },
      { idx: mfeIdx, cls: 'mfe', title: `Jump to MFE (${fmtMoney(Math.abs(activeTrade.mfe), true)})` },
    ];
    if (activeTrade.status !== 'Open') {
      pins.push({
        idx: exitIdx,
        cls: 'exit',
        title: `Jump to Exit @ ${activeTrade.avgExit !== undefined ? formatPrice(activeTrade.avgExit, activeTrade.symbol) : '—'}`,
      });
    }

    for (const p of pins) {
      const pct = Math.max(0, Math.min(100, (p.idx / max) * 100));
      const dot = h('button', {
        type: 'button',
        className: clsx('rp-scrub-pin', p.cls),
        title: p.title,
        style: { left: `${pct}%`, pointerEvents: 'auto' },
        onClick: (e: Event) => {
          e.stopPropagation();
          pause();
          jumpToCursor(p.idx + 1);
        },
      });
      pinLayer.appendChild(dot);
    }
  }

  /* ----------------------- Chart Overlay & HUD Sync ----------------------- */

  function syncChartsAndHud() {
    const tick = getCurrentTick();
    if (!tick || ticks.length === 0) {
      primaryEmptyEl.style.display = 'flex';
      primaryChart?.setVisibleCount(0);
      primaryChart?.setMarkers([]);
      primaryChart?.setPriceLines([]);
      if (dualChart && htfChart) {
        htfChart.setVisibleCount(0);
        htfChart.setMarkers([]);
        htfChart.setPriceLines([]);
      }
      hudDot.classList.remove('live');
      hudPhaseText.textContent = 'No Data';
      hudPhaseText.style.color = 'var(--text-muted)';
      hudPnlVal.textContent = '—';
      hudPnlVal.style.color = 'var(--text-secondary)';
      hudRBadge.textContent = '—';
      hudRBadge.className = 'tz-badge tz-badge-neutral';
      hudPosLine.textContent = 'No replay ticks available';
      hudPriceLine.textContent = `${activeTrade.symbol}: —`;
      scrubber.min = '0';
      scrubber.max = '0';
      scrubber.value = '0';
      scrubber.disabled = true;
      barReadout.textContent = '0 / 0';
      clockReadout.textContent = '—';
      playBtnIcon.innerHTML = '';
      playBtnIcon.appendChild(icon('play', 14));
      playBtnText.textContent = 'Play';
      for (const [s, b] of speedButtons) b.classList.toggle('active', s === speed);
      return;
    }

    primaryEmptyEl.style.display = 'none';
    scrubber.min = '1';
    scrubber.disabled = false;
    const curBarIdx = cursor - 1;

    // Markers appear progressively — zero lookahead!
    const markers: ChartMarker[] = [];
    if (curBarIdx >= entryIdx && ticks[entryIdx]) {
      markers.push({
        time: ticks[entryIdx].time,
        position: activeTrade.side === 'Long' ? 'belowBar' : 'aboveBar',
        color: activeTrade.side === 'Long' ? '#089981' : '#F23645',
        shape: activeTrade.side === 'Long' ? 'arrowUp' : 'arrowDown',
        text: `${activeTrade.side === 'Long' ? 'BUY' : 'SELL'} ${activeTrade.quantity}`,
        size: 1.2,
      });
    }
    if (curBarIdx >= maeIdx && maeIdx > entryIdx && maeIdx < exitIdx && ticks[maeIdx]) {
      markers.push({
        time: ticks[maeIdx].time,
        position: activeTrade.side === 'Long' ? 'belowBar' : 'aboveBar',
        color: '#F59E0B',
        shape: 'circle',
        text: 'MAE',
        size: 0.9,
      });
    }
    if (curBarIdx >= mfeIdx && mfeIdx > entryIdx && mfeIdx < exitIdx && ticks[mfeIdx]) {
      markers.push({
        time: ticks[mfeIdx].time,
        position: activeTrade.side === 'Long' ? 'aboveBar' : 'belowBar',
        color: '#5B4AF6',
        shape: 'circle',
        text: 'MFE',
        size: 0.9,
      });
    }
    if (activeTrade.status !== 'Open' && curBarIdx >= exitIdx && ticks[exitIdx]) {
      markers.push({
        time: ticks[exitIdx].time,
        position: activeTrade.side === 'Long' ? 'aboveBar' : 'belowBar',
        color: activeTrade.netPnl >= 0 ? '#10B981' : '#EF4444',
        shape: activeTrade.side === 'Long' ? 'arrowDown' : 'arrowUp',
        text: `EXIT ${fmtMoney(activeTrade.netPnl, true)}`,
        size: 1.15,
      });
    }

    // Active Price Lines (shown once trade is entered — no lookahead)
    const lines: PriceLine[] = [];
    if (curBarIdx >= entryIdx) {
      lines.push({
        id: 'rp-entry',
        price: activeTrade.avgEntry,
        color: '#5B4AF6',
        label: 'ENTRY',
        pnlText:
          tick.phase === 'open' || tick.phase === 'entry'
            ? fmtMoney(tick.floatingPnl, true)
            : tick.phase === 'exit' || tick.phase === 'post'
              ? activeTrade.status === 'Open'
                ? `Open ${fmtMoney(activeTrade.netPnl, true)}`
                : `Closed ${fmtMoney(activeTrade.netPnl, true)}`
              : undefined,
        lineStyle: 'dashed',
        lineWidth: 1.5,
        axisTag: true,
      });
      if (activeTrade.stopLoss && activeTrade.stopLoss > 0) {
        lines.push({
          id: 'rp-sl',
          price: activeTrade.stopLoss,
          color: '#EF4444',
          label: 'SL',
          lineStyle: 'dotted',
          lineWidth: 1.3,
          axisTag: true,
        });
      }
      if (activeTrade.takeProfit && activeTrade.takeProfit > 0) {
        lines.push({
          id: 'rp-tp',
          price: activeTrade.takeProfit,
          color: '#10B981',
          label: 'TP',
          lineStyle: 'dotted',
          lineWidth: 1.3,
          axisTag: true,
        });
      }
    }

    primaryChart?.setVisibleCount(cursor);
    primaryChart?.setMarkers(markers);
    primaryChart?.setPriceLines(lines);

    if (dualChart && htfChart) {
      const htfCount = computeHtfVisibleCount(tick.time);
      htfChart.setVisibleCount(htfCount);
      const htfMarkers: ChartMarker[] = [];
      if (curBarIdx >= entryIdx && ticks[entryIdx]) {
        const entryBar = findHtfBarForTime(ticks[entryIdx].time);
        if (entryBar) {
          htfMarkers.push({
            time: entryBar.time,
            position: activeTrade.side === 'Long' ? 'belowBar' : 'aboveBar',
            color: activeTrade.side === 'Long' ? '#089981' : '#F23645',
            shape: activeTrade.side === 'Long' ? 'arrowUp' : 'arrowDown',
            text: 'ENTRY',
          });
        }
      }
      if (activeTrade.status !== 'Open' && curBarIdx >= exitIdx && ticks[exitIdx]) {
        const exitBar = findHtfBarForTime(ticks[exitIdx].time);
        if (exitBar) {
          htfMarkers.push({
            time: exitBar.time,
            position: activeTrade.side === 'Long' ? 'aboveBar' : 'belowBar',
            color: activeTrade.netPnl >= 0 ? '#10B981' : '#EF4444',
            shape: 'circle',
            text: 'EXIT',
          });
        }
      }
      htfChart.setMarkers(htfMarkers);
      htfChart.setPriceLines(lines);
    }

    // Floating Live P&L HUD
    hudPriceLine.textContent = `${activeTrade.symbol}: ${formatPrice(tick.bar.close, activeTrade.symbol)}`;
    if (tick.phase === 'pre') {
      hudDot.classList.remove('live');
      hudPhaseText.textContent = 'Pre-Entry';
      hudPhaseText.style.color = 'var(--text-muted)';
      hudPnlVal.textContent = '—';
      hudPnlVal.style.color = 'var(--text-secondary)';
      hudRBadge.textContent = 'WAIT';
      hudRBadge.className = 'tz-badge tz-badge-neutral';
      hudPosLine.textContent = `Pending ${activeTrade.side} ${activeTrade.quantity}`;
    } else if (tick.phase === 'entry' || tick.phase === 'open') {
      hudDot.classList.add('live');
      hudPhaseText.textContent = `In Trade · ${activeTrade.side}`;
      hudPhaseText.style.color = 'var(--brand-text)';
      hudPnlVal.textContent = fmtMoney(tick.floatingPnl, true);
      hudPnlVal.style.color = tick.floatingPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)';
      hudRBadge.textContent = formatR(tick.floatingR);
      hudRBadge.className = clsx('tz-badge', tick.floatingPnl >= 0 ? 'tz-badge-win' : 'tz-badge-loss');
      hudPosLine.textContent = `${tick.positionQty} @ ${formatPrice(activeTrade.avgEntry, activeTrade.symbol)}`;
    } else {
      hudDot.classList.remove('live');
      const isOpenTrade = activeTrade.status === 'Open';
      hudPhaseText.textContent = isOpenTrade ? 'Open Mark' : 'Closed Trade';
      hudPhaseText.style.color = activeTrade.netPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)';
      hudPnlVal.textContent = fmtMoney(activeTrade.netPnl, true);
      hudPnlVal.style.color = activeTrade.netPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)';
      hudRBadge.textContent = formatR(activeTrade.realizedR);
      hudRBadge.className = clsx('tz-badge', activeTrade.netPnl >= 0 ? 'tz-badge-win' : 'tz-badge-loss');
      hudPosLine.textContent = isOpenTrade
        ? `Open ${activeTrade.quantity} @ ${formatPrice(activeTrade.avgEntry, activeTrade.symbol)}`
        : `Flat · Exit ${activeTrade.avgExit !== undefined ? formatPrice(activeTrade.avgExit, activeTrade.symbol) : '—'}`;
    }

    // Controls Bar
    scrubber.max = String(ticks.length);
    scrubber.value = String(cursor);
    barReadout.textContent = `${cursor} / ${ticks.length}`;
    clockReadout.textContent = formatClockET(tick.time);
    playBtnIcon.innerHTML = '';
    playBtnIcon.appendChild(icon(playing ? 'pause' : 'play', 14));
    playBtnText.textContent = playing ? 'Pause' : 'Play';
    for (const [s, b] of speedButtons) b.classList.toggle('active', s === speed);
  }

  /* ----------------------- Right Inspector Tabs --------------------------- */

  function renderDomTab() {
    const tick = getCurrentTick();
    if (!tick) {
      inspectorBody.appendChild(
        h('div', { className: 'text-xs text-muted text-center', style: { padding: '24px 12px' } }, 'No replay ticks available for DOM depth.'),
      );
      return;
    }
    const prof = getProfile();
    const spread = Math.max(prof.tickSize, prof.tickSize * (prof.multiplier >= 1000 ? 1.5 : 2));
    const book = generateOrderBook(tick.bar.close, spread, prof.tickSize, `${activeTrade.id}-${cursor}`, 10);

    const bidShare = Math.round((book.totalBidSize / Math.max(1, book.totalBidSize + book.totalAskSize)) * 100);

    inspectorBody.appendChild(
      h(
        'div',
        { className: 'flex-col gap-2', style: { background: 'var(--bg-subtle)', padding: '9px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' } },
        h(
          'div',
          { className: 'flex items-center justify-between text-2xs' },
          h('span', { className: 'font-bold', style: { color: 'var(--profit-strong)' } }, `Bids ${bidShare}%`),
          h('span', { className: 'font-mono font-semibold text-muted' }, `Imb ${book.imbalancePct > 0 ? '+' : ''}${book.imbalancePct}%`),
          h('span', { className: 'font-bold', style: { color: 'var(--loss-strong)' } }, `Asks ${100 - bidShare}%`),
        ),
        h(
          'div',
          { className: 'rp-imbalance-bar' },
          h('div', { style: { width: `${bidShare}%`, background: 'var(--profit)', height: '100%' } }),
          h('div', { style: { width: `${100 - bidShare}%`, background: 'var(--loss)', height: '100%' } }),
        ),
      ),
    );

    const ladder = h('div', {
      className: 'tz-dom-book',
      style: {
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-md)',
        overflow: 'hidden',
        background: 'var(--bg-surface)',
      },
    });

    ladder.appendChild(
      h(
        'div',
        { className: 'rp-dom-header-row' },
        h('span', null, 'Total'),
        h('span', { style: { textAlign: 'center' } }, 'Price'),
        h('span', { style: { textAlign: 'right' } }, 'Size'),
      ),
    );

    // Asks top-down (highest at top -> best ask next to spread)
    for (const row of [...book.asks].reverse()) {
      ladder.appendChild(
        h(
          'div',
          { className: 'tz-dom-row' },
          h('div', { className: 'tz-dom-bar-ask', style: { width: `${Math.round(row.intensity * 100)}%` } }),
          h('span', { className: 'text-muted', style: { position: 'relative', zIndex: '1' } }, String(row.total)),
          h('span', { className: 'font-bold', style: { color: 'var(--loss-strong)', textAlign: 'center', position: 'relative', zIndex: '1' } }, formatPrice(row.price, activeTrade.symbol)),
          h('span', { style: { textAlign: 'right', fontWeight: '600', position: 'relative', zIndex: '1' } }, String(row.size)),
        ),
      );
    }

    ladder.appendChild(
      h(
        'div',
        { className: 'rp-dom-spread' },
        h('span', { className: 'text-primary' }, `Last ${formatPrice(book.midPrice, activeTrade.symbol)}`),
        h(
          'span',
          { className: 'text-2xs text-muted' },
          `Spread ${Number.isFinite(book.spread) ? book.spread.toFixed(prof.decimals) : formatPrice(book.spread, activeTrade.symbol)}`,
        ),
      ),
    );

    // Bids top-down (best bid next to spread -> lowest bid bottom)
    for (const row of book.bids) {
      ladder.appendChild(
        h(
          'div',
          { className: 'tz-dom-row' },
          h('div', { className: 'tz-dom-bar-bid', style: { width: `${Math.round(row.intensity * 100)}%` } }),
          h('span', { className: 'text-muted', style: { position: 'relative', zIndex: '1' } }, String(row.total)),
          h('span', { className: 'font-bold', style: { color: 'var(--profit-strong)', textAlign: 'center', position: 'relative', zIndex: '1' } }, formatPrice(row.price, activeTrade.symbol)),
          h('span', { style: { textAlign: 'right', fontWeight: '600', position: 'relative', zIndex: '1' } }, String(row.size)),
        ),
      );
    }

    inspectorBody.appendChild(ladder);
    inspectorBody.appendChild(
      h('div', { className: 'text-2xs text-subtle text-center' }, `Simulated Level II depth · Tick ${prof.tickSize} · Bar ${cursor}/${ticks.length}`),
    );
  }

  function renderTapeTab() {
    const tick = getCurrentTick();
    if (!tick) {
      inspectorBody.appendChild(
        h('div', { className: 'text-xs text-muted text-center', style: { padding: '24px 12px' } }, 'No replay ticks available for Time & Sales.'),
      );
      return;
    }
    const prof = getProfile();
    const prints = generateTimeAndSales(tick.bar.close, `${activeTrade.id}-${cursor}`, prof.tickSize, 40);

    const buyVol = prints.filter((p) => p.side === 'Buy').reduce((s, p) => s + p.size, 0);
    const sellVol = prints.filter((p) => p.side === 'Sell').reduce((s, p) => s + p.size, 0);
    const buyPct = Math.round((buyVol / Math.max(1, buyVol + sellVol)) * 100);

    inspectorBody.appendChild(
      h(
        'div',
        { className: 'flex-col gap-2', style: { background: 'var(--bg-subtle)', padding: '9px', borderRadius: 'var(--radius-md)', border: '1px solid var(--border)' } },
        h(
          'div',
          { className: 'flex items-center justify-between text-2xs font-mono' },
          h('span', { style: { color: 'var(--profit-strong)', fontWeight: '700' } }, `BUY ${buyVol} (${buyPct}%)`),
          h('span', { style: { color: 'var(--loss-strong)', fontWeight: '700' } }, `SELL ${sellVol} (${100 - buyPct}%)`),
        ),
        h(
          'div',
          { className: 'rp-imbalance-bar' },
          h('div', { style: { width: `${buyPct}%`, background: 'var(--profit)', height: '100%' } }),
          h('div', { style: { width: `${100 - buyPct}%`, background: 'var(--loss)', height: '100%' } }),
        ),
      ),
    );

    const tapeCard = h('div', {
      style: {
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-md)',
        overflow: 'hidden',
        background: 'var(--bg-surface)',
      },
    });
    tapeCard.appendChild(
      h(
        'div',
        { className: 'rp-tape-row', style: { fontSize: '10px', fontWeight: '700', color: 'var(--text-subtle)', borderBottom: '1px solid var(--border-subtle)', padding: '5px 8px' } },
        h('span', null, 'TIME'),
        h('span', null, 'PRICE'),
        h('span', { style: { textAlign: 'right' } }, 'SIZE'),
        h('span', { style: { textAlign: 'right' } }, 'SIDE'),
      ),
    );

    const list = h('div', { className: 'tz-tape-list', style: { maxHeight: '420px', padding: '3px 0' } });
    for (let i = 0; i < prints.length; i += 1) {
      const p = prints[i];
      const color = p.side === 'Buy' ? 'var(--profit-strong)' : p.side === 'Sell' ? 'var(--loss-strong)' : 'var(--text-muted)';
      const syntheticClock = formatClockET(tick.time - i).replace(' ET', '');
      list.appendChild(
        h(
          'div',
          { className: clsx('rp-tape-row', p.aggressive && 'agg') },
          h('span', { className: 'text-muted' }, syntheticClock),
          h('span', { style: { color, fontWeight: '600' } }, formatPrice(p.price, activeTrade.symbol)),
          h('span', { style: { textAlign: 'right', fontWeight: p.size >= 12 ? '800' : '500' } }, String(p.size)),
          h('span', { style: { textAlign: 'right', color, fontSize: '10px', fontWeight: '700' } }, p.side.toUpperCase()),
        ),
      );
    }

    tapeCard.appendChild(list);
    inspectorBody.appendChild(tapeCard);
  }

  function renderInsightsTab() {
    if (ticks.length === 0) {
      inspectorBody.appendChild(
        h('div', { className: 'text-xs text-muted text-center', style: { padding: '24px 12px' } }, 'No replay ticks available for AI insights.'),
      );
      return;
    }
    const curBarIdx = cursor - 1;
    const leftOnTable = Math.max(0, activeTrade.bestExitPnl - activeTrade.netPnl);
    const heatPct = activeTrade.initialRisk > 0 ? Math.min(200, (Math.abs(activeTrade.mae) / activeTrade.initialRisk) * 100) : 0;
    const mfeR = activeTrade.initialRisk > 0 ? activeTrade.mfe / activeTrade.initialRisk : 0;
    const hasZellaScale = Number.isFinite(activeTrade.zellaScale);
    const zellaScale = hasZellaScale ? activeTrade.zellaScale : 0;
    const zellaScaleLabel = hasZellaScale ? `${zellaScale.toFixed(0)}%` : '—';

    const exitVerdict =
      zellaScale >= 75
        ? 'Elite Capture'
        : zellaScale >= 50
          ? 'Solid Exit'
          : activeTrade.netPnl >= 0
            ? 'Left Money'
            : activeTrade.status === 'Open'
              ? 'Open'
              : 'Stopped Out';

    const coachingTip =
      activeTrade.mistakes.length > 0
        ? `Primary leak flagged: "${activeTrade.mistakes[0]}". Consider reviewing rule checklist before the next ${activeTrade.symbol} entry.`
        : leftOnTable > Math.max(150, activeTrade.initialRisk * 0.5)
          ? `Price ran ${fmtMoney(leftOnTable)} past your exit. Test trailing stops under structure or scaling 50% at 2R.`
          : heatPct > 80 && activeTrade.netPnl > 0
            ? `Trade took ${heatPct.toFixed(0)}% of planned risk heat before working. Waiting for retest confirmation may reduce MAE.`
            : activeTrade.netPnl < 0
              ? `Loss closed within planned risk parameters (${heatPct.toFixed(0)}% of initial risk heat). Review entry confirmation before the next ${activeTrade.symbol} setup.`
              : `Disciplined execution — captured ${zellaScaleLabel} of the available range with clean risk definition.`;

    const entryTick = ticks[entryIdx];
    const milestones: Array<{
      idx: number;
      title: string;
      badge: string;
      badgeCls: string;
      iconName: string;
      body: string;
    }> = [
      {
        idx: entryIdx,
        title: 'Entry Timing',
        badge: entryTick ? formatClockET(entryTick.time) : '—',
        badgeCls: 'tz-badge-brand',
        iconName: 'target',
        body: `Entered ${activeTrade.side} ${activeTrade.quantity} ${activeTrade.symbol} @ ${formatPrice(activeTrade.avgEntry, activeTrade.symbol)}. Initial risk: ${fmtMoney(activeTrade.initialRisk)} (Planned ${formatR(activeTrade.plannedR, 1)}).`,
      },
      {
        idx: maeIdx,
        title: 'Drawdown / MAE Moment',
        badge: `${fmtMoney(activeTrade.mae)}`,
        badgeCls: heatPct >= 90 ? 'tz-badge-loss' : 'tz-badge-warn',
        iconName: 'trending-down',
        body: `Worst excursion reached ${formatPercent(activeTrade.maePct, 2)} (${heatPct.toFixed(0)}% of initial risk)${activeTrade.stopLoss ? ` vs stop ${formatPrice(activeTrade.stopLoss, activeTrade.symbol)}` : ''}.`,
      },
      {
        idx: mfeIdx,
        title: 'Peak MFE Moment',
        badge: fmtMoney(Math.abs(activeTrade.mfe), true),
        badgeCls: 'tz-badge-win',
        iconName: 'trending-up',
        body: `Maximum favorable excursion peaked at ${privacy ? '••••' : `+${formatPercent(Math.abs(activeTrade.mfePct), 2)}`} (+${mfeR.toFixed(2)}R). Best possible exit value: ${fmtMoney(activeTrade.bestExitPnl, true)}.`,
      },
      {
        idx: exitIdx,
        title: `Exit Efficiency · ${zellaScaleLabel}`,
        badge: exitVerdict,
        badgeCls: zellaScale >= 70 ? 'tz-badge-win' : activeTrade.netPnl >= 0 ? 'tz-badge-info' : 'tz-badge-loss',
        iconName: 'award',
        body:
          activeTrade.status === 'Open'
            ? `Position still open at mark ${fmtMoney(activeTrade.netPnl, true)}.`
            : `Closed @ ${formatPrice(activeTrade.avgExit ?? activeTrade.avgEntry, activeTrade.symbol)} for ${fmtMoney(activeTrade.netPnl, true)} (${formatR(activeTrade.realizedR)}). Left on table: ${fmtMoney(leftOnTable)}.`,
      },
    ];

    inspectorBody.appendChild(
      h(
        'div',
        { className: 'text-2xs text-muted flex items-center gap-1' },
        icon('sparkles', 12),
        'Click any milestone to seek playback directly',
      ),
    );

    for (const m of milestones) {
      const reached = curBarIdx >= m.idx;
      inspectorBody.appendChild(
        h(
          'button',
          {
            type: 'button',
            className: clsx('rp-insight-card', reached ? 'reached' : 'pending'),
            style: { textAlign: 'left', width: '100%' },
            onClick: () => {
              pause();
              jumpToCursor(m.idx + 1);
            },
          },
          h(
            'div',
            { className: 'flex items-center justify-between gap-2' },
            h(
              'span',
              { className: 'text-xs font-bold flex items-center gap-1', style: { color: 'var(--text-primary)' } },
              icon(m.iconName, 13),
              m.title,
            ),
            h('span', { className: clsx('tz-badge', m.badgeCls), style: { padding: '0 6px', fontSize: '10px' } }, m.badge),
          ),
          h('div', { className: 'text-xs text-secondary', style: { lineHeight: '1.45' } }, m.body),
          !reached ? h('div', { className: 'text-2xs text-subtle font-mono' }, `Unlocks at bar ${m.idx + 1}`) : null,
        ),
      );
    }

    // Coaching Tip Card
    inspectorBody.appendChild(
      h(
        'div',
        {
          style: {
            border: '1px solid var(--brand-border)',
            borderRadius: 'var(--radius-md)',
            background: 'var(--brand-soft)',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
          },
        },
        h(
          'div',
          { className: 'text-xs font-bold flex items-center gap-1', style: { color: 'var(--brand-text)' } },
          icon('sparkles', 13),
          'Zella AI Coaching Tip',
        ),
        h('div', { className: 'text-xs', style: { color: 'var(--text-primary)', lineHeight: '1.5' } }, coachingTip),
      ),
    );
  }

  function renderNotesTab() {
    const playbooks = getState().playbooks;
    const mistakeSet = new Set(activeTrade.mistakes);
    const patchTradeQuietly = (patch: Partial<Trade>) => {
      activeTrade = { ...activeTrade, ...patch };
      updateState(
        (s) => {
          const idx = s.trades.findIndex((t) => t.id === activeTrade.id);
          if (idx >= 0) s.trades[idx] = { ...s.trades[idx], ...patch };
        },
        { skipNotify: true },
      );
    };

    // Quick Execution Jumps
    inspectorBody.appendChild(
      h(
        'div',
        { className: 'flex items-center gap-1 flex-wrap' },
        ...[
          { label: 'Entry', idx: entryIdx },
          { label: 'MAE', idx: maeIdx },
          { label: 'MFE', idx: mfeIdx },
          ...(activeTrade.status !== 'Open' ? [{ label: 'Exit', idx: exitIdx }] : []),
        ].map((j) =>
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              style: { height: '26px', flex: '1' },
              onClick: () => {
                pause();
                jumpToCursor(j.idx + 1);
              },
            },
            j.label,
          ),
        ),
      ),
    );

    // Playbook selector
    const pbSelect = h('select', {
      className: 'tz-select tz-select-sm',
      onChange: () => {
        const nextPbId = pbSelect.value || undefined;
        const pb = playbooks.find((p) => p.id === nextPbId);
        patchTradeQuietly({ playbookId: nextPbId, setup: pb?.name });
        toast(nextPbId ? 'Updated playbook link' : 'Unlinked playbook', 'success', 1800);
      },
    }) as HTMLSelectElement;
    pbSelect.appendChild(h('option', { value: '' }, 'No playbook linked'));
    for (const pb of playbooks) {
      pbSelect.appendChild(h('option', { value: pb.id }, `${pb.emoji} ${pb.name}`));
    }
    pbSelect.value = activeTrade.playbookId ?? '';

    inspectorBody.appendChild(
      h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Playbook'), pbSelect),
    );

    // Star Rating
    const starRow = h('div', { className: 'flex items-center gap-1' });
    const drawStars = () => {
      starRow.innerHTML = '';
      for (let r = 1; r <= 5; r += 1) {
        const starVal = r as 1 | 2 | 3 | 4 | 5;
        starRow.appendChild(
          h(
            'button',
            {
              type: 'button',
              className: clsx('rp-star-btn', activeTrade.rating >= starVal && 'filled'),
              'aria-label': `Rate ${starVal} stars`,
              onClick: () => {
                patchTradeQuietly({ rating: starVal });
                drawStars();
              },
            },
            icon('star', 18),
          ),
        );
      }
    };
    drawStars();

    const reviewedCb = h('input', {
      type: 'checkbox',
      className: 'tz-checkbox',
      checked: activeTrade.reviewed,
      onChange: () => {
        patchTradeQuietly({ reviewed: reviewedCb.checked });
        toast(reviewedCb.checked ? 'Marked as reviewed' : 'Marked unreviewed', 'info', 1600);
      },
    }) as HTMLInputElement;

    inspectorBody.appendChild(
      h(
        'div',
        { className: 'flex items-center justify-between' },
        h('div', { className: 'flex-col gap-1' }, h('span', { className: 'tz-label' }, 'Execution Rating'), starRow),
        h(
          'label',
          { className: 'flex items-center gap-2 text-xs font-semibold cursor-pointer' },
          reviewedCb,
          'Reviewed',
        ),
      ),
    );

    // Mistake Tag Pills
    const mistakesWrap = h('div', { className: 'flex items-center gap-1 flex-wrap' });
    const renderMistakePills = () => {
      mistakesWrap.innerHTML = '';
      const allLabels = Array.from(new Set([...COMMON_MISTAKES, ...mistakeSet]));
      for (const m of allLabels) {
        const active = mistakeSet.has(m);
        mistakesWrap.appendChild(
          h(
            'button',
            {
              type: 'button',
              className: clsx('tz-chip', active && 'tz-badge-loss'),
              style: {
                height: '24px',
                padding: '0 8px',
                fontSize: '10.5px',
                fontWeight: active ? '700' : '500',
              },
              onClick: () => {
                if (mistakeSet.has(m)) mistakeSet.delete(m);
                else mistakeSet.add(m);
                const next = Array.from(mistakeSet);
                patchTradeQuietly({ mistakes: next });
                renderMistakePills();
              },
            },
            active ? `× ${m}` : `+ ${m}`,
          ),
        );
      }
    };
    renderMistakePills();

    inspectorBody.appendChild(
      h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Mistakes'), mistakesWrap),
    );

    // Notes Editor
    const tradeId = activeTrade.id;
    const hasDraft = draftNotesByTradeId.has(tradeId);
    const notesEl = h('textarea', {
      className: 'tz-textarea',
      placeholder: 'Capture what you saw on tape, execution timing, emotions...',
      value: hasDraft ? draftNotesByTradeId.get(tradeId)! : activeTrade.notes,
      style: { minHeight: '115px', fontSize: '12px' },
    }) as HTMLTextAreaElement;

    const saveNoteStatus = h('span', { className: 'text-2xs text-muted' }, hasDraft ? 'Unsaved edits' : 'Saved');
    const saveNotes = () => {
      const nextNotes = notesEl.value;
      draftNotesByTradeId.delete(tradeId);
      patchTradeQuietly({ notes: nextNotes });
      saveNoteStatus.textContent = 'Saved ✓';
      toast('Replay notes saved to trade', 'success', 1800);
    };
    notesEl.addEventListener('input', () => {
      if (notesEl.value === activeTrade.notes) {
        draftNotesByTradeId.delete(tradeId);
        saveNoteStatus.textContent = 'Saved';
      } else {
        draftNotesByTradeId.set(tradeId, notesEl.value);
        saveNoteStatus.textContent = 'Unsaved edits';
      }
    });

    inspectorBody.appendChild(
      h(
        'div',
        { className: 'tz-field' },
        h('div', { className: 'flex items-center justify-between' }, h('label', { className: 'tz-label' }, 'Replay Notes'), saveNoteStatus),
        notesEl,
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm', onClick: saveNotes },
          icon('save', 13),
          'Save Notes',
        ),
      ),
    );
  }

  function renderInspector() {
    inspectorBody.innerHTML = '';
    if (inspectorTab === 'dom') renderDomTab();
    else if (inspectorTab === 'tape') renderTapeTab();
    else if (inspectorTab === 'insights') renderInsightsTab();
    else renderNotesTab();
  }

  /* ----------------------- Playback & Chart Control ----------------------- */

  function mountHtfChartIfNeeded() {
    if (!dualChart) {
      htfPane.style.display = 'none';
      chartsGrid.classList.remove('dual');
      if (htfChart) {
        htfChart.destroy();
        htfChart = null;
      }
      return;
    }
    htfPane.style.display = 'flex';
    chartsGrid.classList.add('dual');
    if (!htfChart) {
      const prof = getProfile();
      htfChart = new CandlestickChart(htfChartEl, {
        symbol: activeTrade.symbol,
        timeframe: htfTf,
        theme: 'auto',
        decimals: prof.decimals,
        showVolume: true,
        showLegend: true,
        initialVisibleBars: 85,
        indicators: {
          ema20: indFlags.ema20,
          ema50: false,
          ema200: false,
          sma20: false,
          vwap: indFlags.vwap,
          bb: false,
          rsi: indFlags.rsi,
          fvg: indFlags.fvg,
        },
      });
    }
    htfChart.setSymbol(activeTrade.symbol, htfTf, getProfile().decimals);
    htfChart.setBars(htfBars);
    const curTick = getCurrentTick();
    htfChart.setVisibleCount(curTick ? computeHtfVisibleCount(curTick.time) : 0);
    htfChart.resetView();
  }

  function toggleDualChart() {
    dualChart = !dualChart;
    persistedDualChart = dualChart;
    dualBtn.className = clsx('tz-btn tz-btn-sm', dualChart ? 'tz-btn-primary' : 'tz-btn-secondary');
    dualBtn.innerHTML = '';
    dualBtn.appendChild(icon('columns', 13));
    dualBtn.appendChild(document.createTextNode(dualChart ? ' Dual ON' : ' Dual Chart'));
    mountHtfChartIfNeeded();
    syncChartsAndHud();
  }

  function tickAdvance() {
    if (destroyed) {
      pause();
      return;
    }
    if (cursor >= ticks.length) {
      pause();
      return;
    }
    cursor += 1;
    syncChartsAndHud();
    if (inspectorTab === 'dom' || inspectorTab === 'tape' || inspectorTab === 'insights') {
      renderInspector();
    }
    if (cursor >= ticks.length) {
      pause();
    }
  }

  function play() {
    if (playing || ticks.length === 0) return;
    const restarted = cursor >= ticks.length;
    if (restarted) cursor = 1;
    playing = true;
    playTimer = setInterval(tickAdvance, SPEED_INTERVAL_MS[speed] ?? 520);
    syncChartsAndHud();
    if (restarted) renderInspector();
  }

  function pause() {
    if (!playing && !playTimer) return;
    playing = false;
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
    syncChartsAndHud();
  }

  function togglePlay() {
    if (playing) pause();
    else play();
  }

  function setSpeed(next: number) {
    speed = next;
    if (playing) {
      if (playTimer) clearInterval(playTimer);
      playTimer = setInterval(tickAdvance, SPEED_INTERVAL_MS[speed] ?? 520);
    }
    syncChartsAndHud();
  }

  function stepForward() {
    pause();
    if (cursor < ticks.length) {
      cursor += 1;
      syncChartsAndHud();
      if (inspectorTab !== 'notes') renderInspector();
    }
  }

  function stepBack() {
    pause();
    if (cursor > 1) {
      cursor -= 1;
      syncChartsAndHud();
      if (inspectorTab !== 'notes') renderInspector();
    }
  }

  function jumpToCursor(next: number) {
    if (ticks.length === 0) {
      cursor = 0;
      syncChartsAndHud();
      if (inspectorTab !== 'notes') renderInspector();
      return;
    }
    cursor = Math.max(1, Math.min(ticks.length, Math.round(next)));
    syncChartsAndHud();
    if (inspectorTab !== 'notes') renderInspector();
  }

  function switchTrade(next: Trade) {
    pause();
    window.history.replaceState(null, '', `#/trade-replay?replayTradeId=${encodeURIComponent(next.id)}`);
    if (getUI().selectedReplayTradeId !== next.id) {
      updateUI({ selectedReplayTradeId: next.id });
      if (destroyed) return;
    }
    loadTradeData(next);
    const prof = getProfile();
    primaryChart?.setSymbol(activeTrade.symbol, '1s Replay', prof.decimals);
    primaryChart?.setBars(bars);
    primaryChart?.setVisibleCount(cursor);
    primaryChart?.resetView();
    if (dualChart) mountHtfChartIfNeeded();
    syncTopMeta();
    renderScrubberPins();
    syncChartsAndHud();
    renderInspector();
  }

  /* --------------------------- Mount & Cleanup ---------------------------- */

  const prof = getProfile();
  primaryChart = new CandlestickChart(primaryChartEl, {
    symbol: activeTrade.symbol,
    timeframe: '1s Replay',
    theme: 'auto',
    decimals: prof.decimals,
    showVolume: true,
    showLegend: true,
    initialVisibleBars: 95,
    indicators: {
      ema20: indFlags.ema20,
      ema50: false,
      ema200: false,
      sma20: false,
      vwap: indFlags.vwap,
      bb: false,
      rsi: indFlags.rsi,
      fvg: indFlags.fvg,
    },
  });
  primaryChart.setBars(bars);
  primaryChart.setVisibleCount(cursor);
  primaryChart.resetView();

  mountHtfChartIfNeeded();
  syncTopMeta();
  renderScrubberPins();
  syncChartsAndHud();
  renderInspector();

  const onDocClick = () => {
    if (selectorOpen) {
      selectorOpen = false;
      selectorPopover.style.display = 'none';
    }
  };
  document.addEventListener('click', onDocClick);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
      return;
    }
    if (document.querySelector('.tz-modal-backdrop')) return;
    if (e.code === 'Space') {
      if (target?.closest('button, a, [role="button"]')) return;
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepForward();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepBack();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  return () => {
    destroyed = true;
    if (playTimer) {
      clearInterval(playTimer);
      playTimer = null;
    }
    playing = false;
    document.removeEventListener('click', onDocClick);
    window.removeEventListener('keydown', onKeyDown);
    if (primaryChart) {
      primaryChart.destroy();
      primaryChart = null;
    }
    if (htfChart) {
      htfChart.destroy();
      htfChart = null;
    }
  };
}
