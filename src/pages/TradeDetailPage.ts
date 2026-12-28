import type {
  Execution,
  Timeframe,
  Trade,
  TradeAttachment,
} from '../types/trading';
import { generateBars, generateReplayTicks, getSymbolProfile } from '../data/marketBars';
import {
  formatDateTime,
  formatDuration,
  formatPercent,
  formatPips,
  formatPoints,
  formatPrice,
  formatR,
  formatTicks,
  formatTime,
} from '../utils/formatters';
import { clsx, debounce, h, mountModal, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import {
  renderAreaChart,
  renderHorizontalBarChart,
  renderZellaScale,
  type ChartHandle,
} from '../lib/charts';
import {
  CandlestickChart,
  type ChartMarker,
  type IndicatorConfig,
  type PriceLine,
} from '../lib/candlestick';
import {
  deleteTrades,
  formatDisplayMetric,
  getAccountById,
  getActiveAccountInitialBalance,
  getFilteredTrades,
  getPlaybookById,
  getState,
  getUI,
  openShareTradeModal,
  setRoute,
  updateState,
  updateTrade,
} from '../lib/store';

type DetailTab = 'chart' | 'running_pnl' | 'executions' | 'notes' | 'insights';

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

const EMOTION_OPTIONS = [
  'Focused',
  'Confident',
  'Calm',
  'Disciplined',
  'Patient',
  'Cautious',
  'Impatient',
  'Anxious',
  'Frustrated',
  'FOMO',
  'Overconfident',
  'Greedy',
];

let activeTab: DetailTab = 'chart';
let activeTf: Timeframe = '5m';
const indicatorState: Pick<IndicatorConfig, 'ema20' | 'ema50' | 'vwap' | 'rsi' | 'fvg'> = {
  ema20: true,
  ema50: true,
  vwap: true,
  rsi: false,
  fvg: false,
};

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function round6(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e6) / 1e6;
}

function isoToLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return true;
  if (/^blob:/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed, window.location.origin);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function recomputeTradeFromExecutions(trade: Trade, nextExecs: Execution[]): Partial<Trade> {
  const sortedExecs = [...nextExecs].sort((a, b) => {
    const ta = new Date(a.timestamp).getTime();
    const tb = new Date(b.timestamp).getTime();
    return (Number.isFinite(ta) ? ta : 0) - (Number.isFinite(tb) ? tb : 0);
  });

  const openAction: 'Buy' | 'Sell' = trade.side === 'Long' ? 'Buy' : 'Sell';
  const closeAction: 'Buy' | 'Sell' = trade.side === 'Long' ? 'Sell' : 'Buy';
  const entryFills = sortedExecs.filter((e) => e.action === openAction);
  const exitFills = sortedExecs.filter((e) => e.action === closeAction);

  const entryQty = round6(entryFills.reduce((s, e) => s + (Number.isFinite(e.quantity) ? Math.max(0, e.quantity) : 0), 0));
  const exitQty = round6(exitFills.reduce((s, e) => s + (Number.isFinite(e.quantity) ? Math.max(0, e.quantity) : 0), 0));
  const commissions = round2(
    sortedExecs.reduce((s, e) => s + (Number.isFinite(e.fee) ? Math.max(0, e.fee) : 0), 0),
  );

  const avgEntry =
    entryQty > 0
      ? round6(entryFills.reduce((s, e) => s + e.price * e.quantity, 0) / entryQty)
      : trade.avgEntry;
  const avgExit =
    exitQty > 0
      ? round6(exitFills.reduce((s, e) => s + e.price * e.quantity, 0) / exitQty)
      : undefined;

  const quantity = entryQty > 0 ? entryQty : exitQty > 0 ? exitQty : trade.quantity;
  const matchedQty = Math.min(entryQty, exitQty);
  const openTime = entryFills[0]?.timestamp ?? sortedExecs[0]?.timestamp ?? trade.openTime;
  const isClosed = entryQty > 0 && exitQty > 0 && exitQty >= entryQty - 1e-9;
  const closeTime = isClosed ? exitFills[exitFills.length - 1].timestamp : undefined;

  const openMs = new Date(openTime).getTime();
  const closeMs = closeTime ? new Date(closeTime).getTime() : NaN;
  const durationMinutes =
    isClosed && Number.isFinite(openMs) && Number.isFinite(closeMs)
      ? Math.max(0, Math.round((closeMs - openMs) / 60000))
      : 0;

  const dir = trade.side === 'Long' ? 1 : -1;
  const mult = trade.contractMultiplier > 0 ? trade.contractMultiplier : 1;
  const rawDiff = avgExit !== undefined && entryQty > 0 ? (avgExit - avgEntry) * dir : 0;
  const grossPnl = avgExit !== undefined && matchedQty > 0 ? round2(rawDiff * matchedQty * mult) : 0;
  const netPnl = round2(grossPnl - commissions - trade.fees + trade.swap);

  let status: Trade['status'] = 'Open';
  if (isClosed) {
    if (netPnl > 0.01) status = 'Win';
    else if (netPnl < -0.01) status = 'Loss';
    else status = 'Breakeven';
  }

  const notional = avgEntry > 0 && quantity > 0 ? avgEntry * quantity * mult : 0;
  const roiPct = notional > 0 ? round2((netPnl / notional) * 100) : 0;
  const realizedR = trade.initialRisk > 0 ? round2(netPnl / trade.initialRisk) : 0;

  const profile = getSymbolProfile(trade.symbol, avgEntry);
  const tickSize = trade.tickSize && trade.tickSize > 0 ? trade.tickSize : profile.tickSize;
  const symUpper = trade.symbol.toUpperCase();
  const fallbackPipSize =
    trade.assetClass === 'Forex'
      ? symUpper.includes('JPY')
        ? 0.01
        : symUpper.includes('XAU')
          ? 0.1
          : 0.0001
      : profile.tickSize;
  const pipSize = trade.pipSize && trade.pipSize > 0 ? trade.pipSize : fallbackPipSize;

  const points = round2(rawDiff);
  const ticks = tickSize > 0 ? Math.round(rawDiff / tickSize) : 0;
  const pips = pipSize > 0 ? round2(rawDiff / pipSize) : 0;

  return {
    executions: sortedExecs,
    commissions,
    quantity,
    entryPrice: avgEntry,
    exitPrice: avgExit,
    avgEntry,
    avgExit,
    grossPnl,
    netPnl,
    roiPct,
    realizedR,
    status,
    openTime,
    closeTime,
    durationMinutes,
    points,
    ticks,
    pips,
  };
}

export function renderTradeDetailPage(container: HTMLElement): () => void {
  let candleChart: CandlestickChart | null = null;
  const chartHandles: ChartHandle[] = [];
  const tabChartHandles: ChartHandle[] = [];
  let currentRemoveResize: (() => void) | null = null;
  let flushPendingNote: (() => void) | null = null;
  let disposed = false;

  const destroyTabVisuals = () => {
    if (flushPendingNote) {
      const flush = flushPendingNote;
      flushPendingNote = null;
      flush();
    }
    if (candleChart) {
      candleChart.destroy();
      candleChart = null;
    }
    while (tabChartHandles.length > 0) {
      tabChartHandles.pop()?.destroy();
    }
  };

  const destroyVisuals = () => {
    destroyTabVisuals();
    while (chartHandles.length > 0) {
      chartHandles.pop()?.destroy();
    }
    if (currentRemoveResize) {
      currentRemoveResize();
      currentRemoveResize = null;
    }
  };

  const resolveTrade = (): { trade?: Trade; list: Trade[]; idx: number } => {
    const state = getState();
    const ui = getUI();
    let list = getFilteredTrades(true);
    list = [...list].sort(
      (a, b) => new Date(b.openTime).getTime() - new Date(a.openTime).getTime(),
    );

    const targetId = ui.selectedTradeId;
    if (targetId) {
      let idx = list.findIndex((t) => t.id === targetId);
      if (idx >= 0) {
        return { trade: list[idx], list, idx };
      }
      const fromAll = state.trades.find((t) => t.id === targetId);
      if (fromAll) {
        list = [...state.trades].sort(
          (a, b) => new Date(b.openTime).getTime() - new Date(a.openTime).getTime(),
        );
        idx = list.findIndex((t) => t.id === targetId);
        return { trade: fromAll, list, idx };
      }
      return { trade: undefined, list, idx: -1 };
    }

    if (list.length > 0) {
      return { trade: list[0], list, idx: 0 };
    }
    if (state.trades.length > 0) {
      list = [...state.trades].sort(
        (a, b) => new Date(b.openTime).getTime() - new Date(a.openTime).getTime(),
      );
      return { trade: list[0], list, idx: 0 };
    }
    return { trade: undefined, list, idx: -1 };
  };

  const render = () => {
    if (disposed) return;
    destroyVisuals();
    container.innerHTML = '';

    const state = getState();
    const viewMode = state.settings.privacyMode ? 'privacy' : state.settings.defaultViewMode;
    const initialBalance = getActiveAccountInitialBalance();
    const { trade, list, idx } = resolveTrade();

    if (!trade) {
      const targetId = getUI().selectedTradeId;
      container.appendChild(
        h(
          'div',
          { className: 'page-container' },
          h(
            'div',
            { className: 'tz-card' },
            h(
              'div',
              { className: 'tz-empty' },
              h('div', { className: 'tz-empty-icon' }, icon('candlestick', 22)),
              h('div', { className: 'tz-empty-title' }, targetId ? 'Trade not found' : 'No trade selected'),
              h('div', { className: 'tz-empty-desc' }, 'Return to your Trades Log and select any trade to inspect executions, chart, and coaching insights.'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-primary tz-btn-sm',
                  onClick: () => setRoute('trades'),
                },
                icon('arrow-left', 14),
                'Back to Trades',
              ),
            ),
          ),
        ),
      );
      return;
    }

    const prevTrade = idx > 0 ? list[idx - 1] : undefined;
    const nextTrade = idx >= 0 && idx < list.length - 1 ? list[idx + 1] : undefined;
    const acct = getAccountById(trade.accountId);
    const fmt = (v: number, signed = true) =>
      formatDisplayMetric(v, viewMode, { signed, trade, initialBalance });
    const fmtMoney = (v: number, signed = true) =>
      formatDisplayMetric(v, viewMode === 'privacy' ? 'privacy' : 'dollars', { signed, trade });
    const maskPrice = (p: number) => (viewMode === 'privacy' ? '••••' : formatPrice(p, trade.symbol));
    const pnlColor =
      trade.netPnl > 0 ? 'var(--profit-strong)' : trade.netPnl < 0 ? 'var(--loss-strong)' : 'var(--text-secondary)';
    const moneyLeftOnTable = Math.max(0, round2(trade.bestExitPnl - trade.netPnl));

    const page = h('div', { className: 'page-container page-container-fluid animate-fade-in' });

    // Top Action Bar
    const topBar = h(
      'div',
      {
        className: 'tz-card',
        style: {
          padding: '12px 16px',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        },
      },
      h(
        'div',
        { className: 'flex items-center gap-3 flex-wrap', style: { flex: '1 1 auto', minWidth: '0' } },
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-secondary tz-btn-sm',
            style: { whiteSpace: 'nowrap', flexShrink: '0' },
            onClick: () => setRoute('trades'),
          },
          icon('arrow-left', 14),
          'Trades',
        ),
        h(
          'div',
          { className: 'tz-btn-group', style: { flexShrink: '0' } },
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-sm',
              disabled: !prevTrade,
              title: prevTrade ? `Newer: ${prevTrade.symbol} (${formatDateTime(prevTrade.openTime)})` : 'No newer trade',
              onClick: () => prevTrade && setRoute('trade-detail', { tradeId: prevTrade.id }),
            },
            icon('chevron-left', 14),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-sm',
              disabled: !nextTrade,
              title: nextTrade ? `Older: ${nextTrade.symbol} (${formatDateTime(nextTrade.openTime)})` : 'No older trade',
              onClick: () => nextTrade && setRoute('trade-detail', { tradeId: nextTrade.id }),
            },
            icon('chevron-right', 14),
          ),
        ),
        h(
          'div',
          { className: 'flex items-center gap-2 flex-wrap', style: { minWidth: '0' } },
          h('h1', { className: 'font-display font-bold', style: { fontSize: '1.25rem', letterSpacing: '-0.02em' } }, trade.symbol),
          h('span', { className: 'tz-pill-asset' }, trade.assetClass),
          h('span', { className: trade.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, trade.side),
          h(
            'span',
            {
              className: clsx(
                'tz-badge',
                trade.status === 'Win'
                  ? 'tz-badge-win'
                  : trade.status === 'Loss'
                    ? 'tz-badge-loss'
                    : trade.status === 'Open'
                      ? 'tz-badge-open'
                      : 'tz-badge-be',
              ),
            },
            trade.status,
          ),
          trade.optionDetails
            ? h(
                'span',
                { className: 'tz-badge tz-badge-brand mono' },
                `${trade.optionDetails.strike}${trade.optionDetails.type === 'Call' ? 'C' : 'P'} · Exp ${trade.optionDetails.expiration}`,
              )
            : null,
          h('span', { className: 'text-xs text-muted nowrap' }, `${formatDateTime(trade.openTime)} · ${formatDuration(trade.durationMinutes)}`),
        ),
      ),
      h(
        'div',
        { className: 'flex items-center', style: { gap: '6px', flexWrap: 'nowrap', flexShrink: '0' } },
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-btn tz-btn-sm', trade.reviewed ? 'tz-btn-success' : 'tz-btn-secondary'),
            style: { whiteSpace: 'nowrap', flexShrink: '0', padding: '6px 10px' },
            onClick: () => {
              const next = !trade.reviewed;
              updateTrade(trade.id, { reviewed: next });
              toast(next ? 'Marked trade as reviewed' : 'Marked trade unreviewed', 'info');
            },
          },
          icon(trade.reviewed ? 'check-circle' : 'circle', 14),
          trade.reviewed ? 'Reviewed' : 'Mark Reviewed',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary tz-btn-sm',
            style: { whiteSpace: 'nowrap', flexShrink: '0', padding: '6px 10px' },
            onClick: () => setRoute('trade-replay', { replayTradeId: trade.id }),
          },
          icon('replay', 14),
          'Replay Trade',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-secondary tz-btn-sm',
            style: { whiteSpace: 'nowrap', flexShrink: '0', padding: '6px 10px' },
            onClick: () => openShareTradeModal(trade),
          },
          icon('share-2', 14),
          'Share',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-danger tz-btn-sm',
            style: { whiteSpace: 'nowrap', flexShrink: '0', padding: '6px 8px' },
            title: 'Delete trade',
            onClick: () => {
              const mh = mountModal({
                title: `Delete ${trade.symbol} trade?`,
                size: 'sm',
                body: h('p', { className: 'text-sm text-secondary' }, 'This permanently deletes the trade and recalculates account balances.'),
                footer: [
                  h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => mh.close() }, 'Cancel'),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'tz-btn tz-btn-danger',
                      onClick: () => {
                        mh.close();
                        deleteTrades([trade.id]);
                        toast(`Deleted ${trade.symbol} trade`, 'success');
                        setRoute('trades');
                      },
                    },
                    icon('trash-2', 14),
                    'Delete',
                  ),
                ],
              });
            },
          },
          icon('trash-2', 14),
        ),
      ),
    );
    page.appendChild(topBar);

    // Main Split Layout: Sticky Left Analytics Sidebar + Fluid Right Tabbed Workspace
    const grid = h('div', {
      style: {
        display: 'grid',
        gridTemplateColumns: 'minmax(295px, 340px) minmax(0, 1fr)',
        gap: '16px',
        alignItems: 'start',
      },
      className: 'tz-detail-split',
    });

    // ================= LEFT STICKY ANALYTICS SIDEBAR =================
    const sidebar = h('aside', {
      className: 'tz-card',
      style: {
        position: window.innerWidth <= 1024 ? 'static' : 'sticky',
        top: 'calc(var(--topbar-height) + 12px)',
        maxHeight: window.innerWidth <= 1024 ? 'none' : 'calc(100vh - var(--topbar-height) - 24px)',
        overflowY: 'auto',
      },
    });

    // Responsive rule helper via inline check
    const applyResponsive = () => {
      const isNarrow = window.innerWidth <= 1024;
      grid.style.gridTemplateColumns = isNarrow ? 'minmax(0, 1fr)' : 'minmax(295px, 340px) minmax(0, 1fr)';
      sidebar.style.position = isNarrow ? 'static' : 'sticky';
      sidebar.style.maxHeight = isNarrow ? 'none' : 'calc(100vh - var(--topbar-height) - 24px)';
    };
    applyResponsive();
    const onResize = () => applyResponsive();
    window.addEventListener('resize', onResize);

    // Hero Net P&L section
    sidebar.appendChild(
      h(
        'div',
        {
          style: {
            padding: '12px 14px',
            borderBottom: '1px solid var(--border-subtle)',
            background: trade.netPnl >= 0 ? 'var(--profit-bg)' : 'var(--loss-bg)',
            borderTopLeftRadius: 'var(--radius-lg)',
            borderTopRightRadius: 'var(--radius-lg)',
          },
        },
        h('div', { className: 'text-2xs uppercase font-semibold text-muted' }, 'Net P&L'),
        h(
          'div',
          {
            className: 'font-display font-extrabold num',
            style: { fontSize: '1.65rem', color: pnlColor, lineHeight: '1.1', marginTop: '2px' },
          },
          fmt(trade.netPnl),
        ),
        h(
          'div',
          { className: 'flex items-center justify-between text-xs text-secondary num', style: { marginTop: '4px' } },
          h('span', null, viewMode === 'privacy' ? '••••' : `${formatPercent(trade.roiPct, 2, true)} ROI`),
          h('span', { className: 'font-semibold' }, viewMode === 'privacy' ? '••••' : formatR(trade.realizedR)),
        ),
      ),
    );

    const sideBody = h('div', { className: 'tz-card-body flex-col', style: { padding: '12px 14px', gap: '10px' } });

    // Key Execution Metrics grid
    const accountTile = statPair(
      'Account',
      acct ? acct.name : trade.accountId,
      undefined,
      acct?.color,
      true,
    );
    accountTile.style.gridColumn = 'span 2';

    const metricsGrid = h(
      'div',
      {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
          gap: '6px',
        },
      },
      accountTile,
      statPair('Gross P&L', fmtMoney(trade.grossPnl), trade.grossPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)'),
      statPair('Comm / Fees / Swap', fmtMoney(trade.commissions + trade.fees - trade.swap, false)),
      statPair('Quantity', String(trade.quantity)),
      statPair('Initial Risk', fmtMoney(trade.initialRisk, false)),
      statPair('Avg Entry', viewMode === 'privacy' ? '••••' : formatPrice(trade.avgEntry, trade.symbol)),
      statPair('Avg Exit', viewMode === 'privacy' ? '••••' : trade.avgExit !== undefined ? formatPrice(trade.avgExit, trade.symbol) : 'Open'),
      statPair('Planned / Realized R', viewMode === 'privacy' ? '••••' : `${trade.plannedR.toFixed(2)}R / ${formatR(trade.realizedR)}`),
      statPair('Ticks / Pips', viewMode === 'privacy' ? '••••' : trade.assetClass === 'Forex' ? formatPips(trade.pips) : formatTicks(trade.ticks)),
      statPair('Points', viewMode === 'privacy' ? '••••' : formatPoints(trade.points)),
      statPair('MAE', viewMode === 'privacy' ? '••••' : `${fmtMoney(trade.mae)} (${formatPercent(trade.maePct, 2, true)})`, 'var(--loss-strong)'),
      statPair('MFE', viewMode === 'privacy' ? '••••' : `${fmtMoney(trade.mfe)} (${formatPercent(trade.mfePct, 2, true)})`, 'var(--profit-strong)'),
    );
    sideBody.appendChild(metricsGrid);

    // Editable Stop Loss & Profit Target
    const slInput = h('input', {
      type: 'number',
      step: 'any',
      className: 'tz-input tz-input-sm mono',
      value: trade.stopLoss !== undefined ? String(trade.stopLoss) : '',
      placeholder: 'None',
    }) as HTMLInputElement;
    const tpInput = h('input', {
      type: 'number',
      step: 'any',
      className: 'tz-input tz-input-sm mono',
      value: trade.takeProfit !== undefined ? String(trade.takeProfit) : '',
      placeholder: 'None',
    }) as HTMLInputElement;

    const saveLevels = () => {
      const rawSl = slInput.value.trim();
      const rawTp = tpInput.value.trim();
      const sl = rawSl === '' ? undefined : Number(rawSl);
      const tp = rawTp === '' ? undefined : Number(rawTp);

      if (sl !== undefined && (!Number.isFinite(sl) || sl <= 0)) {
        toast('Stop Loss must be a positive price', 'warning');
        return;
      }
      if (tp !== undefined && (!Number.isFinite(tp) || tp <= 0)) {
        toast('Profit Target must be a positive price', 'warning');
        return;
      }

      const dir = trade.side === 'Long' ? 1 : -1;
      if (sl !== undefined) {
        if (dir === 1 && sl > trade.avgEntry) {
          toast('Long Stop Loss must be at or below entry price', 'warning');
          return;
        }
        if (dir === -1 && sl < trade.avgEntry) {
          toast('Short Stop Loss must be at or above entry price', 'warning');
          return;
        }
      }
      if (tp !== undefined) {
        if (dir === 1 && tp <= trade.avgEntry) {
          toast('Long Profit Target must be above entry price', 'warning');
          return;
        }
        if (dir === -1 && tp >= trade.avgEntry) {
          toast('Short Profit Target must be below entry price', 'warning');
          return;
        }
      }

      const qtyMult = Math.max(1e-6, trade.quantity * trade.contractMultiplier);
      const nextRisk = sl !== undefined
        ? round2(Math.abs(trade.avgEntry - sl) * qtyMult)
        : trade.initialRisk;
      const nextPlannedR = tp !== undefined && nextRisk > 0
        ? round2(((tp - trade.avgEntry) * dir * qtyMult) / nextRisk)
        : 0;
      const nextRealizedR = nextRisk > 0 ? round2(trade.netPnl / nextRisk) : 0;

      updateTrade(trade.id, {
        stopLoss: sl,
        takeProfit: tp,
        initialRisk: nextRisk,
        plannedR: nextPlannedR,
        realizedR: nextRealizedR,
      });
      toast('Updated Stop Loss / Profit Target', 'success');
    };
    slInput.addEventListener('change', saveLevels);
    tpInput.addEventListener('change', saveLevels);

    sideBody.appendChild(
      h(
        'div',
        { className: 'grid grid-cols-2 gap-2' },
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Stop Loss'), slInput),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Profit Target'), tpInput),
      ),
    );

    // Best Exit & Money Left on Table card
    sideBody.appendChild(
      h(
        'div',
        {
          style: {
            padding: '8px 10px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          },
        },
        h(
          'div',
          { className: 'flex items-center justify-between text-xs' },
          h('span', { className: 'text-muted font-medium' }, 'Best Exit Price'),
          h('span', { className: 'mono font-bold' }, viewMode === 'privacy' ? '••••' : formatPrice(trade.bestExitPrice, trade.symbol)),
        ),
        h(
          'div',
          { className: 'flex items-center justify-between text-xs' },
          h('span', { className: 'text-muted font-medium' }, 'Best Exit P&L'),
          h('span', { className: 'num font-bold text-profit' }, fmtMoney(trade.bestExitPnl)),
        ),
        h(
          'div',
          {
            className: 'flex items-center justify-between text-xs',
            style: { borderTop: '1px solid var(--border-subtle)', paddingTop: '4px' },
          },
          h('span', { className: 'text-muted font-medium' }, 'Money Left on Table'),
          h(
            'span',
            {
              className: 'num font-bold',
              style: { color: moneyLeftOnTable > 0 ? 'var(--warning-strong)' : 'var(--profit-strong)' },
            },
            fmtMoney(moneyLeftOnTable, false),
          ),
        ),
      ),
    );

    // Zella Scale horizontal bar
    const scaleHost = h('div');
    sideBody.appendChild(scaleHost);
    chartHandles.push(
      renderZellaScale(
        scaleHost,
        trade.mae,
        trade.mfe,
        trade.netPnl,
        trade.bestExitPnl,
        (v) => formatDisplayMetric(v, viewMode === 'privacy' ? 'privacy' : 'dollars', { signed: true }),
        { compact: false, showDetails: true },
      ),
    );

    sideBody.appendChild(h('hr', { className: 'divider' }));

    // Playbook selector
    const pbSelect = h(
      'select',
      { className: 'tz-select tz-select-sm' },
      h('option', { value: '', selected: !trade.playbookId }, '— Unassigned —'),
      ...state.playbooks.map((pb) =>
        h('option', { value: pb.id, selected: trade.playbookId === pb.id }, `${pb.emoji} ${pb.name}`),
      ),
    ) as HTMLSelectElement;
    pbSelect.addEventListener('change', () => {
      const nextId = pbSelect.value || undefined;
      const pb = nextId ? getPlaybookById(nextId) : undefined;
      const prevPb = trade.playbookId ? getPlaybookById(trade.playbookId) : undefined;
      const nextSetup = pb
        ? pb.name
        : prevPb && trade.setup === prevPb.name
          ? undefined
          : trade.setup;
      updateTrade(trade.id, { playbookId: nextId, setup: nextSetup });
      toast(pb ? `Assigned to ${pb.name}` : 'Cleared playbook', 'success');
    });
    sideBody.appendChild(h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Playbook / Strategy'), pbSelect));

    // Setup editable field
    const setupInput = h('input', {
      type: 'text',
      className: 'tz-input tz-input-sm',
      value: trade.setup ?? '',
      placeholder: 'e.g., ORB Break & Retest',
    }) as HTMLInputElement;
    setupInput.addEventListener('change', () => {
      updateTrade(trade.id, { setup: setupInput.value.trim() || undefined });
      toast('Saved setup', 'success');
    });
    sideBody.appendChild(h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Setup Tag'), setupInput));

    // 1-5 Star Rating
    const starRow = h('div', { className: 'flex items-center gap-1' });
    for (const starVal of [1, 2, 3, 4, 5] as const) {
      starRow.appendChild(
        h(
          'button',
          {
            type: 'button',
            'aria-label': `Rate ${starVal} stars`,
            style: {
              border: '0',
              background: 'transparent',
              padding: '2px',
              fontSize: '20px',
              lineHeight: '1',
              color: starVal <= trade.rating ? 'var(--warning)' : 'var(--border-strong)',
            },
            onClick: () => {
              updateTrade(trade.id, { rating: starVal });
              toast(`Rated ${starVal}/5 stars`, 'success');
            },
          },
          '★',
        ),
      );
    }
    sideBody.appendChild(
      h(
        'div',
        { className: 'flex items-center justify-between' },
        h('span', { className: 'tz-label' }, 'Execution Rating'),
        starRow,
      ),
    );

    // Emotion selector
    const emoSelect = h(
      'select',
      { className: 'tz-select tz-select-sm' },
      ...Array.from(new Set([trade.emotion, ...EMOTION_OPTIONS].filter(Boolean))).map((em) =>
        h('option', { value: em, selected: trade.emotion === em }, em),
      ),
    ) as HTMLSelectElement;
    emoSelect.addEventListener('change', () => {
      updateTrade(trade.id, { emotion: emoSelect.value });
      toast(`Emotion set to ${emoSelect.value}`, 'success');
    });
    sideBody.appendChild(h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Emotion'), emoSelect));

    // Mistakes chip editor
    const mistakeInput = h('input', {
      type: 'text',
      className: 'tz-input tz-input-sm',
      placeholder: 'Custom mistake + Enter',
    }) as HTMLInputElement;
    const addMistake = (val: string) => {
      const clean = val.trim();
      if (!clean || trade.mistakes.includes(clean)) return;
      updateTrade(trade.id, { mistakes: [...trade.mistakes, clean] });
      toast(`Added mistake "${clean}"`, 'info');
    };
    mistakeInput.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addMistake(mistakeInput.value);
        mistakeInput.value = '';
        mistakeInput.blur();
      }
    });

    sideBody.appendChild(
      h(
        'div',
        { className: 'flex-col gap-2' },
        h('span', { className: 'tz-label' }, 'Mistakes'),
        h(
          'div',
          { className: 'flex items-center gap-1 flex-wrap' },
          ...trade.mistakes.map((m) =>
            h(
              'span',
              { className: 'tz-badge tz-badge-loss tz-chip-removable', style: { padding: '3px 8px' } },
              m,
              h(
                'button',
                {
                  type: 'button',
                  onClick: () => {
                    updateTrade(trade.id, { mistakes: trade.mistakes.filter((x) => x !== m) });
                  },
                },
                '×',
              ),
            ),
          ),
          ...COMMON_MISTAKES.filter((m) => !trade.mistakes.includes(m)).slice(0, 5).map((m) =>
            h(
              'button',
              {
                type: 'button',
                className: 'tz-chip',
                style: { height: '24px', fontSize: '10.5px', borderStyle: 'dashed' },
                onClick: () => addMistake(m),
              },
              `+ ${m}`,
            ),
          ),
        ),
        mistakeInput,
      ),
    );

    // Custom Tags & Categories editor
    const tagsSection = h('div', { className: 'flex-col gap-2' });
    const tagInput = h('input', {
      type: 'text',
      className: 'tz-input tz-input-sm',
      placeholder: 'Add tag + Enter',
    }) as HTMLInputElement;
    tagInput.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const val = tagInput.value.trim();
        if (!val || trade.tags.includes(val)) return;
        updateTrade(trade.id, { tags: [...trade.tags, val] });
        tagInput.value = '';
        tagInput.blur();
      }
    });
    tagsSection.append(
      h('span', { className: 'tz-label' }, 'General Tags'),
      h(
        'div',
        { className: 'flex items-center gap-1 flex-wrap' },
        ...trade.tags.map((tg) =>
          h(
            'span',
            { className: 'tz-badge tz-badge-brand tz-chip-removable', style: { padding: '3px 8px' } },
            tg,
            h(
              'button',
              {
                type: 'button',
                onClick: () => {
                  updateTrade(trade.id, { tags: trade.tags.filter((x) => x !== tg) });
                },
              },
              '×',
            ),
          ),
        ),
      ),
      tagInput,
    );

    for (const cat of state.customTagCategories) {
      const assigned = trade.customTags[cat.name] ?? [];
      tagsSection.appendChild(
        h(
          'div',
          { className: 'flex-col gap-1', style: { marginTop: '4px' } },
          h(
            'span',
            { className: 'text-2xs uppercase font-semibold text-muted inline-flex items-center gap-1' },
            h('span', { style: { width: '7px', height: '7px', borderRadius: '9999px', background: cat.color } }),
            cat.name,
          ),
          h(
            'div',
            { className: 'flex items-center gap-1 flex-wrap' },
            ...cat.values.map((val) => {
              const active = assigned.includes(val);
              return h(
                'button',
                {
                  type: 'button',
                  className: clsx('tz-chip', active && 'tz-chip-active'),
                  style: { height: '24px', fontSize: '11px' },
                  onClick: () => {
                    const nextVals = active ? assigned.filter((x) => x !== val) : [...assigned, val];
                    updateTrade(trade.id, {
                      customTags: { ...trade.customTags, [cat.name]: nextVals },
                    });
                  },
                },
                val,
              );
            }),
          ),
        ),
      );
    }
    sideBody.appendChild(tagsSection);

    sidebar.appendChild(sideBody);

    // ================= RIGHT TABBED WORKSPACE =================
    const workspace = h('section', { className: 'tz-card', style: { minWidth: '0', overflow: 'hidden' } });

    const tabsMeta: { id: DetailTab; label: string; iconName: string; badge?: string }[] = [
      { id: 'chart', label: 'Chart', iconName: 'candlestick' },
      { id: 'running_pnl', label: 'Running P&L', iconName: 'line-chart' },
      { id: 'executions', label: 'Executions', iconName: 'list', badge: String(trade.executions.length) },
      { id: 'notes', label: 'Notes & Attachments', iconName: 'paperclip', badge: trade.attachments.length > 0 ? String(trade.attachments.length) : undefined },
      { id: 'insights', label: 'Zella Insights', iconName: 'sparkles' },
    ];

    workspace.appendChild(
      h(
        'div',
        { className: 'tz-tabs', style: { padding: '0 14px', background: 'var(--bg-surface)' } },
        ...tabsMeta.map((tb) =>
          h(
            'button',
            {
              type: 'button',
              className: clsx('tz-tab', activeTab === tb.id && 'tz-tab-active'),
              onClick: () => {
                activeTab = tb.id;
                renderTabContent();
                workspace.querySelectorAll('.tz-tab').forEach((btn, bi) => {
                  btn.classList.toggle('tz-tab-active', tabsMeta[bi].id === activeTab);
                });
              },
            },
            icon(tb.iconName, 14),
            tb.label,
            tb.badge ? h('span', { className: 'tz-badge tz-badge-neutral num' }, tb.badge) : null,
          ),
        ),
      ),
    );

    const tabBody = h('div', { className: 'tz-card-body flex-col gap-4' });
    workspace.appendChild(tabBody);

    const renderTabContent = () => {
      destroyTabVisuals();
      tabBody.innerHTML = '';

      if (activeTab === 'chart') renderChartTab();
      else if (activeTab === 'running_pnl') renderRunningPnlTab();
      else if (activeTab === 'executions') renderExecutionsTab();
      else if (activeTab === 'notes') renderNotesTab();
      else if (activeTab === 'insights') renderInsightsTab();
    };

    const renderChartTab = () => {
      const timeframes: Timeframe[] = ['1m', '5m', '15m', '1h'];
      const indMeta: { key: keyof typeof indicatorState; label: string }[] = [
        { key: 'ema20', label: 'EMA 20' },
        { key: 'ema50', label: 'EMA 50' },
        { key: 'vwap', label: 'VWAP' },
        { key: 'rsi', label: 'RSI' },
        { key: 'fvg', label: 'FVG' },
      ];

      const chartToolbar = h(
        'div',
        { className: 'flex items-center justify-between flex-wrap gap-2' },
        h(
          'div',
          { className: 'flex items-center gap-2 flex-wrap' },
          h(
            'div',
            { className: 'tz-segmented' },
            ...timeframes.map((tf) =>
              h(
                'button',
                {
                  type: 'button',
                  className: activeTf === tf ? 'active' : '',
                  onClick: () => {
                    activeTf = tf;
                    renderTabContent();
                  },
                },
                tf,
              ),
            ),
          ),
          h(
            'div',
            { className: 'flex items-center gap-1 flex-wrap' },
            ...indMeta.map((im) => {
              const chipBtn = h(
                'button',
                {
                  type: 'button',
                  className: clsx('tz-chip', indicatorState[im.key] && 'tz-chip-active'),
                  'aria-pressed': indicatorState[im.key],
                  style: { height: '28px', fontSize: '11px' },
                  onClick: () => {
                    indicatorState[im.key] = !indicatorState[im.key];
                    chipBtn.classList.toggle('tz-chip-active', indicatorState[im.key]);
                    chipBtn.setAttribute('aria-pressed', String(indicatorState[im.key]));
                    candleChart?.setIndicators({ ...indicatorState });
                  },
                },
                im.label,
              );
              return chipBtn;
            }),
          ),
        ),
        h(
          'div',
          { className: 'tz-btn-group' },
          h('button', { type: 'button', className: 'tz-btn tz-btn-sm', title: 'Zoom In', onClick: () => candleChart?.zoomIn() }, icon('zoom-in', 14)),
          h('button', { type: 'button', className: 'tz-btn tz-btn-sm', title: 'Zoom Out', onClick: () => candleChart?.zoomOut() }, icon('zoom-out', 14)),
          h('button', { type: 'button', className: 'tz-btn tz-btn-sm', title: 'Reset View', onClick: () => candleChart?.resetView() }, icon('rotate-ccw', 14)),
        ),
      );

      const chartHost = h('div', {
        style: {
          width: '100%',
          height: '440px',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border)',
          overflow: 'hidden',
          background: 'var(--bg-surface)',
        },
      });

      const isShort = trade.side === 'Short';
      const entryColor = isShort ? '#ef4444' : '#10b981';
      const entryGlyph = isShort ? '▼' : '▲';
      const entryLabel = isShort ? 'Entry (Short)' : 'Entry (Long)';
      const exitColor = isShort ? '#10b981' : '#ef4444';
      const exitGlyph = isShort ? '▲' : '▼';
      const exitLabel = isShort ? 'Exit (Cover)' : 'Exit (Sell)';

      const legendRow = h(
        'div',
        { className: 'flex items-center gap-4 flex-wrap text-xs text-muted' },
        h('span', { className: 'inline-flex items-center gap-1' }, h('span', { style: { color: entryColor, fontWeight: '700' } }, entryGlyph), `${entryLabel} ${maskPrice(trade.avgEntry)}`),
        trade.avgExit !== undefined
          ? h('span', { className: 'inline-flex items-center gap-1' }, h('span', { style: { color: exitColor, fontWeight: '700' } }, exitGlyph), `${exitLabel} ${maskPrice(trade.avgExit)}`)
          : null,
        trade.stopLoss !== undefined
          ? h('span', { className: 'inline-flex items-center gap-1' }, h('span', { style: { width: '10px', height: '2px', background: '#ef4444' } }), `SL ${maskPrice(trade.stopLoss)}`)
          : null,
        trade.takeProfit !== undefined
          ? h('span', { className: 'inline-flex items-center gap-1' }, h('span', { style: { width: '10px', height: '2px', background: '#10b981' } }), `TP ${maskPrice(trade.takeProfit)}`)
          : null,
      );

      tabBody.append(chartToolbar, chartHost, legendRow);

      const profile = getSymbolProfile(trade.symbol, trade.avgEntry);
      const bars = generateBars(
        trade.symbol,
        activeTf,
        120,
        `detail-${trade.id}-${activeTf}`,
        trade.avgEntry,
        {
          entryPrice: trade.avgEntry,
          exitPrice: trade.avgExit,
          side: trade.side,
          entryTime: trade.openTime,
          exitTime: trade.closeTime,
        },
      );

      const markers: ChartMarker[] = [];
      if (bars.length > 0) {
        const entryIdx = Math.min(bars.length - 1, Math.max(0, Math.floor(bars.length * 0.35)));
        const exitIdx =
          trade.avgExit !== undefined
            ? Math.min(bars.length - 1, Math.max(0, Math.floor(bars.length * 0.72)))
            : -1;

        markers.push({
          time: bars[entryIdx].time,
          position: trade.side === 'Long' ? 'belowBar' : 'aboveBar',
          color: trade.side === 'Long' ? '#10b981' : '#ef4444',
          shape: trade.side === 'Long' ? 'arrowUp' : 'arrowDown',
          text: `${trade.side === 'Long' ? 'BUY' : 'SELL'} ${trade.quantity} @ ${maskPrice(trade.avgEntry)}`,
        });
        if (exitIdx >= 0 && trade.avgExit !== undefined) {
          markers.push({
            time: bars[exitIdx].time,
            position: trade.side === 'Long' ? 'aboveBar' : 'belowBar',
            color: trade.netPnl >= 0 ? '#059669' : '#dc2626',
            shape: trade.side === 'Long' ? 'arrowDown' : 'arrowUp',
            text: `EXIT ${maskPrice(trade.avgExit)} (${formatDisplayMetric(trade.netPnl, viewMode === 'privacy' ? 'privacy' : 'dollars', { signed: true })})`,
          });
        }
      }

      const priceLines: PriceLine[] = [
        {
          id: 'entry',
          price: trade.avgEntry,
          color: '#5b4af6',
          label: 'Entry',
          lineStyle: 'dashed',
          lineWidth: 1.5,
          axisTag: true,
        },
      ];
      if (trade.stopLoss !== undefined) {
        priceLines.push({
          id: 'sl',
          price: trade.stopLoss,
          color: '#ef4444',
          label: 'Stop Loss',
          lineStyle: 'dashed',
          lineWidth: 1.25,
          axisTag: true,
        });
      }
      if (trade.takeProfit !== undefined) {
        priceLines.push({
          id: 'tp',
          price: trade.takeProfit,
          color: '#10b981',
          label: 'Target',
          lineStyle: 'dashed',
          lineWidth: 1.25,
          axisTag: true,
        });
      }
      if (trade.bestExitPrice > 0 && Math.abs(trade.bestExitPrice - (trade.avgExit ?? 0)) > profile.tickSize * 2) {
        priceLines.push({
          id: 'best',
          price: trade.bestExitPrice,
          color: '#f59e0b',
          label: 'Best Exit',
          lineStyle: 'dotted',
          lineWidth: 1.2,
          axisTag: true,
        });
      }

      candleChart = new CandlestickChart(chartHost, {
        symbol: trade.symbol,
        timeframe: activeTf,
        decimals: profile.decimals,
        showVolume: true,
        showLegend: true,
        initialVisibleBars: 95,
        indicators: {
          ...indicatorState,
          ema200: false,
          sma20: false,
          bb: false,
        },
      });
      candleChart.setBars(bars);
      candleChart.setMarkers(markers);
      candleChart.setPriceLines(priceLines);
    };

    const renderRunningPnlTab = () => {
      const ticks = generateReplayTicks(trade, 160);
      const areaPts = ticks.map((tk) => ({
        label: formatTime(tk.timestamp, true),
        value: tk.floatingPnl,
        tooltipLines: [
          `Phase: ${tk.phase.toUpperCase()}`,
          `Price: ${maskPrice(tk.bar.close)}`,
          `Floating R: ${viewMode === 'privacy' ? '••••' : formatR(tk.floatingR)}`,
          ...(tk.eventLabel ? [tk.eventLabel] : []),
        ],
      }));

      const chartHost = h('div', {
        style: {
          width: '100%',
          minHeight: '280px',
          padding: '12px',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border)',
          background: 'var(--bg-surface)',
        },
      });
      const compareHost = h('div', {
        style: {
          padding: '14px',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border)',
          background: 'var(--bg-subtle)',
        },
      });

      tabBody.append(
        h(
          'div',
          { className: 'grid grid-cols-4 gap-3' },
          statPair('MAE (Max Heat)', viewMode === 'privacy' ? '••••' : `${fmtMoney(trade.mae)} (${formatPercent(trade.maePct, 2, true)})`, 'var(--loss-strong)'),
          statPair('Realized P&L', fmtMoney(trade.netPnl), pnlColor),
          statPair('MFE (Peak Profit)', viewMode === 'privacy' ? '••••' : `${fmtMoney(trade.mfe)} (${formatPercent(trade.mfePct, 2, true)})`, 'var(--profit-strong)'),
          statPair('Exit Efficiency', `${trade.zellaScale}%`, trade.zellaScale >= 60 ? 'var(--profit-strong)' : 'var(--warning-strong)'),
        ),
        chartHost,
        compareHost,
      );

      tabChartHandles.push(
        renderAreaChart(chartHost, areaPts, {
          height: 280,
          curve: 'smooth',
          showGrid: true,
          showZeroLine: true,
          showAxes: true,
          valueFormatter: (v) =>
            formatDisplayMetric(v, viewMode === 'privacy' ? 'privacy' : 'dollars', { signed: true }),
        }),
      );

      tabChartHandles.push(
        renderHorizontalBarChart(
          compareHost,
          [
            { label: 'MAE (Max Adverse)', value: trade.mae, color: 'var(--loss)' },
            { label: 'Initial Risk (1R)', value: -trade.initialRisk, color: 'var(--warning)' },
            { label: 'Realized Net P&L', value: trade.netPnl, color: trade.netPnl >= 0 ? 'var(--profit)' : 'var(--loss)' },
            { label: 'Best Possible Exit', value: trade.bestExitPnl, color: 'var(--brand)' },
            { label: 'MFE (Max Favorable)', value: trade.mfe, color: 'var(--profit-strong)' },
          ],
          {
            valueFormatter: (v) =>
              formatDisplayMetric(v, viewMode === 'privacy' ? 'privacy' : 'dollars', { signed: true }),
          },
        ),
      );
    };

    const renderExecutionsTab = () => {
      const tbody = h('tbody');
      trade.executions.forEach((ex, i) => {
        tbody.appendChild(
          h(
            'tr',
            null,
            h('td', { className: 'mono text-xs text-muted' }, `#${i + 1}`),
            h('td', { className: 'text-xs nowrap' }, formatDateTime(ex.timestamp)),
            h(
              'td',
              null,
              h('span', { className: ex.action === 'Buy' ? 'tz-pill-long' : 'tz-pill-short' }, ex.action),
            ),
            h('td', { className: 'text-right num font-semibold' }, String(ex.quantity)),
            h('td', { className: 'text-right mono' }, viewMode === 'privacy' ? '••••' : formatPrice(ex.price, trade.symbol)),
            h('td', { className: 'text-right num text-muted' }, fmtMoney(ex.fee, false)),
            h(
              'td',
              { className: 'text-right' },
              trade.executions.length > 1
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm text-loss',
                      title: 'Remove execution',
                      onClick: () => {
                        const nextExecs = trade.executions.filter((x) => x.id !== ex.id);
                        updateTrade(trade.id, recomputeTradeFromExecutions(trade, nextExecs));
                        toast('Removed execution fill', 'info');
                      },
                    },
                    icon('trash-2', 13),
                  )
                : null,
            ),
          ),
        );
      });

      // Add Execution inline form
      const exTime = h('input', {
        type: 'datetime-local',
        className: 'tz-input tz-input-sm',
        value: isoToLocalDateTimeInput(trade.closeTime ?? trade.openTime),
      }) as HTMLInputElement;
      const exAction = h(
        'select',
        { className: 'tz-select tz-select-sm' },
        h('option', { value: 'Buy' }, 'Buy'),
        h('option', { value: 'Sell', selected: trade.side === 'Long' }, 'Sell'),
      ) as HTMLSelectElement;
      const exQty = h('input', {
        type: 'number',
        step: 'any',
        min: '0.0001',
        className: 'tz-input tz-input-sm num',
        value: String(trade.quantity),
      }) as HTMLInputElement;
      const exPrice = h('input', {
        type: 'number',
        step: 'any',
        className: 'tz-input tz-input-sm mono',
        value: String(trade.avgExit ?? trade.avgEntry),
      }) as HTMLInputElement;
      const exFee = h('input', {
        type: 'number',
        step: '0.01',
        min: '0',
        className: 'tz-input tz-input-sm num',
        value: '2.10',
      }) as HTMLInputElement;

      const addExecForm = h(
        'form',
        {
          style: {
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
            gap: '10px',
            padding: '14px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border)',
            alignItems: 'end',
          },
          onSubmit: (e: Event) => {
            e.preventDefault();
            const qty = Number(exQty.value);
            const price = Number(exPrice.value);
            const fee = Math.max(0, Number(exFee.value) || 0);
            if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) {
              toast('Enter valid quantity and price', 'warning');
              return;
            }
            const parsedDate = exTime.value ? new Date(exTime.value) : new Date();
            if (!Number.isFinite(parsedDate.getTime())) {
              toast('Enter a valid execution timestamp', 'warning');
              return;
            }
            const parsedTime = parsedDate.toISOString();
            const newFill: Execution = {
              id: `exec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
              timestamp: parsedTime,
              action: exAction.value as 'Buy' | 'Sell',
              quantity: qty,
              price,
              fee,
            };
            const nextExecs = [...trade.executions, newFill];
            updateTrade(trade.id, recomputeTradeFromExecutions(trade, nextExecs));
            toast('Added execution fill', 'success');
            const activeEl = document.activeElement as HTMLElement | null;
            if (activeEl && addExecForm.contains(activeEl) && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'SELECT')) {
              activeEl.blur();
            }
          },
        },
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Timestamp'), exTime),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Action'), exAction),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Qty'), exQty),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Price'), exPrice),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Fee ($)'), exFee),
        h('button', { type: 'submit', className: 'tz-btn tz-btn-primary tz-btn-sm', style: { height: '30px' } }, icon('plus', 14), 'Add Fill'),
      );

      tabBody.append(
        h(
          'div',
          { className: 'tz-table-wrap' },
          h(
            'table',
            { className: 'tz-table tz-table-compact' },
            h(
              'thead',
              null,
              h('tr', null, h('th', null, '#'), h('th', null, 'Timestamp'), h('th', null, 'Action'), h('th', { style: { textAlign: 'right' } }, 'Qty'), h('th', { style: { textAlign: 'right' } }, 'Price'), h('th', { style: { textAlign: 'right' } }, 'Fee'), h('th', null, '')),
            ),
            tbody,
          ),
        ),
        h('div', { className: 'flex-col gap-2' }, h('h4', { className: 'text-sm font-semibold' }, '+ Add Execution'), addExecForm),
      );
    };

    const renderNotesTab = () => {
      const latestNote = getState().trades.find((t) => t.id === trade.id)?.notes ?? trade.notes;
      const statusBadge = h('span', { className: 'tz-badge tz-badge-win' }, 'Saved');
      const noteArea = h('textarea', {
        className: 'tz-textarea',
        rows: 7,
        placeholder: 'Write your full trade thesis, catalyst, entry trigger, management thoughts, and post-trade lesson...',
        value: latestNote,
        style: { minHeight: '170px', fontSize: 'var(--text-sm)' },
      }) as HTMLTextAreaElement;

      let hasPendingNote = false;
      let pendingNoteValue = latestNote;

      const persistNote = (value: string) => {
        updateState(
          (s) => {
            const target = s.trades.find((t) => t.id === trade.id);
            if (!target || target.notes === value) return;
            target.notes = value;
          },
          { skipNotify: true },
        );
      };

      const saveNote = debounce(() => {
        if (disposed || !noteArea.isConnected) return;
        hasPendingNote = false;
        persistNote(pendingNoteValue);
        statusBadge.className = 'tz-badge tz-badge-win';
        statusBadge.textContent = 'Saved';
      }, 350);

      flushPendingNote = () => {
        saveNote.cancel();
        if (!hasPendingNote) return;
        hasPendingNote = false;
        persistNote(pendingNoteValue);
      };

      noteArea.addEventListener('input', () => {
        hasPendingNote = true;
        pendingNoteValue = noteArea.value;
        statusBadge.className = 'tz-badge tz-badge-warn';
        statusBadge.textContent = 'Saving...';
        saveNote();
      });

      const fileInput = h('input', {
        type: 'file',
        accept: 'image/png,image/jpeg,image/webp,image/gif',
        multiple: true,
        style: { display: 'none' },
      }) as HTMLInputElement;

      fileInput.addEventListener('change', () => {
        const files = fileInput.files ? Array.from(fileInput.files) : [];
        fileInput.value = '';
        if (files.length === 0) return;

        const validFiles: File[] = [];
        for (const file of files) {
          if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
            toast(`Skipped "${file.name}": only PNG, JPG, WebP, or GIF allowed`, 'warning');
            continue;
          }
          if (file.size > MAX_ATTACHMENT_BYTES) {
            toast(`Skipped "${file.name}": file exceeds 2 MB limit`, 'warning');
            continue;
          }
          validFiles.push(file);
        }
        if (validFiles.length === 0) return;

        let failedCount = 0;
        void Promise.all(
          validFiles.map(
            (file) =>
              new Promise<TradeAttachment | null>((resolve) => {
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result !== 'string' || !isSafeImageUrl(reader.result)) {
                    failedCount += 1;
                    resolve(null);
                    return;
                  }
                  resolve({
                    id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                    name: file.name,
                    url: reader.result,
                    type: 'image',
                    uploadedAt: new Date().toISOString(),
                  });
                };
                reader.onerror = () => {
                  failedCount += 1;
                  resolve(null);
                };
                reader.readAsDataURL(file);
              }),
          ),
        ).then((results) => {
          if (disposed) return;
          const added = results.filter((att): att is TradeAttachment => att !== null);
          if (failedCount > 0) {
            toast(`Failed to read ${failedCount} screenshot${failedCount === 1 ? '' : 's'}`, 'error');
          }
          if (added.length === 0) return;
          const latest = getState().trades.find((t) => t.id === trade.id);
          if (!latest) return;
          updateTrade(trade.id, { attachments: [...latest.attachments, ...added] });
          toast(
            added.length === 1
              ? `Attached ${added[0].name}`
              : `Attached ${added.length} screenshots`,
            'success',
          );
        });
      });

      const gallery = h('div', {
        style: {
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
          gap: '12px',
        },
      });

      for (const att of trade.attachments) {
        const safeUrl = isSafeImageUrl(att.url) ? att.url : null;
        const openLightbox = () => {
          if (!safeUrl) {
            toast('Blocked attachment with unsupported image URL', 'warning');
            return;
          }
          mountModal({
            title: att.name,
            subtitle: `Uploaded ${formatDateTime(att.uploadedAt)}`,
            size: 'xl',
            body: h('img', {
              src: safeUrl,
              alt: att.name,
              style: { width: '100%', maxHeight: '72vh', objectFit: 'contain', borderRadius: 'var(--radius-md)' },
            }),
          });
        };

        gallery.appendChild(
          h(
            'div',
            {
              style: {
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-md)',
                overflow: 'hidden',
                background: 'var(--bg-subtle)',
                display: 'flex',
                flexDirection: 'column',
              },
            },
            safeUrl
              ? h(
                  'button',
                  {
                    type: 'button',
                    style: { padding: '0', border: '0', background: 'transparent', cursor: 'zoom-in' },
                    onClick: openLightbox,
                  },
                  h('img', {
                    src: safeUrl,
                    alt: att.name,
                    style: { width: '100%', height: '130px', objectFit: 'cover', display: 'block' },
                  }),
                )
              : h(
                  'div',
                  {
                    style: {
                      width: '100%',
                      height: '130px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--text-subtle)',
                      fontSize: '11px',
                    },
                  },
                  'Unsafe image URL',
                ),
            h(
              'div',
              { className: 'flex items-center justify-between gap-2', style: { padding: '6px 8px' } },
              h('span', { className: 'text-2xs truncate font-medium' }, att.name),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm text-loss',
                  style: { width: '22px', height: '22px' },
                  onClick: () => {
                    const latest = getState().trades.find((t) => t.id === trade.id);
                    if (!latest) return;
                    updateTrade(trade.id, {
                      attachments: latest.attachments.filter((x) => x.id !== att.id),
                    });
                  },
                },
                icon('trash-2', 12),
              ),
            ),
          ),
        );
      }

      tabBody.append(
        h(
          'div',
          { className: 'flex-col gap-2' },
          h(
            'div',
            { className: 'flex items-center justify-between' },
            h('span', { className: 'tz-label' }, 'Trade Thesis & Review'),
            statusBadge,
          ),
          noteArea,
        ),
        h('hr', { className: 'divider' }),
        h(
          'div',
          { className: 'flex-col gap-3' },
          h(
            'div',
            { className: 'flex items-center justify-between flex-wrap gap-2' },
            h('span', { className: 'tz-label' }, `Chart Screenshots & Attachments (${trade.attachments.length})`),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-secondary tz-btn-sm',
                onClick: () => fileInput.click(),
              },
              icon('image', 14),
              'Upload Screenshot',
            ),
          ),
          fileInput,
          trade.attachments.length === 0
            ? h(
                'button',
                {
                  type: 'button',
                  style: {
                    border: '1.5px dashed var(--border-strong)',
                    borderRadius: 'var(--radius-md)',
                    padding: '28px 16px',
                    background: 'var(--bg-subtle)',
                    color: 'var(--text-muted)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                  },
                  onClick: () => fileInput.click(),
                },
                icon('image', 22),
                h('span', { className: 'text-sm font-medium text-primary' }, 'Click to upload annotated chart screenshots'),
                h('span', { className: 'text-xs' }, 'PNG, JPG, WebP, or GIF (max 2 MB) stored locally with this trade'),
              )
            : gallery,
        ),
      );
    };

    const renderInsightsTab = () => {
      const allTrades = state.trades.filter((t) => t.status !== 'Open' && t.isBacktest === trade.isBacktest);
      const acctTrades = allTrades.filter((t) => t.accountId === trade.accountId);
      const avgAcctRisk = acctTrades.length > 0
        ? acctTrades.reduce((s, t) => s + t.initialRisk, 0) / acctTrades.length
        : trade.initialRisk;
      const riskRatio = avgAcctRisk > 0 ? trade.initialRisk / avgAcctRisk : 1;

      const efficiencyTone = trade.zellaScale >= 75 ? 'profit' : trade.zellaScale >= 45 ? 'brand' : 'warning';
      const rrGap = round2(trade.realizedR - trade.plannedR);
      const mistakeCost = trade.mistakes.length > 0
        ? allTrades
            .filter((t) => t.mistakes.some((m) => trade.mistakes.includes(m)))
            .reduce((s, t) => s + Math.min(0, t.netPnl), 0)
        : 0;

      const pb = trade.playbookId ? getPlaybookById(trade.playbookId) : undefined;
      const pbTrades = pb ? allTrades.filter((t) => t.playbookId === pb.id) : [];
      const pbWins = pbTrades.filter((t) => t.status === 'Win').length;
      const pbWinRate = pbTrades.length > 0 ? (pbWins / pbTrades.length) * 100 : 0;

      const similarTrades = allTrades.filter(
        (t) => t.id !== trade.id && t.symbol === trade.symbol && t.side === trade.side,
      );
      const simWins = similarTrades.filter((t) => t.status === 'Win').length;
      const simWinRate = similarTrades.length > 0 ? (simWins / similarTrades.length) * 100 : 0;
      const simAvgPnl = similarTrades.length > 0
        ? similarTrades.reduce((s, t) => s + t.netPnl, 0) / similarTrades.length
        : 0;

      const cards = h(
        'div',
        { className: 'grid grid-cols-2 gap-3' },
        buildInsightCard(
          'Exit Efficiency',
          `${trade.zellaScale}%`,
          efficiencyTone,
          moneyLeftOnTable > 0
            ? `You captured ${trade.zellaScale}% of the available excursion and left ${fmtMoney(moneyLeftOnTable, false)} on the table vs best exit at ${maskPrice(trade.bestExitPrice)}.`
            : 'Excellent exit timing — you captured virtually all available favorable excursion.',
        ),
        buildInsightCard(
          'R:R Adherence',
          `${formatR(trade.realizedR)} vs ${trade.plannedR.toFixed(2)}R`,
          rrGap >= -0.2 ? 'profit' : 'warning',
          rrGap >= 0
            ? `Beat your planned reward-to-risk target by +${rrGap.toFixed(2)}R.`
            : `Finished ${Math.abs(rrGap).toFixed(2)}R short of your ${trade.plannedR.toFixed(2)}R plan. Review whether early exit or stop-out caused the shortfall.`,
        ),
        buildInsightCard(
          'Risk Sizing vs Account Avg',
          `${riskRatio.toFixed(2)}x`,
          riskRatio > 1.5 ? 'loss' : riskRatio < 0.7 ? 'brand' : 'profit',
          `Initial risk was ${fmtMoney(trade.initialRisk, false)} vs ${fmtMoney(avgAcctRisk, false)} account average (${acctTrades.length} trades). ${riskRatio > 1.5 ? 'Elevated sizing detected — double-check tilt guardrails.' : 'Position size sits within normal parameters.'}`,
        ),
        buildInsightCard(
          'Mistake Cost Warning',
          trade.mistakes.length > 0 ? `${trade.mistakes.length} tagged` : 'Clean Execution',
          trade.mistakes.length > 0 ? 'loss' : 'profit',
          trade.mistakes.length > 0
            ? `Tagged: ${trade.mistakes.join(', ')}. Historically, trades with these same mistakes cost ${fmtMoney(Math.abs(mistakeCost), false)} in net losses.`
            : 'Zero mistakes tagged on this trade. Keep logging honest behavioral tags to surface recurring leaks.',
        ),
        buildInsightCard(
          'Playbook Compliance',
          pb ? `${formatPercent(pbWinRate, 1)} WR` : 'No Playbook',
          pb ? (pbWinRate >= 55 ? 'profit' : 'warning') : 'neutral',
          pb
            ? `Linked to "${pb.name}" (${pbTrades.length} closed trades, target ${pb.targetRR}R). ${trade.realizedR >= pb.targetRR ? 'Hit strategy target R.' : 'Watch target scaling rules.'}`
            : 'Assign this trade to a Playbook in the left sidebar to track strategy compliance and live vs backtest edge.',
        ),
        buildInsightCard(
          `Similar Trades (${trade.symbol} ${trade.side})`,
          similarTrades.length > 0 ? `${formatPercent(simWinRate, 1)} WR` : '0 found',
          similarTrades.length > 0 && simWinRate >= 50 ? 'profit' : 'neutral',
          similarTrades.length > 0
            ? `Across ${similarTrades.length} historical ${trade.symbol} ${trade.side} trades, average P&L is ${fmtMoney(simAvgPnl)}.`
            : `This is your first recorded ${trade.symbol} ${trade.side} trade in the journal.`,
        ),
      );

      tabBody.appendChild(cards);

      if (similarTrades.length > 0) {
        const listEl = h('div', { className: 'flex-col gap-2' });
        listEl.appendChild(h('h4', { className: 'text-sm font-semibold' }, `Recent ${trade.symbol} ${trade.side} Trades`));
        for (const st of similarTrades.slice(0, 4)) {
          listEl.appendChild(
            h(
              'button',
              {
                type: 'button',
                className: 'tz-leaderboard-row',
                style: { width: '100%', cursor: 'pointer', textAlign: 'left' },
                onClick: () => setRoute('trade-detail', { tradeId: st.id }),
              },
              h(
                'div',
                { className: 'flex items-center gap-2' },
                h('span', { className: 'font-bold text-sm' }, st.symbol),
                h('span', { className: 'text-xs text-muted' }, formatDateTime(st.openTime)),
                st.setup ? h('span', { className: 'tz-badge tz-badge-neutral' }, st.setup) : null,
              ),
              h(
                'span',
                {
                  className: 'num font-bold text-sm',
                  style: { color: st.netPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)' },
                },
                fmtMoney(st.netPnl),
              ),
            ),
          );
        }
        tabBody.appendChild(listEl);
      }
    };

    renderTabContent();
    grid.append(sidebar, workspace);
    page.appendChild(grid);
    container.appendChild(page);

    currentRemoveResize = () => {
      window.removeEventListener('resize', onResize);
    };
  };

  render();

  return () => {
    disposed = true;
    destroyVisuals();
  };
}

function statPair(
  label: string,
  value: string,
  color?: string,
  dotColor?: string,
  allowWrap = false,
): HTMLElement {
  return h(
    'div',
    {
      style: {
        padding: '6px 9px',
        borderRadius: 'var(--radius-sm)',
        background: 'var(--bg-subtle)',
        border: '1px solid var(--border-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '1px',
        minWidth: '0',
      },
    },
    h('span', { className: 'text-2xs text-muted truncate' }, label),
    h(
      'span',
      {
        className: clsx(
          'text-xs font-bold num inline-flex items-center gap-1',
          !allowWrap && 'truncate',
        ),
        style: {
          ...(color ? { color } : {}),
          ...(allowWrap ? { whiteSpace: 'normal', flexWrap: 'wrap', lineHeight: '1.3' } : {}),
        },
      },
      dotColor
        ? h('span', {
            style: { width: '7px', height: '7px', borderRadius: '9999px', background: dotColor, flexShrink: '0' },
          })
        : null,
      value,
    ),
  );
}

function buildInsightCard(
  title: string,
  metric: string,
  tone: 'profit' | 'loss' | 'warning' | 'brand' | 'neutral',
  description: string,
): HTMLElement {
  const badgeClass =
    tone === 'profit'
      ? 'tz-badge-win'
      : tone === 'loss'
        ? 'tz-badge-loss'
        : tone === 'warning'
          ? 'tz-badge-warn'
          : tone === 'brand'
            ? 'tz-badge-brand'
            : 'tz-badge-neutral';

  return h(
    'div',
    {
      style: {
        padding: '14px',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border)',
        background: 'var(--bg-surface)',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      },
    },
    h(
      'div',
      { className: 'flex items-center justify-between gap-2' },
      h('span', { className: 'text-sm font-semibold text-primary' }, title),
      h('span', { className: clsx('tz-badge num', badgeClass) }, metric),
    ),
    h('p', { className: 'text-xs text-secondary', style: { lineHeight: '1.5' } }, description),
  );
}
