import type { Trade } from '../types/trading';
import { computeDashboardMetrics, filterTrades } from '../utils/analytics';
import { tradesToCSV } from '../utils/csvParser';
import {
  formatDateTime,
  formatDuration,
  formatPercent,
  formatPrice,
  formatProfitFactor,
  formatR,
} from '../utils/formatters';
import { clsx, debounce, downloadFile, h, mountModal, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import { renderMiniSparkline } from '../lib/charts';
import {
  deleteTrades,
  formatDisplayMetric,
  getAccountById,
  getActiveAccountInitialBalance,
  getPlaybookById,
  getState,
  openImportModal,
  setRoute,
  updateState,
  updateTrade,
} from '../lib/store';

type SubTabId =
  | 'all'
  | 'open'
  | 'reviewed'
  | 'needs_review'
  | 'winners'
  | 'losers'
  | 'backtest';

type SortKey =
  | 'openTime'
  | 'closeTime'
  | 'symbol'
  | 'status'
  | 'quantity'
  | 'netPnl'
  | 'roiPct'
  | 'realizedR'
  | 'durationMinutes'
  | 'rating';

type OptionalColId =
  | 'entry'
  | 'exit'
  | 'volume'
  | 'roi'
  | 'r'
  | 'mae'
  | 'mfe'
  | 'setup'
  | 'mistakes'
  | 'rating'
  | 'duration'
  | 'account'
  | 'sparkline';

const OPTIONAL_COLS: { id: OptionalColId; label: string; defaultOn: boolean }[] = [
  { id: 'entry', label: 'Avg Entry', defaultOn: false },
  { id: 'exit', label: 'Avg Exit', defaultOn: false },
  { id: 'volume', label: 'Volume', defaultOn: true },
  { id: 'roi', label: 'ROI %', defaultOn: false },
  { id: 'r', label: 'Realized R', defaultOn: true },
  { id: 'mae', label: 'MAE', defaultOn: false },
  { id: 'mfe', label: 'MFE', defaultOn: false },
  { id: 'setup', label: 'Setup / Playbook', defaultOn: true },
  { id: 'mistakes', label: 'Mistakes', defaultOn: true },
  { id: 'rating', label: 'Rating', defaultOn: false },
  { id: 'duration', label: 'Duration', defaultOn: false },
  { id: 'account', label: 'Account', defaultOn: false },
  { id: 'sparkline', label: 'Sparkline', defaultOn: true },
];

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

let activeTab: SubTabId = 'all';
let localSearch = '';
let sortKey: SortKey = 'openTime';
let sortDir: 'asc' | 'desc' = 'desc';
let pageSize = 25;
let currentPage = 1;
let showKpis = true;
const visibleCols = new Set<OptionalColId>(
  OPTIONAL_COLS.filter((c) => c.defaultOn).map((c) => c.id),
);
const selectedIds = new Set<string>();

function buildTradeSparklineData(t: Trade): number[] {
  const start = 0;
  const end = t.netPnl;
  if (t.status === 'Win') {
    const dip = Math.min(0, t.mae * 0.65);
    const peak = Math.max(end, t.mfe * 0.92);
    return [start, dip * 0.5, dip, (dip + peak) * 0.25, peak * 0.55, peak * 0.82, peak, end];
  }
  if (t.status === 'Loss') {
    const pop = Math.max(0, t.mfe * 0.7);
    const low = Math.min(end, t.mae * 0.92);
    return [start, pop * 0.5, pop, pop * 0.2, low * 0.35, low * 0.75, low, end];
  }
  return [start, t.mfe * 0.4, t.mae * 0.4, t.mfe * 0.2, t.mae * 0.2, end];
}

function parseTimeMs(iso: string | undefined): number {
  if (!iso) return NaN;
  const ts = new Date(iso).getTime();
  return Number.isFinite(ts) ? ts : NaN;
}

function compareTrades(a: Trade, b: Trade, key: SortKey, dir: 'asc' | 'desc'): number {
  let cmp = 0;
  switch (key) {
    case 'openTime': {
      const ta = parseTimeMs(a.openTime);
      const tb = parseTimeMs(b.openTime);
      const aValid = Number.isFinite(ta);
      const bValid = Number.isFinite(tb);
      if (aValid !== bValid) return aValid ? -1 : 1;
      cmp = aValid ? ta - tb : 0;
      break;
    }
    case 'closeTime': {
      const aOpen = a.status === 'Open' || !a.closeTime;
      const bOpen = b.status === 'Open' || !b.closeTime;
      if (aOpen !== bOpen) return aOpen ? 1 : -1;
      if (aOpen && bOpen) {
        const ta = parseTimeMs(a.openTime);
        const tb = parseTimeMs(b.openTime);
        const aValid = Number.isFinite(ta);
        const bValid = Number.isFinite(tb);
        if (aValid !== bValid) return aValid ? -1 : 1;
        cmp = aValid ? ta - tb : 0;
        break;
      }
      const ta = parseTimeMs(a.closeTime);
      const tb = parseTimeMs(b.closeTime);
      const aValid = Number.isFinite(ta);
      const bValid = Number.isFinite(tb);
      if (aValid !== bValid) return aValid ? -1 : 1;
      cmp = aValid ? ta - tb : 0;
      break;
    }
    case 'symbol':
      cmp = a.symbol.localeCompare(b.symbol);
      break;
    case 'status':
      cmp = a.status.localeCompare(b.status);
      break;
    case 'quantity':
      cmp = a.quantity - b.quantity;
      break;
    case 'netPnl':
      cmp = a.netPnl - b.netPnl;
      break;
    case 'roiPct':
      cmp = a.roiPct - b.roiPct;
      break;
    case 'realizedR':
      cmp = a.realizedR - b.realizedR;
      break;
    case 'durationMinutes':
      cmp = a.durationMinutes - b.durationMinutes;
      break;
    case 'rating':
      cmp = a.rating - b.rating;
      break;
  }
  return dir === 'asc' ? cmp : -cmp;
}

export function renderTradesPage(container: HTMLElement): () => void {
  let disposed = false;
  let closeOutsidePopover: (() => void) | null = null;
  let cancelPendingSearch: (() => void) | null = null;

  const disposePopover = () => {
    if (closeOutsidePopover) {
      closeOutsidePopover();
      closeOutsidePopover = null;
    }
  };

  const render = () => {
    if (disposed) return;
    if (cancelPendingSearch) {
      cancelPendingSearch();
      cancelPendingSearch = null;
    }
    disposePopover();
    container.innerHTML = '';

    const state = getState();
    const viewMode = state.settings.privacyMode ? 'privacy' : state.settings.defaultViewMode;
    const kpiMode =
      viewMode === 'ticks' || viewMode === 'pips' || viewMode === 'points' ? 'dollars' : viewMode;
    const initialBalance = getActiveAccountInitialBalance();

    // Apply all global filters (including Backtest tab), keeping live & backtest tabs disjoint
    const filteredAll = filterTrades(state.trades, {
      ...state.filters,
      includeBacktest: true,
    });
    const baseLiveTrades = filteredAll.filter((t) => !t.isBacktest);
    const backtestPool = filteredAll.filter((t) => t.isBacktest);

    const counts: Record<SubTabId, number> = {
      all: baseLiveTrades.length,
      open: baseLiveTrades.filter((t) => t.status === 'Open').length,
      reviewed: baseLiveTrades.filter((t) => t.reviewed).length,
      needs_review: baseLiveTrades.filter((t) => !t.reviewed).length,
      winners: baseLiveTrades.filter((t) => t.status === 'Win').length,
      losers: baseLiveTrades.filter((t) => t.status === 'Loss').length,
      backtest: backtestPool.length,
    };

    let tabPool: Trade[];
    switch (activeTab) {
      case 'open':
        tabPool = baseLiveTrades.filter((t) => t.status === 'Open');
        break;
      case 'reviewed':
        tabPool = baseLiveTrades.filter((t) => t.reviewed);
        break;
      case 'needs_review':
        tabPool = baseLiveTrades.filter((t) => !t.reviewed);
        break;
      case 'winners':
        tabPool = baseLiveTrades.filter((t) => t.status === 'Win');
        break;
      case 'losers':
        tabPool = baseLiveTrades.filter((t) => t.status === 'Loss');
        break;
      case 'backtest':
        tabPool = backtestPool;
        break;
      default:
        tabPool = baseLiveTrades;
        break;
    }

    const computeView = () => {
      const q = localSearch.trim().toLowerCase();
      const searched = q
        ? tabPool.filter((t) => {
            const pb = t.playbookId ? getPlaybookById(t.playbookId)?.name ?? '' : '';
            const acct = getAccountById(t.accountId)?.name ?? '';
            const hay = [
              t.symbol,
              t.assetClass,
              t.side,
              t.status,
              t.setup ?? '',
              pb,
              acct,
              t.notes,
              t.emotion,
              ...t.mistakes,
              ...t.tags,
              ...Object.values(t.customTags).flat(),
            ]
              .join(' ')
              .toLowerCase();
            return hay.includes(q);
          })
        : tabPool;
      const sRows = [...searched].sort((a, b) => compareTrades(a, b, sortKey, sortDir));
      const tPages = Math.max(1, Math.ceil(sRows.length / pageSize));
      if (currentPage > tPages) currentPage = tPages;
      if (currentPage < 1) currentPage = 1;
      const sIdx = (currentPage - 1) * pageSize;
      const pRows = sRows.slice(sIdx, sIdx + pageSize);
      return {
        sorted: sRows,
        totalPages: tPages,
        startIdx: sIdx,
        pageRows: pRows,
        metrics: computeDashboardMetrics(sRows, initialBalance),
      };
    };

    let viewData = computeView();
    let { sorted, totalPages, startIdx, pageRows, metrics } = viewData;

    const pruneSelectionToVisible = () => {
      const visibleIds = new Set(sorted.map((t) => t.id));
      for (const sid of [...selectedIds]) {
        if (!visibleIds.has(sid)) selectedIds.delete(sid);
      }
      return visibleIds;
    };

    // Prune stale selected IDs so bulk actions only affect visible trades
    pruneSelectionToVisible();

    const fmt = (v: number, signed = true, trade?: Trade) =>
      formatDisplayMetric(v, viewMode, { signed, trade, initialBalance });
    const fmtKpi = (v: number, signed = true) =>
      formatDisplayMetric(v, kpiMode, { signed, initialBalance });
    const fmtMoney = (v: number, signed = true) =>
      formatDisplayMetric(v, viewMode === 'privacy' ? 'privacy' : 'dollars', { signed });

    const page = h('div', { className: 'page-container animate-fade-in' });

    const subtitleEl = h(
      'p',
      { className: 'page-subtitle' },
      `${sorted.length} ${sorted.length === 1 ? 'trade' : 'trades'} in current view · Click any row to inspect executions & chart`,
    );

    // Header
    page.appendChild(
      h(
        'div',
        { className: 'page-header' },
        h(
          'div',
          { className: 'flex-col' },
          h('h1', { className: 'page-title' }, 'Trades Log'),
          subtitleEl,
        ),
        h(
          'div',
          { className: 'page-actions' },
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-sm',
              onClick: () => {
                showKpis = !showKpis;
                render();
              },
            },
            icon(showKpis ? 'eye-off' : 'eye', 14),
            showKpis ? 'Hide Stats' : 'Show Stats',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              onClick: () => {
                const csv = tradesToCSV(sorted, state.accounts);
                downloadFile(`tradezella-trades-${activeTab}.csv`, csv, 'text/csv;charset=utf-8');
                toast(`Exported ${sorted.length} trades to CSV`, 'success');
              },
            },
            icon('download', 14),
            'Export CSV',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-primary tz-btn-sm',
              onClick: () => openImportModal('manual'),
            },
            icon('plus', 15),
            'Add Trade',
          ),
        ),
      ),
    );

    // Optional top 4 KPI strip
    const kpiSlot = h('div');
    const renderKpiStrip = () => {
      kpiSlot.innerHTML = '';
      if (!showKpis) return;
      const avgLossDisplay =
        metrics.avgLoss > 0 ? fmtKpi(-Math.abs(metrics.avgLoss), true) : fmtKpi(0, false);
      kpiSlot.appendChild(
        h(
          'div',
          { className: 'dashboard-kpi-grid' },
          buildMiniKpi('Net P&L', fmtKpi(metrics.netPnl), `${metrics.totalTrades} closed · ${metrics.openTrades} open`, metrics.netPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)'),
          buildMiniKpi('Trade Win %', formatPercent(metrics.winRate, 1), `${metrics.winningTrades}W · ${metrics.losingTrades}L · ${metrics.breakevenTrades}BE`, 'var(--text-primary)'),
          buildMiniKpi('Profit Factor', formatProfitFactor(metrics.profitFactor), `GP ${fmtKpi(metrics.grossProfit, false)} / GL ${fmtKpi(metrics.grossLoss, false)}`, metrics.profitFactor >= 1.5 ? 'var(--profit-strong)' : 'var(--text-primary)'),
          buildMiniKpi('Avg Win / Loss', `${metrics.avgWinLossRatio.toFixed(2)}x`, `Win ${fmtKpi(metrics.avgWin, false)} · Loss ${avgLossDisplay}`, 'var(--brand-text)'),
        ),
      );
    };
    renderKpiStrip();
    page.appendChild(kpiSlot);

    // Sub-tabs bar
    const subTabs: { id: SubTabId; label: string }[] = [
      { id: 'all', label: 'All Trades' },
      { id: 'open', label: 'Open Positions' },
      { id: 'reviewed', label: 'Reviewed' },
      { id: 'needs_review', label: 'Needs Review' },
      { id: 'winners', label: 'Winners' },
      { id: 'losers', label: 'Losers' },
      { id: 'backtest', label: 'Backtest' },
    ];
    page.appendChild(
      h(
        'div',
        { className: 'tz-tabs', role: 'tablist' },
        ...subTabs.map((st) =>
          h(
            'button',
            {
              type: 'button',
              role: 'tab',
              className: clsx('tz-tab', activeTab === st.id && 'tz-tab-active'),
              'aria-selected': activeTab === st.id,
              onClick: () => {
                activeTab = st.id;
                currentPage = 1;
                selectedIds.clear();
                render();
              },
            },
            st.label,
            h(
              'span',
              { className: clsx('tz-badge num', activeTab === st.id ? 'tz-badge-brand' : 'tz-badge-neutral') },
              String(counts[st.id]),
            ),
          ),
        ),
      ),
    );

    // Toolbar: Search, Sort dropdown, Columns popover
    const searchInput = h('input', {
      type: 'search',
      className: 'tz-input tz-input-sm',
      placeholder: 'Search symbol, setup, tag, note...',
      value: localSearch,
      style: { minWidth: '220px' },
    }) as HTMLInputElement;
    const onSearch = debounce(() => {
      if (disposed || !searchInput.isConnected) return;
      localSearch = searchInput.value;
      currentPage = 1;
      viewData = computeView();
      sorted = viewData.sorted;
      totalPages = viewData.totalPages;
      startIdx = viewData.startIdx;
      pageRows = viewData.pageRows;
      metrics = viewData.metrics;
      pruneSelectionToVisible();
      subtitleEl.textContent = `${sorted.length} ${sorted.length === 1 ? 'trade' : 'trades'} in current view · Click any row to inspect executions & chart`;
      renderKpiStrip();
      renderTable();
      renderBulkBar();
    }, 150);
    cancelPendingSearch = () => onSearch.cancel();
    searchInput.addEventListener('input', onSearch);

    const sortSelect = h(
      'select',
      { className: 'tz-select tz-select-sm', style: { width: '160px' }, 'aria-label': 'Sort trades by' },
      ...(
        [
          ['openTime', 'Open Date'],
          ['closeTime', 'Close Date'],
          ['symbol', 'Symbol'],
          ['status', 'Status'],
          ['netPnl', 'Net P&L'],
          ['roiPct', 'ROI %'],
          ['realizedR', 'Realized R'],
          ['durationMinutes', 'Duration'],
          ['quantity', 'Volume'],
          ['rating', 'Rating'],
        ] as [SortKey, string][]
      ).map(([k, lbl]) => h('option', { value: k, selected: sortKey === k }, `Sort: ${lbl}`)),
    ) as HTMLSelectElement;
    sortSelect.addEventListener('change', () => {
      sortKey = sortSelect.value as SortKey;
      render();
    });

    const dirBtn = h(
      'button',
      {
        type: 'button',
        className: 'tz-btn tz-btn-secondary tz-btn-sm',
        title: sortDir === 'desc' ? 'Descending' : 'Ascending',
        onClick: () => {
          sortDir = sortDir === 'desc' ? 'asc' : 'desc';
          render();
        },
      },
      sortDir === 'desc' ? '↓ Desc' : '↑ Asc',
    );

    // Columns popover
    const colDropdownWrap = h('div', { className: 'tz-dropdown' });
    let colMenu: HTMLElement | null = null;
    const colBtnLabel = h('span', null, `Columns (${visibleCols.size})`);
    const colBtn = h(
      'button',
      {
        type: 'button',
        className: 'tz-btn tz-btn-secondary tz-btn-sm',
        onClick: (e: Event) => {
          e.stopPropagation();
          if (colMenu) {
            disposePopover();
            return;
          }
          colMenu = h(
            'div',
            {
              className: 'tz-dropdown-menu',
              style: { width: '240px', maxHeight: '380px', overflowY: 'auto' },
              onClick: (ev: Event) => ev.stopPropagation(),
            },
            h(
              'div',
              { className: 'flex items-center justify-between', style: { padding: '6px 10px' } },
              h('span', { className: 'tz-dropdown-label', style: { padding: '0' } }, 'Visible Columns'),
              h(
                'div',
                { className: 'inline-flex gap-1' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-ghost tz-btn-sm',
                    style: { height: '22px', padding: '0 6px', fontSize: '11px' },
                    onClick: () => {
                      OPTIONAL_COLS.forEach((c) => visibleCols.add(c.id));
                      render();
                    },
                  },
                  'All',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-ghost tz-btn-sm',
                    style: { height: '22px', padding: '0 6px', fontSize: '11px' },
                    onClick: () => {
                      visibleCols.clear();
                      OPTIONAL_COLS.filter((c) => c.defaultOn).forEach((c) => visibleCols.add(c.id));
                      render();
                    },
                  },
                  'Reset',
                ),
              ),
            ),
            h('div', { className: 'tz-dropdown-divider' }),
            ...OPTIONAL_COLS.map((c) => {
              const cb = h('input', {
                type: 'checkbox',
                className: 'tz-checkbox',
                checked: visibleCols.has(c.id),
              }) as HTMLInputElement;
              cb.addEventListener('change', () => {
                if (cb.checked) visibleCols.add(c.id);
                else visibleCols.delete(c.id);
                colBtnLabel.textContent = `Columns (${visibleCols.size})`;
                renderTable();
              });
              return h(
                'label',
                {
                  className: 'tz-dropdown-item',
                  style: { justifyContent: 'flex-start', cursor: 'pointer', gap: '9px' },
                },
                cb,
                h('span', { className: 'text-xs font-medium' }, c.label),
              );
            }),
          );
          colDropdownWrap.appendChild(colMenu);
          const onDocClick = () => disposePopover();
          document.addEventListener('click', onDocClick);
          closeOutsidePopover = () => {
            document.removeEventListener('click', onDocClick);
            colMenu?.remove();
            colMenu = null;
          };
        },
      },
      icon('columns', 14),
      colBtnLabel,
    );
    colDropdownWrap.appendChild(colBtn);

    const toolbar = h(
      'div',
      { className: 'flex items-center justify-between flex-wrap gap-3' },
      h(
        'div',
        { className: 'tz-input-wrap', style: { flex: '1 1 260px', maxWidth: '380px' } },
        h('span', { className: 'tz-input-icon' }, icon('search', 14)),
        searchInput,
      ),
      h(
        'div',
        { className: 'flex items-center gap-2 flex-wrap' },
        sortSelect,
        dirBtn,
        colDropdownWrap,
      ),
    );
    page.appendChild(toolbar);

    // Table container & pagination container
    const tableRegion = h('div', { className: 'flex-col gap-3' });
    page.appendChild(tableRegion);

    // Bulk action floating bar container
    const bulkSlot = h('div');
    page.appendChild(bulkSlot);

    const getVisibleSelectedIds = (): Set<string> => {
      const visibleIds = pruneSelectionToVisible();
      const targetIds = new Set<string>();
      for (const id of selectedIds) {
        if (visibleIds.has(id)) targetIds.add(id);
      }
      return targetIds;
    };

    const openAssignPlaybookModal = () => {
      const targetIds = getVisibleSelectedIds();
      if (targetIds.size === 0) return;
      const playbooks = getState().playbooks;
      const select = h(
        'select',
        { className: 'tz-select' },
        h('option', { value: '' }, '— Clear Playbook —'),
        ...playbooks.map((pb) => h('option', { value: pb.id }, `${pb.emoji} ${pb.name}`)),
      ) as HTMLSelectElement;

      const handle = mountModal({
        title: `Assign Playbook (${targetIds.size} trades)`,
        size: 'sm',
        body: h(
          'label',
          { className: 'tz-field' },
          h('span', { className: 'tz-label' }, 'Select Strategy / Playbook'),
          select,
        ),
        footer: [
          h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => handle.close() }, 'Cancel'),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-primary',
              onClick: () => {
                const pbId = select.value || undefined;
                const pbName = pbId ? getPlaybookById(pbId)?.name : undefined;
                updateState((s) => {
                  for (const t of s.trades) {
                    if (!targetIds.has(t.id)) continue;
                    const prevPb = t.playbookId ? s.playbooks.find((p) => p.id === t.playbookId) : undefined;
                    t.playbookId = pbId;
                    if (pbName) t.setup = pbName;
                    else if (prevPb && t.setup === prevPb.name) t.setup = undefined;
                  }
                });
                toast(`Updated playbook on ${targetIds.size} trades`, 'success');
                handle.close();
              },
            },
            'Apply',
          ),
        ],
      });
    };

    const openAddTagMistakeModal = () => {
      const targetIds = getVisibleSelectedIds();
      if (targetIds.size === 0) return;
      const kindSelect = h(
        'select',
        { className: 'tz-select' },
        h('option', { value: 'mistake' }, 'Add Mistake'),
        h('option', { value: 'tag' }, 'Add Tag'),
      ) as HTMLSelectElement;
      const valueInput = h('input', {
        type: 'text',
        className: 'tz-input',
        placeholder: 'e.g., FOMO Entry or A+ Setup',
      }) as HTMLInputElement;

      const handle = mountModal({
        title: `Tag ${targetIds.size} Selected Trades`,
        size: 'sm',
        body: h(
          'div',
          { className: 'flex-col gap-3' },
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Category'), kindSelect),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Value'), valueInput),
          h(
            'div',
            { className: 'flex items-center gap-1 flex-wrap' },
            ...COMMON_MISTAKES.slice(0, 6).map((m) =>
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-chip',
                  style: { height: '24px', fontSize: '11px' },
                  onClick: () => {
                    kindSelect.value = 'mistake';
                    valueInput.value = m;
                  },
                },
                m,
              ),
            ),
          ),
        ),
        footer: [
          h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => handle.close() }, 'Cancel'),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-primary',
              onClick: () => {
                const val = valueInput.value.trim();
                if (!val) {
                  toast('Enter a tag or mistake name', 'warning');
                  return;
                }
                const kind = kindSelect.value;
                updateState((s) => {
                  for (const t of s.trades) {
                    if (!targetIds.has(t.id)) continue;
                    if (kind === 'mistake') {
                      if (!t.mistakes.includes(val)) t.mistakes.push(val);
                    } else {
                      if (!t.tags.includes(val)) t.tags.push(val);
                    }
                  }
                });
                toast(`Added ${kind} "${val}" to ${targetIds.size} trades`, 'success');
                handle.close();
              },
            },
            'Apply',
          ),
        ],
      });
    };

    const openDeleteConfirmModal = () => {
      const targetIds = getVisibleSelectedIds();
      const count = targetIds.size;
      if (count === 0) return;
      const handle = mountModal({
        title: `Delete ${count} ${count === 1 ? 'Trade' : 'Trades'}?`,
        size: 'sm',
        body: h(
          'p',
          { className: 'text-sm text-secondary' },
          `This permanently removes ${count} selected ${count === 1 ? 'trade' : 'trades'} from your journal and updates all account balances and analytics.`,
        ),
        footer: [
          h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => handle.close() }, 'Cancel'),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-danger',
              onClick: () => {
                const ids = [...targetIds];
                selectedIds.clear();
                deleteTrades(ids);
                handle.close();
                toast(`Deleted ${count} trades`, 'success');
              },
            },
            icon('trash-2', 14),
            'Delete Permanently',
          ),
        ],
      });
    };

    const renderBulkBar = () => {
      bulkSlot.innerHTML = '';
      pruneSelectionToVisible();
      if (selectedIds.size === 0) return;

      bulkSlot.appendChild(
        h(
          'div',
          {
            style: {
              position: 'fixed',
              bottom: '22px',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: '70',
              background: 'var(--bg-sidebar-rail)',
              color: '#f9fafb',
              borderRadius: 'var(--radius-full)',
              padding: '8px 14px',
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '8px',
              boxShadow: 'var(--shadow-modal)',
              border: '1px solid rgba(255,255,255,0.14)',
              maxWidth: 'calc(100vw - 32px)',
            },
          },
          h('span', { className: 'tz-badge tz-badge-brand num' }, `${selectedIds.size} selected`),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-sm',
              style: { background: 'rgba(255,255,255,0.08)', color: '#fff' },
              onClick: () => {
                const targetIds = getVisibleSelectedIds();
                if (targetIds.size === 0) return;
                updateState((s) => {
                  for (const t of s.trades) {
                    if (targetIds.has(t.id)) t.reviewed = true;
                  }
                });
                toast(`Marked ${targetIds.size} trades as reviewed`, 'success');
              },
            },
            icon('check', 13),
            'Review',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-sm',
              style: { background: 'rgba(255,255,255,0.08)', color: '#fff' },
              onClick: () => {
                const targetIds = getVisibleSelectedIds();
                if (targetIds.size === 0) return;
                updateState((s) => {
                  for (const t of s.trades) {
                    if (targetIds.has(t.id)) t.reviewed = false;
                  }
                });
                toast(`Unreviewed ${targetIds.size} trades`, 'info');
              },
            },
            'Unreview',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-sm',
              style: { background: 'rgba(255,255,255,0.08)', color: '#fff' },
              onClick: openAssignPlaybookModal,
            },
            'Playbook',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-sm',
              style: { background: 'rgba(255,255,255,0.08)', color: '#fff' },
              onClick: openAddTagMistakeModal,
            },
            icon('tag', 13),
            'Tag/Mistake',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-sm',
              style: { background: 'rgba(255,255,255,0.08)', color: '#fff' },
              onClick: () => {
                const targetIds = getVisibleSelectedIds();
                const subset = sorted.filter((t) => targetIds.has(t.id));
                const csv = tradesToCSV(subset, getState().accounts);
                downloadFile(`tradezella-selected-${subset.length}.csv`, csv, 'text/csv;charset=utf-8');
                toast(`Exported ${subset.length} selected trades`, 'success');
              },
            },
            icon('download', 13),
            'CSV',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-danger tz-btn-sm',
              onClick: openDeleteConfirmModal,
            },
            icon('trash-2', 13),
            'Delete',
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
              style: { color: '#cbd5e1' },
              title: 'Clear selection',
              onClick: () => {
                selectedIds.clear();
                renderTable();
                renderBulkBar();
              },
            },
            icon('x', 14),
          ),
        ),
      );
    };

    const renderSortableTh = (label: string, key?: SortKey, align?: 'right' | 'center') => {
      const isSorted = key && sortKey === key;
      return h(
        'th',
        {
          className: key ? 'tz-table-sortable' : '',
          style: align ? { textAlign: align } : undefined,
          onClick: key
            ? () => {
                if (sortKey === key) sortDir = sortDir === 'desc' ? 'asc' : 'desc';
                else {
                  sortKey = key;
                  sortDir = key === 'symbol' ? 'asc' : 'desc';
                }
                render();
              }
            : undefined,
        },
        `${label}${isSorted ? (sortDir === 'desc' ? ' ↓' : ' ↑') : ''}`,
      );
    };

    const renderTable = () => {
      tableRegion.innerHTML = '';

      if (pageRows.length === 0) {
        tableRegion.appendChild(
          h(
            'div',
            { className: 'tz-card' },
            h(
              'div',
              { className: 'tz-empty' },
              h('div', { className: 'tz-empty-icon' }, icon('list', 22)),
              h('div', { className: 'tz-empty-title' }, 'No trades found'),
              h('div', { className: 'tz-empty-desc' }, 'Try switching tabs, clearing your search query, or importing new broker executions.'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-primary tz-btn-sm',
                  onClick: () => openImportModal('manual'),
                },
                icon('plus', 14),
                'Add Trade',
              ),
            ),
          ),
        );
        return;
      }

      const masterCb = h('input', {
        type: 'checkbox',
        className: 'tz-checkbox',
        'aria-label': 'Select all trades on page',
      }) as HTMLInputElement;
      const syncMasterCheckbox = () => {
        const all = pageRows.length > 0 && pageRows.every((r) => selectedIds.has(r.id));
        const some = pageRows.some((r) => selectedIds.has(r.id));
        masterCb.checked = all;
        masterCb.indeterminate = some && !all;
      };
      syncMasterCheckbox();
      masterCb.addEventListener('change', () => {
        if (masterCb.checked) pageRows.forEach((r) => selectedIds.add(r.id));
        else pageRows.forEach((r) => selectedIds.delete(r.id));
        renderTable();
        renderBulkBar();
      });

      const headRow = h(
        'tr',
        null,
        h('th', { style: { width: '32px', padding: '7px 6px 7px 10px' } }, masterCb),
        renderSortableTh('Date', 'openTime'),
        renderSortableTh('Symbol', 'symbol'),
        renderSortableTh('Status', 'status'),
        visibleCols.has('account') ? renderSortableTh('Account') : null,
        visibleCols.has('volume') ? renderSortableTh('Qty', 'quantity', 'right') : null,
        visibleCols.has('entry') ? renderSortableTh('Entry', undefined, 'right') : null,
        visibleCols.has('exit') ? renderSortableTh('Exit', undefined, 'right') : null,
        renderSortableTh('Net P&L', 'netPnl', 'right'),
        visibleCols.has('roi') ? renderSortableTh('ROI', 'roiPct', 'right') : null,
        visibleCols.has('r') ? renderSortableTh('R', 'realizedR', 'right') : null,
        visibleCols.has('mae') ? renderSortableTh('MAE', undefined, 'right') : null,
        visibleCols.has('mfe') ? renderSortableTh('MFE', undefined, 'right') : null,
        visibleCols.has('duration') ? renderSortableTh('Hold', 'durationMinutes', 'right') : null,
        visibleCols.has('sparkline') ? renderSortableTh('Trend', undefined, 'center') : null,
        visibleCols.has('setup') ? renderSortableTh('Setup') : null,
        visibleCols.has('mistakes') ? renderSortableTh('Mistakes') : null,
        visibleCols.has('rating') ? renderSortableTh('Rating', 'rating', 'center') : null,
        renderSortableTh('Rev', undefined, 'center'),
      );

      const tbody = h('tbody');
      for (const t of pageRows) {
        const isSel = selectedIds.has(t.id);
        const pb = t.playbookId ? getPlaybookById(t.playbookId) : undefined;
        const acct = getAccountById(t.accountId);
        const pnlColor =
          t.netPnl > 0 ? 'var(--profit-strong)' : t.netPnl < 0 ? 'var(--loss-strong)' : 'var(--text-secondary)';
        const safeRating = Math.max(0, Math.min(5, Math.round(Number(t.rating) || 0)));

        const rowCb = h('input', {
          type: 'checkbox',
          className: 'tz-checkbox',
          checked: isSel,
          'aria-label': `Select ${t.symbol}`,
        }) as HTMLInputElement;
        rowCb.addEventListener('click', (e: Event) => e.stopPropagation());
        rowCb.addEventListener('change', () => {
          if (rowCb.checked) selectedIds.add(t.id);
          else selectedIds.delete(t.id);
          trEl.classList.toggle('tz-table-row-selected', rowCb.checked);
          syncMasterCheckbox();
          renderBulkBar();
        });

        const sparkCell = h('td', { style: { textAlign: 'center', padding: '4px 6px' } });
        if (visibleCols.has('sparkline')) {
          sparkCell.innerHTML = renderMiniSparkline(buildTradeSparklineData(t), 58, 20);
        }

        const reviewBtn = h(
          'button',
          {
            type: 'button',
            title: t.reviewed ? 'Reviewed (click to unreview)' : 'Click to mark reviewed',
            style: {
              width: '24px',
              height: '24px',
              borderRadius: 'var(--radius-full)',
              border: `1px solid ${t.reviewed ? 'var(--profit-border)' : 'var(--border)'}`,
              background: t.reviewed ? 'var(--profit-bg)' : 'transparent',
              color: t.reviewed ? 'var(--profit-strong)' : 'var(--text-subtle)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto',
            },
            onClick: (e: Event) => {
              e.stopPropagation();
              const nextRev = !t.reviewed;
              updateTrade(t.id, { reviewed: nextRev });
            },
          },
          icon('check', 12),
        );

        const trEl = h(
          'tr',
          {
            className: clsx('tz-table-row-clickable', isSel && 'tz-table-row-selected'),
            onClick: () => setRoute('trade-detail', { tradeId: t.id }),
          },
          h('td', { style: { width: '32px', padding: '7px 6px 7px 10px' } }, rowCb),
          h('td', { className: 'text-xs text-muted nowrap', style: { padding: '7px 8px' } }, formatDateTime(t.openTime)),
          h(
            'td',
            { className: 'nowrap', style: { padding: '7px 8px' } },
            h(
              'div',
              { className: 'flex items-center', style: { gap: '5px' } },
              h('span', { className: 'font-bold text-xs' }, t.symbol),
              h('span', { className: t.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short', style: { padding: '1px 5px', fontSize: '9.5px' } }, t.side),
              t.isBacktest ? h('span', { className: 'tz-badge tz-badge-warn', style: { padding: '0 4px', fontSize: '9px' } }, 'BT') : null,
            ),
          ),
          h(
            'td',
            { style: { padding: '7px 6px' } },
            h(
              'span',
              {
                className: clsx(
                  'tz-badge',
                  t.status === 'Win'
                    ? 'tz-badge-win'
                    : t.status === 'Loss'
                      ? 'tz-badge-loss'
                      : t.status === 'Open'
                        ? 'tz-badge-open'
                        : 'tz-badge-be',
                ),
                style: { padding: '1px 6px', fontSize: '10.5px' },
              },
              t.status === 'Breakeven' ? 'BE' : t.status,
            ),
          ),
          visibleCols.has('account')
            ? h(
                'td',
                { className: 'nowrap text-xs', style: { padding: '7px 8px' } },
                h(
                  'span',
                  { className: 'inline-flex items-center gap-1' },
                  h('span', {
                    style: {
                      width: '7px',
                      height: '7px',
                      borderRadius: '9999px',
                      background: acct?.color ?? 'var(--brand)',
                    },
                  }),
                  acct?.name ?? t.accountId,
                ),
              )
            : null,
          visibleCols.has('volume')
            ? h('td', { className: 'text-right num text-xs', style: { padding: '7px 8px' } }, String(t.quantity))
            : null,
          visibleCols.has('entry')
            ? h('td', { className: 'text-right mono text-xs text-muted nowrap', style: { padding: '7px 8px' } }, viewMode === 'privacy' ? '••••' : formatPrice(t.avgEntry, t.symbol))
            : null,
          visibleCols.has('exit')
            ? h('td', { className: 'text-right mono text-xs text-muted nowrap', style: { padding: '7px 8px' } }, viewMode === 'privacy' ? '••••' : t.avgExit !== undefined ? formatPrice(t.avgExit, t.symbol) : '—')
            : null,
          h(
            'td',
            { className: 'text-right font-bold num nowrap text-xs', style: { color: pnlColor, padding: '7px 8px' } },
            fmt(t.netPnl, true, t),
          ),
          visibleCols.has('roi')
            ? h(
                'td',
                { className: 'text-right num text-xs nowrap', style: { color: pnlColor, padding: '7px 8px' } },
                viewMode === 'privacy' ? '••••' : formatPercent(t.roiPct, 2, true),
              )
            : null,
          visibleCols.has('r')
            ? h(
                'td',
                { className: 'text-right num text-xs nowrap', style: { color: t.realizedR >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)', padding: '7px 8px' } },
                viewMode === 'privacy' ? '••••' : formatR(t.realizedR),
              )
            : null,
          visibleCols.has('mae')
            ? h('td', { className: 'text-right num text-xs text-loss nowrap', style: { padding: '7px 8px' } }, fmtMoney(t.mae, true))
            : null,
          visibleCols.has('mfe')
            ? h('td', { className: 'text-right num text-xs text-profit nowrap', style: { padding: '7px 8px' } }, fmtMoney(t.mfe, true))
            : null,
          visibleCols.has('duration')
            ? h('td', { className: 'text-right num text-xs text-muted nowrap', style: { padding: '7px 8px' } }, formatDuration(t.durationMinutes))
            : null,
          visibleCols.has('sparkline') ? sparkCell : null,
          visibleCols.has('setup')
            ? h(
                'td',
                { style: { padding: '7px 6px', maxWidth: '140px' } },
                pb
                  ? h('span', { className: 'tz-badge tz-badge-brand truncate', style: { maxWidth: '132px', padding: '1px 6px', fontSize: '10.5px' }, title: pb.name }, `${pb.emoji} ${pb.name.split(' ').slice(0, 2).join(' ')}`)
                  : t.setup
                    ? h('span', { className: 'tz-badge tz-badge-neutral truncate', style: { maxWidth: '132px', padding: '1px 6px', fontSize: '10.5px' }, title: t.setup }, t.setup)
                    : h('span', { className: 'text-subtle text-xs' }, '—'),
              )
            : null,
          visibleCols.has('mistakes')
            ? h(
                'td',
                { style: { padding: '7px 6px', maxWidth: '150px' } },
                t.mistakes.length > 0
                  ? h(
                      'div',
                      { className: 'flex items-center', style: { gap: '3px', flexWrap: 'nowrap' } },
                      h('span', { className: 'tz-badge tz-badge-loss truncate', style: { maxWidth: '112px', padding: '1px 6px', fontSize: '10.5px' }, title: t.mistakes.join(', ') }, t.mistakes[0]),
                      t.mistakes.length > 1
                        ? h('span', { className: 'tz-badge tz-badge-neutral', style: { padding: '1px 5px', fontSize: '10px', flexShrink: '0' }, title: t.mistakes.slice(1).join(', ') }, `+${t.mistakes.length - 1}`)
                        : null,
                    )
                  : h('span', { className: 'text-subtle text-xs' }, '—'),
              )
            : null,
          visibleCols.has('rating')
            ? h(
                'td',
                { className: 'text-center nowrap', style: { color: 'var(--warning)', fontSize: '11px', padding: '7px 6px' } },
                `${'★'.repeat(safeRating)}${'☆'.repeat(5 - safeRating)}`,
              )
            : null,
          h('td', { className: 'text-center', style: { padding: '7px 8px 7px 6px' } }, reviewBtn),
        );

        tbody.appendChild(trEl);
      }

      const tableEl = h(
        'table',
        { className: 'tz-table tz-table-compact tz-table-sticky' },
        h('thead', null, headRow),
        tbody,
      );
      tableEl.querySelectorAll('thead th').forEach((th, idx) => {
        if (idx > 0) (th as HTMLElement).style.padding = '8px 8px';
      });

      tableRegion.appendChild(
        h(
          'div',
          { className: 'tz-table-wrap' },
          tableEl,
        ),
      );

      // Pagination bar
      const perPageSelect = h(
        'select',
        { className: 'tz-select tz-select-sm', style: { width: '92px' }, 'aria-label': 'Rows per page' },
        ...[25, 50, 100].map((n) => h('option', { value: String(n), selected: pageSize === n }, `${n} / pg`)),
      ) as HTMLSelectElement;
      perPageSelect.addEventListener('change', () => {
        pageSize = Number(perPageSelect.value);
        currentPage = 1;
        render();
      });

      tableRegion.appendChild(
        h(
          'div',
          { className: 'flex items-center justify-between flex-wrap gap-3 text-xs text-muted' },
          h('span', { className: 'num' }, `Showing ${startIdx + 1}–${Math.min(startIdx + pageRows.length, sorted.length)} of ${sorted.length} trades`),
          h(
            'div',
            { className: 'flex items-center gap-2' },
            perPageSelect,
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-secondary tz-btn-sm',
                disabled: currentPage <= 1,
                onClick: () => {
                  currentPage -= 1;
                  render();
                },
              },
              icon('chevron-left', 14),
              'Prev',
            ),
            h('span', { className: 'num font-semibold text-primary' }, `${currentPage} / ${totalPages}`),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-secondary tz-btn-sm',
                disabled: currentPage >= totalPages,
                onClick: () => {
                  currentPage += 1;
                  render();
                },
              },
              'Next',
              icon('chevron-right', 14),
            ),
          ),
        ),
      );
    };

    renderTable();
    renderBulkBar();
    container.appendChild(page);
  };

  render();
  return () => {
    disposed = true;
    if (cancelPendingSearch) {
      cancelPendingSearch();
      cancelPendingSearch = null;
    }
    disposePopover();
  };
}

function buildMiniKpi(label: string, value: string, meta: string, valueColor: string): HTMLElement {
  return h(
    'div',
    { className: 'tz-kpi-card', style: { padding: '14px 16px', gap: '4px' } },
    h('span', { className: 'tz-kpi-label' }, label),
    h('div', { className: 'tz-kpi-value', style: { fontSize: '1.35rem', color: valueColor } }, value),
    h('span', { className: 'text-2xs text-muted num' }, meta),
  );
}
