/* ==========================================================================
   TradeZella Pro — Broker Auto-Sync, CSV Uploader & Manual Trade Entry Modal
   ========================================================================== */

import type {
  AssetClass,
  BrokerInfo,
  MarketSession,
  Trade,
  TradeSide,
  TradeStatus,
} from '../types/trading';
import {
  addTrade,
  addTradesBulk,
  getMT5Connections,
  getMT5ConnectionsVersion,
  getState,
  type ModalImportTab,
  refreshMT5Connections,
  reloadStateFromServer,
  subscribe,
  updateState,
} from '../lib/store';
import {
  detectBrokerFormat,
  getSampleCSV,
  mapCSVRowsToTrades,
  parseCSV,
  parseNumeric,
  type ColumnMapping,
  type DetectedBrokerFormat,
} from '../utils/csvParser';
import { decodeBufferToText, parseAndConvertMT5Report } from '../utils/mt5Parser';
import { EMOTION_OPTIONS, MISTAKE_OPTIONS } from '../data/seedData';
import { formatNativeCurrency } from '../utils/formatters';
import { clsx, copyToClipboard, downloadFile, h, mountModal, toast } from '../lib/dom';
import { icon } from '../lib/icons';

const MAX_MT5_REPORT_BYTES = 10 * 1024 * 1024; // 10 MB
const FUTURES_ROOT_RE = /^\/?(MNQ|MES|MYM|M2K|MCL|MGC|NQ|ES|YM|RTY|CL|GC|SI)(?:$|[FGHJKMNQUVXZ]\d{1,4}$|[12]!$)/;
const FX_CODES = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF',
  'XAU', 'XAG', 'XPT', 'XPD',
]);

const NY_SESSION_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
});

interface ContractSpecs {
  multiplier: number;
  tickSize: number;
  tickValue: number;
  pipSize: number;
}

function normalizeSymbolKey(symbol: string): string {
  let sym = symbol.trim().toUpperCase();
  sym = sym.replace(/[.#+].*$/, '');
  sym = sym.replace(/[\/\-_\s]/g, '');
  if (sym.length === 7 && FX_CODES.has(sym.slice(0, 3)) && FX_CODES.has(sym.slice(3, 6))) {
    sym = sym.slice(0, 6);
  }
  return sym;
}

function getContractSpecs(symbol: string, assetClass: AssetClass): ContractSpecs {
  const raw = symbol.trim().toUpperCase();
  const norm = normalizeSymbolKey(raw);
  if (assetClass === 'Options') {
    return { multiplier: 100, tickSize: 0.01, tickValue: 1, pipSize: 0.01 };
  }
  if (assetClass === 'Futures') {
    if (norm.startsWith('XAU')) return { multiplier: 100, tickSize: 0.01, tickValue: 1, pipSize: 0.1 };
    if (norm.startsWith('XAG')) return { multiplier: 5000, tickSize: 0.001, tickValue: 5, pipSize: 0.01 };
    const rootMatch = raw.match(FUTURES_ROOT_RE);
    const root = rootMatch ? rootMatch[1] : '';
    switch (root) {
      case 'MNQ': return { multiplier: 2, tickSize: 0.25, tickValue: 0.5, pipSize: 1 };
      case 'MES': return { multiplier: 5, tickSize: 0.25, tickValue: 1.25, pipSize: 1 };
      case 'MYM': return { multiplier: 0.5, tickSize: 1, tickValue: 0.5, pipSize: 1 };
      case 'M2K': return { multiplier: 5, tickSize: 0.1, tickValue: 0.5, pipSize: 0.1 };
      case 'MCL': return { multiplier: 100, tickSize: 0.01, tickValue: 1, pipSize: 0.01 };
      case 'MGC': return { multiplier: 10, tickSize: 0.1, tickValue: 1, pipSize: 0.1 };
      case 'NQ': return { multiplier: 20, tickSize: 0.25, tickValue: 5, pipSize: 1 };
      case 'ES': return { multiplier: 50, tickSize: 0.25, tickValue: 12.5, pipSize: 1 };
      case 'YM': return { multiplier: 5, tickSize: 1, tickValue: 5, pipSize: 1 };
      case 'RTY': return { multiplier: 50, tickSize: 0.1, tickValue: 5, pipSize: 0.1 };
      case 'CL': return { multiplier: 1000, tickSize: 0.01, tickValue: 10, pipSize: 0.01 };
      case 'GC': return { multiplier: 100, tickSize: 0.1, tickValue: 10, pipSize: 0.1 };
      case 'SI': return { multiplier: 5000, tickSize: 0.005, tickValue: 25, pipSize: 0.01 };
      default:
        if (norm.startsWith('MNQ')) return { multiplier: 2, tickSize: 0.25, tickValue: 0.5, pipSize: 1 };
        if (norm.startsWith('MES')) return { multiplier: 5, tickSize: 0.25, tickValue: 1.25, pipSize: 1 };
        if (norm.startsWith('NQ')) return { multiplier: 20, tickSize: 0.25, tickValue: 5, pipSize: 1 };
        if (norm.startsWith('ES')) return { multiplier: 50, tickSize: 0.25, tickValue: 12.5, pipSize: 1 };
        if (norm.startsWith('GC')) return { multiplier: 100, tickSize: 0.1, tickValue: 10, pipSize: 0.1 };
        if (norm.startsWith('SI')) return { multiplier: 5000, tickSize: 0.005, tickValue: 25, pipSize: 0.01 };
        if (norm.startsWith('CL')) return { multiplier: 1000, tickSize: 0.01, tickValue: 10, pipSize: 0.01 };
        if (norm.startsWith('YM')) return { multiplier: 5, tickSize: 1, tickValue: 5, pipSize: 1 };
        if (norm.startsWith('RTY')) return { multiplier: 50, tickSize: 0.1, tickValue: 5, pipSize: 0.1 };
        return { multiplier: 10, tickSize: 0.25, tickValue: 2.5, pipSize: 1 };
    }
  }
  if (assetClass === 'Forex') {
    if (norm.includes('XAU')) return { multiplier: 100, tickSize: 0.01, tickValue: 1, pipSize: 0.1 };
    if (norm.includes('XAG')) return { multiplier: 5000, tickSize: 0.001, tickValue: 5, pipSize: 0.01 };
    if (norm.includes('JPY')) return { multiplier: 100000, tickSize: 0.001, tickValue: 10, pipSize: 0.01 };
    return { multiplier: 100000, tickSize: 0.00001, tickValue: 1, pipSize: 0.0001 };
  }
  if (assetClass === 'Crypto') {
    return { multiplier: 1, tickSize: 0.1, tickValue: 0.1, pipSize: 1 };
  }
  return { multiplier: 1, tickSize: 0.01, tickValue: 0.01, pipSize: 0.01 };
}

function deriveMarketSession(iso: string): MarketSession {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'After Hours';
  const parts = NY_SESSION_FORMATTER.formatToParts(d);
  const rawHour = Number.parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
  const minute = Number.parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  const hour = Number.isFinite(rawHour) ? rawHour % 24 : 0;
  const etMin = hour * 60 + (Number.isFinite(minute) ? minute : 0);
  if (etMin >= 18 * 60 || etMin < 3 * 60) return 'Asian';
  if (etMin >= 3 * 60 && etMin < 9 * 60 + 30) return 'London';
  if (etMin >= 9 * 60 + 30 && etMin < 11 * 60 + 30) return 'NY Open';
  if (etMin >= 11 * 60 + 30 && etMin < 14 * 60 + 30) return 'NY Midday';
  if (etMin >= 14 * 60 + 30 && etMin < 16 * 60) return 'NY Close';
  return 'After Hours';
}

function buildTradeFingerprint(
  t: Pick<
    Trade,
    'accountId' | 'symbol' | 'side' | 'openTime' | 'closeTime' | 'quantity' | 'entryPrice' | 'exitPrice'
  >
): string {
  const normTime = (raw?: string): string => {
    if (!raw) return '';
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? String(ms) : raw.trim();
  };
  return [
    (t.accountId || '').trim(),
    (t.symbol || '').trim().toUpperCase(),
    t.side || '',
    normTime(t.openTime),
    normTime(t.closeTime),
    String(Number(t.quantity) || 0),
    String(Number(t.entryPrice) || 0),
    t.exitPrice !== undefined && t.exitPrice !== null ? String(Number(t.exitPrice)) : '',
  ].join('|');
}

function parseStrictFinite(raw: string): number | undefined | null {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;
  const direct = Number(trimmed);
  if (Number.isFinite(direct)) return direct;
  // Fall back to parseNumeric for formatted numbers like "1,234.50", guarded by digit check
  if (/^[\s(+-]*[$€£₹]?\s*\d[\d,.\s]*\)?$/.test(trimmed)) {
    const parsed = parseNumeric(trimmed);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

async function readJsonSafe<T>(res: Response): Promise<T | null> {
  const text = await res.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function sha1Hex8(input: string): Promise<string | null> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const bytes = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-1', bytes);
      return Array.from(new Uint8Array(digest).slice(0, 4))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Ignore Web Crypto failure in restricted contexts
  }
  return null;
}

function countDemoAndOtherNonReal(trades: Trade[]): {
  allNonRealCount: number;
  demoCount: number;
  customNonRealCount: number;
} {
  const nonReal = trades.filter((t) => !t.isReal);
  const demoCount = nonReal.filter(
    (t) =>
      t.isDemo === true ||
      (!t.id?.startsWith('imp-') && !t.id?.startsWith('man-') && !t.id?.startsWith('m-'))
  ).length;
  return {
    allNonRealCount: nonReal.length,
    demoCount,
    customNonRealCount: Math.max(0, nonReal.length - demoCount),
  };
}

function makeSimulatedBrokerTrades(broker: BrokerInfo, accountId: string): Trade[] {
  const now = Date.now();
  const pickSymbol =
    broker.assetClasses.includes('Futures')
      ? { sym: 'MNQ', asset: 'Futures' as AssetClass, entry: 21420.5, exit: 21478.25, sl: 21392.0, tp: 21485.0, qty: 2 }
      : broker.assetClasses.includes('Forex')
        ? { sym: 'EURUSD', asset: 'Forex' as AssetClass, entry: 1.0524, exit: 1.0568, sl: 1.0504, tp: 1.0572, qty: 1 }
        : broker.assetClasses.includes('Crypto')
          ? { sym: 'BTCUSD', asset: 'Crypto' as AssetClass, entry: 96420, exit: 97840, sl: 95800, tp: 98100, qty: 0.25 }
          : { sym: 'NVDA', asset: 'Stocks' as AssetClass, entry: 138.4, exit: 142.85, sl: 136.5, tp: 143.5, qty: 100 };

  const spec = getContractSpecs(pickSymbol.sym, pickSymbol.asset);
  const mult = spec.multiplier;
  const fee = pickSymbol.asset === 'Futures' ? 4.2 : 2.5;
  const diff = pickSymbol.exit - pickSymbol.entry;
  const gross1 = Math.round(diff * pickSymbol.qty * mult * 100) / 100;
  const net1 = Math.round((gross1 - fee) * 100) / 100;
  const risk1 = Math.max(50, Math.round(Math.abs(pickSymbol.entry - pickSymbol.sl) * pickSymbol.qty * mult * 100) / 100);
  const r1 = Math.round((net1 / risk1) * 100) / 100;
  const open1 = new Date(now - 3600_000 * 3).toISOString();
  const close1 = new Date(now - 3600_000 * 2).toISOString();

  const uid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const pbId = getState().playbooks[0]?.id;

  const t1: Trade = {
    id: `sync-${uid}-1`,
    accountId,
    symbol: pickSymbol.sym,
    assetClass: pickSymbol.asset,
    side: 'Long',
    status: net1 >= 0 ? 'Win' : 'Loss',
    openTime: open1,
    closeTime: close1,
    durationMinutes: 60,
    entryPrice: pickSymbol.entry,
    exitPrice: pickSymbol.exit,
    avgEntry: pickSymbol.entry,
    avgExit: pickSymbol.exit,
    quantity: pickSymbol.qty,
    commissions: fee,
    fees: 0,
    swap: 0,
    grossPnl: gross1,
    netPnl: net1,
    roiPct: Math.round((net1 / (risk1 * 10)) * 10000) / 100,
    initialRisk: risk1,
    stopLoss: pickSymbol.sl,
    takeProfit: pickSymbol.tp,
    plannedR: Math.round((Math.abs(pickSymbol.tp - pickSymbol.entry) / Math.abs(pickSymbol.entry - pickSymbol.sl)) * 100) / 100,
    realizedR: r1,
    ticks: Math.round((diff / spec.tickSize) * 10) / 10,
    pips: pickSymbol.asset === 'Forex' ? Math.round((diff / spec.pipSize) * 10) / 10 : 0,
    points: Math.round(diff * 100) / 100,
    mae: -Math.round(risk1 * 0.28 * 100) / 100,
    mfe: Math.round(Math.max(gross1 * 1.18, risk1 * 0.9) * 100) / 100,
    maePct: -0.4,
    mfePct: 1.9,
    bestExitPrice: pickSymbol.tp,
    bestExitPnl: Math.round(gross1 * 1.18 * 100) / 100,
    zellaScale: 78,
    executions: [
      { id: `ex-${uid}-a`, timestamp: open1, action: 'Buy', quantity: pickSymbol.qty, price: pickSymbol.entry, fee: fee / 2 },
      { id: `ex-${uid}-b`, timestamp: close1, action: 'Sell', quantity: pickSymbol.qty, price: pickSymbol.exit, fee: fee / 2 },
    ],
    playbookId: pbId,
    setup: 'Opening Drive Continuation',
    mistakes: [],
    tags: ['Auto-Synced', broker.shortName],
    customTags: { Source: [broker.name] },
    rating: 4,
    emotion: 'Focused',
    notes: `Auto-synced execution from ${broker.name}. Clean risk adherence.`,
    attachments: [],
    reviewed: false,
    isBacktest: false,
    contractMultiplier: mult,
    tickSize: spec.tickSize,
    tickValue: spec.tickValue,
    pipSize: spec.pipSize,
    session: deriveMarketSession(open1),
  };

  return [t1];
}

export function openImportModalUI(initialTab: ModalImportTab = 'brokers'): void {
  const state = getState();
  let disposed = false;
  const pendingTimers = new Set<number>();
  let lastConnectionsVersion = getMT5ConnectionsVersion();

  let activeTab: ModalImportTab = initialTab;
  let brokerSearch = '';
  let brokerCategory = 'All';
  let selectedAccountId =
    state.accounts.find((a) => !a.archived)?.id || state.accounts[0]?.id || '';

  // CSV state
  let csvHeaders: string[] = [];
  let csvRows: string[][] = [];
  let csvFilename = '';
  let detectedBroker: DetectedBrokerFormat | null = null;
  let detectionConfidence = 0;
  let mapping: ColumnMapping | null = null;
  let defaultAssetClass: AssetClass = 'Stocks';
  let csvSummaryUpdater: (() => void) | null = null;

  // Manual trade state
  let manualSide: TradeSide = 'Long';
  let manualRating = 4;
  const manualMistakes = new Set<string>();

  // Real MT5 state
  let mt5Mode: 'ea' | 'report' | 'python' = 'ea';
  let mt5PlainKey = '';
  let mt5CreatedConnName = '';
  let mt5ReportBuffer: ArrayBuffer | null = null;
  let mt5ReportBase64 = '';
  let mt5ReportFilename = '';
  let mt5ReportHideDemo = false;
  let mt5ReportTargetKey = ''; // '' = auto/create new, 'conn:<id>', 'acct:<id>'
  let mt5ReportResolvedAccountId = '';
  let mt5ReportAccountName = '';
  let mt5ReportBroker = '';
  let mt5ReportDefaultAccountName = '';
  let mt5ReportDefaultBroker = '';
  let mt5ReportPreview: ReturnType<typeof parseAndConvertMT5Report> | null = null;
  let mt5ReportError = '';
  let mt5PreviewGen = 0;

  const container = h('div', { className: 'flex-col gap-4' });
  const tabsBar = h('div', { className: 'tz-tabs' });
  const contentArea = h('div', { className: 'flex-col gap-4' });

  let unsubscribeStore: () => void = () => {};

  const modal = mountModal({
    title: 'Add & Sync Trades',
    subtitle: 'Connect a real MetaTrader 5 account, sync a broker, upload a CSV, or log manually.',
    size: 'xl',
    body: container,
    onClose: () => {
      disposed = true;
      for (const timerId of pendingTimers) {
        window.clearTimeout(timerId);
      }
      pendingTimers.clear();
      unsubscribeStore();
    },
  });

  unsubscribeStore = subscribe(() => {
    if (disposed) return;
    const accounts = getState().accounts;
    if (!selectedAccountId || !accounts.some((a) => a.id === selectedAccountId)) {
      selectedAccountId = accounts.find((a) => !a.archived)?.id || accounts[0]?.id || '';
    }
    const connVer = getMT5ConnectionsVersion();
    if (connVer !== lastConnectionsVersion) {
      lastConnectionsVersion = connVer;
      if (activeTab === 'mt5') renderMT5Tab();
    }
    if (activeTab === 'csv' && csvHeaders.length > 0 && mapping && csvSummaryUpdater) {
      csvSummaryUpdater();
    }
  });
  void refreshMT5Connections();


  function renderTabs() {
    tabsBar.innerHTML = '';
    const defs: Array<{ id: ModalImportTab; label: string; iconName: string; badge?: string }> = [
      { id: 'mt5', label: 'Real MT5', iconName: 'zap', badge: 'LIVE' },
      { id: 'brokers', label: `Brokers (${state.brokers.length})`, iconName: 'refresh-cw' },
      { id: 'csv', label: 'CSV Upload', iconName: 'upload' },
      { id: 'manual', label: 'Manual Entry', iconName: 'plus-circle' },
    ];
    for (const d of defs) {
      tabsBar.appendChild(
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-tab', activeTab === d.id && 'tz-tab-active'),
            onClick: () => {
              activeTab = d.id;
              renderTabs();
              renderBody();
            },
          },
          icon(d.iconName, 14),
          d.label,
          d.badge ? h('span', { className: 'tz-badge tz-badge-win', style: { fontSize: '9px', padding: '1px 5px' } }, d.badge) : null
        )
      );
    }
  }

  function buildAccountSelect(onChange: (id: string) => void): HTMLSelectElement {
    const accounts = getState().accounts;
    const sel = h(
      'select',
      {
        className: 'tz-select tz-select-sm',
        style: { maxWidth: '250px' },
        disabled: accounts.length === 0,
        onChange: (e: Event) => {
          const val = (e.target as HTMLSelectElement).value;
          selectedAccountId = val;
          onChange(val);
        },
      },
      ...(accounts.length === 0
        ? [h('option', { value: '', selected: true }, 'No accounts available')]
        : accounts.map((a) =>
            h(
              'option',
              { value: a.id, selected: a.id === selectedAccountId },
              `${a.name} (${a.broker})${a.archived ? ' [Archived]' : ''}`
            )
          ))
    );
    return sel;
  }

  function renderBrokersTab() {
    const categories = ['All', 'Futures', 'Stocks & Options', 'Forex & CFD', 'Crypto', 'Prop Firm', 'India Equities'];
    const wrap = h('div', { className: 'flex-col gap-3' });

    const controls = h(
      'div',
      { className: 'flex items-center justify-between flex-wrap gap-2' },
      h(
        'div',
        { className: 'tz-input-wrap', style: { flex: '1', minWidth: '220px', maxWidth: '340px' } },
        h('span', { className: 'tz-input-icon' }, icon('search', 14)),
        h('input', {
          type: 'text',
          className: 'tz-input tz-input-sm',
          placeholder: 'Search brokers (IBKR, Tradovate, FTMO, Zerodha...)',
          value: brokerSearch,
          onInput: (e: Event) => {
            brokerSearch = (e.target as HTMLInputElement).value;
            renderGrid();
          },
        })
      ),
      h(
        'div',
        { className: 'flex items-center gap-2' },
        h('span', { className: 'text-xs text-muted font-medium' }, 'Target Account:'),
        buildAccountSelect(() => {})
      )
    );

    const catRow = h(
      'div',
      { className: 'flex items-center flex-wrap gap-1' },
      ...categories.map((cat) =>
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-chip', brokerCategory === cat && 'tz-chip-active'),
            onClick: () => {
              brokerCategory = cat;
              renderBrokersTabHost();
            },
          },
          cat
        )
      )
    );

    const grid = h('div', {
      className: 'grid',
      style: { gridTemplateColumns: 'repeat(auto-fill, minmax(275px, 1fr))', gap: '12px', maxHeight: '420px', overflowY: 'auto', paddingRight: '4px' },
    });

    function renderGrid() {
      grid.innerHTML = '';
      const q = brokerSearch.trim().toLowerCase();
      const filtered = getState().brokers.filter((b) => {
        if (brokerCategory !== 'All' && b.category !== brokerCategory) return false;
        if (!q) return true;
        return (
          b.name.toLowerCase().includes(q) ||
          b.shortName.toLowerCase().includes(q) ||
          b.category.toLowerCase().includes(q) ||
          b.assetClasses.some((ac) => ac.toLowerCase().includes(q))
        );
      });

      if (filtered.length === 0) {
        grid.appendChild(
          h(
            'div',
            { className: 'tz-empty', style: { gridColumn: '1 / -1' } },
            h('div', { className: 'tz-empty-title' }, 'No matching brokers found'),
            h('div', { className: 'tz-empty-desc' }, 'Try CSV Upload to import trades from any custom spreadsheet format.')
          )
        );
        return;
      }

      for (const b of filtered) {
        const isMT = /metatrader|\bmt5\b|\bmt4\b/i.test(`${b.id} ${b.name} ${b.shortName}`);
        const syncBtn = h(
          'button',
          {
            type: 'button',
            className: clsx('tz-btn tz-btn-sm', isMT ? 'tz-btn-success' : b.syncType === 'CSV Import' ? 'tz-btn-secondary' : 'tz-btn-primary'),
            onClick: () => {
              if (isMT) {
                activeTab = 'mt5';
                renderTabs();
                renderBody();
                return;
              }
              if (b.syncType === 'CSV Import') {
                activeTab = 'csv';
                renderTabs();
                renderBody();
                return;
              }
              const targetAccountId = selectedAccountId;
              if (!targetAccountId) {
                toast('Please create or select a target account first.', 'error');
                return;
              }
              syncBtn.disabled = true;
              syncBtn.innerHTML = '';
              syncBtn.append(icon('refresh-cw', 12), ' Syncing...');
              const timerId = window.setTimeout(() => {
                pendingTimers.delete(timerId);
                if (disposed) return;
                const imported = makeSimulatedBrokerTrades(b, targetAccountId);
                addTradesBulk(imported);
                updateState((s) => {
                  const acct = s.accounts.find((a) => a.id === targetAccountId);
                  if (acct) acct.lastSyncedAt = new Date().toISOString();
                });
                toast(`Synced ${imported.length} new ${imported[0].symbol} trade from ${b.name}`, 'success');
                modal.close();
              }, 700);
              pendingTimers.add(timerId);
            },
          },
          icon(isMT ? 'zap' : b.syncType === 'CSV Import' ? 'upload' : 'refresh-cw', 12),
          isMT ? 'Real MT5 Hub' : b.syncType === 'CSV Import' ? 'Upload CSV' : 'Connect & Sync'
        );

        grid.appendChild(
          h(
            'div',
            { className: 'tz-card', style: { padding: '14px', gap: '10px' } },
            h(
              'div',
              { className: 'flex items-start justify-between gap-2' },
              h(
                'div',
                { className: 'flex items-center gap-2 min-w-0' },
                h(
                  'div',
                  {
                    style: {
                      width: '34px',
                      height: '34px',
                      borderRadius: '8px',
                      background: b.color,
                      color: '#FFFFFF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '11px',
                      fontWeight: '800',
                      flexShrink: '0',
                    },
                  },
                  b.shortName.slice(0, 3).toUpperCase()
                ),
                h(
                  'div',
                  { className: 'min-w-0', style: { flex: '1' } },
                  h(
                    'div',
                    {
                      className: 'font-semibold text-sm',
                      style: { lineHeight: '1.25', wordBreak: 'break-word' },
                    },
                    b.name
                  ),
                  h(
                    'div',
                    { className: 'text-2xs text-muted', style: { lineHeight: '1.3', marginTop: '1px' } },
                    b.category
                  )
                )
              ),
              b.popular
                ? h('span', { className: 'tz-badge tz-badge-brand', style: { flexShrink: '0' } }, 'Popular')
                : null
            ),
            h('p', { className: 'text-xs text-muted', style: { lineHeight: '1.4', flex: '1' } }, b.description),
            h(
              'div',
              { className: 'flex items-center justify-between gap-2', style: { paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' } },
              h(
                'span',
                {
                  className: clsx(
                    'tz-badge',
                    b.syncType === 'Auto-Sync'
                      ? 'tz-badge-win'
                      : b.syncType === 'Both'
                        ? 'tz-badge-info'
                        : 'tz-badge-neutral'
                  ),
                },
                b.syncType
              ),
              syncBtn
            )
          )
        );
      }
    }

    function renderBrokersTabHost() {
      contentArea.innerHTML = '';
      wrap.innerHTML = '';
      wrap.append(controls, catRow, grid);
      contentArea.appendChild(wrap);
      renderGrid();
    }

    renderBrokersTabHost();
  }

  function clearCsvState() {
    csvHeaders = [];
    csvRows = [];
    csvFilename = '';
    detectedBroker = null;
    detectionConfidence = 0;
    mapping = null;
    csvSummaryUpdater = null;
  }

  function processCsvText(text: string, name: string) {
    const parsed = parseCSV(text);
    if (parsed.headers.length === 0 || parsed.rows.length === 0) {
      clearCsvState();
      toast('Could not find valid header & trade rows in that CSV file.', 'error');
      renderCsvTab();
      return;
    }
    csvHeaders = parsed.headers;
    csvRows = parsed.rows;
    csvFilename = name;
    const det = detectBrokerFormat(csvHeaders);
    detectedBroker = det.broker;
    detectionConfidence = det.confidence;
    mapping = { ...det.suggestedMapping };
    renderCsvTab();
  }

  function handleCsvFile(file: File) {
    if (file.size === 0) {
      clearCsvState();
      toast('The selected CSV file is empty.', 'error');
      renderCsvTab();
      return;
    }
    if (file.size > MAX_MT5_REPORT_BYTES) {
      clearCsvState();
      toast(`CSV file exceeds the 10 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`, 'error');
      renderCsvTab();
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => {
      if (disposed) return;
      clearCsvState();
      toast('Failed to read the selected CSV file.', 'error');
      renderCsvTab();
    };
    reader.onload = () => {
      if (disposed) return;
      try {
        const buf = reader.result as ArrayBuffer;
        const decoded = decodeBufferToText(buf);
        processCsvText(decoded, file.name);
      } catch (err) {
        clearCsvState();
        toast(err instanceof Error ? err.message : 'Failed to decode CSV file.', 'error');
        renderCsvTab();
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function getMissingCsvMappings(m: ColumnMapping): string[] {
    const missing: string[] = [];
    if (m.symbol < 0) missing.push('Symbol');
    if (m.quantity < 0) missing.push('Qty');
    if (m.entryPrice < 0) missing.push('Entry Price');
    return missing;
  }

  function partitionCsvTrades(
    m: ColumnMapping,
    accountId: string
  ): { newTrades: Trade[]; skippedDupes: number; totalMapped: number } {
    const mapped = mapCSVRowsToTrades(
      csvHeaders,
      csvRows,
      m,
      accountId,
      defaultAssetClass,
      getState().settings.breakevenThreshold
    );
    const seen = new Set(getState().trades.map(buildTradeFingerprint));
    const newTrades: Trade[] = [];
    let skippedDupes = 0;
    for (const trade of mapped) {
      const fp = buildTradeFingerprint(trade);
      if (seen.has(fp)) {
        skippedDupes += 1;
        continue;
      }
      seen.add(fp);
      newTrades.push(trade);
    }
    return { newTrades, skippedDupes, totalMapped: mapped.length };
  }

  function renderCsvTab() {
    contentArea.innerHTML = '';
    csvSummaryUpdater = null;
    const sampleFormats: DetectedBrokerFormat[] = ['Generic', 'IBKR', 'Tradovate', 'NinjaTrader', 'MT4/MT5', 'Zerodha'];

    const fileInput = h('input', {
      type: 'file',
      accept: '.csv,.txt,.tsv',
      style: { display: 'none' },
      onChange: (e: Event) => {
        const input = e.target as HTMLInputElement;
        const file = input.files?.[0];
        input.value = '';
        if (!file) return;
        handleCsvFile(file);
      },
    });

    const dropzone = h(
      'div',
      {
        style: {
          border: '2px dashed var(--border-strong)',
          borderRadius: 'var(--radius-lg)',
          padding: '24px',
          textAlign: 'center',
          background: 'var(--bg-subtle)',
          cursor: 'pointer',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '8px',
        },
        onClick: () => fileInput.click(),
        onDragOver: (e: Event) => {
          e.preventDefault();
          dropzone.style.borderColor = 'var(--brand)';
          dropzone.style.background = 'var(--brand-soft)';
        },
        onDragLeave: () => {
          dropzone.style.borderColor = 'var(--border-strong)';
          dropzone.style.background = 'var(--bg-subtle)';
        },
        onDrop: (e: Event) => {
          e.preventDefault();
          dropzone.style.borderColor = 'var(--border-strong)';
          dropzone.style.background = 'var(--bg-subtle)';
          const file = (e as DragEvent).dataTransfer?.files?.[0];
          if (!file) return;
          handleCsvFile(file);
        },
      },
      fileInput,
      h(
        'div',
        { className: 'tz-kpi-icon', style: { width: '44px', height: '44px', background: 'var(--brand-soft)', color: 'var(--brand-text)' } },
        icon('upload', 20)
      ),
      h('div', { className: 'font-semibold text-sm' }, csvFilename ? `Loaded: ${csvFilename} (${csvRows.length} rows)` : 'Drop your broker CSV file here, or click to browse'),
      h('div', { className: 'text-xs text-muted' }, 'Auto-detects Generic, IBKR, Tradovate, NinjaTrader, MT4/MT5, Webull, Robinhood & Zerodha Console exports (supports UTF-8 & UTF-16).')
    );

    const sampleRow = h(
      'div',
      { className: 'flex items-center justify-between flex-wrap gap-2' },
      h(
        'div',
        { className: 'flex items-center flex-wrap gap-1' },
        h('span', { className: 'text-xs text-muted font-medium' }, 'Sample templates:'),
        ...sampleFormats.map((fmt) =>
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              onClick: () => downloadFile(`sample-${fmt.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.csv`, getSampleCSV(fmt), 'text/csv'),
            },
            icon('download', 12),
            fmt
          )
        )
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-ghost tz-btn-sm text-brand',
          onClick: () => processCsvText(getSampleCSV('Tradovate'), 'demo-tradovate-export.csv'),
        },
        icon('zap', 12),
        'Load Sample CSV Preview'
      )
    );

    contentArea.append(dropzone, sampleRow);

    if (csvHeaders.length > 0 && mapping) {
      const m = mapping;
      const mapFields: Array<{ key: keyof ColumnMapping; label: string }> = [
        { key: 'symbol', label: 'Symbol *' },
        { key: 'side', label: 'Side' },
        { key: 'quantity', label: 'Qty *' },
        { key: 'entryPrice', label: 'Entry Price *' },
        { key: 'exitPrice', label: 'Exit Price' },
        { key: 'openTime', label: 'Open Time' },
        { key: 'closeTime', label: 'Close Time' },
        { key: 'pnl', label: 'Net/Gross P&L' },
        { key: 'commissions', label: 'Commissions' },
        { key: 'assetClass', label: 'Asset Class' },
      ];

      const summaryAlert = h('div', { className: 'tz-alert tz-alert-info flex items-center justify-between flex-wrap gap-2' });
      const summaryLeft = h('div', { className: 'flex items-center gap-2' });
      const assetSelectEl = h(
        'select',
        {
          className: 'tz-select tz-select-sm',
          style: { width: '130px' },
          onChange: (e: Event) => {
            defaultAssetClass = (e.target as HTMLSelectElement).value as AssetClass;
            updateSummary();
          },
        },
        ...(['Stocks', 'Futures', 'Options', 'Forex', 'Crypto'] as AssetClass[]).map((ac) =>
          h('option', { value: ac, selected: ac === defaultAssetClass }, ac)
        )
      );
      const accountSelectEl = buildAccountSelect(() => updateSummary());
      const rightControls = h('div', { className: 'flex items-center gap-2' }, assetSelectEl, accountSelectEl);
      summaryAlert.append(summaryLeft, rightControls);

      const importBtn = h('button', {
        type: 'button',
        className: 'tz-btn tz-btn-primary',
        onClick: () => {
          if (!selectedAccountId) {
            toast('Please create or select a target account first.', 'error');
            return;
          }
          const missing = getMissingCsvMappings(m);
          if (missing.length > 0) {
            toast(`Map required column(s) first: ${missing.join(', ')}.`, 'error');
            return;
          }
          const { newTrades, skippedDupes, totalMapped } = partitionCsvTrades(m, selectedAccountId);
          if (totalMapped === 0) {
            toast('No valid trades could be parsed with this column mapping.', 'error');
            return;
          }
          if (newTrades.length === 0) {
            toast(`All ${skippedDupes} parsed trade(s) already exist in this account (0 imported).`, 'warning');
            return;
          }
          addTradesBulk(newTrades);
          const dupeMsg = skippedDupes > 0 ? ` (${skippedDupes} duplicate${skippedDupes === 1 ? '' : 's'} skipped)` : '';
          toast(`Imported ${newTrades.length} trade(s) from ${csvFilename || 'CSV'}${dupeMsg}.`, 'success');
          modal.close();
        },
      });

      const updateSummary = () => {
        const missing = getMissingCsvMappings(m);
        summaryAlert.className = clsx(
          'tz-alert flex items-center justify-between flex-wrap gap-2',
          missing.length > 0 ? 'tz-alert-warn' : 'tz-alert-info'
        );

        summaryLeft.innerHTML = '';
        if (missing.length > 0) {
          summaryLeft.append(
            icon('alert-triangle', 15),
            `Missing required mapping: ${missing.join(', ')} — ${csvRows.length} CSV rows loaded`
          );
          importBtn.disabled = true;
          importBtn.innerHTML = '';
          importBtn.append(icon('upload', 15), 'Map Required Columns');
        } else {
          const { newTrades, skippedDupes, totalMapped } = selectedAccountId
            ? partitionCsvTrades(m, selectedAccountId)
            : { newTrades: [], skippedDupes: 0, totalMapped: 0 };
          summaryLeft.append(
            icon('check-circle', 15),
            !selectedAccountId
              ? 'Select or create a target account to import.'
              : `Detected: ${detectedBroker || 'Generic'} (${Math.round(detectionConfidence * 100)}%) — ${totalMapped} mapped (${newTrades.length} new${skippedDupes > 0 ? `, ${skippedDupes} dupes skipped` : ''})`
          );
          importBtn.disabled = !selectedAccountId || newTrades.length === 0;
          importBtn.innerHTML = '';
          importBtn.append(
            icon('upload', 15),
            `Import ${newTrades.length} New Trade${newTrades.length === 1 ? '' : 's'}${skippedDupes > 0 ? ` (${skippedDupes} skipped)` : ''}`
          );
        }
      };

      csvSummaryUpdater = updateSummary;

      const mappingGrid = h(
        'div',
        { className: 'grid', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '8px' } },
        ...mapFields.map((f) =>
          h(
            'div',
            { className: 'tz-field' },
            h('label', { className: 'tz-label' }, f.label),
            h(
              'select',
              {
                className: 'tz-select tz-select-sm',
                onChange: (e: Event) => {
                  m[f.key] = Number((e.target as HTMLSelectElement).value);
                  updateSummary();
                },
              },
              h('option', { value: '-1', selected: m[f.key] === -1 }, '— Skip —'),
              ...csvHeaders.map((hdr, idx) =>
                h('option', { value: String(idx), selected: m[f.key] === idx }, hdr)
              )
            )
          )
        )
      );

      const previewRows = csvRows.slice(0, 5);
      const previewTable = h(
        'div',
        { className: 'tz-table-wrap', style: { maxHeight: '190px' } },
        h(
          'table',
          { className: 'tz-table tz-table-compact' },
          h(
            'thead',
            null,
            h('tr', null, ...csvHeaders.slice(0, 8).map((hdr) => h('th', null, hdr)))
          ),
          h(
            'tbody',
            null,
            ...previewRows.map((r) =>
              h('tr', null, ...csvHeaders.slice(0, 8).map((_, i) => h('td', null, r[i] ?? '')))
            )
          )
        )
      );

      updateSummary();
      contentArea.append(
        summaryAlert,
        mappingGrid,
        previewTable,
        h('div', { className: 'flex justify-end gap-2' }, importBtn)
      );
    }
  }

  function renderManualTab() {
    contentArea.innerHTML = '';
    const nowLocal = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const toLocalInput = (d: Date) =>
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

    const openDefault = new Date(nowLocal.getTime() - 45 * 60000);
    const defaultCommRaw = Number(getState().settings.commissionPerContract);
    const defaultComm = Number.isFinite(defaultCommRaw) && defaultCommRaw >= 0 ? defaultCommRaw : 0;

    const symbolInput = h('input', { type: 'text', className: 'tz-input', value: 'NQ', placeholder: 'NQ, AAPL, EURUSD...' });
    const assetSelect = h(
      'select',
      { className: 'tz-select' },
      ...(['Futures', 'Stocks', 'Options', 'Forex', 'Crypto'] as AssetClass[]).map((ac) =>
        h('option', { value: ac }, ac)
      )
    );
    const qtyInput = h('input', { type: 'number', className: 'tz-input num', value: '1', min: '0.000001', step: 'any' });
    const entryInput = h('input', { type: 'number', className: 'tz-input num', value: '21450', min: '0.000001', step: 'any' });
    const exitInput = h('input', { type: 'number', className: 'tz-input num', value: '21485', min: '0', step: 'any', placeholder: 'Leave blank if Open (0 allowed)' });
    const slInput = h('input', { type: 'number', className: 'tz-input num', value: '21430', min: '0.000001', step: 'any', placeholder: 'Optional' });
    const tpInput = h('input', { type: 'number', className: 'tz-input num', value: '21495', min: '0.000001', step: 'any', placeholder: 'Optional' });
    const commInput = h('input', { type: 'number', className: 'tz-input num', value: String(defaultComm), min: '0', step: '0.01' });
    const feesInput = h('input', { type: 'number', className: 'tz-input num', value: '0', min: '0', step: '0.01' });
    const openTimeInput = h('input', { type: 'datetime-local', className: 'tz-input', value: toLocalInput(openDefault) });
    const closeTimeInput = h('input', { type: 'datetime-local', className: 'tz-input', value: toLocalInput(nowLocal) });
    const setupInput = h('input', { type: 'text', className: 'tz-input', placeholder: 'e.g. Opening Range Breakout' });
    const playbookSelect = h(
      'select',
      { className: 'tz-select' },
      h('option', { value: '' }, '— None —'),
      ...getState().playbooks.map((pb) => h('option', { value: pb.id }, `${pb.emoji} ${pb.name}`))
    );
    const emotionSelect = h(
      'select',
      { className: 'tz-select' },
      ...EMOTION_OPTIONS.map((em) => h('option', { value: em }, em))
    );
    const notesInput = h('textarea', { className: 'tz-textarea', placeholder: 'Thesis, execution notes, and lessons learned...' });

    const previewStrip = h('div', {
      className: 'tz-card',
      style: { padding: '12px 16px', background: 'var(--bg-subtle)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' },
    });

    function computeNumbers() {
      const errors: string[] = [];
      const sym = symbolInput.value.trim().toUpperCase();
      if (!sym) errors.push('Symbol is required.');

      const asset = assetSelect.value as AssetClass;
      const qtyRaw = parseStrictFinite(qtyInput.value);
      const entryRaw = parseStrictFinite(entryInput.value);
      const exitRaw = parseStrictFinite(exitInput.value);
      const slRaw = parseStrictFinite(slInput.value);
      const tpRaw = parseStrictFinite(tpInput.value);
      const commRaw = parseStrictFinite(commInput.value);
      const feesRaw = parseStrictFinite(feesInput.value);

      if (qtyRaw === undefined || qtyRaw === null || qtyRaw <= 0) {
        errors.push('Quantity must be greater than 0.');
      }
      if (entryRaw === undefined || entryRaw === null || entryRaw <= 0) {
        errors.push('Entry price must be greater than 0.');
      }
      if (exitRaw === null || (exitRaw !== undefined && exitRaw < 0)) {
        errors.push('Exit price must be 0 or greater (or blank for Open).');
      }
      if (slRaw === null || (slRaw !== undefined && slRaw <= 0)) {
        errors.push('Stop loss must be greater than 0 (or blank).');
      }
      if (tpRaw === null || (tpRaw !== undefined && tpRaw <= 0)) {
        errors.push('Take profit must be greater than 0 (or blank).');
      }
      if (commRaw === null || (commRaw !== undefined && commRaw < 0)) {
        errors.push('Commissions must be 0 or greater.');
      }
      if (feesRaw === null || (feesRaw !== undefined && feesRaw < 0)) {
        errors.push('Fees must be 0 or greater.');
      }

      const qty = typeof qtyRaw === 'number' && qtyRaw > 0 ? qtyRaw : 0;
      const entry = typeof entryRaw === 'number' && entryRaw > 0 ? entryRaw : 0;
      const exit = typeof exitRaw === 'number' && exitRaw >= 0 ? exitRaw : undefined;
      const sl = typeof slRaw === 'number' && slRaw > 0 ? slRaw : undefined;
      const tp = typeof tpRaw === 'number' && tpRaw > 0 ? tpRaw : undefined;
      const comm = typeof commRaw === 'number' && commRaw >= 0 ? commRaw : 0;
      const fees = typeof feesRaw === 'number' && feesRaw >= 0 ? feesRaw : 0;

      const spec = getContractSpecs(sym, asset);
      const mult = spec.multiplier;
      const dir = manualSide === 'Long' ? 1 : -1;
      const grossPnl =
        exit !== undefined && qty > 0 && entry > 0
          ? Math.round((exit - entry) * dir * qty * mult * 100) / 100
          : 0;
      const netPnl = exit !== undefined && qty > 0 && entry > 0 ? Math.round((grossPnl - comm - fees) * 100) / 100 : 0;
      const rawRisk =
        sl !== undefined && entry > 0 && qty > 0
          ? Math.abs(entry - sl) * qty * mult
          : Math.max(Math.abs(grossPnl) * 0.5, 100);
      const initialRisk = Math.max(0.01, Math.round(rawRisk * 100) / 100);
      const realizedR = exit !== undefined && initialRisk > 0 ? Math.round((netPnl / initialRisk) * 100) / 100 : 0;
      const plannedR =
        sl !== undefined && tp !== undefined && entry > 0 && Math.abs(entry - sl) > 0
          ? Math.round((Math.abs(tp - entry) / Math.abs(entry - sl)) * 100) / 100
          : 2;
      const beThresh = getState().settings.breakevenThreshold;
      const status: TradeStatus =
        exit === undefined
          ? 'Open'
          : Math.abs(netPnl) <= beThresh
            ? 'Breakeven'
            : netPnl > 0
              ? 'Win'
              : 'Loss';
      return { sym, asset, qty, entry, exit, sl, tp, comm, fees, spec, mult, dir, grossPnl, netPnl, initialRisk, realizedR, plannedR, status, errors };
    }

    function updatePreview() {
      const c = computeNumbers();
      const acct = getState().accounts.find((a) => a.id === selectedAccountId);
      const cur = acct?.currency || getState().settings.currency || 'USD';
      previewStrip.innerHTML = '';
      if (c.errors.length > 0) {
        previewStrip.append(
          h('div', { className: 'flex items-center gap-2 text-xs text-loss' }, icon('alert-triangle', 14), c.errors[0]),
          h('span', { className: 'text-2xs text-muted' }, `Multiplier: ${c.mult}× · Tick: ${c.spec.tickSize}${c.asset === 'Forex' ? ` · Pip: ${c.spec.pipSize}` : ''}`)
        );
        return;
      }
      const badgeCls =
        c.status === 'Win'
          ? 'tz-badge-win'
          : c.status === 'Loss'
            ? 'tz-badge-loss'
            : c.status === 'Open'
              ? 'tz-badge-open'
              : 'tz-badge-be';
      previewStrip.append(
        h(
          'div',
          { className: 'flex items-center gap-2' },
          h('span', { className: clsx('tz-badge', badgeCls) }, c.status),
          h('span', { className: 'text-xs text-muted' }, `Multiplier: ${c.mult}× · Tick: ${c.spec.tickSize}${c.asset === 'Forex' ? ` · Pip: ${c.spec.pipSize}` : ''}`)
        ),
        h(
          'div',
          { className: 'flex items-center gap-5 flex-wrap num text-xs' },
          h('div', null, h('span', { className: 'text-muted' }, 'Gross: '), h('strong', null, formatNativeCurrency(c.grossPnl, cur, { signed: true }))),
          h('div', null, h('span', { className: 'text-muted' }, 'Net P&L: '), h('strong', { className: c.netPnl >= 0 ? 'text-profit' : 'text-loss' }, formatNativeCurrency(c.netPnl, cur, { signed: true }))),
          h('div', null, h('span', { className: 'text-muted' }, 'Risk: '), h('strong', null, formatNativeCurrency(c.initialRisk, cur, { signed: false }))),
          h('div', null, h('span', { className: 'text-muted' }, 'Realized R: '), h('strong', { className: c.realizedR >= 0 ? 'text-profit' : 'text-loss' }, `${c.realizedR >= 0 ? '+' : ''}${c.realizedR.toFixed(2)}R`))
        )
      );
    }

    const sideSeg = h('div', { className: 'tz-segmented' });
    const renderSide = () => {
      sideSeg.innerHTML = '';
      for (const sd of ['Long', 'Short'] as TradeSide[]) {
        sideSeg.appendChild(
          h(
            'button',
            {
              type: 'button',
              className: clsx(manualSide === sd && 'active'),
              onClick: () => {
                manualSide = sd;
                renderSide();
                updatePreview();
              },
            },
            sd === 'Long' ? '▲ Long' : '▼ Short'
          )
        );
      }
    };
    renderSide();

    const starsWrap = h('div', { className: 'flex items-center gap-1' });
    const renderStars = () => {
      starsWrap.innerHTML = '';
      for (let i = 1; i <= 5; i++) {
        starsWrap.appendChild(
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
              style: { color: i <= manualRating ? 'var(--warning)' : 'var(--text-subtle)' },
              onClick: () => {
                manualRating = i;
                renderStars();
              },
            },
            '★'
          )
        );
      }
    };
    renderStars();

    const mistakesWrap = h('div', { className: 'flex flex-wrap gap-1' });
    for (const mk of MISTAKE_OPTIONS) {
      const chip = h(
        'button',
        {
          type: 'button',
          className: clsx('tz-chip', manualMistakes.has(mk) && 'tz-chip-active'),
          onClick: () => {
            if (manualMistakes.has(mk)) manualMistakes.delete(mk);
            else manualMistakes.add(mk);
            chip.className = clsx('tz-chip', manualMistakes.has(mk) && 'tz-chip-active');
          },
        },
        mk
      );
      mistakesWrap.appendChild(chip);
    }

    for (const el of [symbolInput, assetSelect, qtyInput, entryInput, exitInput, slInput, tpInput, commInput, feesInput]) {
      el.addEventListener('input', updatePreview);
      el.addEventListener('change', updatePreview);
    }

    const form = h(
      'div',
      { className: 'flex-col gap-3' },
      previewStrip,
      h(
        'div',
        { className: 'tz-manual-grid' },
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Account'), buildAccountSelect(() => updatePreview())),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Symbol *'), symbolInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Asset Class'), assetSelect),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Direction'), sideSeg),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Quantity *'), qtyInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Entry Price *'), entryInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Exit Price (blank=Open)'), exitInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Stop Loss'), slInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Take Profit'), tpInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Open Time'), openTimeInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Close Time'), closeTimeInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Commissions'), commInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Fees'), feesInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Playbook'), playbookSelect),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Setup Tag'), setupInput),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Emotion'), emotionSelect)
      ),
      h(
        'div',
        { className: 'flex items-center justify-between flex-wrap gap-3' },
        h('div', { className: 'tz-field', style: { flex: '1', minWidth: '240px' } }, h('label', { className: 'tz-label' }, 'Mistakes'), mistakesWrap),
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Execution Rating'), starsWrap)
      ),
      h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Notes / Thesis'), notesInput),
      h(
        'div',
        { className: 'flex justify-end gap-2', style: { paddingTop: '8px' } },
        h(
          'button',
          { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() },
          'Cancel'
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: () => {
              if (!selectedAccountId) {
                toast('Please create or select a target account first.', 'error');
                return;
              }
              const c = computeNumbers();
              if (c.errors.length > 0) {
                toast(c.errors[0], 'error');
                return;
              }

              const openMs = openTimeInput.value.trim() ? Date.parse(openTimeInput.value) : Date.now();
              if (!Number.isFinite(openMs)) {
                toast('Please enter a valid open date/time.', 'error');
                return;
              }
              const openIso = new Date(openMs).toISOString();

              let closeMs: number | undefined;
              let closeIso: string | undefined;
              if (c.exit !== undefined) {
                closeMs = closeTimeInput.value.trim() ? Date.parse(closeTimeInput.value) : Date.now();
                if (!Number.isFinite(closeMs)) {
                  toast('Please enter a valid close date/time.', 'error');
                  return;
                }
                if (closeMs < openMs) {
                  toast('Close time cannot be earlier than open time.', 'error');
                  return;
                }
                closeIso = new Date(closeMs).toISOString();
              }

              const dur = closeMs !== undefined ? Math.max(1, Math.round((closeMs - openMs) / 60000)) : 0;
              const acct = getState().accounts.find((a) => a.id === selectedAccountId);
              const acctBal =
                acct && Number.isFinite(acct.initialBalance) && acct.initialBalance > 0
                  ? acct.initialBalance
                  : 0;
              const pctOf = (amount: number) =>
                acctBal > 0 ? Math.round((amount / acctBal) * 10000) / 100 : 0;

              const uid = `man-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
              const mae = c.exit !== undefined ? -Math.round(Math.max(c.initialRisk * 0.35, c.netPnl < 0 ? Math.abs(c.netPnl) * 1.15 : 0) * 100) / 100 : 0;
              const mfe = c.exit !== undefined ? Math.round(Math.max(c.grossPnl > 0 ? c.grossPnl * 1.2 : c.initialRisk * 0.4, 0) * 100) / 100 : 0;
              const span = mfe - mae;
              const scale = span > 0 ? Math.max(0, Math.min(100, Math.round(((c.netPnl - mae) / span) * 100))) : 50;

              const priceDiff = c.exit !== undefined ? (c.exit - c.entry) * c.dir : 0;
              const ticks =
                c.exit !== undefined && c.spec.tickSize > 0
                  ? Math.round((priceDiff / c.spec.tickSize) * 10) / 10
                  : 0;
              const pips =
                c.asset === 'Forex' && c.exit !== undefined && c.spec.pipSize > 0
                  ? Math.round((priceDiff / c.spec.pipSize) * 10) / 10
                  : 0;
              const points =
                c.exit !== undefined
                  ? c.asset === 'Forex'
                    ? Math.round(priceDiff * 100000) / 100000
                    : Math.round(priceDiff * 100) / 100
                  : 0;

              const trade: Trade = {
                id: uid,
                accountId: selectedAccountId,
                symbol: c.sym,
                assetClass: c.asset,
                side: manualSide,
                status: c.status,
                openTime: openIso,
                closeTime: closeIso,
                durationMinutes: dur,
                entryPrice: c.entry,
                exitPrice: c.exit,
                avgEntry: c.entry,
                avgExit: c.exit,
                quantity: c.qty,
                commissions: c.comm,
                fees: c.fees,
                swap: 0,
                grossPnl: c.grossPnl,
                netPnl: c.netPnl,
                roiPct: pctOf(c.netPnl),
                initialRisk: c.initialRisk,
                stopLoss: c.sl,
                takeProfit: c.tp,
                plannedR: c.plannedR,
                realizedR: c.realizedR,
                ticks,
                pips,
                points,
                mae,
                mfe,
                maePct: pctOf(mae),
                mfePct: pctOf(mfe),
                bestExitPrice: c.tp ?? c.exit ?? c.entry,
                bestExitPnl: mfe,
                zellaScale: scale,
                executions: [
                  {
                    id: `ex-${uid}-1`,
                    timestamp: openIso,
                    action: manualSide === 'Long' ? 'Buy' : 'Sell',
                    quantity: c.qty,
                    price: c.entry,
                    fee: c.comm / 2,
                  },
                  ...(closeIso && c.exit !== undefined
                    ? [
                        {
                          id: `ex-${uid}-2`,
                          timestamp: closeIso,
                          action: (manualSide === 'Long' ? 'Sell' : 'Buy') as 'Buy' | 'Sell',
                          quantity: c.qty,
                          price: c.exit,
                          fee: c.comm / 2,
                        },
                      ]
                    : []),
                ],
                playbookId: playbookSelect.value || undefined,
                setup: setupInput.value.trim() || undefined,
                mistakes: Array.from(manualMistakes),
                tags: ['Manual'],
                customTags: {},
                rating: manualRating as 1 | 2 | 3 | 4 | 5,
                emotion: emotionSelect.value,
                notes: notesInput.value.trim(),
                attachments: [],
                reviewed: false,
                isBacktest: false,
                contractMultiplier: c.mult,
                tickSize: c.spec.tickSize,
                tickValue: c.spec.tickValue,
                pipSize: c.spec.pipSize,
                session: deriveMarketSession(openIso),
              };

              addTrade(trade);
              toast(`Added ${trade.symbol} ${trade.side} (${trade.status}) to journal.`, 'success');
              modal.close();
            },
          },
          icon('check', 15),
          'Save Trade'
        )
      )
    );

    contentArea.appendChild(form);
    updatePreview();
  }

  function arrayBufferToBase64(buf: ArrayBuffer): string {
    const bytes = new Uint8Array(buf);
    const chunk = 0x4000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)));
    }
    return btoa(binary);
  }

  function renderMT5Tab() {
    contentArea.innerHTML = '';
    const origin = window.location.origin;
    const syncEndpoint = `${origin}/api/mt5/sync`;
    const conns = getMT5Connections();

    const modeSeg = h(
      'div',
      { className: 'tz-segmented' },
      ...([
        { id: 'ea', label: 'EA Auto-Sync (Recommended)' },
        { id: 'report', label: 'Upload Report (.htm / .csv)' },
        { id: 'python', label: 'Python Bridge (Windows)' },
      ] as const).map((m) =>
        h(
          'button',
          {
            type: 'button',
            className: clsx(mt5Mode === m.id && 'active'),
            onClick: () => {
              mt5Mode = m.id;
              renderMT5Tab();
            },
          },
          m.label
        )
      )
    );

    const downloadBar = h(
      'div',
      { className: 'flex items-center flex-wrap gap-2' },
      h('span', { className: 'text-xs text-muted font-medium' }, 'Bridge Downloads:'),
      h(
        'a',
        { className: 'tz-btn tz-btn-secondary tz-btn-sm', href: '/api/mt5/downloads/TradeZellaBridge.mq5', download: 'TradeZellaBridge.mq5' },
        icon('download', 12),
        'TradeZellaBridge.mq5'
      ),
      h(
        'a',
        { className: 'tz-btn tz-btn-secondary tz-btn-sm', href: '/api/mt5/downloads/mt5_local_sync.py', download: 'mt5_local_sync.py' },
        icon('download', 12),
        'mt5_local_sync.py'
      ),
      h(
        'a',
        { className: 'tz-btn tz-btn-ghost tz-btn-sm', href: '/api/mt5/downloads/README.md', download: 'README.md' },
        icon('file-text', 12),
        'Setup Guide'
      )
    );

    const topBar = h(
      'div',
      { className: 'flex items-center justify-between flex-wrap gap-2' },
      modeSeg,
      h(
        'span',
        { className: clsx('tz-badge', conns.some((c) => c.liveState === 'connected') ? 'tz-badge-win tz-badge-dot' : 'tz-badge-neutral') },
        conns.length === 0
          ? 'No Bridges Yet'
          : `${conns.filter((c) => c.liveState === 'connected').length} / ${conns.length} Live`
      )
    );

    contentArea.append(topBar);

    if (mt5Mode === 'ea') {
      const nameInput = h('input', { type: 'text', className: 'tz-input tz-input-sm', placeholder: 'e.g. IC Markets Live #123456', value: mt5CreatedConnName || 'MT5 Live Account' });
      const brokerInput = h('input', { type: 'text', className: 'tz-input tz-input-sm', placeholder: 'IC Markets, Exness, FTMO, Pepperstone...', value: 'MetaTrader 5' });
      const curSelect = h(
        'select',
        { className: 'tz-select tz-select-sm' },
        ...(['USD', 'EUR', 'GBP', 'INR'] as const).map((c) => h('option', { value: c }, c))
      );
      const balInput = h('input', { type: 'number', className: 'tz-input tz-input-sm num', value: '10000', min: '0', step: '100' });

      const createBtn = h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-primary tz-btn-sm',
          onClick: async () => {
            const reqName = nameInput.value.trim() || 'MT5 Live Account';
            const reqBroker = brokerInput.value.trim() || 'MetaTrader 5';
            const reqCur = curSelect.value;
            const balParsed = parseStrictFinite(balInput.value);
            if (balParsed === null || (balParsed !== undefined && balParsed < 0)) {
              toast('Initial balance must be a number of 0 or greater.', 'error');
              return;
            }
            const reqInitialBalance = balParsed !== undefined ? balParsed : 0;

            createBtn.disabled = true;
            try {
              const res = await fetch('/api/mt5/connections', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  name: reqName,
                  broker: reqBroker,
                  currency: reqCur,
                  initialBalance: reqInitialBalance,
                  source: 'ea',
                }),
              });
              const data = await readJsonSafe<{ ok?: boolean; apiKey?: string; connection?: { name: string }; error?: string }>(res);
              if (!res.ok) {
                throw new Error(data?.error || `HTTP ${res.status} ${res.statusText}`);
              }
              if (!data?.apiKey) {
                throw new Error(data?.error || `Invalid server response (HTTP ${res.status} ${res.statusText})`);
              }
              mt5PlainKey = data.apiKey;
              mt5CreatedConnName = data.connection?.name || reqName;

              if (disposed) {
                const copied = await copyToClipboard(data.apiKey);
                toast(
                  copied
                    ? `Sync API Key created for "${mt5CreatedConnName}" and copied to clipboard (shown once).`
                    : `Sync API Key created for "${mt5CreatedConnName}": ${data.apiKey} (save it now — shown once).`,
                  'warning',
                  10000
                );
                await reloadStateFromServer();
                await refreshMT5Connections();
                return;
              }

              await reloadStateFromServer();
              await refreshMT5Connections();
              if (!disposed) {
                toast('Sync API Key generated! Copy it now — it is only shown once.', 'success');
                renderMT5Tab();
              } else {
                const copied = await copyToClipboard(data.apiKey);
                toast(
                  copied
                    ? `Sync API Key created for "${mt5CreatedConnName}" and copied to clipboard (shown once).`
                    : `Sync API Key created for "${mt5CreatedConnName}": ${data.apiKey} (save it now — shown once).`,
                  'warning',
                  10000
                );
              }
            } catch (err) {
              toast(err instanceof Error ? err.message : 'Failed to create MT5 bridge', 'error');
              if (!disposed) createBtn.disabled = false;
            }
          },
        },
        icon('zap', 13),
        'Generate Sync Key'
      );

      const curlCmd = `curl -X POST "${syncEndpoint}" -H "Content-Type: application/json" -H "X-MT5-Key: ${mt5PlainKey || 'YOUR_SYNC_KEY'}" -d '{"source":"ea","account":{"login":123456,"company":"Demo","balance":10000,"equity":10000,"currency":"USD"},"deals":[],"positions":[]}'`;

      const eaNodes: Array<Node | null> = [
        h(
          'div',
          { className: 'tz-card', style: { padding: '16px', gap: '12px' } },
          h(
            'div',
            { className: 'flex items-center justify-between flex-wrap gap-2' },
            h('div', { className: 'font-semibold text-sm' }, '1. Create a Live Sync Connection & API Key'),
            h('span', { className: 'tz-badge tz-badge-info' }, 'No MT5 password required')
          ),
          h(
            'div',
            { className: 'tz-manual-grid' },
            h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Account Name'), nameInput),
            h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Broker / Prop Firm'), brokerInput),
            h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Currency'), curSelect),
            h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Initial Balance'), balInput)
          ),
          h('div', { className: 'flex justify-end' }, createBtn)
        ),
        mt5PlainKey
          ? h(
              'div',
              { className: 'tz-alert tz-alert-warn flex-col', style: { gap: '8px' } },
              h(
                'div',
                { className: 'flex items-center justify-between w-full gap-2 flex-wrap' },
                h('strong', { className: 'text-sm' }, `Sync Key for "${mt5CreatedConnName}" (shown ONCE — store safely):`),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-secondary tz-btn-sm',
                    onClick: async () => {
                      const ok = await copyToClipboard(mt5PlainKey);
                      toast(ok ? 'MT5 Sync Key copied!' : 'Copy failed.', ok ? 'success' : 'error');
                    },
                  },
                  icon('copy', 12),
                  'Copy Key'
                )
              ),
              h('code', { className: 'mono text-xs', style: { padding: '8px 10px', borderRadius: '6px', background: 'var(--bg-surface)', border: '1px solid var(--border)', wordBreak: 'break-all' } }, mt5PlainKey)
            )
          : null,
        h(
          'div',
          { className: 'tz-card', style: { padding: '16px', gap: '10px', background: 'var(--bg-subtle)' } },
          h(
            'div',
            { className: 'flex items-center justify-between flex-wrap gap-2' },
            h('span', { className: 'text-xs font-semibold' }, 'Endpoint URL (paste into InpServerUrl)'),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-secondary tz-btn-sm',
                onClick: async () => {
                  const ok = await copyToClipboard(syncEndpoint);
                  toast(ok ? 'Endpoint URL copied!' : 'Copy failed.', ok ? 'success' : 'error');
                },
              },
              icon('copy', 12),
              'Copy URL'
            )
          ),
          h('code', { className: 'mono text-xs', style: { padding: '7px 10px', borderRadius: '6px', background: 'var(--bg-surface)', border: '1px solid var(--border)' } }, syncEndpoint),
          downloadBar,
          h(
            'div',
            { className: 'text-xs', style: { display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px', color: 'var(--text-secondary)' } },
            h('strong', { style: { color: 'var(--text-primary)' } }, '4-Step MT5 Terminal Setup:'),
            h('span', null, '1. Copy TradeZellaBridge.mq5 into MT5 → File → Open Data Folder → MQL5/Experts/ and press F7 in MetaEditor to compile.'),
            h('span', null, `2. In MT5 → Tools → Options → Expert Advisors → check "Allow WebRequest for listed URL" and add ${origin}`),
            h('span', null, '3. Drag TradeZellaBridge onto any live chart, paste InpServerUrl & your Sync API Key, and enable Algo Trading.'),
            h('span', null, '4. Your full history syncs immediately, then every closed/open trade streams live via SSE!')
          ),
          h(
            'div',
            { className: 'flex-col gap-1', style: { marginTop: '6px' } },
            h(
              'div',
              { className: 'flex items-center justify-between gap-2' },
              h('span', { className: 'text-2xs text-muted' }, 'Quick curl test:'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-ghost tz-btn-sm',
                  onClick: async () => {
                    const ok = await copyToClipboard(curlCmd);
                    toast(ok ? 'curl snippet copied!' : 'Copy failed.', ok ? 'success' : 'error');
                  },
                },
                icon('copy', 12),
                'Copy curl'
              )
            ),
            h('code', { className: 'mono text-2xs', style: { padding: '7px 9px', borderRadius: '6px', background: 'var(--bg-surface)', border: '1px solid var(--border)', wordBreak: 'break-all' } }, curlCmd)
          )
        ),
        conns.length > 0
          ? h(
              'div',
              { className: 'flex-col gap-2' },
              h('div', { className: 'tz-label' }, `Active MT5 Bridges (${conns.length})`),
              h(
                'div',
                { className: 'flex-col gap-2', style: { maxHeight: '240px', overflowY: 'auto', paddingRight: '4px' } },
                ...conns.map((c) =>
                  h(
                    'div',
                    { className: 'tz-card', style: { padding: '10px 14px', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' } },
                    h(
                      'div',
                      { className: 'flex items-center gap-2 min-w-0' },
                      h('span', { className: clsx('tz-badge tz-badge-dot', c.liveState === 'connected' ? 'tz-badge-win' : c.liveState === 'error' ? 'tz-badge-loss' : 'tz-badge-warn') }, c.liveState === 'connected' ? 'Connected' : c.liveState === 'error' ? 'Error' : 'Waiting for EA'),
                      h('strong', { className: 'text-sm' }, c.name),
                      h('span', { className: 'text-xs text-muted' }, `${c.broker}${c.login ? ` · #${c.login}` : ''}`)
                    ),
                    h('div', { className: 'text-xs text-muted num' }, `${c.syncedTrades} trades · ${c.openPositions} open · ${c.apiKeyPreview}`)
                  )
                )
              )
            )
          : null,
      ];
      contentArea.append(...eaNodes.filter((n): n is Node => n !== null));
      return;
    }

    if (mt5Mode === 'report') {
      const clearReportState = () => {
        mt5PreviewGen += 1;
        mt5ReportBuffer = null;
        mt5ReportBase64 = '';
        mt5ReportFilename = '';
        mt5ReportPreview = null;
        mt5ReportResolvedAccountId = '';
        mt5ReportAccountName = '';
        mt5ReportBroker = '';
        mt5ReportDefaultAccountName = '';
        mt5ReportDefaultBroker = '';
      };

      const resolveTargetInfo = (loginHint?: string, nameHint?: string): {
        accountId: string;
        connectionId?: string;
        matchedAccountName?: string;
      } => {
        const allConns = getMT5Connections();
        const allAccts = getState().accounts;

        if (mt5ReportTargetKey.startsWith('conn:')) {
          const cid = mt5ReportTargetKey.slice(5);
          const conn = allConns.find((c) => c.id === cid);
          if (conn) {
            return { accountId: conn.accountId, connectionId: conn.id, matchedAccountName: conn.name };
          }
        }
        if (mt5ReportTargetKey.startsWith('acct:')) {
          const aid = mt5ReportTargetKey.slice(5);
          const acct = allAccts.find((a) => a.id === aid);
          if (acct) {
            return { accountId: acct.id, matchedAccountName: acct.name };
          }
        }

        const login = (loginHint || '').trim();
        if (login) {
          const byLogin = allAccts.find((a) => a.mt5Login === login || a.accountNumber === login);
          if (byLogin) {
            return { accountId: byLogin.id, matchedAccountName: byLogin.name };
          }
          const connByLogin = allConns.find((c) => c.login === login);
          if (connByLogin) {
            return { accountId: connByLogin.accountId, connectionId: connByLogin.id, matchedAccountName: connByLogin.name };
          }
        }

        const targetName = (nameHint ?? mt5ReportAccountName ?? mt5ReportDefaultAccountName).trim().toLowerCase();
        if (targetName) {
          const byName = allAccts.find((a) => a.name.trim().toLowerCase() === targetName);
          if (byName) {
            return { accountId: byName.id, matchedAccountName: byName.name };
          }
        }

        return { accountId: '' };
      };

      const parsePreviewWithTarget = (buf: ArrayBuffer, targetAccountId: string) => {
        const existingForPreview = mt5ReportHideDemo
          ? getState().trades.filter((t) => Boolean(t.isReal))
          : getState().trades;
        return parseAndConvertMT5Report(buf, existingForPreview, targetAccountId || 'acct-mt5-report-new', {
          breakevenThreshold: getState().settings.breakevenThreshold,
        });
      };

      const scheduleHashMatch = (
        buf: ArrayBuffer,
        nameForHash: string,
        gen: number,
        onUpdated?: () => void
      ) => {
        if (mt5ReportTargetKey !== '') return;
        void sha1Hex8(nameForHash.trim() || 'mt5').then((hex8) => {
          if (disposed || gen !== mt5PreviewGen || !hex8 || mt5ReportBuffer !== buf || mt5ReportTargetKey !== '') {
            return;
          }
          const hashId = `acct-mt5-report-${hex8}`;
          const exists =
            getState().accounts.some((a) => a.id === hashId) ||
            getState().trades.some((t) => t.accountId === hashId);
          if (hashId !== mt5ReportResolvedAccountId) {
            mt5ReportResolvedAccountId = exists ? hashId : '';
            if (exists) {
              try {
                mt5ReportPreview = parsePreviewWithTarget(buf, hashId);
                if (onUpdated) onUpdated();
                else renderMT5Tab();
              } catch {
                // Keep existing preview if re-parse fails
              }
            }
          }
        });
      };

      const recomputePreview = (opts?: { rerender?: boolean; onUpdated?: () => void }) => {
        if (!mt5ReportBuffer) return;
        const buf = mt5ReportBuffer;
        const login =
          mt5ReportPreview?.account?.login || mt5ReportPreview?.accountPatch?.mt5Login || '';
        const resolved = resolveTargetInfo(login);
        mt5ReportResolvedAccountId = resolved.accountId;
        const gen = ++mt5PreviewGen;
        try {
          mt5ReportPreview = parsePreviewWithTarget(buf, resolved.accountId);
          mt5ReportError = '';
        } catch (err) {
          mt5ReportError = err instanceof Error ? err.message : 'Could not parse MT5 report file.';
        }
        if (!resolved.accountId && mt5ReportTargetKey === '') {
          scheduleHashMatch(buf, mt5ReportAccountName || mt5ReportDefaultAccountName, gen, opts?.onUpdated);
        }
        if (opts?.onUpdated) opts.onUpdated();
        else if (opts?.rerender !== false) renderMT5Tab();
      };

      const handleFile = (file: File) => {
        mt5ReportError = '';
        clearReportState();
        if (file.size === 0) {
          mt5ReportError = 'Uploaded report file is empty.';
          renderMT5Tab();
          return;
        }
        if (file.size > MAX_MT5_REPORT_BYTES) {
          mt5ReportError = `Report file exceeds the 10 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB).`;
          renderMT5Tab();
          return;
        }
        const gen = mt5PreviewGen;
        const reader = new FileReader();
        reader.onerror = () => {
          if (disposed || gen !== mt5PreviewGen) return;
          clearReportState();
          mt5ReportError = 'Failed to read the uploaded report file.';
          renderMT5Tab();
        };
        reader.onload = () => {
          if (disposed || gen !== mt5PreviewGen) return;
          try {
            const buf = reader.result as ArrayBuffer;
            const initialResolved = resolveTargetInfo();
            let preview = parsePreviewWithTarget(buf, initialResolved.accountId);

            const login = preview.account?.login || preview.accountPatch?.mt5Login || '';
            const defaultName = login ? `MT5 #${login}` : file.name.replace(/\.[^.]+$/, '');
            const defaultBroker = preview.account?.company || preview.accountPatch?.broker || 'MetaTrader 5';

            // Re-resolve using parsed login/name if user hasn't explicitly picked a target
            const refinedResolved = mt5ReportTargetKey
              ? initialResolved
              : resolveTargetInfo(login, defaultName);

            if (refinedResolved.accountId !== initialResolved.accountId) {
              preview = parsePreviewWithTarget(buf, refinedResolved.accountId);
            }

            // Only persist base64/filename/buffer after parse succeeds
            mt5ReportBuffer = buf;
            mt5ReportBase64 = arrayBufferToBase64(buf);
            mt5ReportFilename = file.name;
            mt5ReportPreview = preview;
            mt5ReportDefaultAccountName = defaultName;
            mt5ReportDefaultBroker = defaultBroker;
            mt5ReportResolvedAccountId = refinedResolved.accountId;

            if (mt5ReportTargetKey.startsWith('conn:')) {
              const conn = getMT5Connections().find((c) => c.id === mt5ReportTargetKey.slice(5));
              mt5ReportAccountName = conn?.name || defaultName;
              mt5ReportBroker = conn?.broker || defaultBroker;
            } else if (mt5ReportTargetKey.startsWith('acct:')) {
              const acct = getState().accounts.find((a) => a.id === mt5ReportTargetKey.slice(5));
              mt5ReportAccountName = acct?.name || defaultName;
              mt5ReportBroker = acct?.broker || defaultBroker;
            } else {
              mt5ReportAccountName = refinedResolved.matchedAccountName || defaultName;
              mt5ReportBroker = defaultBroker;
              if (!refinedResolved.accountId) {
                scheduleHashMatch(buf, defaultName, gen);
              }
            }
            renderMT5Tab();
          } catch (err) {
            clearReportState();
            mt5ReportError = err instanceof Error ? err.message : 'Could not parse MT5 report file.';
            renderMT5Tab();
          }
        };
        reader.readAsArrayBuffer(file);
      };

      const fileInput = h('input', {
        type: 'file',
        accept: '.htm,.html,.csv,.tsv,.txt',
        style: { display: 'none' },
        onChange: (e: Event) => {
          const input = e.target as HTMLInputElement;
          const f = input.files?.[0];
          input.value = '';
          if (f) handleFile(f);
        },
      });

      const dropzone = h(
        'div',
        {
          style: {
            border: '2px dashed var(--border-strong)',
            borderRadius: 'var(--radius-lg)',
            padding: '26px',
            textAlign: 'center',
            background: 'var(--bg-subtle)',
            cursor: 'pointer',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '8px',
          },
          onClick: () => fileInput.click(),
          onDragOver: (e: Event) => {
            e.preventDefault();
            dropzone.style.borderColor = 'var(--profit)';
            dropzone.style.background = 'var(--profit-bg)';
          },
          onDragLeave: () => {
            dropzone.style.borderColor = 'var(--border-strong)';
            dropzone.style.background = 'var(--bg-subtle)';
          },
          onDrop: (e: Event) => {
            e.preventDefault();
            dropzone.style.borderColor = 'var(--border-strong)';
            dropzone.style.background = 'var(--bg-subtle)';
            const f = (e as DragEvent).dataTransfer?.files?.[0];
            if (f) handleFile(f);
          },
        },
        fileInput,
        h('div', { className: 'tz-kpi-icon', style: { width: '44px', height: '44px', background: 'var(--profit-bg)', color: 'var(--profit-strong)' } }, icon('upload', 20)),
        h('div', { className: 'font-semibold text-sm' }, mt5ReportFilename ? `Loaded: ${mt5ReportFilename}` : 'Drop your MT5 Report (.htm / .html / .csv / .tsv)'),
        h('div', { className: 'text-xs text-muted' }, 'Max 10 MB · In MT5 Desktop: Toolbox → History → Right-click → Report → HTML (supports UTF-16 LE automatically)')
      );

      contentArea.append(dropzone);

      if (mt5ReportError) {
        contentArea.append(h('div', { className: 'tz-alert tz-alert-danger' }, mt5ReportError));
      }

      if (mt5ReportPreview) {
        const allAccts = getState().accounts;
        const targetSelect = h(
          'select',
          {
            className: 'tz-select tz-select-sm',
            onChange: (e: Event) => {
              mt5ReportTargetKey = (e.target as HTMLSelectElement).value;
              if (mt5ReportTargetKey.startsWith('conn:')) {
                const conn = getMT5Connections().find((c) => c.id === mt5ReportTargetKey.slice(5));
                if (conn) {
                  mt5ReportAccountName = conn.name;
                  mt5ReportBroker = conn.broker || mt5ReportDefaultBroker;
                }
              } else if (mt5ReportTargetKey.startsWith('acct:')) {
                const acct = getState().accounts.find((a) => a.id === mt5ReportTargetKey.slice(5));
                if (acct) {
                  mt5ReportAccountName = acct.name;
                  mt5ReportBroker = acct.broker || mt5ReportDefaultBroker;
                }
              } else {
                mt5ReportAccountName = mt5ReportDefaultAccountName;
                mt5ReportBroker = mt5ReportDefaultBroker;
              }
              recomputePreview({ rerender: true });
            },
          },
          h('option', { value: '', selected: mt5ReportTargetKey === '' }, 'Create new account (auto-match by login/name)'),
          conns.length > 0
            ? h(
                'optgroup',
                { label: 'MT5 Connections' },
                ...conns.map((c) =>
                  h(
                    'option',
                    { value: `conn:${c.id}`, selected: mt5ReportTargetKey === `conn:${c.id}` },
                    `${c.name} (${c.broker}${c.login ? ` · #${c.login}` : ''})`
                  )
                )
              )
            : null,
          allAccts.length > 0
            ? h(
                'optgroup',
                { label: 'Existing Accounts' },
                ...allAccts.map((a) =>
                  h(
                    'option',
                    { value: `acct:${a.id}`, selected: mt5ReportTargetKey === `acct:${a.id}` },
                    `${a.name} (${a.broker})${a.archived ? ' [Archived]' : ''}`
                  )
                )
              )
            : null
        );

        const statsHost = h('div', { className: 'flex-col gap-3' });
        const tableHost = h('div');

        const importBtn = h('button', {
          type: 'button',
          className: 'tz-btn tz-btn-primary',
          onClick: async () => {
            if (!mt5ReportBase64) {
              toast('Please upload a valid MT5 report file first.', 'error');
              return;
            }
            const login =
              mt5ReportPreview?.account?.login || mt5ReportPreview?.accountPatch?.mt5Login || '';
            const resolved = resolveTargetInfo(login);
            const payloadAccountId = resolved.accountId || mt5ReportResolvedAccountId || undefined;
            const payload: Record<string, unknown> = {
              accountName: mt5ReportAccountName.trim() || 'MT5 Real Account',
              broker: mt5ReportBroker.trim() || 'MetaTrader 5',
              contentBase64: mt5ReportBase64,
              hideDemoTrades: mt5ReportHideDemo,
            };
            if (payloadAccountId) payload.accountId = payloadAccountId;
            if (resolved.connectionId) payload.connectionId = resolved.connectionId;

            importBtn.disabled = true;
            try {
              const res = await fetch('/api/mt5/import-report', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
              });
              const data = await readJsonSafe<{ ok?: boolean; imported?: number; updated?: number; skipped?: number; demoCleared?: number; error?: string }>(res);
              if (!res.ok) {
                throw new Error(data?.error || `HTTP ${res.status} ${res.statusText}`);
              }
              if (!data?.ok) {
                throw new Error(data?.error || 'Import failed');
              }
              await reloadStateFromServer();
              await refreshMT5Connections();
              const parts = [`+${data.imported || 0} trades imported`];
              if (data.updated) parts.push(`${data.updated} updated`);
              if (data.skipped) parts.push(`${data.skipped} dupes skipped`);
              if (data.demoCleared) parts.push(`${data.demoCleared} demo/non-real trades cleared`);
              toast(`MT5 Report imported: ${parts.join(', ')}`, 'success');
              if (!disposed) modal.close();
            } catch (err) {
              toast(err instanceof Error ? err.message : 'Failed to import MT5 report', 'error');
              if (!disposed) importBtn.disabled = false;
            }
          },
        });

        const renderPreviewDynamic = () => {
          const pv = mt5ReportPreview;
          if (!pv) return;
          const sm = pv.summary;
          const cur = pv.account?.currency || pv.accountPatch?.currency || 'USD';
          const login = pv.account?.login || pv.accountPatch?.mt5Login || '';
          const matched = resolveTargetInfo(login);
          const effectiveAccountId = matched.accountId || mt5ReportResolvedAccountId;

          statsHost.innerHTML = '';
          statsHost.append(
            h(
              'div',
              { className: 'flex items-center justify-between flex-wrap gap-2' },
              h(
                'div',
                { className: 'flex items-center gap-2 flex-wrap' },
                h('span', { className: 'tz-badge tz-badge-win' }, `${pv.format.toUpperCase()} Parsed`),
                h('strong', { className: 'text-sm' }, `${pv.account?.company || 'MetaTrader 5'}${pv.account?.login ? ` · #${pv.account.login}` : ''}`),
                effectiveAccountId
                  ? h('span', { className: 'tz-badge tz-badge-info' }, `Dedupe: ${matched.matchedAccountName || effectiveAccountId}`)
                  : null
              ),
              h('span', { className: 'text-xs text-muted num' }, `${cur} · Server: ${pv.account?.server || '—'}`)
            ),
            h(
              'div',
              { className: 'tz-manual-grid' },
              h('div', { className: 'tz-card', style: { padding: '10px', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted' }, 'New Trades'), h('div', { className: 'font-bold num text-lg text-profit' }, String(sm.imported))),
              h('div', { className: 'tz-card', style: { padding: '10px', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted' }, 'Open / Updated'), h('div', { className: 'font-bold num text-lg' }, `${pv.openPositionsCount} / ${sm.updated}`)),
              h('div', { className: 'tz-card', style: { padding: '10px', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted' }, 'Skipped Dupes'), h('div', { className: 'font-bold num text-lg text-muted' }, String(sm.skipped))),
              h('div', { className: 'tz-card', style: { padding: '10px', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted' }, `Net P&L (${cur})`), h('div', { className: clsx('font-bold num text-lg', sm.netPnl >= 0 ? 'text-profit' : 'text-loss') }, formatNativeCurrency(sm.netPnl, cur, { signed: true })))
            ),
            h(
              'div',
              { className: 'text-xs text-muted flex flex-wrap gap-4 num' },
              h('span', null, `Balance: ${pv.accountPatch?.balance !== undefined ? formatNativeCurrency(pv.accountPatch.balance, cur, { signed: false }) : '—'}`),
              h('span', null, `Initial Deposit: ${pv.accountPatch?.initialBalance !== undefined ? formatNativeCurrency(pv.accountPatch.initialBalance, cur, { signed: false }) : '—'}`),
              h('span', null, `Commissions: ${formatNativeCurrency(sm.commissions, cur, { signed: false })}`),
              h('span', null, `Swap: ${formatNativeCurrency(sm.swap, cur, { signed: true })}`)
            )
          );

          const sampleRows = pv.newTrades.slice(0, 6);
          tableHost.innerHTML = '';
          if (sampleRows.length > 0) {
            tableHost.appendChild(
              h(
                'div',
                { className: 'tz-table-wrap', style: { maxHeight: '190px' } },
                h(
                  'table',
                  { className: 'tz-table tz-table-compact' },
                  h('thead', null, h('tr', null, h('th', null, 'Symbol'), h('th', null, 'Side'), h('th', null, 'Status'), h('th', null, 'Qty'), h('th', null, 'Entry'), h('th', null, `Net P&L (${cur})`))),
                  h(
                    'tbody',
                    null,
                    ...sampleRows.map((t) =>
                      h(
                        'tr',
                        null,
                        h('td', { className: 'font-semibold' }, t.symbol),
                        h('td', null, h('span', { className: t.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, t.side)),
                        h('td', null, t.status),
                        h('td', { className: 'num' }, String(t.quantity)),
                        h('td', { className: 'num' }, String(t.entryPrice)),
                        h('td', { className: clsx('num font-semibold', t.netPnl >= 0 ? 'text-profit' : 'text-loss') }, formatNativeCurrency(t.netPnl, cur, { signed: true }))
                      )
                    )
                  )
                )
              )
            );
          }

          const totalActionable = pv.newTrades.length + pv.updatedTrades.length;
          importBtn.innerHTML = '';
          importBtn.append(icon('check-circle', 15), `Import ${totalActionable} Real MT5 Trade${totalActionable === 1 ? '' : 's'}`);
        };

        const acctNameInput = h('input', {
          type: 'text',
          className: 'tz-input tz-input-sm',
          value: mt5ReportAccountName,
          onInput: (e: Event) => {
            mt5ReportAccountName = (e.target as HTMLInputElement).value;
            if (mt5ReportTargetKey === '') {
              recomputePreview({ onUpdated: renderPreviewDynamic });
            }
          },
        });
        const brokerInput = h('input', {
          type: 'text',
          className: 'tz-input tz-input-sm',
          value: mt5ReportBroker,
          onInput: (e: Event) => {
            mt5ReportBroker = (e.target as HTMLInputElement).value;
          },
        });
        const hideDemoCheck = h('input', {
          type: 'checkbox',
          checked: mt5ReportHideDemo,
          onChange: (e: Event) => {
            mt5ReportHideDemo = (e.target as HTMLInputElement).checked;
            recomputePreview({ onUpdated: renderPreviewDynamic });
          },
        });

        const { allNonRealCount, demoCount, customNonRealCount } = countDemoAndOtherNonReal(getState().trades);
        const toggleLabel =
          customNonRealCount > 0
            ? `Switch to Real MT5 Only (removes ${demoCount} demo/seed + ${customNonRealCount} manual/CSV = ${allNonRealCount} non-real trades)`
            : `Switch to Real MT5 Only (removes ${demoCount} demo/seed trade${demoCount === 1 ? '' : 's'})`;

        renderPreviewDynamic();

        contentArea.append(
          h(
            'div',
            { className: 'tz-card', style: { padding: '16px', gap: '12px' } },
            statsHost,
            h(
              'div',
              { className: 'tz-field' },
              h('label', { className: 'tz-label' }, 'Target Account / Connection'),
              targetSelect
            ),
            h(
              'div',
              { className: 'grid grid-cols-2 gap-3' },
              h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Account Name'), acctNameInput),
              h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Broker'), brokerInput)
            ),
            tableHost,
            h(
              'div',
              { className: 'flex items-center justify-between flex-wrap gap-3', style: { paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' } },
              h(
                'label',
                { className: 'tz-toggle' },
                hideDemoCheck,
                h('span', { className: 'tz-toggle-track' }, h('span', { className: 'tz-toggle-thumb' })),
                h('span', { className: 'tz-toggle-label text-xs' }, toggleLabel)
              ),
              importBtn
            )
          )
        );
      }
      return;
    }

    // Python Bridge mode
    const pyCmd = `python mt5_local_sync.py --url "${syncEndpoint}" --key "${mt5PlainKey || '<YOUR_SYNC_KEY>'}" --lookback-days 365 --interval 15`;
    contentArea.append(
      h(
        'div',
        { className: 'tz-card', style: { padding: '18px', gap: '12px' } },
        h('div', { className: 'font-semibold text-sm' }, 'Windows Local Python Bridge (MetaTrader5 package)'),
        h('p', { className: 'text-xs text-muted' }, 'Runs alongside your Windows MT5 Desktop terminal without attaching an Expert Advisor chart. Uses only the official MetaTrader5 library and Python stdlib.'),
        h('div', { className: 'tz-label' }, '1. Install MetaTrader5 Python package on Windows'),
        h('code', { className: 'mono text-xs', style: { padding: '8px 10px', borderRadius: '6px', background: 'var(--bg-subtle)', border: '1px solid var(--border)' } }, 'pip install MetaTrader5'),
        h(
          'div',
          { className: 'flex items-center justify-between gap-2' },
          h('div', { className: 'tz-label' }, '2. Run the sync bridge'),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              onClick: async () => {
                const ok = await copyToClipboard(pyCmd);
                toast(ok ? 'Python command copied!' : 'Copy failed.', ok ? 'success' : 'error');
              },
            },
            icon('copy', 12),
            'Copy Command'
          )
        ),
        h('code', { className: 'mono text-xs', style: { padding: '8px 10px', borderRadius: '6px', background: 'var(--bg-subtle)', border: '1px solid var(--border)', wordBreak: 'break-all' } }, pyCmd),
        !mt5PlainKey
          ? h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-ghost tz-btn-sm text-brand',
                style: { alignSelf: 'flex-start' },
                onClick: () => {
                  mt5Mode = 'ea';
                  renderMT5Tab();
                },
              },
              icon('zap', 12),
              'Need a Sync API Key? Generate one in EA Auto-Sync →'
            )
          : null,
        downloadBar
      )
    );
  }

  function renderBody() {
    csvSummaryUpdater = null;
    if (activeTab === 'mt5') renderMT5Tab();
    else if (activeTab === 'brokers') renderBrokersTab();
    else if (activeTab === 'csv') renderCsvTab();
    else renderManualTab();
  }

  container.append(tabsBar, contentArea);
  renderTabs();
  renderBody();
}
