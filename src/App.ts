/* ==========================================================================
   TradeZella Pro — Application Bootstrap, Router & Reactive Orchestrator
   ========================================================================== */

import {
  getMT5ConnectionsVersion,
  getState,
  getStateRev,
  getUI,
  initStore,
  registerModalOpeners,
  type RouteId,
  setRoute,
  subscribe,
} from './lib/store';
import { hideChartTooltip } from './lib/charts';
import { h } from './lib/dom';
import { mountShell } from './components/Shell';
import { openImportModalUI } from './components/ImportModal';
import { openShareTradeModalUI } from './components/ShareTradeModal';

import { renderHomePage } from './pages/HomePage';
import { renderDashboardPage } from './pages/DashboardPage';
import { renderDailyJournalPage } from './pages/DailyJournalPage';
import { renderTradesPage } from './pages/TradesPage';
import { renderTradeDetailPage } from './pages/TradeDetailPage';
import { renderNotebookPage } from './pages/NotebookPage';
import { renderReportsPage } from './pages/ReportsPage';
import { renderPlaybookDetailPage, renderPlaybooksPage } from './pages/PlaybooksPage';
import { renderBacktestingPage } from './pages/BacktestingPage';
import { renderTradeReplayPage } from './pages/TradeReplayPage';
import { renderAgentsPage, renderZellaAIPage } from './pages/ZellaAIPage';
import { renderPropFirmPage } from './pages/PropFirmPage';
import { renderMentorPage, renderSpacesPage } from './pages/SpacesPage';
import { renderResourcesPage } from './pages/ResourcesPage';
import { renderSettingsPage } from './pages/SettingsPage';

type PageRenderer = (container: HTMLElement) => (() => void) | void;

const PAGE_RENDERERS: Record<RouteId, PageRenderer> = {
  home: renderHomePage,
  dashboard: renderDashboardPage,
  'daily-journal': renderDailyJournalPage,
  trades: renderTradesPage,
  'trade-detail': renderTradeDetailPage,
  notebook: renderNotebookPage,
  reports: renderReportsPage,
  playbooks: renderPlaybooksPage,
  'playbook-detail': renderPlaybookDetailPage,
  backtesting: renderBacktestingPage,
  'trade-replay': renderTradeReplayPage,
  'ai-coach': renderZellaAIPage,
  agents: renderAgentsPage,
  'prop-firm': renderPropFirmPage,
  spaces: renderSpacesPage,
  mentor: renderMentorPage,
  resources: renderResourcesPage,
  settings: renderSettingsPage,
};

function computePageSignature(): string {
  const s = getState();
  const ui = getUI();
  return JSON.stringify({
    route: ui.route,
    selectedTradeId: ui.selectedTradeId,
    selectedJournalDate: ui.selectedJournalDate,
    selectedPlaybookId: ui.selectedPlaybookId,
    selectedReplayTradeId: ui.selectedReplayTradeId,
    activeNotebookId: ui.activeNotebookId,
    activeReportTab: ui.activeReportTab,
    activeSettingsTab: ui.activeSettingsTab,
    filters: s.filters,
    theme: s.settings.theme,
    currency: s.settings.currency,
    viewMode: s.settings.defaultViewMode,
    privacy: s.settings.privacyMode,
    activeTemplateId: s.activeTemplateId,
    // Re-render on mutations unless actively typing in a form field
    version: s.version,
    stateRev: getStateRev(),
    mt5ConnectionsVersion: getMT5ConnectionsVersion(),
    lastUpdatedAt: s.lastUpdatedAt,
  });
}

function computeHardSignature(): string {
  const s = getState();
  const ui = getUI();
  return JSON.stringify({
    route: ui.route,
    selectedTradeId: ui.selectedTradeId,
    selectedJournalDate: ui.selectedJournalDate,
    selectedPlaybookId: ui.selectedPlaybookId,
    selectedReplayTradeId: ui.selectedReplayTradeId,
    activeNotebookId: ui.activeNotebookId,
    activeReportTab: ui.activeReportTab,
    activeSettingsTab: ui.activeSettingsTab,
    filters: s.filters,
    theme: s.settings.theme,
    currency: s.settings.currency,
    viewMode: s.settings.defaultViewMode,
    privacy: s.settings.privacyMode,
    tradesCount: s.trades.length,
    accountsCount: s.accounts.length,
  });
}

function isEditingInside(container: HTMLElement): boolean {
  const active = document.activeElement;
  if (!active || !container.contains(active)) return false;
  const tag = active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return (active as HTMLElement).isContentEditable;
}

export function mountApp(root: HTMLElement): () => void {
  root.innerHTML = '';
  root.appendChild(
    h(
      'div',
      { className: 'app-shell', style: { alignItems: 'center', justifyContent: 'center' } },
      h(
        'div',
        { className: 'tz-card tz-card-padded text-center', style: { gap: '8px', minWidth: '280px' } },
        h('div', { className: 'font-semibold text-sm' }, 'Loading TradeZella Pro...'),
        h('div', { className: 'tz-skeleton tz-skeleton-line', style: { marginTop: '4px' } })
      )
    )
  );

  let disposed = false;
  let teardown: (() => void) | null = null;

  void initStore()
    .then(() => {
      if (disposed) return;

      registerModalOpeners({
        onOpenImport: openImportModalUI,
        onOpenShare: openShareTradeModalUI,
      });

      const shell = mountShell(root);
      let currentCleanup: (() => void) | null = null;
      let lastPageSig = '';
      let lastHardSig = '';
      let deferredRender = false;
      let focusoutTimer: ReturnType<typeof setTimeout> | null = null;

      const renderActivePage = () => {
        if (currentCleanup) {
          try {
            currentCleanup();
          } catch (err) {
            console.error('[App] Page cleanup error:', err);
          }
          currentCleanup = null;
        }
        hideChartTooltip();
        shell.contentEl.innerHTML = '';

        const ui = getUI();
        const renderer = PAGE_RENDERERS[ui.route] || renderDashboardPage;
        try {
          const cleanup = renderer(shell.contentEl);
          if (typeof cleanup === 'function') {
            currentCleanup = cleanup;
          }
        } catch (err) {
          console.error(`[App] Failed to render route "${ui.route}":`, err);
          shell.contentEl.appendChild(
            h(
              'div',
              { className: 'page-container' },
              h(
                'div',
                { className: 'tz-alert tz-alert-danger' },
                `Could not render view "${ui.route}". ${err instanceof Error ? err.message : String(err)}`
              )
            )
          );
        }
        lastPageSig = computePageSignature();
        lastHardSig = computeHardSignature();
        deferredRender = false;
      };

      // Defer re-render gracefully when user is typing inside an editor/input
      const onFocusOut = () => {
        if (!deferredRender) return;
        if (focusoutTimer !== null) clearTimeout(focusoutTimer);
        focusoutTimer = setTimeout(() => {
          focusoutTimer = null;
          if (!disposed && deferredRender && !isEditingInside(shell.contentEl)) {
            renderActivePage();
          }
        }, 60);
      };
      shell.contentEl.addEventListener('focusout', onFocusOut);

      const unsubscribe = subscribe(() => {
        shell.update();
        const nextSig = computePageSignature();
        if (nextSig === lastPageSig) return;
        const nextHardSig = computeHardSignature();

        // If route/filters/theme/viewMode/count changed, always render immediately
        if (nextHardSig !== lastHardSig) {
          renderActivePage();
          return;
        }

        // Skip clobbering focused inputs/textareas during live auto-save updates
        const route = getUI().route;
        if (isEditingInside(shell.contentEl)) {
          deferredRender = true;
          lastPageSig = nextSig;
          return;
        }

        if (route === 'backtesting' || route === 'trade-replay' || route === 'notebook') {
          lastPageSig = nextSig;
          return;
        }

        renderActivePage();
      });

      // Global keyboard shortcut: Ctrl/Cmd+Shift+K opens Zella AI Coach
      const onDocKeyDown = (e: KeyboardEvent) => {
        if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          setRoute('ai-coach');
        }
      };
      document.addEventListener('keydown', onDocKeyDown);

      teardown = () => {
        unsubscribe();
        shell.contentEl.removeEventListener('focusout', onFocusOut);
        document.removeEventListener('keydown', onDocKeyDown);
        if (focusoutTimer !== null) {
          clearTimeout(focusoutTimer);
          focusoutTimer = null;
        }
        if (currentCleanup) {
          try {
            currentCleanup();
          } catch (err) {
            console.error('[App] Page cleanup error:', err);
          }
          currentCleanup = null;
        }
      };

      renderActivePage();
    })
    .catch((err) => {
      if (disposed) return;
      console.error('[App] Failed to initialize store:', err);
      root.innerHTML = '';
      root.appendChild(
        h(
          'div',
          { className: 'app-shell', style: { alignItems: 'center', justifyContent: 'center', padding: '24px' } },
          h(
            'div',
            { className: 'tz-card tz-card-padded flex-col', style: { gap: '12px', maxWidth: '420px', width: '100%' } },
            h('div', { className: 'font-semibold text-sm text-loss' }, 'Failed to load TradeZella Pro'),
            h(
              'div',
              { className: 'text-xs text-muted' },
              err instanceof Error ? err.message : String(err)
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-primary tz-btn-sm',
                onClick: () => window.location.reload(),
              },
              'Retry'
            )
          )
        )
      );
    });

  return () => {
    disposed = true;
    if (teardown) {
      teardown();
      teardown = null;
    }
  };
}
