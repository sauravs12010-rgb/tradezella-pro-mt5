/* ==========================================================================
   TradeZella Pro — App Shell (Dual-Rail Dark Sidebar, Sticky Topbar,
   7-Mode View Switcher, Notifications, Profile Menu & Global Filter Bar)
   ========================================================================== */

import type {
  AssetClass,
  CurrencyCode,
  DashboardViewMode,
  DateRangePreset,
  TradeSide,
  TradeStatus,
} from '../types/trading';
import {
  exportAllDataJSON,
  getMT5Connections,
  getRealTradeCount,
  getState,
  getSyncStatus,
  getUI,
  openImportModal,
  resetDemoData,
  resetFilters,
  type RouteId,
  setRoute,
  setViewMode,
  subscribeSync,
  type SyncStatus,
  togglePrivacyMode,
  toggleTheme,
  updateFilters,
  updateState,
  updateUI,
} from '../lib/store';
import { MISTAKE_OPTIONS } from '../data/seedData';
import { clsx, debounce, h, toast } from '../lib/dom';
import { icon, tzLogoMark } from '../lib/icons';

type RailGroup =
  | 'home'
  | 'journal'
  | 'backtesting'
  | 'replay'
  | 'ai'
  | 'prop-firms'
  | 'spaces'
  | 'resources'
  | 'settings';

interface NavItemDef {
  id: RouteId;
  orderKey: string;
  label: string;
  icon: string;
  group: RailGroup;
  badge?: () => string | null;
}

const NAV_ITEMS: NavItemDef[] = [
  { id: 'home', orderKey: 'home', label: 'Start My Day', icon: 'home', group: 'home' },
  { id: 'dashboard', orderKey: 'dashboard', label: 'Dashboard', icon: 'dashboard', group: 'journal' },
  { id: 'daily-journal', orderKey: 'daily-journal', label: 'Daily Journal', icon: 'calendar', group: 'journal' },
  { id: 'trades', orderKey: 'trades', label: 'Trades', icon: 'list', group: 'journal' },
  { id: 'notebook', orderKey: 'notebook', label: 'Notebook', icon: 'book-open', group: 'journal' },
  { id: 'reports', orderKey: 'reports', label: 'Reports', icon: 'bar-chart-3', group: 'journal' },
  { id: 'playbooks', orderKey: 'playbooks', label: 'Playbooks', icon: 'target', group: 'journal' },
  { id: 'backtesting', orderKey: 'backtesting', label: 'Backtesting Studio', icon: 'candlestick', group: 'backtesting' },
  { id: 'trade-replay', orderKey: 'replay', label: 'Trade Replay', icon: 'replay', group: 'replay' },
  { id: 'ai-coach', orderKey: 'zella-ai', label: 'Zella AI Coach', icon: 'sparkles', group: 'ai' },
  {
    id: 'agents',
    orderKey: 'zella-ai',
    label: 'AI Agents',
    icon: 'bot',
    group: 'ai',
    badge: () => {
      const n = getState().aiAgents.reduce((acc, a) => acc + a.alerts.filter((al) => !al.dismissed).length, 0);
      return n > 0 ? String(n) : null;
    },
  },
  { id: 'prop-firm', orderKey: 'prop-firms', label: 'Prop Firm Sync', icon: 'trophy', group: 'prop-firms' },
  { id: 'spaces', orderKey: 'spaces', label: 'Spaces Community', icon: 'users', group: 'spaces' },
  { id: 'mentor', orderKey: 'spaces', label: 'Mentor Mode', icon: 'graduation-cap', group: 'spaces' },
  { id: 'resources', orderKey: 'settings', label: 'Resources & Tools', icon: 'compass', group: 'resources' },
  { id: 'settings', orderKey: 'settings', label: 'Settings', icon: 'settings', group: 'settings' },
];

const ROUTE_META: Record<RouteId, { title: string; subtitle: string; group: RailGroup; showFilters: boolean }> = {
  home: { title: 'Start My Day', subtitle: 'Pre-market routine, checklist & morning briefing', group: 'home', showFilters: false },
  dashboard: { title: 'Dashboard', subtitle: 'Performance analytics, Zella Score & trading calendar', group: 'journal', showFilters: true },
  'daily-journal': { title: 'Daily Journal', subtitle: 'Day-by-day intraday P&L cards & execution reflections', group: 'journal', showFilters: true },
  trades: { title: 'Trades', subtitle: 'Full execution log with bulk actions & custom columns', group: 'journal', showFilters: true },
  'trade-detail': { title: 'Trade Detail', subtitle: 'Chart replay, executions, MAE/MFE & coaching insights', group: 'journal', showFilters: false },
  notebook: { title: 'Notebook', subtitle: 'Structured plans, trade reviews & Markdown playbooks', group: 'journal', showFilters: false },
  reports: { title: 'Reports', subtitle: '19 dimensions · 50+ drilled-down analytics & cross-tab', group: 'journal', showFilters: true },
  playbooks: { title: 'Playbooks', subtitle: 'Rule-based setups, compliance & missed opportunities', group: 'journal', showFilters: true },
  'playbook-detail': { title: 'Playbook Detail', subtitle: 'Rules checklist, executed trades & strategy stats', group: 'journal', showFilters: false },
  backtesting: { title: 'Backtesting Studio', subtitle: 'Zero-lookahead bar replay, drawing tools & order ticket', group: 'backtesting', showFilters: false },
  'trade-replay': { title: 'Trade Replay 2.0', subtitle: 'Bar-by-bar execution replay, Level II DOM & tape', group: 'replay', showFilters: false },
  'ai-coach': { title: 'Zella AI Coach', subtitle: 'Grounded analytics Q&A over your filtered trades', group: 'ai', showFilters: true },
  agents: { title: 'AI Agents', subtitle: 'Automated discipline, risk & mindset guardrails', group: 'ai', showFilters: false },
  'prop-firm': { title: 'Prop Firm Sync', subtitle: 'Challenge rules, drawdown buffers, payouts & simulator', group: 'prop-firms', showFilters: false },
  spaces: { title: 'Spaces', subtitle: 'Private trading rooms, shared setups & leaderboards', group: 'spaces', showFilters: false },
  mentor: { title: 'Mentor Mode', subtitle: 'Review queue, structured critique & share links', group: 'spaces', showFilters: false },
  resources: { title: 'Resources & Tools', subtitle: 'Zella University, risk calculators & compounding sim', group: 'resources', showFilters: false },
  settings: { title: 'Settings', subtitle: 'Accounts, rules, tags, sidebar order & data backups', group: 'settings', showFilters: false },
};

const VIEW_MODES: Array<{ id: DashboardViewMode; label: string; short: string }> = [
  { id: 'dollars', label: 'Dollars ($)', short: '$' },
  { id: 'percentage', label: 'Percentage (%)', short: '%' },
  { id: 'r_multiple', label: 'R-Multiple (R)', short: 'R' },
  { id: 'ticks', label: 'Ticks', short: 'Ticks' },
  { id: 'pips', label: 'Pips', short: 'Pips' },
  { id: 'points', label: 'Points', short: 'Pts' },
  { id: 'privacy', label: 'Privacy (••••)', short: '••••' },
];

const DATE_PRESETS: Array<{ id: DateRangePreset; label: string }> = [
  { id: 'all', label: 'All Time' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '14d', label: 'Last 14 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: '90d', label: 'Last 90 Days' },
  { id: 'mtd', label: 'This Month (MTD)' },
  { id: 'ytd', label: 'Year to Date' },
  { id: 'custom', label: 'Custom Range' },
];

function routeActiveMatch(active: RouteId, item: RouteId): boolean {
  if (active === item) return true;
  if (active === 'trade-detail' && item === 'trades') return true;
  if (active === 'playbook-detail' && item === 'playbooks') return true;
  return false;
}

function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getDefaultCustomRange(): { startDate: string; endDate: string } {
  const end = new Date();
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 30);
  return { startDate: toLocalIsoDate(start), endDate: toLocalIsoDate(end) };
}

function countActiveFilters(): number {
  const state = getState();
  const f = state.filters;
  const existingAccountIds = new Set(state.accounts.map((a) => a.id));
  let n = 0;
  if (f.dateRangePreset !== 'all') n += 1;
  if (f.accountIds.some((id) => existingAccountIds.has(id))) n += 1;
  if (f.assetClasses.length > 0) n += 1;
  if (f.sides.length > 0) n += 1;
  if (f.statuses.length > 0) n += 1;
  if (f.playbookIds.length > 0) n += 1;
  if (f.mistakes.length > 0) n += 1;
  if (f.tags.length > 0) n += 1;
  if (f.search.trim()) n += 1;
  if (f.includeBacktest) n += 1;
  if (f.minRating !== undefined) n += 1;
  return n;
}

export interface ShellHandle {
  contentEl: HTMLElement;
  update: () => void;
  destroy: () => void;
}

export function mountShell(root: HTMLElement): ShellHandle {
  let openPopover: 'view' | 'bell' | 'profile' | 'accounts' | 'filters' | null = null;
  let lastRoute: RouteId = getUI().route;

  root.innerHTML = '';

  const railEl = h('aside', { className: 'sidebar-rail dark-scroll', 'aria-label': 'Primary navigation rail' });
  const subnavEl = h('nav', { className: 'sidebar-subnav dark-scroll', 'aria-label': 'Workspace navigation' });
  const sidebarEl = h('div', { className: 'sidebar' }, railEl, subnavEl);
  const mobileBackdrop = h('div', {
    className: 'sidebar-mobile-backdrop',
    style: { display: 'none' },
    onClick: () => updateUI({ mobileMenuOpen: false }),
  });

  const topbarLeft = h('div', { className: 'topbar-left' });
  const topbarRight = h('div', { className: 'topbar-right' });
  const topbarEl = h('header', { className: 'topbar' }, topbarLeft, topbarRight);

  const filterBarEl = h('div', { className: 'filter-bar' });
  const contentEl = h('main', { className: 'flex-1 flex-col min-w-0' });

  const filterLeftGroup = h('div', { className: 'filter-bar-group' });
  const filterDateSlot = h('div', { className: 'flex items-center gap-2' });
  const filterAcctHost = h('div', { className: 'tz-dropdown', dataset: { popoverHost: 'true' } });
  const filterPopoverHost = h('div', { className: 'tz-dropdown', dataset: { popoverHost: 'true' } });
  const filterRightGroup = h('div', { className: 'filter-bar-group' });

  // Search input kept stably mounted across updates so typing never drops focus
  const filterSearchInput = h('input', {
    type: 'text',
    className: 'tz-input tz-input-sm filter-search',
    placeholder: 'Search symbol, setup...',
    style: { minWidth: '220px', width: '220px' },
    value: getState().filters.search,
  });
  const onSearchDebounced = debounce(() => {
    updateFilters({ search: filterSearchInput.value });
  }, 220);
  filterSearchInput.addEventListener('input', onSearchDebounced);

  const clearAllFilters = () => {
    onSearchDebounced.cancel();
    filterSearchInput.value = '';
    resetFilters();
  };

  const searchWrap = h(
    'div',
    { className: 'tz-input-wrap' },
    h('span', { className: 'tz-input-icon' }, icon('search', 13)),
    filterSearchInput
  );
  filterLeftGroup.append(filterDateSlot, filterAcctHost, filterPopoverHost, searchWrap);
  filterBarEl.append(filterLeftGroup, filterRightGroup);

  const aiFab = h(
    'button',
    {
      type: 'button',
      className: 'tz-ai-fab',
      title: 'Open Zella AI Coach',
      'aria-label': 'Open Zella AI Coach',
      onClick: () => setRoute('ai-coach'),
    },
    icon('sparkles', 20)
  );

  const syncPill = h('span', { className: 'tz-badge tz-badge-neutral', style: { fontSize: '10px' } });
  const updateSyncPill = (status: SyncStatus) => {
    syncPill.className = clsx(
      'tz-badge',
      status === 'saved' && 'tz-badge-win',
      status === 'saving' && 'tz-badge-info',
      status === 'offline' && 'tz-badge-warn',
      status === 'idle' && 'tz-badge-neutral'
    );
    syncPill.style.fontSize = '10px';
    syncPill.textContent =
      status === 'saved' ? 'Saved' : status === 'saving' ? 'Saving...' : status === 'offline' ? 'Local' : 'Ready';
  };
  updateSyncPill(getSyncStatus());
  const unsubSync = subscribeSync(updateSyncPill);

  const mainEl = h('div', { className: 'app-main' }, topbarEl, filterBarEl, contentEl);
  const shellEl = h('div', { className: 'app-shell' }, sidebarEl, mobileBackdrop, mainEl, aiFab);
  root.appendChild(shellEl);

  const onDocClick = (e: MouseEvent) => {
    if (!openPopover) return;
    const target = e.target as Node;
    if ((target as Element)?.closest?.('[data-popover-host="true"]')) return;
    openPopover = null;
    update();
  };
  document.addEventListener('click', onDocClick);

  const onDocKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    if (document.querySelector('.tz-modal-backdrop, .tz-drawer-backdrop')) return;
    if (openPopover) {
      openPopover = null;
      update();
      return;
    }
    if (getUI().mobileMenuOpen) {
      updateUI({ mobileMenuOpen: false });
    }
  };
  document.addEventListener('keydown', onDocKey);

  function renderRail() {
    const ui = getUI();
    const activeGroup = ROUTE_META[ui.route].group;
    railEl.innerHTML = '';

    const logoBtn = h(
      'button',
      {
        type: 'button',
        className: 'sidebar-logo',
        title: 'TradeZella Pro — Start My Day',
        onClick: () => setRoute('home'),
      },
      tzLogoMark(38)
    );
    logoBtn.style.background = 'transparent';
    logoBtn.style.boxShadow = 'none';
    logoBtn.style.padding = '0';

    const topGroups: Array<{ group: RailGroup; icon: string; title: string; route: RouteId }> = [
      { group: 'home', icon: 'home', title: 'Start My Day', route: 'home' },
      { group: 'journal', icon: 'dashboard', title: 'Journal & Analytics', route: 'dashboard' },
      { group: 'backtesting', icon: 'candlestick', title: 'Backtesting Studio', route: 'backtesting' },
      { group: 'replay', icon: 'replay', title: 'Trade Replay', route: 'trade-replay' },
      { group: 'ai', icon: 'sparkles', title: 'Zella AI & Agents', route: 'ai-coach' },
      { group: 'prop-firms', icon: 'trophy', title: 'Prop Firm Sync', route: 'prop-firm' },
      { group: 'spaces', icon: 'users', title: 'Spaces & Mentor Mode', route: 'spaces' },
      { group: 'resources', icon: 'compass', title: 'Resources & Tools', route: 'resources' },
    ];

    railEl.append(
      logoBtn,
      h(
        'div',
        { className: 'sidebar-rail-group' },
        ...topGroups.map((g) =>
          h(
            'button',
            {
              type: 'button',
              className: clsx('sidebar-rail-btn', activeGroup === g.group && 'active'),
              title: g.title,
              'aria-label': g.title,
              onClick: () => setRoute(g.route),
            },
            icon(g.icon, 19)
          )
        )
      ),
      h(
        'div',
        { className: 'sidebar-rail-bottom' },
        h('div', { className: 'sidebar-rail-divider' }),
        h(
          'button',
          {
            type: 'button',
            className: clsx('sidebar-rail-btn', activeGroup === 'settings' && 'active'),
            title: 'Settings',
            'aria-label': 'Settings',
            onClick: () => setRoute('settings'),
          },
          icon('settings', 18)
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'sidebar-rail-btn',
            title: getState().settings.theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
            'aria-label': 'Toggle theme',
            onClick: () => toggleTheme(),
          },
          icon(getState().settings.theme === 'dark' ? 'sun' : 'moon', 18)
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'sidebar-rail-btn',
            title: ui.subnavCollapsed ? 'Expand sidebar menu' : 'Collapse sidebar menu',
            'aria-label': 'Toggle sidebar submenu',
            onClick: () => updateUI({ subnavCollapsed: !ui.subnavCollapsed }),
          },
          icon(ui.subnavCollapsed ? 'panel-left-open' : 'panel-left-close', 18)
        )
      )
    );
  }

  function renderSubnav() {
    const state = getState();
    const ui = getUI();
    subnavEl.className = clsx('sidebar-subnav dark-scroll', ui.subnavCollapsed && 'collapsed');
    subnavEl.innerHTML = '';

    const orderMap = new Map<string, number>();
    const rawOrder = Array.isArray(state.settings.sidebarOrder) ? state.settings.sidebarOrder : [];
    rawOrder.forEach((key, idx) => orderMap.set(key, idx));
    const navIdx = new Map<RouteId, number>();
    NAV_ITEMS.forEach((item, idx) => navIdx.set(item.id, idx));
    // Matches SettingsPage.ts SIDEBAR_SECTIONS / SIDEBAR_META keys and fallback rank
    const sortFn = (a: NavItemDef, b: NavItemDef) => {
      const diff = (orderMap.get(a.orderKey) ?? 999) - (orderMap.get(b.orderKey) ?? 999);
      return diff !== 0 ? diff : (navIdx.get(a.id) ?? 999) - (navIdx.get(b.id) ?? 999);
    };

    const trackingItems = NAV_ITEMS.filter((i) => i.group === 'home' || i.group === 'journal').sort(sortFn);
    const labItems = NAV_ITEMS.filter((i) => i.group === 'backtesting' || i.group === 'replay' || i.group === 'ai').sort(sortFn);
    const growItems = NAV_ITEMS.filter((i) => i.group === 'prop-firms' || i.group === 'spaces' || i.group === 'resources' || i.group === 'settings').sort(sortFn);

    const makeSection = (title: string, items: NavItemDef[]) =>
      h(
        'div',
        { className: 'sidebar-nav-section' },
        h('div', { className: 'sidebar-nav-heading' }, title),
        ...items.map((item) => {
          const badgeVal = item.badge?.();
          const active = routeActiveMatch(ui.route, item.id);
          return h(
            'button',
            {
              type: 'button',
              className: clsx('sidebar-nav-item', active && 'active'),
              onClick: () => setRoute(item.id),
            },
            h(
              'span',
              { className: 'sidebar-nav-item-label' },
              icon(item.icon, 16),
              h('span', null, item.label)
            ),
            badgeVal ? h('span', { className: 'sidebar-nav-badge sidebar-nav-badge-brand' }, badgeVal) : null
          );
        })
      );

    const activeAccts = state.accounts.filter((a) => !a.archived).length;
    const creditsUsed = 360 + Math.min(state.trades.length, 400);
    const creditsCap = 1500;
    const creditsPct = Math.round(((creditsCap - creditsUsed) / creditsCap) * 100);

    subnavEl.append(
      h(
        'div',
        { className: 'sidebar-subnav-header' },
        h(
          'div',
          { className: 'sidebar-brand-name' },
          'TradeZella',
          h('span', { className: 'sidebar-pro-tag' }, state.userProfile.plan || 'PRO')
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'sidebar-collapse-btn',
            title: 'Collapse panel',
            'aria-label': 'Collapse navigation panel',
            onClick: () => {
              if (window.matchMedia('(max-width: 768px)').matches) {
                updateUI({ mobileMenuOpen: false });
              } else {
                updateUI({ subnavCollapsed: true, mobileMenuOpen: false });
              }
            },
          },
          icon('chevron-left', 16)
        )
      ),
      h(
        'div',
        { className: 'sidebar-subnav-body dark-scroll' },
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary w-full',
            style: { height: '38px', fontWeight: '600' },
            onClick: () => openImportModal('manual'),
          },
          icon('plus', 16),
          'Add Trade'
        ),
        makeSection('Tracking & Journal', trackingItems),
        makeSection('Execution Lab & AI', labItems),
        makeSection('Funded & Workspace', growItems)
      ),
      h(
        'div',
        { className: 'sidebar-subnav-footer' },
        h(
          'div',
          {
            style: {
              padding: '10px',
              borderRadius: '10px',
              background: 'rgba(255,255,255,0.04)',
              border: '1px solid var(--sidebar-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: '7px',
            },
          },
          h(
            'div',
            { className: 'flex items-center justify-between text-2xs', style: { color: 'var(--sidebar-text)' } },
            h(
              'span',
              { className: 'flex items-center gap-1' },
              h('span', { style: { width: '7px', height: '7px', borderRadius: '999px', background: '#10B981', display: 'inline-block' } }),
              `${activeAccts} Active Accounts`
            ),
            h('span', { style: { color: 'var(--sidebar-text-muted)' } }, `${state.trades.length} trades`)
          ),
          h(
            'div',
            { className: 'flex-col gap-1' },
            h(
              'div',
              { className: 'flex justify-between text-2xs', style: { color: 'var(--sidebar-text-muted)' } },
              h('span', null, 'Zella AI Credits'),
              h('span', { className: 'num' }, `${creditsCap - creditsUsed} / ${creditsCap}`)
            ),
            h(
              'div',
              { style: { height: '4px', borderRadius: '99px', background: 'rgba(255,255,255,0.1)', overflow: 'hidden' } },
              h('div', { style: { width: `${creditsPct}%`, height: '100%', background: '#5B4AF6', borderRadius: '99px' } })
            )
          )
        )
      )
    );
  }

  function renderTopbar() {
    const state = getState();
    const ui = getUI();
    const meta = ROUTE_META[ui.route];
    const currentMode: DashboardViewMode = state.settings.privacyMode
      ? 'privacy'
      : state.settings.defaultViewMode;
    const modeObj = VIEW_MODES.find((m) => m.id === currentMode) || VIEW_MODES[0];

    const unreadAlerts = state.aiAgents.flatMap((agent) =>
      agent.alerts
        .filter((al) => !al.dismissed)
        .map((al) => ({ agentId: agent.id, agentName: agent.name, alert: al }))
    );

    topbarLeft.innerHTML = '';
    topbarLeft.append(
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-ghost tz-btn-icon mobile-menu-trigger',
          'aria-label': 'Open menu',
          onClick: () => updateUI({ mobileMenuOpen: !ui.mobileMenuOpen }),
        },
        icon('menu', 18)
      ),
      h(
        'div',
        { className: 'topbar-title-group' },
        h(
          'div',
          { className: 'flex items-center gap-2' },
          h('span', { className: 'topbar-title' }, meta.title),
          syncPill,
          (() => {
            const realCount = getRealTradeCount();
            const hasLiveConn = getMT5Connections().some((c) => Boolean(c.lastSyncAt));
            const isLive = realCount > 0 || hasLiveConn;
            return h(
              'button',
              {
                type: 'button',
                className: clsx('tz-badge', isLive ? 'tz-badge-win tz-badge-dot' : 'tz-badge-warn'),
                style: { fontSize: '10px', cursor: 'pointer', flexShrink: '0' },
                title: isLive
                  ? `Showing ${realCount} real MT5 trade(s). Click to manage MT5 bridges.`
                  : 'Viewing demo sample data. Click to connect a real MetaTrader 5 account.',
                onClick: () =>
                  isLive
                    ? setRoute('settings', { settingsTab: 'mt5' })
                    : openImportModal('mt5'),
              },
              isLive ? 'MT5 LIVE' : 'DEMO DATA'
            );
          })()
        ),
        h('span', { className: 'topbar-subtitle' }, meta.subtitle)
      )
    );

    const prevBellScroll =
      topbarRight.querySelector<HTMLElement>('[data-popover-scroll="bell"]')?.scrollTop ?? 0;
    topbarRight.innerHTML = '';

    // 7-Mode View Switcher dropdown
    const viewHost = h('div', { className: 'tz-dropdown', dataset: { popoverHost: 'true' } });
    viewHost.appendChild(
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-secondary tz-btn-sm',
          title: 'Switch dashboard metric view',
          onClick: () => {
            openPopover = openPopover === 'view' ? null : 'view';
            update();
          },
        },
        icon(currentMode === 'privacy' ? 'eye-off' : 'sliders', 13),
        h('span', { className: 'num' }, modeObj.short),
        icon('chevron-down', 12)
      )
    );
    if (openPopover === 'view') {
      viewHost.appendChild(
        h(
          'div',
          { className: 'tz-dropdown-menu' },
          h('div', { className: 'tz-dropdown-label' }, 'Display Metric Mode'),
          ...VIEW_MODES.map((m) =>
            h(
              'button',
              {
                type: 'button',
                className: clsx('tz-dropdown-item', currentMode === m.id && 'active'),
                onClick: () => {
                  setViewMode(m.id);
                  openPopover = null;
                },
              },
              h('span', null, m.label),
              currentMode === m.id ? icon('check', 13) : null
            )
          )
        )
      );
    }

    // Quick Privacy toggle button
    const privacyBtn = h(
      'button',
      {
        type: 'button',
        className: clsx('tz-btn tz-btn-icon tz-btn-sm', currentMode === 'privacy' ? 'tz-btn-primary' : 'tz-btn-ghost'),
        title: currentMode === 'privacy' ? 'Show amounts' : 'Privacy mode (mask amounts)',
        'aria-label': 'Toggle privacy mode',
        onClick: () => togglePrivacyMode(),
      },
      icon(currentMode === 'privacy' ? 'eye-off' : 'eye', 16)
    );

    // Theme toggle
    const themeBtn = h(
      'button',
      {
        type: 'button',
        className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
        title: state.settings.theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        'aria-label': 'Toggle dark mode',
        onClick: () => toggleTheme(),
      },
      icon(state.settings.theme === 'dark' ? 'sun' : 'moon', 16)
    );

    // Notifications bell popover
    const bellHost = h('div', { className: 'tz-dropdown', dataset: { popoverHost: 'true' } });
    const bellBtn = h(
      'button',
      {
        type: 'button',
        className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm relative',
        title: 'AI Agent Alerts & Notifications',
        'aria-label': 'Notifications',
        onClick: () => {
          openPopover = openPopover === 'bell' ? null : 'bell';
          update();
        },
      },
      icon('bell', 16),
      unreadAlerts.length > 0
        ? h(
            'span',
            {
              style: {
                position: 'absolute',
                top: '2px',
                right: '2px',
                minWidth: '14px',
                height: '14px',
                padding: '0 3px',
                borderRadius: '99px',
                background: 'var(--loss)',
                color: '#fff',
                fontSize: '9px',
                fontWeight: '700',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              },
            },
            String(Math.min(unreadAlerts.length, 9))
          )
        : null
    );
    bellHost.appendChild(bellBtn);
    if (openPopover === 'bell') {
      const bellMenu = h(
        'div',
        {
          className: 'tz-dropdown-menu',
          dataset: { popoverScroll: 'bell' },
          style: { width: '320px', maxHeight: '380px', overflowY: 'auto' },
        },
          h(
            'div',
            { className: 'flex items-center justify-between', style: { padding: '6px 10px' } },
            h('span', { className: 'tz-dropdown-label', style: { padding: '0' } }, `Agent Alerts (${unreadAlerts.length})`),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-ghost tz-btn-sm',
                style: { height: '24px', padding: '0 6px' },
                onClick: () => {
                  openPopover = null;
                  setRoute('agents');
                },
              },
              'Open Agents'
            )
          ),
          h('div', { className: 'tz-dropdown-divider' }),
          unreadAlerts.length === 0
            ? h('div', { className: 'text-xs text-muted text-center', style: { padding: '20px' } }, 'All clear — zero unread agent alerts.')
            : h(
                'div',
                { className: 'flex-col gap-1' },
                ...unreadAlerts.slice(0, 6).map(({ agentId, agentName, alert }) =>
                  h(
                    'div',
                    {
                      style: {
                        padding: '8px 10px',
                        borderRadius: '8px',
                        background: 'var(--bg-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px',
                      },
                    },
                    h(
                      'div',
                      { className: 'flex items-center justify-between gap-2' },
                      h(
                        'span',
                        {
                          className: clsx(
                            'tz-badge',
                            alert.severity === 'critical'
                              ? 'tz-badge-loss'
                              : alert.severity === 'warning'
                                ? 'tz-badge-warn'
                                : 'tz-badge-info'
                          ),
                        },
                        agentName
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'tz-btn tz-btn-ghost tz-btn-sm',
                          style: { height: '20px', padding: '0 5px', fontSize: '10px' },
                          onClick: () => {
                            updateState((s) => {
                              const ag = s.aiAgents.find((a) => a.id === agentId);
                              const target = ag?.alerts.find((x) => x.id === alert.id);
                              if (target) target.dismissed = true;
                            });
                          },
                        },
                        'Dismiss'
                      )
                    ),
                    h('div', { className: 'text-xs', style: { color: 'var(--text-primary)' } }, alert.message)
                  )
                )
              )
      );
      bellHost.appendChild(bellMenu);
    }

    // Profile avatar menu
    const profileHost = h('div', { className: 'tz-dropdown', dataset: { popoverHost: 'true' } });
    profileHost.appendChild(
      h(
        'button',
        {
          type: 'button',
          className: 'tz-avatar tz-avatar-sm',
          style: { border: '1px solid var(--brand-border)', cursor: 'pointer' },
          title: state.userProfile.name,
          onClick: () => {
            openPopover = openPopover === 'profile' ? null : 'profile';
            update();
          },
        },
        state.userProfile.initials || 'TZ'
      )
    );
    if (openPopover === 'profile') {
      profileHost.appendChild(
        h(
          'div',
          { className: 'tz-dropdown-menu', style: { width: '240px' } },
          h(
            'div',
            { style: { padding: '8px 10px' } },
            h('div', { className: 'font-semibold text-sm' }, state.userProfile.name),
            h('div', { className: 'text-2xs text-muted' }, `${state.userProfile.handle} · ${state.userProfile.plan} Plan`)
          ),
          h('div', { className: 'tz-dropdown-divider' }),
          h('div', { className: 'tz-dropdown-label' }, 'Base Currency'),
          h(
            'div',
            { className: 'flex gap-1', style: { padding: '2px 8px 6px' } },
            ...(['USD', 'INR', 'EUR', 'GBP'] as CurrencyCode[]).map((cur) =>
              h(
                'button',
                {
                  type: 'button',
                  className: clsx('tz-chip', state.settings.currency === cur && 'tz-chip-active'),
                  style: { height: '24px', padding: '0 8px', fontSize: '11px' },
                  onClick: () => {
                    updateState((s) => {
                      s.settings.currency = cur;
                    });
                  },
                },
                cur
              )
            )
          ),
          h('div', { className: 'tz-dropdown-divider' }),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-dropdown-item',
              onClick: () => {
                openPopover = null;
                setRoute('settings');
              },
            },
            h('span', { className: 'flex items-center gap-2' }, icon('settings', 14), 'Settings')
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-dropdown-item',
              onClick: () => {
                openPopover = null;
                exportAllDataJSON();
                toast('Exported full TradeZella JSON backup.', 'success');
              },
            },
            h('span', { className: 'flex items-center gap-2' }, icon('download', 14), 'Export Backup JSON')
          ),
          h('div', { className: 'tz-dropdown-divider' }),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-dropdown-item text-loss',
              onClick: () => {
                openPopover = null;
                if (window.confirm('Reset all data back to the default demo dataset?')) {
                  resetDemoData();
                  toast('Demo dataset restored.', 'info');
                }
              },
            },
            h('span', { className: 'flex items-center gap-2' }, icon('rotate-ccw', 14), 'Reset Demo Data')
          )
        )
      );
    }

    topbarRight.append(
      viewHost,
      privacyBtn,
      themeBtn,
      bellHost,
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-primary tz-btn-sm',
          onClick: () => openImportModal('brokers'),
        },
        icon('plus', 14),
        'Import'
      ),
      profileHost
    );

    if (prevBellScroll > 0) {
      const nextBellMenu = topbarRight.querySelector<HTMLElement>('[data-popover-scroll="bell"]');
      if (nextBellMenu) nextBellMenu.scrollTop = prevBellScroll;
    }
  }

  function renderFilterBar() {
    const state = getState();
    const ui = getUI();
    const show = ROUTE_META[ui.route].showFilters;
    filterBarEl.style.display = show ? 'flex' : 'none';
    if (!show) return;

    const f = state.filters;
    const activeCount = countActiveFilters();

    if (document.activeElement !== filterSearchInput && filterSearchInput.value !== f.search) {
      filterSearchInput.value = f.search;
    }

    // Preserve scroll positions for scrollable filter popovers before rebuilding
    const prevAcctScroll =
      filterAcctHost.querySelector<HTMLElement>('[data-popover-scroll="accounts"]')?.scrollTop ?? 0;
    const prevFilterScroll =
      filterPopoverHost.querySelector<HTMLElement>('[data-popover-scroll="filters"]')?.scrollTop ?? 0;

    // Date range selector & custom range inputs
    filterDateSlot.innerHTML = '';
    const dateSelect = h(
      'select',
      {
        className: 'tz-select tz-select-sm',
        style: { width: '150px' },
        'aria-label': 'Date range filter',
        onChange: (e: Event) => {
          const preset = (e.target as HTMLSelectElement).value as DateRangePreset;
          if (preset === 'custom') {
            const defaults = getDefaultCustomRange();
            let startDate = f.startDate || defaults.startDate;
            let endDate = f.endDate || defaults.endDate;
            if (startDate && endDate && startDate > endDate) {
              [startDate, endDate] = [endDate, startDate];
            }
            updateFilters({ dateRangePreset: 'custom', startDate, endDate });
          } else {
            updateFilters({ dateRangePreset: preset });
          }
        },
      },
      ...DATE_PRESETS.map((p) =>
        h('option', { value: p.id, selected: f.dateRangePreset === p.id }, p.label)
      )
    );
    filterDateSlot.appendChild(dateSelect);

    if (f.dateRangePreset === 'custom') {
      filterDateSlot.append(
        h('input', {
          type: 'date',
          className: 'tz-input tz-input-sm',
          style: { width: '132px' },
          'aria-label': 'Start date',
          value: f.startDate || '',
          max: f.endDate || undefined,
          onChange: (e: Event) => {
            const nextStart = (e.target as HTMLInputElement).value;
            const curEnd = f.endDate || '';
            if (nextStart && curEnd && nextStart > curEnd) {
              updateFilters({ startDate: curEnd, endDate: nextStart });
            } else {
              updateFilters({ startDate: nextStart || undefined });
            }
          },
        }),
        h('span', { className: 'text-xs text-muted' }, '→'),
        h('input', {
          type: 'date',
          className: 'tz-input tz-input-sm',
          style: { width: '132px' },
          'aria-label': 'End date',
          value: f.endDate || '',
          min: f.startDate || undefined,
          onChange: (e: Event) => {
            const nextEnd = (e.target as HTMLInputElement).value;
            const curStart = f.startDate || '';
            if (curStart && nextEnd && curStart > nextEnd) {
              updateFilters({ startDate: nextEnd, endDate: curStart });
            } else {
              updateFilters({ endDate: nextEnd || undefined });
            }
          },
        })
      );
    }

    // Accounts multi-select dropdown (filter out stale deleted account IDs)
    const existingAccountMap = new Map(state.accounts.map((a) => [a.id, a]));
    const validAccountIds = f.accountIds.filter((id) => existingAccountMap.has(id));
    const acctLabel =
      validAccountIds.length === 0
        ? 'All Accounts'
        : validAccountIds.length === 1
          ? existingAccountMap.get(validAccountIds[0])?.name || '1 Account'
          : `${validAccountIds.length} Accounts`;

    filterAcctHost.innerHTML = '';
    filterAcctHost.appendChild(
      h(
        'button',
        {
          type: 'button',
          className: clsx('tz-btn tz-btn-secondary tz-btn-sm', validAccountIds.length > 0 && 'text-brand'),
          onClick: () => {
            openPopover = openPopover === 'accounts' ? null : 'accounts';
            update();
          },
        },
        icon('wallet', 13),
        acctLabel,
        icon('chevron-down', 12)
      )
    );
    if (openPopover === 'accounts') {
      const acctMenu = h(
        'div',
        {
          className: 'tz-dropdown-menu tz-dropdown-menu-left',
          dataset: { popoverScroll: 'accounts' },
          style: { width: '250px', maxHeight: '360px', overflowY: 'auto' },
        },
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-dropdown-item', validAccountIds.length === 0 && 'active'),
            onClick: () => updateFilters({ accountIds: [] }),
          },
          'All Accounts',
          validAccountIds.length === 0 ? icon('check', 13) : null
        ),
        h('div', { className: 'tz-dropdown-divider' }),
        ...state.accounts.map((a) => {
          const checked = validAccountIds.includes(a.id);
          return h(
            'button',
            {
              type: 'button',
              className: clsx('tz-dropdown-item', checked && 'active'),
              onClick: () => {
                const next = checked
                  ? validAccountIds.filter((id) => id !== a.id)
                  : [...validAccountIds, a.id];
                updateFilters({ accountIds: next });
              },
            },
            h(
              'span',
              { className: 'flex items-center gap-2 truncate' },
              h('span', { style: { width: '8px', height: '8px', borderRadius: '99px', background: a.color, flexShrink: '0' } }),
              h('span', { className: 'truncate' }, a.name)
            ),
            checked ? icon('check', 13) : null
          );
        })
      );
      filterAcctHost.appendChild(acctMenu);
      if (prevAcctScroll > 0) acctMenu.scrollTop = prevAcctScroll;
    }

    // Multi-filter popover
    filterPopoverHost.innerHTML = '';
    filterPopoverHost.appendChild(
      h(
        'button',
        {
          type: 'button',
          className: clsx('tz-btn tz-btn-secondary tz-btn-sm', activeCount > 0 && 'text-brand'),
          onClick: () => {
            openPopover = openPopover === 'filters' ? null : 'filters';
            update();
          },
        },
        icon('filter', 13),
        'Filters',
        activeCount > 0
          ? h('span', { className: 'tz-badge tz-badge-brand', style: { padding: '0 6px' } }, String(activeCount))
          : null
      )
    );
    if (openPopover === 'filters') {
      const toggleArr = <T extends string>(arr: T[], val: T): T[] =>
        arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val];

      const tagSet = new Set<string>();
      for (const cat of state.customTagCategories ?? []) {
        for (const v of cat.values ?? []) if (v) tagSet.add(v);
      }
      for (const t of state.trades) {
        for (const tg of t.tags ?? []) if (tg) tagSet.add(tg);
        for (const vals of Object.values(t.customTags ?? {})) {
          for (const v of vals ?? []) if (v) tagSet.add(v);
        }
      }
      for (const tg of f.tags) if (tg) tagSet.add(tg);
      const availableTags = Array.from(tagSet).sort((a, b) => a.localeCompare(b));

      const filterMenu = h(
        'div',
        {
          className: 'tz-dropdown-menu tz-dropdown-menu-left',
          dataset: { popoverScroll: 'filters' },
          style: { width: '340px', maxHeight: '460px', overflowY: 'auto', padding: '12px', display: 'flex', flexDirection: 'column', gap: '12px' },
        },
        h(
          'div',
          { className: 'flex-col gap-1' },
          h('span', { className: 'tz-label' }, 'Asset Class'),
          h(
            'div',
            { className: 'flex flex-wrap gap-1' },
            ...(['Futures', 'Stocks', 'Options', 'Forex', 'Crypto'] as AssetClass[]).map((ac) =>
              h(
                'button',
                {
                  type: 'button',
                  className: clsx('tz-chip', f.assetClasses.includes(ac) && 'tz-chip-active'),
                  style: { height: '24px', fontSize: '11px' },
                  onClick: () => updateFilters({ assetClasses: toggleArr(f.assetClasses, ac) }),
                },
                ac
              )
            )
          )
        ),
        h(
          'div',
          { className: 'flex-col gap-1' },
          h('span', { className: 'tz-label' }, 'Direction'),
          h(
            'div',
            { className: 'flex gap-1' },
            ...(['Long', 'Short'] as TradeSide[]).map((sd) =>
              h(
                'button',
                {
                  type: 'button',
                  className: clsx('tz-chip', f.sides.includes(sd) && 'tz-chip-active'),
                  style: { height: '24px', fontSize: '11px' },
                  onClick: () => updateFilters({ sides: toggleArr(f.sides, sd) }),
                },
                sd
              )
            )
          )
        ),
        h(
          'div',
          { className: 'flex-col gap-1' },
          h('span', { className: 'tz-label' }, 'Status'),
          h(
            'div',
            { className: 'flex flex-wrap gap-1' },
            ...(['Win', 'Loss', 'Breakeven', 'Open'] as TradeStatus[]).map((st) =>
              h(
                'button',
                {
                  type: 'button',
                  className: clsx('tz-chip', f.statuses.includes(st) && 'tz-chip-active'),
                  style: { height: '24px', fontSize: '11px' },
                  onClick: () => updateFilters({ statuses: toggleArr(f.statuses, st) }),
                },
                st
              )
            )
          )
        ),
        h(
          'div',
          { className: 'flex-col gap-1' },
          h('span', { className: 'tz-label' }, 'Playbook'),
          h(
            'div',
            { className: 'flex flex-wrap gap-1' },
            ...state.playbooks.map((pb) =>
              h(
                'button',
                {
                  type: 'button',
                  className: clsx('tz-chip', f.playbookIds.includes(pb.id) && 'tz-chip-active'),
                  style: { height: '24px', fontSize: '11px' },
                  onClick: () => updateFilters({ playbookIds: toggleArr(f.playbookIds, pb.id) }),
                },
                `${pb.emoji} ${pb.name.split(' ')[0]}`
              )
            )
          )
        ),
        h(
          'div',
          { className: 'flex-col gap-1' },
          h('span', { className: 'tz-label' }, 'Mistakes'),
          h(
            'div',
            { className: 'flex flex-wrap gap-1' },
            ...MISTAKE_OPTIONS.map((mk) =>
              h(
                'button',
                {
                  type: 'button',
                  className: clsx('tz-chip', f.mistakes.includes(mk) && 'tz-chip-active'),
                  style: { height: '24px', fontSize: '11px' },
                  onClick: () => updateFilters({ mistakes: toggleArr(f.mistakes, mk) }),
                },
                mk
              )
            )
          )
        ),
        availableTags.length > 0
          ? h(
              'div',
              { className: 'flex-col gap-1' },
              h('span', { className: 'tz-label' }, 'Tags'),
              h(
                'div',
                { className: 'flex flex-wrap gap-1' },
                ...availableTags.map((tg) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      className: clsx('tz-chip', f.tags.includes(tg) && 'tz-chip-active'),
                      style: { height: '24px', fontSize: '11px' },
                      onClick: () => updateFilters({ tags: toggleArr(f.tags, tg) }),
                    },
                    tg
                  )
                )
              )
            )
          : null,
        h(
          'div',
          { className: 'flex-col gap-1' },
          h('span', { className: 'tz-label' }, 'Minimum Rating'),
          h(
            'select',
            {
              className: 'tz-select tz-select-sm',
              'aria-label': 'Minimum trade rating',
              onChange: (e: Event) => {
                const raw = (e.target as HTMLSelectElement).value;
                updateFilters({ minRating: raw ? Number(raw) : undefined });
              },
            },
            h('option', { value: '', selected: f.minRating === undefined }, 'Any rating'),
            ...[1, 2, 3, 4, 5].map((r) =>
              h(
                'option',
                { value: String(r), selected: f.minRating === r },
                `${r}+ ${'★'.repeat(r)}`
              )
            )
          )
        ),
        h(
          'div',
          { className: 'flex items-center justify-between', style: { paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' } },
          h(
            'label',
            { className: 'tz-toggle' },
            h('input', {
              type: 'checkbox',
              checked: f.includeBacktest,
              onChange: (e: Event) => updateFilters({ includeBacktest: (e.target as HTMLInputElement).checked }),
            }),
            h('span', { className: 'tz-toggle-track' }, h('span', { className: 'tz-toggle-thumb' })),
            h('span', { className: 'tz-toggle-label text-xs' }, 'Include Backtest Trades')
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-sm text-loss',
              onClick: () => {
                clearAllFilters();
                openPopover = null;
              },
            },
            'Reset'
          )
        )
      );
      filterPopoverHost.appendChild(filterMenu);
      if (prevFilterScroll > 0) filterMenu.scrollTop = prevFilterScroll;
    }

    // Active filter chips + Clear All
    filterRightGroup.innerHTML = '';
    const chips: Array<{ label: string; remove: () => void }> = [];
    for (const id of validAccountIds) {
      const name = existingAccountMap.get(id)?.name || 'Account';
      chips.push({ label: name, remove: () => updateFilters({ accountIds: f.accountIds.filter((x) => x !== id) }) });
    }
    for (const ac of f.assetClasses) chips.push({ label: ac, remove: () => updateFilters({ assetClasses: f.assetClasses.filter((x) => x !== ac) }) });
    for (const sd of f.sides) chips.push({ label: sd, remove: () => updateFilters({ sides: f.sides.filter((x) => x !== sd) }) });
    for (const st of f.statuses) chips.push({ label: st, remove: () => updateFilters({ statuses: f.statuses.filter((x) => x !== st) }) });
    for (const pid of f.playbookIds) {
      const name = state.playbooks.find((p) => p.id === pid)?.name.split(' ')[0] || 'Playbook';
      chips.push({ label: name, remove: () => updateFilters({ playbookIds: f.playbookIds.filter((x) => x !== pid) }) });
    }
    for (const mk of f.mistakes) chips.push({ label: mk, remove: () => updateFilters({ mistakes: f.mistakes.filter((x) => x !== mk) }) });
    for (const tg of f.tags) chips.push({ label: `#${tg}`, remove: () => updateFilters({ tags: f.tags.filter((x) => x !== tg) }) });
    if (f.minRating !== undefined) chips.push({ label: `${f.minRating}+ ★`, remove: () => updateFilters({ minRating: undefined }) });
    if (f.search.trim()) {
      const q = f.search.trim();
      chips.push({
        label: `"${q.length > 16 ? `${q.slice(0, 15)}…` : q}"`,
        remove: () => {
          onSearchDebounced.cancel();
          filterSearchInput.value = '';
          updateFilters({ search: '' });
        },
      });
    }
    if (f.includeBacktest) chips.push({ label: '+Backtest', remove: () => updateFilters({ includeBacktest: false }) });

    for (const c of chips.slice(0, 5)) {
      filterRightGroup.appendChild(
        h(
          'span',
          { className: 'tz-chip tz-chip-active tz-chip-removable', style: { height: '24px', fontSize: '11px' } },
          c.label,
          h('button', { type: 'button', 'aria-label': `Remove ${c.label}`, onClick: c.remove }, '×')
        )
      );
    }
    if (chips.length > 5) {
      const remaining = chips.length - 5;
      filterRightGroup.appendChild(
        h(
          'button',
          {
            type: 'button',
            className: 'tz-chip tz-chip-active',
            style: { height: '24px', fontSize: '11px', cursor: 'pointer' },
            title: `Show ${remaining} more active filters`,
            onClick: () => {
              openPopover = 'filters';
              update();
            },
          },
          `+${remaining} more`
        )
      );
    }
    if (activeCount > 0) {
      filterRightGroup.appendChild(
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-ghost tz-btn-sm text-loss',
            style: { height: '26px' },
            onClick: () => clearAllFilters(),
          },
          'Clear All'
        )
      );
    }
  }

  function update() {
    const ui = getUI();
    if (ui.route !== lastRoute) {
      lastRoute = ui.route;
      openPopover = null;
    }
    sidebarEl.className = clsx('sidebar', ui.mobileMenuOpen && 'mobile-open');
    mobileBackdrop.style.display = ui.mobileMenuOpen ? 'block' : 'none';
    aiFab.style.display =
      ui.route === 'ai-coach' || ui.route === 'backtesting' || ui.route === 'trade-replay' ? 'none' : 'flex';

    renderRail();
    renderSubnav();
    renderTopbar();
    renderFilterBar();
  }

  update();

  return {
    contentEl,
    update,
    destroy: () => {
      onSearchDebounced.cancel();
      filterSearchInput.removeEventListener('input', onSearchDebounced);
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onDocKey);
      unsubSync();
    },
  };
}
