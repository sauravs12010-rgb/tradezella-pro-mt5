/* ==========================================================================
   TradeZella Pro — Typed Reactive Application Store & Persistence Layer
   Hydrates from GET /api/state -> localStorage -> createSeedState()
   ========================================================================== */

import type {
  AppState,
  DashboardViewMode,
  FilterState,
  Playbook,
  Trade,
  TradingAccount,
} from '../types/trading';
import { createSeedState, DEFAULT_SETTINGS, INITIAL_FILTERS } from '../data/seedData';
import { filterTrades } from '../utils/analytics';
import { formatMetric, type MetricFormatContext } from '../utils/formatters';
import { debounce, downloadFile, toast } from './dom';

export type RouteId =
  | 'home'
  | 'dashboard'
  | 'daily-journal'
  | 'trades'
  | 'trade-detail'
  | 'notebook'
  | 'reports'
  | 'playbooks'
  | 'playbook-detail'
  | 'backtesting'
  | 'trade-replay'
  | 'ai-coach'
  | 'agents'
  | 'prop-firm'
  | 'spaces'
  | 'mentor'
  | 'resources'
  | 'settings';

export type SyncStatus = 'idle' | 'saving' | 'saved' | 'offline';

export interface UIState {
  route: RouteId;
  selectedTradeId: string | null;
  selectedJournalDate: string | null;
  selectedPlaybookId: string | null;
  selectedReplayTradeId: string | null;
  activeNotebookId: string | null;
  activeReportTab: string | null;
  activeSettingsTab: string | null;
  subnavCollapsed: boolean;
  mobileMenuOpen: boolean;
  filtersOpen: boolean;
  syncStatus: SyncStatus;
}

export interface RouteParams {
  tradeId?: string;
  date?: string;
  playbookId?: string;
  replayTradeId?: string;
  notebookId?: string;
  reportTab?: string;
  settingsTab?: string;
}

export type ModalImportTab = 'brokers' | 'csv' | 'manual' | 'mt5';

export interface MT5ConnectionSummary {
  id: string;
  accountId: string;
  name: string;
  broker: string;
  server: string;
  login: string;
  currency: string;
  apiKeyPreview: string;
  keyPreview?: string;
  syncStatus: string;
  liveState: 'connected' | 'waiting' | 'idle' | 'error';
  lastSyncAt: string | null;
  lastHeartbeatAt: string | null;
  lastError: string | null;
  syncedTrades: number;
  openPositions: number;
  balance: number;
  equity: number;
  leverage: number | null;
  tradeMode: string | null;
  source: string;
  createdAt?: string;
  updatedAt?: string;
}

const STORAGE_KEY = 'tradezella_pro_state_v1';
const QUOTA_TOAST_INTERVAL_MS = 30000;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const VALID_ROUTES = new Set<RouteId>([
  'home',
  'dashboard',
  'daily-journal',
  'trades',
  'trade-detail',
  'notebook',
  'reports',
  'playbooks',
  'playbook-detail',
  'backtesting',
  'trade-replay',
  'ai-coach',
  'agents',
  'prop-firm',
  'spaces',
  'mentor',
  'resources',
  'settings',
]);

let appState: AppState = createSeedState();
let lastNonPrivacyMode: DashboardViewMode = 'dollars';
let initialized = false;
let expectedHash: string | null = null;
let stateRev = 0;
let mt5ConnectionsVersion = 0;
let pullSeq = 0;
let mutationSeq = 0;
let lastSavedMutationSeq = 0;
let lastQuotaToastAt = 0;
let mt5SyncSeq = 0;
let mt5Connections: MT5ConnectionSummary[] = [];
let mt5EventSource: EventSource | null = null;

let uiState: UIState = {
  route: 'dashboard',
  selectedTradeId: null,
  selectedJournalDate: null,
  selectedPlaybookId: null,
  selectedReplayTradeId: null,
  activeNotebookId: null,
  activeReportTab: null,
  activeSettingsTab: null,
  subnavCollapsed: false,
  mobileMenuOpen: false,
  filtersOpen: false,
  syncStatus: 'idle',
};

const listeners = new Set<() => void>();
const syncListeners = new Set<(status: SyncStatus) => void>();

let importModalOpener: ((tab?: ModalImportTab) => void) | null = null;
let shareTradeModalOpener: ((trade: Trade) => void) | null = null;

function sanitizePlainValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePlainValue(item)) as unknown as T;
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key)) continue;
    clean[key] = sanitizePlainValue((value as Record<string, unknown>)[key]);
  }
  return clean as T;
}

function sanitizeObjectArray<T>(input: unknown, fallback: T[], requireNonEmpty = false): T[] {
  if (!Array.isArray(input)) return fallback;
  const filtered = input.filter(
    (x): x is T => Boolean(x) && typeof x === 'object' && !Array.isArray(x)
  );
  if (requireNonEmpty && filtered.length === 0) return fallback;
  if (input.length > 0 && filtered.length === 0) return fallback;
  return filtered;
}

function sanitizeDashboardTemplates(
  input: unknown,
  fallback: AppState['dashboardTemplates']
): AppState['dashboardTemplates'] {
  if (!Array.isArray(input)) return fallback;
  const valid = input
    .filter((tpl): tpl is AppState['dashboardTemplates'][number] => {
      if (!tpl || typeof tpl !== 'object' || Array.isArray(tpl)) return false;
      const t = tpl as Record<string, unknown>;
      if (typeof t.name !== 'string' || !t.name.trim()) return false;
      if (!Array.isArray(t.widgets)) return false;
      return true;
    })
    .map((tpl) => ({
      ...tpl,
      id:
        typeof tpl.id === 'string' && tpl.id.trim()
          ? tpl.id
          : `tpl_${Math.random().toString(36).slice(2, 9)}`,
      name: tpl.name.trim(),
      widgets: tpl.widgets.filter(
        (w): w is AppState['dashboardTemplates'][number]['widgets'][number] =>
          Boolean(w) && typeof w === 'object' && !Array.isArray(w)
      ),
    }));
  return valid.length > 0 ? valid : fallback;
}

function cloneStringArray<T extends string>(arr: unknown): T[] {
  return Array.isArray(arr) ? arr.filter((x): x is T => typeof x === 'string') : [];
}

function cloneFilters(f?: Partial<FilterState>): FilterState {
  const safe = f && typeof f === 'object' && !Array.isArray(f) ? f : {};
  return {
    dateRangePreset: safe.dateRangePreset ?? INITIAL_FILTERS.dateRangePreset,
    startDate: typeof safe.startDate === 'string' ? safe.startDate : undefined,
    endDate: typeof safe.endDate === 'string' ? safe.endDate : undefined,
    accountIds: cloneStringArray(safe.accountIds),
    assetClasses: cloneStringArray(safe.assetClasses),
    sides: cloneStringArray(safe.sides),
    statuses: cloneStringArray(safe.statuses),
    playbookIds: cloneStringArray(safe.playbookIds),
    mistakes: cloneStringArray(safe.mistakes),
    tags: cloneStringArray(safe.tags),
    search: typeof safe.search === 'string' ? safe.search : '',
    includeBacktest: Boolean(safe.includeBacktest),
    minRating: typeof safe.minRating === 'number' && Number.isFinite(safe.minRating) ? safe.minRating : undefined,
  };
}

export function normalizeState(candidate: Partial<AppState> | null | undefined): AppState {
  const seed = createSeedState();
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate) || !Array.isArray(candidate.trades)) {
    return seed;
  }

  const safe = sanitizePlainValue(candidate);
  const rawSettings =
    safe.settings && typeof safe.settings === 'object' && !Array.isArray(safe.settings)
      ? safe.settings
      : {};
  const rawProfile =
    safe.userProfile && typeof safe.userProfile === 'object' && !Array.isArray(safe.userProfile)
      ? safe.userProfile
      : {};
  const rawSidebarOrder = Array.isArray(rawSettings.sidebarOrder)
    ? rawSettings.sidebarOrder.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    : [];

  const mergedSettings = {
    ...DEFAULT_SETTINGS,
    ...rawSettings,
    sidebarOrder:
      rawSidebarOrder.length > 0 ? rawSidebarOrder : [...DEFAULT_SETTINGS.sidebarOrder],
  };

  const dashboardTemplates = sanitizeDashboardTemplates(
    safe.dashboardTemplates,
    seed.dashboardTemplates
  );
  const validActiveTemplateId =
    typeof safe.activeTemplateId === 'string' &&
    dashboardTemplates.some((t) => t.id === safe.activeTemplateId)
      ? safe.activeTemplateId
      : dashboardTemplates[0]?.id ?? seed.activeTemplateId;

  return {
    ...seed,
    ...safe,
    version:
      typeof safe.version === 'number' && Number.isFinite(safe.version)
        ? safe.version
        : seed.version,
    lastUpdatedAt:
      typeof safe.lastUpdatedAt === 'string' && safe.lastUpdatedAt
        ? safe.lastUpdatedAt
        : new Date().toISOString(),
    userProfile: { ...seed.userProfile, ...rawProfile },
    trades: sanitizeObjectArray<Trade>(safe.trades, []),
    accounts: sanitizeObjectArray(safe.accounts, seed.accounts),
    journalEntries: sanitizeObjectArray(safe.journalEntries, seed.journalEntries),
    playbooks: sanitizeObjectArray(safe.playbooks, seed.playbooks),
    notebookFolders: sanitizeObjectArray(safe.notebookFolders, seed.notebookFolders),
    notebookNotes: sanitizeObjectArray(safe.notebookNotes, seed.notebookNotes),
    notebookTemplates: sanitizeObjectArray(safe.notebookTemplates, seed.notebookTemplates),
    propAccounts: sanitizeObjectArray(safe.propAccounts, seed.propAccounts),
    aiAgents: sanitizeObjectArray(safe.aiAgents, seed.aiAgents),
    spaceRooms: sanitizeObjectArray(safe.spaceRooms, seed.spaceRooms),
    spacePosts: sanitizeObjectArray(safe.spacePosts, seed.spacePosts),
    leaderboard: sanitizeObjectArray(safe.leaderboard, seed.leaderboard),
    mentorFeedback: sanitizeObjectArray(safe.mentorFeedback, seed.mentorFeedback),
    backtestSessions: sanitizeObjectArray(safe.backtestSessions, seed.backtestSessions),
    economicEvents: sanitizeObjectArray(safe.economicEvents, seed.economicEvents),
    brokers: sanitizeObjectArray(safe.brokers, seed.brokers, true),
    dashboardTemplates,
    activeTemplateId: validActiveTemplateId,
    filters: cloneFilters(safe.filters),
    settings: mergedSettings,
    customTagCategories: sanitizeObjectArray(
      safe.customTagCategories,
      seed.customTagCategories
    ),
  };
}

function applyThemeDom(): void {
  const theme = appState.settings.theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
}

function setSyncStatus(status: SyncStatus): void {
  if (uiState.syncStatus === status) return;
  uiState = { ...uiState, syncStatus: status };
  for (const fn of syncListeners) fn(status);
}

function saveLocal(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch (err) {
    const isQuota =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' ||
        err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        err.code === 22 ||
        err.code === 1014);
    if (isQuota) {
      const now = Date.now();
      if (now - lastQuotaToastAt > QUOTA_TOAST_INTERVAL_MS) {
        lastQuotaToastAt = now;
        toast(
          'Local browser storage is full — changes are still syncing to the server if online.',
          'warning',
          5000
        );
      }
    }
  }
}

async function pullStateFromServer(silent = true): Promise<boolean> {
  const seq = ++pullSeq;
  try {
    const res = await fetch('/api/state', { headers: { Accept: 'application/json' } });
    if (seq !== pullSeq) return false;

    if (res.status === 204) {
      setSyncStatus('idle');
      return false;
    }

    if (res.status === 200) {
      const json = (await res.json()) as Partial<AppState> & { mt5SyncSeq?: number };
      if (seq !== pullSeq) return false;
      syncServerDebounced.cancel();
      if (typeof json.mt5SyncSeq === 'number') {
        mt5SyncSeq = Math.max(mt5SyncSeq, json.mt5SyncSeq);
      }
      appState = normalizeState(json);
      stateRev += 1;
      lastSavedMutationSeq = mutationSeq;
      saveLocal();
      applyThemeDom();
      ensureDefaultSelections();
      setSyncStatus('saved');
      if (!silent) notify();
      return true;
    }

    if (res.status >= 400) {
      setSyncStatus('offline');
      return false;
    }
  } catch {
    if (seq === pullSeq) {
      setSyncStatus('offline');
    }
  }
  return false;
}

export async function reloadStateFromServer(): Promise<boolean> {
  const ok = await pullStateFromServer(false);
  return ok;
}

export async function refreshMT5Connections(): Promise<MT5ConnectionSummary[]> {
  try {
    const res = await fetch('/api/mt5/connections', { headers: { Accept: 'application/json' } });
    if (!res.ok) return mt5Connections;
    const data = (await res.json()) as { connections?: MT5ConnectionSummary[] } | MT5ConnectionSummary[];
    mt5Connections = Array.isArray(data)
      ? data
      : Array.isArray(data?.connections)
        ? data.connections
        : [];
    mt5ConnectionsVersion += 1;
    notify();
  } catch {
    // Offline or server not running
  }
  return mt5Connections;
}

function connectMT5EventStream(): void {
  if (typeof EventSource === 'undefined') return;
  if (mt5EventSource) return;
  try {
    const es = new EventSource('/api/mt5/stream');
    mt5EventSource = es;

    es.addEventListener('mt5_sync', (ev) => {
      void (async () => {
        let info: { type?: string; imported?: number; updated?: number; openPositions?: number } = {};
        try {
          info = JSON.parse((ev as MessageEvent).data || '{}');
        } catch {
          // Ignore malformed event data
        }
        await pullStateFromServer(true);
        await refreshMT5Connections();
        if (info.type === 'sync' || info.type === 'report_import') {
          const parts: string[] = [];
          if (info.imported) parts.push(`+${info.imported} new`);
          if (info.updated) parts.push(`${info.updated} updated`);
          if (info.openPositions) parts.push(`${info.openPositions} open`);
          toast(`MT5 synced${parts.length ? `: ${parts.join(', ')}` : ''}`, 'success');
        }
      })();
    });

    es.addEventListener('state_reset', () => {
      void (async () => {
        await pullStateFromServer(true);
        await refreshMT5Connections();
        toast('Account data updated from server.', 'info');
      })();
    });

    es.onerror = () => {
      // Browser auto-reconnects EventSource with retry interval
    };
  } catch {
    // Ignore EventSource failure in restricted environments
  }
}

const syncServerDebounced = debounce(async () => {
  const targetMutationSeq = mutationSeq;
  setSyncStatus('saving');
  try {
    const payload = { ...appState, mt5SyncSeq };
    const res = await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.status === 409) {
      await pullStateFromServer(false);
      await refreshMT5Connections();
      return;
    }
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { mt5SyncSeq?: number };
      if (typeof data.mt5SyncSeq === 'number') {
        mt5SyncSeq = Math.max(mt5SyncSeq, data.mt5SyncSeq);
      }
      if (targetMutationSeq > lastSavedMutationSeq) {
        lastSavedMutationSeq = targetMutationSeq;
      }
      if (mutationSeq === targetMutationSeq) {
        setSyncStatus('saved');
      }
    } else if (mutationSeq === targetMutationSeq) {
      setSyncStatus('offline');
    }
  } catch {
    if (mutationSeq === targetMutationSeq) {
      setSyncStatus('offline');
    }
  }
}, 650);

function notify(): void {
  for (const fn of listeners) fn();
}

function buildHash(route: RouteId, params?: RouteParams): string {
  const qs = new URLSearchParams();
  if (params?.tradeId) qs.set('tradeId', params.tradeId);
  if (params?.date) qs.set('date', params.date);
  if (params?.playbookId) qs.set('playbookId', params.playbookId);
  if (params?.replayTradeId) qs.set('replayTradeId', params.replayTradeId);
  if (params?.notebookId) qs.set('notebookId', params.notebookId);
  if (params?.reportTab) qs.set('reportTab', params.reportTab);
  if (params?.settingsTab) qs.set('settingsTab', params.settingsTab);
  const query = qs.toString();
  return query ? `#/${route}?${query}` : `#/${route}`;
}

function parseHash(): { route: RouteId; params: RouteParams } | null {
  const raw = window.location.hash;
  if (!raw || raw === '#' || raw === '#/') return null;
  const trimmed = raw.replace(/^#\/?/, '');
  const [routePart, queryPart = ''] = trimmed.split('?');
  const route = routePart as RouteId;
  if (!VALID_ROUTES.has(route)) return null;
  const qs = new URLSearchParams(queryPart);
  return {
    route,
    params: {
      tradeId: qs.get('tradeId') || undefined,
      date: qs.get('date') || undefined,
      playbookId: qs.get('playbookId') || undefined,
      replayTradeId: qs.get('replayTradeId') || undefined,
      notebookId: qs.get('notebookId') || undefined,
      reportTab: qs.get('reportTab') || undefined,
      settingsTab: qs.get('settingsTab') || undefined,
    },
  };
}

function ensureDefaultSelections(): void {
  const tradeExists =
    uiState.selectedTradeId !== null &&
    appState.trades.some((t) => t.id === uiState.selectedTradeId);
  if (!tradeExists) {
    const firstClosed = appState.trades.find((t) => t.status !== 'Open') || appState.trades[0];
    uiState.selectedTradeId = firstClosed ? firstClosed.id : null;
  }

  const replayExists =
    uiState.selectedReplayTradeId !== null &&
    appState.trades.some((t) => t.id === uiState.selectedReplayTradeId);
  if (!replayExists) {
    const firstClosed = appState.trades.find((t) => t.status !== 'Open') || appState.trades[0];
    uiState.selectedReplayTradeId = firstClosed ? firstClosed.id : null;
  }

  const playbookExists =
    uiState.selectedPlaybookId !== null &&
    appState.playbooks.some((p) => p.id === uiState.selectedPlaybookId);
  if (!playbookExists) {
    uiState.selectedPlaybookId = appState.playbooks[0]?.id ?? null;
  }

  const noteExists =
    uiState.activeNotebookId !== null &&
    appState.notebookNotes.some((n) => n.id === uiState.activeNotebookId);
  if (!noteExists) {
    uiState.activeNotebookId = appState.notebookNotes[0]?.id ?? null;
  }
}

export async function initStore(): Promise<void> {
  if (initialized) return;
  initialized = true;

  let loadedFromServer = false;
  let loadedFromLocal = false;

  loadedFromServer = await pullStateFromServer(true);

  if (!loadedFromServer) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        appState = normalizeState(JSON.parse(raw) as Partial<AppState>);
        loadedFromLocal = true;
      }
    } catch {
      // Ignore corrupt localStorage
    }
  }

  if (!loadedFromServer && !loadedFromLocal) {
    appState = createSeedState();
    saveLocal();
    if (uiState.syncStatus !== 'offline') {
      syncServerDebounced();
    }
  } else if (loadedFromLocal && !loadedFromServer && uiState.syncStatus !== 'offline') {
    syncServerDebounced();
  }

  // Always hydrate MT5 bridge metadata and listen for real-time EA syncs
  void refreshMT5Connections();
  connectMT5EventStream();

  if (appState.settings.defaultViewMode !== 'privacy') {
    lastNonPrivacyMode = appState.settings.defaultViewMode;
  }

  applyThemeDom();
  ensureDefaultSelections();

  const parsed = parseHash();
  if (parsed) {
    uiState = {
      ...uiState,
      route: parsed.route,
      selectedTradeId: parsed.params.tradeId ?? uiState.selectedTradeId,
      selectedJournalDate: parsed.params.date ?? uiState.selectedJournalDate,
      selectedPlaybookId: parsed.params.playbookId ?? uiState.selectedPlaybookId,
      selectedReplayTradeId: parsed.params.replayTradeId ?? uiState.selectedReplayTradeId,
      activeNotebookId: parsed.params.notebookId ?? uiState.activeNotebookId,
      activeReportTab: parsed.params.reportTab ?? uiState.activeReportTab,
      activeSettingsTab: parsed.params.settingsTab ?? uiState.activeSettingsTab,
    };
  } else {
    expectedHash = buildHash('dashboard');
    window.history.replaceState(null, '', expectedHash);
    expectedHash = null;
  }

  window.addEventListener('hashchange', () => {
    if (expectedHash !== null && window.location.hash === expectedHash) {
      expectedHash = null;
      return;
    }
    expectedHash = null;

    const next = parseHash();
    if (!next) {
      uiState = {
        ...uiState,
        route: 'dashboard',
        mobileMenuOpen: false,
      };
      notify();
      return;
    }
    uiState = {
      ...uiState,
      route: next.route,
      selectedTradeId: next.params.tradeId ?? uiState.selectedTradeId,
      selectedJournalDate: next.params.date ?? uiState.selectedJournalDate,
      selectedPlaybookId: next.params.playbookId ?? uiState.selectedPlaybookId,
      selectedReplayTradeId: next.params.replayTradeId ?? uiState.selectedReplayTradeId,
      activeNotebookId: next.params.notebookId ?? uiState.activeNotebookId,
      activeReportTab: next.params.reportTab ?? uiState.activeReportTab,
      activeSettingsTab: next.params.settingsTab ?? uiState.activeSettingsTab,
      mobileMenuOpen: false,
    };
    notify();
  });
}

export function getState(): AppState {
  return appState;
}

export function getUI(): UIState {
  return uiState;
}

export function getSyncStatus(): SyncStatus {
  return uiState.syncStatus;
}

export function getStateRev(): number {
  return stateRev;
}

export function getMT5ConnectionsVersion(): number {
  return mt5ConnectionsVersion;
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function subscribeSync(fn: (status: SyncStatus) => void): () => void {
  syncListeners.add(fn);
  return () => syncListeners.delete(fn);
}

export function updateState(mutator: (s: AppState) => void, opts?: { skipNotify?: boolean }): void {
  mutator(appState);
  stateRev += 1;
  mutationSeq += 1;
  appState.lastUpdatedAt = new Date().toISOString();
  applyThemeDom();
  saveLocal();
  syncServerDebounced();
  if (!opts?.skipNotify) notify();
}

export function updateUI(patch: Partial<UIState>): void {
  uiState = { ...uiState, ...patch };
  notify();
}

export function updateFilters(patch: Partial<FilterState>): void {
  updateState((s) => {
    s.filters = cloneFilters({ ...s.filters, ...patch });
  });
}

export function resetFilters(): void {
  updateState((s) => {
    s.filters = cloneFilters(INITIAL_FILTERS);
  });
}

export function setViewMode(mode: DashboardViewMode): void {
  if (mode !== 'privacy') {
    lastNonPrivacyMode = mode;
  }
  updateState((s) => {
    s.settings.defaultViewMode = mode;
    s.settings.privacyMode = mode === 'privacy';
  });
}

export function togglePrivacyMode(): void {
  const isPrivate = appState.settings.privacyMode || appState.settings.defaultViewMode === 'privacy';
  if (isPrivate) {
    setViewMode(lastNonPrivacyMode || 'dollars');
  } else {
    if (appState.settings.defaultViewMode !== 'privacy') {
      lastNonPrivacyMode = appState.settings.defaultViewMode;
    }
    setViewMode('privacy');
  }
}

export function toggleTheme(): void {
  updateState((s) => {
    s.settings.theme = s.settings.theme === 'dark' ? 'light' : 'dark';
  });
}

export function setRoute(route: RouteId, params?: RouteParams): void {
  const safeRoute = VALID_ROUTES.has(route) ? route : 'dashboard';
  uiState = {
    ...uiState,
    route: safeRoute,
    selectedTradeId: params?.tradeId !== undefined ? params.tradeId : uiState.selectedTradeId,
    selectedJournalDate: params?.date !== undefined ? params.date : uiState.selectedJournalDate,
    selectedPlaybookId: params?.playbookId !== undefined ? params.playbookId : uiState.selectedPlaybookId,
    selectedReplayTradeId:
      params?.replayTradeId !== undefined ? params.replayTradeId : uiState.selectedReplayTradeId,
    activeNotebookId: params?.notebookId !== undefined ? params.notebookId : uiState.activeNotebookId,
    activeReportTab: params?.reportTab !== undefined ? params.reportTab : uiState.activeReportTab,
    activeSettingsTab: params?.settingsTab !== undefined ? params.settingsTab : uiState.activeSettingsTab,
    mobileMenuOpen: false,
  };

  const targetHash = buildHash(safeRoute, {
    tradeId: safeRoute === 'trade-detail' ? uiState.selectedTradeId || undefined : undefined,
    date: safeRoute === 'daily-journal' ? uiState.selectedJournalDate || undefined : undefined,
    playbookId: safeRoute === 'playbook-detail' ? uiState.selectedPlaybookId || undefined : undefined,
    replayTradeId: safeRoute === 'trade-replay' ? uiState.selectedReplayTradeId || undefined : undefined,
    notebookId: safeRoute === 'notebook' ? uiState.activeNotebookId || undefined : undefined,
    reportTab: safeRoute === 'reports' ? uiState.activeReportTab || undefined : undefined,
    settingsTab: safeRoute === 'settings' ? uiState.activeSettingsTab || undefined : undefined,
  });

  if (window.location.hash !== targetHash) {
    expectedHash = targetHash;
    window.location.hash = targetHash;
  }

  window.scrollTo({ top: 0 });
  notify();
}

export function getFilteredTrades(includeOpen = false): Trade[] {
  const filtered = filterTrades(appState.trades, appState.filters);
  if (includeOpen || appState.filters.statuses.includes('Open')) {
    return filtered;
  }
  return filtered.filter((t) => t.status !== 'Open');
}

export function getActiveAccountInitialBalance(): number {
  const selectedIds = appState.filters.accountIds;
  const relevant =
    selectedIds.length > 0
      ? appState.accounts.filter((a) => selectedIds.includes(a.id))
      : appState.accounts.filter((a) => !a.archived);
  const sum = relevant.reduce((acc, a) => acc + (Number.isFinite(a.initialBalance) ? a.initialBalance : 0), 0);
  return sum > 0 ? sum : 100000;
}

export function getAccountById(id: string): TradingAccount | undefined {
  return appState.accounts.find((a) => a.id === id);
}

export function getPlaybookById(id: string): Playbook | undefined {
  return appState.playbooks.find((p) => p.id === id);
}

export function registerModalOpeners(openers: {
  onOpenImport: (tab?: ModalImportTab) => void;
  onOpenShare: (trade: Trade) => void;
}): void {
  importModalOpener = openers.onOpenImport;
  shareTradeModalOpener = openers.onOpenShare;
}

export function openImportModal(tab: ModalImportTab = 'brokers'): void {
  importModalOpener?.(tab);
}

export function openShareTradeModal(trade: Trade): void {
  shareTradeModalOpener?.(trade);
}

export function formatDisplayMetric(
  value: number,
  mode?: DashboardViewMode,
  ctx?: {
    initialBalance?: number;
    initialRisk?: number;
    trade?: Trade;
    signed?: boolean;
    compact?: boolean;
    decimals?: number;
  }
): string {
  const effectiveMode: DashboardViewMode = appState.settings.privacyMode
    ? 'privacy'
    : mode ?? appState.settings.defaultViewMode;

  const formatCtx: MetricFormatContext = {
    currency: appState.settings.currency,
    signed: ctx?.signed ?? true,
    compact: ctx?.compact,
    decimals: ctx?.decimals,
    trade: ctx?.trade,
    initialRisk: ctx?.initialRisk,
    privacy: effectiveMode === 'privacy',
  };

  if (effectiveMode === 'percentage' && !ctx?.trade) {
    const base = ctx?.initialBalance ?? getActiveAccountInitialBalance();
    formatCtx.pct = base > 0 ? (value / base) * 100 : 0;
  } else if (effectiveMode === 'r_multiple' && !ctx?.trade && !ctx?.initialRisk) {
    // When summarizing an aggregate dollar value in R-mode, approximate with average risk
    const closed = getFilteredTrades(false);
    const avgRisk =
      closed.length > 0
        ? closed.reduce((acc, t) => acc + (t.initialRisk || 0), 0) / closed.length
        : 500;
    formatCtx.initialRisk = avgRisk > 0 ? avgRisk : 500;
  } else if (
    (effectiveMode === 'ticks' && !Number.isFinite(ctx?.trade?.ticks)) ||
    (effectiveMode === 'pips' && !Number.isFinite(ctx?.trade?.pips)) ||
    (effectiveMode === 'points' && !Number.isFinite(ctx?.trade?.points))
  ) {
    return formatMetric(value, 'dollars', formatCtx);
  }

  return formatMetric(value, effectiveMode, formatCtx);
}

export function addTrade(trade: Trade): void {
  updateState((s) => {
    s.trades.unshift(trade);
    const acct = s.accounts.find((a) => a.id === trade.accountId);
    if (acct && trade.status !== 'Open') {
      acct.balance = Math.round((acct.balance + trade.netPnl) * 100) / 100;
    }
    if (!uiState.selectedTradeId) {
      uiState = { ...uiState, selectedTradeId: trade.id };
    }
  });
}

export function addTradesBulk(trades: Trade[]): void {
  if (trades.length === 0) return;
  updateState((s) => {
    s.trades.unshift(...trades);
    for (const trade of trades) {
      if (trade.status === 'Open') continue;
      const acct = s.accounts.find((a) => a.id === trade.accountId);
      if (acct) {
        acct.balance = Math.round((acct.balance + trade.netPnl) * 100) / 100;
      }
    }
  });
}

export function updateTrade(id: string, patch: Partial<Trade>): void {
  updateState((s) => {
    const idx = s.trades.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const prev = s.trades[idx];
    const next: Trade = { ...prev, ...patch };
    // Adjust account balance if netPnl, accountId, or Open->Closed status changed
    const prevImpact = prev.status === 'Open' ? 0 : prev.netPnl;
    const nextImpact = next.status === 'Open' ? 0 : next.netPnl;
    if (prev.accountId === next.accountId) {
      const delta = nextImpact - prevImpact;
      if (Math.abs(delta) > 0.0001) {
        const acct = s.accounts.find((a) => a.id === next.accountId);
        if (acct) acct.balance = Math.round((acct.balance + delta) * 100) / 100;
      }
    } else {
      const oldAcct = s.accounts.find((a) => a.id === prev.accountId);
      if (oldAcct) oldAcct.balance = Math.round((oldAcct.balance - prevImpact) * 100) / 100;
      const newAcct = s.accounts.find((a) => a.id === next.accountId);
      if (newAcct) newAcct.balance = Math.round((newAcct.balance + nextImpact) * 100) / 100;
    }
    s.trades[idx] = next;
  });
}

export function deleteTrades(ids: string[]): void {
  if (ids.length === 0) return;
  const idSet = new Set(ids);
  updateState((s) => {
    for (const trade of s.trades) {
      if (!idSet.has(trade.id) || trade.status === 'Open') continue;
      const acct = s.accounts.find((a) => a.id === trade.accountId);
      if (acct) acct.balance = Math.round((acct.balance - trade.netPnl) * 100) / 100;
    }
    s.trades = s.trades.filter((t) => !idSet.has(t.id));
    if (uiState.selectedTradeId && idSet.has(uiState.selectedTradeId)) {
      uiState = { ...uiState, selectedTradeId: s.trades[0]?.id ?? null };
    }
    if (uiState.selectedReplayTradeId && idSet.has(uiState.selectedReplayTradeId)) {
      uiState = {
        ...uiState,
        selectedReplayTradeId: s.trades.find((t) => t.status !== 'Open')?.id ?? s.trades[0]?.id ?? null,
      };
    }
  });
}

export function resetDemoData(): void {
  syncServerDebounced.cancel();
  appState = createSeedState();
  stateRev += 1;
  mutationSeq += 1;
  lastNonPrivacyMode = appState.settings.defaultViewMode === 'privacy' ? 'dollars' : appState.settings.defaultViewMode;
  uiState = {
    ...uiState,
    selectedTradeId: null,
    selectedJournalDate: null,
    selectedPlaybookId: null,
    selectedReplayTradeId: null,
    activeNotebookId: null,
  };
  ensureDefaultSelections();
  applyThemeDom();
  saveLocal();
  syncServerDebounced();
  notify();
}

export function exportAllDataJSON(): void {
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadFile(
    `tradezella-backup-${dateTag}.json`,
    JSON.stringify(appState, null, 2),
    'application/json;charset=utf-8'
  );
}

export function getMT5Connections(): MT5ConnectionSummary[] {
  return mt5Connections;
}

export function getRealTradeCount(): number {
  return appState.trades.filter((t) => Boolean(t.isReal)).length;
}

export function isUsingRealData(): boolean {
  return getRealTradeCount() > 0 || mt5Connections.some((c) => Boolean(c.lastSyncAt));
}

export async function clearDemoKeepReal(): Promise<boolean> {
  try {
    const res = await fetch('/api/mt5/clear-demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    if (res.ok) {
      const pulled = await pullStateFromServer(true);
      await refreshMT5Connections();
      if (!pulled) return false;
      notify();
      return true;
    }
  } catch {
    // Fall back to local clear if server unreachable
  }

  const protectedIds = new Set(mt5Connections.map((c) => c.accountId));
  const realTrades = appState.trades.filter((t) => Boolean(t.isReal));
  const usedIds = new Set(realTrades.map((t) => t.accountId));
  updateState((s) => {
    s.trades = realTrades;
    s.accounts = s.accounts.filter(
      (a) => Boolean(a.isReal) || usedIds.has(a.id) || protectedIds.has(a.id)
    );
    const keptIds = new Set(s.accounts.map((a) => a.id));
    s.filters.accountIds = s.filters.accountIds.filter((id) => keptIds.has(id));
  });
  return true;
}
