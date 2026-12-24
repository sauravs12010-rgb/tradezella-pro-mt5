/* ==========================================================================
   TradeZella Pro — Broker Auto-Sync, CSV Uploader & Manual Trade Entry Modal
   ========================================================================== */

import type { AssetClass, BrokerInfo, Trade, TradeSide, TradeStatus } from '../types/trading';
import {
  addTrade,
  addTradesBulk,
  getMT5Connections,
  getRealTradeCount,
  getState,
  type ModalImportTab,
  refreshMT5Connections,
  reloadStateFromServer,
  updateState,
} from '../lib/store';
import {
  detectBrokerFormat,
  getSampleCSV,
  mapCSVRowsToTrades,
  parseCSV,
  type ColumnMapping,
  type DetectedBrokerFormat,
} from '../utils/csvParser';
import { parseAndConvertMT5Report } from '../utils/mt5Parser';
import { EMOTION_OPTIONS, MISTAKE_OPTIONS } from '../data/seedData';
import { formatCurrency } from '../utils/formatters';
import { clsx, copyToClipboard, downloadFile, h, mountModal, toast } from '../lib/dom';
import { icon } from '../lib/icons';

function getMultiplier(symbol: string, assetClass: AssetClass): number {
  const s = symbol.toUpperCase();
  if (assetClass === 'Options') return 100;
  if (assetClass === 'Futures') {
    if (s.startsWith('MNQ')) return 2;
    if (s.startsWith('MES')) return 5;
    if (s.startsWith('NQ')) return 20;
    if (s.startsWith('ES')) return 50;
    if (s.startsWith('GC') || s.startsWith('XAU')) return 100;
    if (s.startsWith('CL')) return 1000;
    if (s.startsWith('YM')) return 5;
    if (s.startsWith('RTY')) return 50;
    return 10;
  }
  if (assetClass === 'Forex') return 100000;
  return 1;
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

  const mult = getMultiplier(pickSymbol.sym, pickSymbol.asset);
  const fee = pickSymbol.asset === 'Futures' ? 4.2 : 2.5;
  const gross1 = Math.round((pickSymbol.exit - pickSymbol.entry) * pickSymbol.qty * mult * 100) / 100;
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
    ticks: Math.round(Math.abs(pickSymbol.exit - pickSymbol.entry) * 4),
    pips: pickSymbol.asset === 'Forex' ? Math.round((pickSymbol.exit - pickSymbol.entry) * 10000 * 10) / 10 : 0,
    points: Math.round((pickSymbol.exit - pickSymbol.entry) * 100) / 100,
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
    session: 'NY Open',
  };

  return [t1];
}

export function openImportModalUI(initialTab: ModalImportTab = 'brokers'): void {
  const state = getState();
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

  // Manual trade state
  let manualSide: TradeSide = 'Long';
  let manualRating = 4;
  const manualMistakes = new Set<string>();

  // Real MT5 state
  let mt5Mode: 'ea' | 'report' | 'python' = 'ea';
  let mt5PlainKey = '';
  let mt5CreatedConnName = '';
  let mt5ReportBase64 = '';
  let mt5ReportFilename = '';
  let mt5ReportHideDemo = getRealTradeCount() === 0;
  let mt5ReportAccountName = '';
  let mt5ReportBroker = '';
  let mt5ReportPreview: ReturnType<typeof parseAndConvertMT5Report> | null = null;
  let mt5ReportError = '';

  const container = h('div', { className: 'flex-col gap-4' });
  const tabsBar = h('div', { className: 'tz-tabs' });
  const contentArea = h('div', { className: 'flex-col gap-4' });

  const modal = mountModal({
    title: 'Add & Sync Trades',
    subtitle: 'Connect a real MetaTrader 5 account, sync a broker, upload a CSV, or log manually.',
    size: 'xl',
    body: container,
  });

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
    const sel = h(
      'select',
      {
        className: 'tz-select tz-select-sm',
        style: { maxWidth: '250px' },
        onChange: (e: Event) => {
          const val = (e.target as HTMLSelectElement).value;
          selectedAccountId = val;
          onChange(val);
        },
      },
      ...getState().accounts.map((a) =>
        h(
          'option',
          { value: a.id, selected: a.id === selectedAccountId },
          `${a.name} (${a.broker})`
        )
      )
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
              syncBtn.disabled = true;
              syncBtn.innerHTML = '';
              syncBtn.append(icon('refresh-cw', 12), ' Syncing...');
              setTimeout(() => {
                const imported = makeSimulatedBrokerTrades(b, selectedAccountId);
                addTradesBulk(imported);
                updateState((s) => {
                  const acct = s.accounts.find((a) => a.id === selectedAccountId);
                  if (acct) acct.lastSyncedAt = new Date().toISOString();
                });
                toast(`Synced ${imported.length} new ${imported[0].symbol} trade from ${b.name}`, 'success');
                modal.close();
              }, 700);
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

  function processCsvText(text: string, name: string) {
    const parsed = parseCSV(text);
    if (parsed.headers.length === 0 || parsed.rows.length === 0) {
      toast('Could not find valid header & trade rows in that CSV file.', 'error');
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

  function renderCsvTab() {
    contentArea.innerHTML = '';
    const sampleFormats: DetectedBrokerFormat[] = ['Generic', 'IBKR', 'Tradovate', 'NinjaTrader', 'MT4/MT5', 'Zerodha'];

    const fileInput = h('input', {
      type: 'file',
      accept: '.csv,.txt',
      style: { display: 'none' },
      onChange: (e: Event) => {
        const file = (e.target as HTMLInputElement).files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => processCsvText(String(reader.result || ''), file.name);
        reader.readAsText(file);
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
          const reader = new FileReader();
          reader.onload = () => processCsvText(String(reader.result || ''), file.name);
          reader.readAsText(file);
        },
      },
      fileInput,
      h(
        'div',
        { className: 'tz-kpi-icon', style: { width: '44px', height: '44px', background: 'var(--brand-soft)', color: 'var(--brand-text)' } },
        icon('upload', 20)
      ),
      h('div', { className: 'font-semibold text-sm' }, csvFilename ? `Loaded: ${csvFilename} (${csvRows.length} rows)` : 'Drop your broker CSV file here, or click to browse'),
      h('div', { className: 'text-xs text-muted' }, 'Auto-detects Generic, IBKR, Tradovate, NinjaTrader, MT4/MT5, Webull, Robinhood & Zerodha Console exports.')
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

      const headerBar = h(
        'div',
        { className: 'tz-alert tz-alert-info flex items-center justify-between flex-wrap gap-2' },
        h(
          'div',
          { className: 'flex items-center gap-2' },
          icon('check-circle', 15),
          `Detected format: ${detectedBroker || 'Generic'} (${Math.round(detectionConfidence * 100)}% confidence) — ${csvRows.length} rows ready`
        ),
        h(
          'div',
          { className: 'flex items-center gap-2' },
          h(
            'select',
            {
              className: 'tz-select tz-select-sm',
              style: { width: '130px' },
              onChange: (e: Event) => {
                defaultAssetClass = (e.target as HTMLSelectElement).value as AssetClass;
              },
            },
            ...(['Stocks', 'Futures', 'Options', 'Forex', 'Crypto'] as AssetClass[]).map((ac) =>
              h('option', { value: ac, selected: ac === defaultAssetClass }, ac)
            )
          ),
          buildAccountSelect(() => {})
        )
      );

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

      const importBtn = h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-primary',
          onClick: () => {
            const trades = mapCSVRowsToTrades(
              csvHeaders,
              csvRows,
              m,
              selectedAccountId,
              defaultAssetClass,
              getState().settings.breakevenThreshold
            );
            if (trades.length === 0) {
              toast('No valid trades could be parsed with this column mapping.', 'error');
              return;
            }
            addTradesBulk(trades);
            toast(`Imported ${trades.length} trade(s) from ${csvFilename || 'CSV'}.`, 'success');
            modal.close();
          },
        },
        icon('upload', 15),
        `Import ${csvRows.length} Trade${csvRows.length === 1 ? '' : 's'}`
      );

      contentArea.append(
        headerBar,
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

    const symbolInput = h('input', { type: 'text', className: 'tz-input', value: 'NQ', placeholder: 'NQ, AAPL, EURUSD...' });
    const assetSelect = h(
      'select',
      { className: 'tz-select' },
      ...(['Futures', 'Stocks', 'Options', 'Forex', 'Crypto'] as AssetClass[]).map((ac) =>
        h('option', { value: ac }, ac)
      )
    );
    const qtyInput = h('input', { type: 'number', className: 'tz-input num', value: '1', min: '0.01', step: 'any' });
    const entryInput = h('input', { type: 'number', className: 'tz-input num', value: '21450', step: 'any' });
    const exitInput = h('input', { type: 'number', className: 'tz-input num', value: '21485', step: 'any', placeholder: 'Leave blank if Open' });
    const slInput = h('input', { type: 'number', className: 'tz-input num', value: '21430', step: 'any' });
    const tpInput = h('input', { type: 'number', className: 'tz-input num', value: '21495', step: 'any' });
    const commInput = h('input', { type: 'number', className: 'tz-input num', value: String(getState().settings.commissionPerContract), step: '0.01' });
    const feesInput = h('input', { type: 'number', className: 'tz-input num', value: '0', step: '0.01' });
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
      const sym = symbolInput.value.trim().toUpperCase() || 'NQ';
      const asset = assetSelect.value as AssetClass;
      const qty = Math.max(0.0001, Number(qtyInput.value) || 1);
      const entry = Number(entryInput.value) || 0;
      const hasExit = exitInput.value.trim() !== '' && Number(exitInput.value) > 0;
      const exit = hasExit ? Number(exitInput.value) : undefined;
      const sl = slInput.value.trim() !== '' ? Number(slInput.value) : undefined;
      const tp = tpInput.value.trim() !== '' ? Number(tpInput.value) : undefined;
      const comm = Math.max(0, Number(commInput.value) || 0);
      const fees = Math.max(0, Number(feesInput.value) || 0);
      const mult = getMultiplier(sym, asset);
      const dir = manualSide === 'Long' ? 1 : -1;
      const grossPnl = exit !== undefined ? Math.round((exit - entry) * dir * qty * mult * 100) / 100 : 0;
      const netPnl = exit !== undefined ? Math.round((grossPnl - comm - fees) * 100) / 100 : 0;
      const rawRisk = sl !== undefined && sl > 0 ? Math.abs(entry - sl) * qty * mult : Math.max(Math.abs(grossPnl) * 0.5, 100);
      const initialRisk = Math.max(1, Math.round(rawRisk * 100) / 100);
      const realizedR = exit !== undefined ? Math.round((netPnl / initialRisk) * 100) / 100 : 0;
      const plannedR =
        sl !== undefined && tp !== undefined && Math.abs(entry - sl) > 0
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
      return { sym, asset, qty, entry, exit, sl, tp, comm, fees, mult, grossPnl, netPnl, initialRisk, realizedR, plannedR, status };
    }

    function updatePreview() {
      const c = computeNumbers();
      const cur = getState().settings.currency;
      const badgeCls =
        c.status === 'Win'
          ? 'tz-badge-win'
          : c.status === 'Loss'
            ? 'tz-badge-loss'
            : c.status === 'Open'
              ? 'tz-badge-open'
              : 'tz-badge-be';
      previewStrip.innerHTML = '';
      previewStrip.append(
        h('div', { className: 'flex items-center gap-2' }, h('span', { className: clsx('tz-badge', badgeCls) }, c.status), h('span', { className: 'text-xs text-muted' }, `Multiplier: ${c.mult}×`)),
        h(
          'div',
          { className: 'flex items-center gap-5 flex-wrap num text-xs' },
          h('div', null, h('span', { className: 'text-muted' }, 'Gross: '), h('strong', null, formatCurrency(c.grossPnl, cur, { signed: true }))),
          h('div', null, h('span', { className: 'text-muted' }, 'Net P&L: '), h('strong', { className: c.netPnl >= 0 ? 'text-profit' : 'text-loss' }, formatCurrency(c.netPnl, cur, { signed: true }))),
          h('div', null, h('span', { className: 'text-muted' }, 'Risk: '), h('strong', null, formatCurrency(c.initialRisk, cur, { signed: false }))),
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
        h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Account'), buildAccountSelect(() => {})),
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
              const c = computeNumbers();
              if (!c.sym || c.entry <= 0) {
                toast('Please enter a valid symbol and positive entry price.', 'error');
                return;
              }
              const openIso = openTimeInput.value ? new Date(openTimeInput.value).toISOString() : new Date().toISOString();
              const closeIso =
                c.exit !== undefined
                  ? closeTimeInput.value
                    ? new Date(closeTimeInput.value).toISOString()
                    : new Date().toISOString()
                  : undefined;
              const dur = closeIso
                ? Math.max(1, Math.round((new Date(closeIso).getTime() - new Date(openIso).getTime()) / 60000))
                : 0;
              const acctBal = getState().accounts.find((a) => a.id === selectedAccountId)?.initialBalance || 50000;
              const uid = `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
              const mae = c.exit !== undefined ? -Math.round(Math.max(c.initialRisk * 0.35, c.netPnl < 0 ? Math.abs(c.netPnl) * 1.15 : 0) * 100) / 100 : 0;
              const mfe = c.exit !== undefined ? Math.round(Math.max(c.grossPnl > 0 ? c.grossPnl * 1.2 : c.initialRisk * 0.4, 0) * 100) / 100 : 0;
              const span = mfe - mae;
              const scale = span > 0 ? Math.max(0, Math.min(100, Math.round(((c.netPnl - mae) / span) * 100))) : 50;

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
                roiPct: Math.round((c.netPnl / acctBal) * 10000) / 100,
                initialRisk: c.initialRisk,
                stopLoss: c.sl,
                takeProfit: c.tp,
                plannedR: c.plannedR,
                realizedR: c.realizedR,
                ticks: c.exit !== undefined ? Math.round(((c.exit - c.entry) * (manualSide === 'Long' ? 1 : -1)) * 4) : 0,
                pips: c.asset === 'Forex' && c.exit !== undefined ? Math.round((c.exit - c.entry) * (manualSide === 'Long' ? 1 : -1) * 10000 * 10) / 10 : 0,
                points: c.exit !== undefined ? Math.round((c.exit - c.entry) * (manualSide === 'Long' ? 1 : -1) * 100) / 100 : 0,
                mae,
                mfe,
                maePct: Math.round((mae / acctBal) * 10000) / 100,
                mfePct: Math.round((mfe / acctBal) * 10000) / 100,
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
                session: 'NY Open',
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
            createBtn.disabled = true;
            try {
              const res = await fetch('/api/mt5/connections', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  name: nameInput.value.trim() || 'MT5 Live Account',
                  broker: brokerInput.value.trim() || 'MetaTrader 5',
                  currency: curSelect.value,
                  initialBalance: Number(balInput.value) || 10000,
                  source: 'ea',
                }),
              });
              const data = (await res.json()) as { ok?: boolean; apiKey?: string; connection?: { name: string }; error?: string };
              if (!res.ok || !data.apiKey) {
                throw new Error(data.error || 'Failed to generate sync key');
              }
              mt5PlainKey = data.apiKey;
              mt5CreatedConnName = data.connection?.name || nameInput.value;
              await reloadStateFromServer();
              await refreshMT5Connections();
              toast('Sync API Key generated! Copy it now — it is only shown once.', 'success');
              renderMT5Tab();
            } catch (err) {
              toast(err instanceof Error ? err.message : 'Failed to create MT5 bridge', 'error');
              createBtn.disabled = false;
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
              ...conns.slice(0, 4).map((c) =>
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
          : null,
      ];
      contentArea.append(...eaNodes.filter((n): n is Node => n !== null));
      return;
    }

    if (mt5Mode === 'report') {
      const handleFile = (file: File) => {
        mt5ReportError = '';
        mt5ReportPreview = null;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const buf = reader.result as ArrayBuffer;
            mt5ReportBase64 = arrayBufferToBase64(buf);
            mt5ReportFilename = file.name;
            const preview = parseAndConvertMT5Report(buf, getState().trades, '__preview__', {
              breakevenThreshold: getState().settings.breakevenThreshold,
            });
            mt5ReportPreview = preview;
            const login = preview.account?.login || preview.accountPatch?.mt5Login;
            mt5ReportAccountName = login ? `MT5 #${login}` : file.name.replace(/\.[^.]+$/, '');
            mt5ReportBroker = preview.account?.company || preview.accountPatch?.broker || 'MetaTrader 5';
            renderMT5Tab();
          } catch (err) {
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
          const f = (e.target as HTMLInputElement).files?.[0];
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
        h('div', { className: 'text-xs text-muted' }, 'In MT5 Desktop: Toolbox → History → Right-click → Report → HTML (supports Windows UTF-16 LE automatically!)')
      );

      contentArea.append(dropzone);

      if (mt5ReportError) {
        contentArea.append(h('div', { className: 'tz-alert tz-alert-danger' }, mt5ReportError));
      }

      if (mt5ReportPreview) {
        const pv = mt5ReportPreview;
        const sm = pv.summary;
        const cur = pv.account?.currency || pv.accountPatch?.currency || 'USD';
        const acctNameInput = h('input', {
          type: 'text',
          className: 'tz-input tz-input-sm',
          value: mt5ReportAccountName,
          onInput: (e: Event) => {
            mt5ReportAccountName = (e.target as HTMLInputElement).value;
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
          },
        });
        const demoCount = getState().trades.filter((t) => !t.isReal).length;

        const importBtn = h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: async () => {
              importBtn.disabled = true;
              try {
                const res = await fetch('/api/mt5/import-report', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    accountName: mt5ReportAccountName.trim() || 'MT5 Real Account',
                    broker: mt5ReportBroker.trim() || 'MetaTrader 5',
                    contentBase64: mt5ReportBase64,
                    hideDemoTrades: mt5ReportHideDemo,
                  }),
                });
                const data = (await res.json()) as { ok?: boolean; imported?: number; updated?: number; skipped?: number; demoCleared?: number; error?: string };
                if (!res.ok || !data.ok) throw new Error(data.error || 'Import failed');
                await reloadStateFromServer();
                await refreshMT5Connections();
                const parts = [`+${data.imported || 0} trades imported`];
                if (data.updated) parts.push(`${data.updated} updated`);
                if (data.skipped) parts.push(`${data.skipped} dupes skipped`);
                if (data.demoCleared) parts.push(`${data.demoCleared} demo trades cleared`);
                toast(`MT5 Report imported: ${parts.join(', ')}`, 'success');
                modal.close();
              } catch (err) {
                toast(err instanceof Error ? err.message : 'Failed to import MT5 report', 'error');
                importBtn.disabled = false;
              }
            },
          },
          icon('check-circle', 15),
          `Import ${pv.newTrades.length + pv.updatedTrades.length} Real MT5 Trades`
        );

        const sampleRows = pv.newTrades.slice(0, 6);

        contentArea.append(
          h(
            'div',
            { className: 'tz-card', style: { padding: '16px', gap: '12px' } },
            h(
              'div',
              { className: 'flex items-center justify-between flex-wrap gap-2' },
              h('div', { className: 'flex items-center gap-2' }, h('span', { className: 'tz-badge tz-badge-win' }, `${pv.format.toUpperCase()} Parsed`), h('strong', { className: 'text-sm' }, `${pv.account?.company || 'MetaTrader 5'}${pv.account?.login ? ` · #${pv.account.login}` : ''}`)),
              h('span', { className: 'text-xs text-muted num' }, `${cur} · Server: ${pv.account?.server || '—'}`)
            ),
            h(
              'div',
              { className: 'tz-manual-grid' },
              h('div', { className: 'tz-card', style: { padding: '10px', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted' }, 'New Trades'), h('div', { className: 'font-bold num text-lg text-profit' }, String(sm.imported))),
              h('div', { className: 'tz-card', style: { padding: '10px', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted' }, 'Open / Updated'), h('div', { className: 'font-bold num text-lg' }, `${pv.openPositionsCount} / ${sm.updated}`)),
              h('div', { className: 'tz-card', style: { padding: '10px', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted' }, 'Skipped Dupes'), h('div', { className: 'font-bold num text-lg text-muted' }, String(sm.skipped))),
              h('div', { className: 'tz-card', style: { padding: '10px', background: 'var(--bg-subtle)' } }, h('div', { className: 'text-2xs text-muted' }, 'Net P&L (Report)'), h('div', { className: clsx('font-bold num text-lg', sm.netPnl >= 0 ? 'text-profit' : 'text-loss') }, formatCurrency(sm.netPnl, 'USD', { signed: true })))
            ),
            h(
              'div',
              { className: 'text-xs text-muted flex flex-wrap gap-4 num' },
              h('span', null, `Balance: ${pv.accountPatch?.balance !== undefined ? pv.accountPatch.balance.toFixed(2) : '—'}`),
              h('span', null, `Initial Deposit: ${pv.accountPatch?.initialBalance !== undefined ? pv.accountPatch.initialBalance.toFixed(2) : '—'}`),
              h('span', null, `Commissions: ${sm.commissions.toFixed(2)}`),
              h('span', null, `Swap: ${sm.swap.toFixed(2)}`)
            ),
            h(
              'div',
              { className: 'grid grid-cols-2 gap-3' },
              h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Account Name'), acctNameInput),
              h('div', { className: 'tz-field' }, h('label', { className: 'tz-label' }, 'Broker'), brokerInput)
            ),
            sampleRows.length > 0
              ? h(
                  'div',
                  { className: 'tz-table-wrap', style: { maxHeight: '190px' } },
                  h(
                    'table',
                    { className: 'tz-table tz-table-compact' },
                    h('thead', null, h('tr', null, h('th', null, 'Symbol'), h('th', null, 'Side'), h('th', null, 'Status'), h('th', null, 'Qty'), h('th', null, 'Entry'), h('th', null, 'Net P&L'))),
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
                          h('td', { className: clsx('num font-semibold', t.netPnl >= 0 ? 'text-profit' : 'text-loss') }, formatCurrency(t.netPnl, 'USD', { signed: true }))
                        )
                      )
                    )
                  )
                )
              : null,
            h(
              'div',
              { className: 'flex items-center justify-between flex-wrap gap-3', style: { paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' } },
              h(
                'label',
                { className: 'tz-toggle' },
                hideDemoCheck,
                h('span', { className: 'tz-toggle-track' }, h('span', { className: 'tz-toggle-thumb' })),
                h('span', { className: 'tz-toggle-label text-xs' }, `Switch to Real MT5 Only (remove ${demoCount} demo sample trades)`)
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
    if (activeTab === 'mt5') renderMT5Tab();
    else if (activeTab === 'brokers') renderBrokersTab();
    else if (activeTab === 'csv') renderCsvTab();
    else renderManualTab();
  }

  container.append(tabsBar, contentArea);
  renderTabs();
  renderBody();
}
