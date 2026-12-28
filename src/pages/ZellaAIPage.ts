import type { AIAgent, AIAgentAlert, AIAgentCategory, ZellaAIResponse } from '../types/trading';
import { computeDashboardMetrics, generateZellaAIResponse } from '../utils/analytics';
import { formatCurrency, formatDateTime, formatPercent } from '../utils/formatters';
import { clsx, formatSafeHtml, h, mountModal, setHtml, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import { type ChartHandle, renderBarChart } from '../lib/charts';
import {
  getActiveAccountInitialBalance,
  getFilteredTrades,
  getState,
  type RouteId,
  setRoute,
  updateState,
} from '../lib/store';

/* ==========================================================================
   Zella AI Trading Coach & AI Agents Hub
   ========================================================================== */

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text?: string;
  response?: ZellaAIResponse;
  timestamp: string;
}

interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  messages: ChatMessage[];
}

const SESSION_KEY = 'tz_ai_sessions_v1';

const PROMPT_GROUPS: { category: string; icon: string; prompts: string[] }[] = [
  {
    category: 'Performance',
    icon: 'trending-up',
    prompts: [
      'Give me a weekly performance digest',
      'Which setup makes me the most money?',
      'Which symbols drive my biggest profits and losses?',
    ],
  },
  {
    category: 'Psychology & Tilt',
    icon: 'flame',
    prompts: [
      'Analyze my revenge trading and tilt patterns',
      'How much are mistakes costing me?',
    ],
  },
  {
    category: 'Risk',
    icon: 'shield',
    prompts: [
      'What is my worst day and time of day?',
      'Give me an executive risk & drawdown snapshot',
    ],
  },
  {
    category: 'Prop Firms',
    icon: 'building-2',
    prompts: [
      'Am I on track to pass my prop firm evaluations?',
    ],
  },
  {
    category: 'Exits',
    icon: 'target',
    prompts: [
      'Analyze my exit efficiency and money left on table',
    ],
  },
];

let sessions: ChatSession[] = loadSessions();
let activeSessionId: string = sessions[0]?.id ?? '';
let isThinking = false;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let timerGeneration = 0;

function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ChatSession[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Ignore storage issues
  }
  const initial: ChatSession = {
    id: `chat-${Date.now()}`,
    title: 'New Coaching Session',
    createdAt: new Date().toISOString(),
    messages: [],
  };
  return [initial];
}

function saveSessions(): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(sessions.slice(0, 15)));
  } catch {
    // Ignore quota errors
  }
}

function ensureActiveSession(): ChatSession {
  let s = sessions.find((item) => item.id === activeSessionId);
  if (!s) {
    s = sessions[0];
  }
  if (!s) {
    s = {
      id: `chat-${Date.now()}`,
      title: 'New Coaching Session',
      createdAt: new Date().toISOString(),
      messages: [],
    };
    sessions.unshift(s);
  }
  activeSessionId = s.id;
  return s;
}

function formatInlineListItem(raw: string): string {
  const collapsed = raw.replace(/\r?\n+/g, ' ').trim();
  return formatSafeHtml(collapsed).replace(/<\/?p>/g, '');
}

function getContextualActions(category: ZellaAIResponse['category']): { label: string; route: RouteId; reportTab?: string; ic: string }[] {
  switch (category) {
    case 'time_analysis':
      return [
        { label: 'Open Date & Time Reports', route: 'reports', reportTab: 'datetime', ic: 'bar-chart-3' },
        { label: 'Configure Risk Agent', route: 'agents', ic: 'bot' },
      ];
    case 'playbook_analysis':
      return [
        { label: 'Open Playbooks', route: 'playbooks', ic: 'layers' },
        { label: 'Compare Setups Report', route: 'reports', reportTab: 'playbooks', ic: 'bar-chart-3' },
      ];
    case 'mistakes_leaks':
      return [
        { label: 'Mistakes Cost Report', route: 'reports', reportTab: 'mistakes', ic: 'alert-triangle' },
        { label: 'Review Habit Agent', route: 'agents', ic: 'bot' },
      ];
    case 'psychology_tilt':
      return [
        { label: 'Open AI Agents', route: 'agents', ic: 'bot' },
        { label: 'Daily Journal', route: 'daily-journal', ic: 'book-open' },
      ];
    case 'prop_firm':
      return [
        { label: 'Open PropFirm Sync', route: 'prop-firm', ic: 'shield' },
        { label: 'View Risk Report', route: 'reports', reportTab: 'risk', ic: 'bar-chart-3' },
      ];
    case 'exit_efficiency':
      return [
        { label: 'Launch Trade Replay', route: 'trade-replay', ic: 'replay' },
        { label: 'Wins vs Losses Report', route: 'reports', reportTab: 'winloss', ic: 'bar-chart-3' },
      ];
    default:
      return [
        { label: 'Open Reports', route: 'reports', ic: 'bar-chart-3' },
        { label: 'Open Playbooks', route: 'playbooks', ic: 'layers' },
        { label: 'PropFirm Sync', route: 'prop-firm', ic: 'shield' },
      ];
  }
}

function getFollowUpPrompts(category: ZellaAIResponse['category']): string[] {
  const map: Record<ZellaAIResponse['category'], string[]> = {
    time_analysis: ['How much are mistakes costing me?', 'Which setup makes me the most money?'],
    playbook_analysis: ['Analyze my exit efficiency and money left on table', 'Which symbols drive my biggest profits?'],
    mistakes_leaks: ['Analyze my revenge trading and tilt patterns', 'Give me a weekly performance digest'],
    psychology_tilt: ['How much are mistakes costing me?', 'What is my worst day and time of day?'],
    prop_firm: ['What is my worst day and time of day?', 'Give me a weekly performance digest'],
    exit_efficiency: ['Which setup makes me the most money?', 'Give me a weekly performance digest'],
    weekly_review: ['How much are mistakes costing me?', 'Am I on track to pass my prop firm evaluations?'],
    risk_sizing: ['Am I on track to pass my prop firm evaluations?', 'Analyze my exit efficiency'],
    symbol_analysis: ['Which setup makes me the most money?', 'What is my worst day and time of day?'],
    overview: ['How much are mistakes costing me?', 'What is my worst day and time of day?', 'Am I on track to pass my prop firm evaluations?'],
  };
  return map[category] ?? map.overview;
}

function kpiToneClass(tone?: 'profit' | 'loss' | 'brand' | 'warning' | 'neutral'): string {
  switch (tone) {
    case 'profit':
      return 'tz-badge-win';
    case 'loss':
      return 'tz-badge-loss';
    case 'brand':
      return 'tz-badge-brand';
    case 'warning':
      return 'tz-badge-warn';
    default:
      return 'tz-badge-neutral';
  }
}

export function renderZellaAIPage(container: HTMLElement): () => void {
  const chartHandles: ChartHandle[] = [];
  const destroyCharts = () => {
    while (chartHandles.length > 0) chartHandles.pop()?.destroy();
  };

  let scrollRef: HTMLElement | null = null;
  let inputRef: HTMLInputElement | null = null;
  let gridRef: HTMLElement | null = null;

  const applyResponsiveLayout = () => {
    if (!gridRef) return;
    gridRef.style.gridTemplateColumns =
      window.innerWidth <= 920 ? 'minmax(0, 1fr)' : 'minmax(240px, 280px) minmax(0, 1fr)';
  };
  window.addEventListener('resize', applyResponsiveLayout);

  const sendPrompt = (rawText: string) => {
    const query = rawText.trim();
    if (!query || isThinking) return;

    const session = ensureActiveSession();
    const targetSessionId = session.id;
    if (session.messages.length === 0) {
      session.title = query.length > 36 ? `${query.slice(0, 36)}…` : query;
    }
    session.messages.push({
      id: `u-${Date.now()}`,
      role: 'user',
      text: query,
      timestamp: new Date().toISOString(),
    });
    saveSessions();
    isThinking = true;
    renderView();

    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    const gen = ++timerGeneration;
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      if (gen !== timerGeneration) return;
      const targetSession = sessions.find((item) => item.id === targetSessionId);
      if (!targetSession) {
        isThinking = false;
        renderView();
        return;
      }
      const state = getState();
      const privacy = state.settings.privacyMode || state.settings.defaultViewMode === 'privacy';
      const filteredTrades = getFilteredTrades(false);
      const response = generateZellaAIResponse(
        query,
        filteredTrades,
        state.journalEntries,
        state.playbooks,
        state.propAccounts,
        {
          currency: state.settings.currency,
          privacy,
          initialBalance: getActiveAccountInitialBalance(),
        },
      );
      targetSession.messages.push({
        id: response.id,
        role: 'assistant',
        response,
        timestamp: response.generatedAt,
      });
      isThinking = false;
      saveSessions();
      renderView();
    }, 300);
  };

  const renderAssistantBubble = (resp: ZellaAIResponse): HTMLElement => {
    const summaryEl = h('div', { className: 'tz-markdown text-sm' });
    setHtml(summaryEl, formatSafeHtml(resp.summary));

    const chartWrap =
      resp.chartData && resp.chartData.length > 0
        ? h('div', {
            style: {
              marginTop: '10px',
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-subtle)',
            },
          })
        : null;

    if (chartWrap && resp.chartData) {
      const cur = getState().settings.currency;
      const formatSecondaryLine = (label: string, secondary: number): string => {
        if (resp.category === 'mistakes_leaks') {
          const cnt = Math.round(secondary);
          return `${cnt} ${cnt === 1 ? 'trade' : 'trades'}`;
        }
        if (resp.category === 'prop_firm') {
          return `Drawdown Used: ${secondary.toFixed(0)}%`;
        }
        if (resp.category === 'exit_efficiency') {
          return `${label.toLowerCase().includes('loss') ? 'Avg MAE' : 'Avg MFE'}: ${formatCurrency(secondary, cur)}`;
        }
        return `Win Rate: ${secondary.toFixed(1)}%`;
      };
      const bars = resp.chartData.map((d) => ({
        label: d.label,
        value: d.value,
        tooltipLines: d.secondary !== undefined ? [formatSecondaryLine(d.label, d.secondary)] : undefined,
      }));
      requestAnimationFrame(() => {
        if (!chartWrap.isConnected) return;
        const handle = renderBarChart(chartWrap, bars, {
          height: 155,
          valueFormatter: (v) =>
            resp.category === 'prop_firm'
              ? `${v.toFixed(0)}%`
              : formatCurrency(v, cur, { signed: true, compact: true }),
          yTickFormatter: (v) =>
            resp.category === 'prop_firm'
              ? `${v.toFixed(0)}%`
              : formatCurrency(v, cur, { compact: true }),
        });
        chartHandles.push(handle);
      });
    }

    const actions = getContextualActions(resp.category);
    const followUps = getFollowUpPrompts(resp.category);

    return h(
      'div',
      {
        className: 'tz-ai-msg tz-ai-msg-assistant',
        style: { maxWidth: '94%', width: '100%', padding: '16px', background: 'var(--bg-surface)' },
      },
      // Header
      h(
        'div',
        { className: 'flex items-center justify-between gap-2 flex-wrap', style: { marginBottom: '8px' } },
        h(
          'div',
          { className: 'flex items-center gap-2' },
          h(
            'span',
            {
              style: {
                width: '24px',
                height: '24px',
                borderRadius: '6px',
                background: 'var(--brand-gradient)',
                color: '#fff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              },
            },
            icon('sparkles', 13),
          ),
          h('strong', { className: 'text-sm text-primary' }, resp.title),
        ),
        h('span', { className: 'tz-badge tz-badge-brand uppercase' }, resp.category.replace('_', ' ')),
      ),

      // Narrative
      summaryEl,

      // KPI Metric Chips
      resp.kpis.length > 0
        ? h(
            'div',
            { className: 'grid gap-2', style: { marginTop: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' } },
            ...resp.kpis.map((kpi) =>
              h(
                'div',
                {
                  style: {
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                  },
                },
                h('div', { className: 'text-2xs text-muted font-medium' }, kpi.label),
                h(
                  'div',
                  { className: 'flex items-center gap-1', style: { marginTop: '2px' } },
                  h('span', { className: clsx('tz-badge num', kpiToneClass(kpi.tone)) }, kpi.value),
                ),
              ),
            ),
          )
        : null,

      // Optional embedded chart
      chartWrap,

      // Insights
      resp.insights.length > 0
        ? h(
            'div',
            { style: { marginTop: '12px' } },
            h('div', { className: 'text-2xs font-bold uppercase text-muted', style: { marginBottom: '5px' } }, 'Evidence Breakdown'),
            h(
              'ul',
              { style: { margin: '0', paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '4px' } },
              ...resp.insights.map((ins) => {
                const li = h('li', { className: 'text-xs text-secondary' });
                setHtml(li, formatInlineListItem(ins));
                return li;
              }),
            ),
          )
        : null,

      // Recommendations + Action Buttons
      resp.recommendations.length > 0
        ? h(
            'div',
            {
              style: {
                marginTop: '12px',
                padding: '10px 12px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--brand-soft)',
                border: '1px solid var(--brand-border)',
              },
            },
            h('div', { className: 'text-2xs font-bold uppercase text-brand', style: { marginBottom: '5px' } }, 'Recommended Actions'),
            h(
              'ul',
              { style: { margin: '0', paddingLeft: '16px', display: 'flex', flexDirection: 'column', gap: '4px' } },
              ...resp.recommendations.map((rec) => {
                const li = h('li', { className: 'text-xs text-primary' });
                setHtml(li, formatInlineListItem(rec));
                return li;
              }),
            ),
            h(
              'div',
              { className: 'flex items-center gap-2 flex-wrap', style: { marginTop: '9px' } },
              ...actions.map((act) =>
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-secondary tz-btn-sm',
                    onClick: () => setRoute(act.route, act.reportTab ? { reportTab: act.reportTab } : undefined),
                  },
                  icon(act.ic, 13),
                  act.label,
                ),
              ),
            ),
          )
        : null,

      // Follow-up clickable prompt pills
      h(
        'div',
        { className: 'tz-ai-chip-row', style: { marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--border-subtle)' } },
        h('span', { className: 'text-2xs text-subtle', style: { alignSelf: 'center', marginRight: '4px' } }, 'Follow up:'),
        ...followUps.map((fp) =>
          h(
            'button',
            {
              type: 'button',
              className: 'tz-chip',
              style: { height: '26px', fontSize: '11px' },
              onClick: () => sendPrompt(fp),
            },
            fp,
          ),
        ),
      ),
    );
  };

  const renderView = () => {
    destroyCharts();
    container.innerHTML = '';
    const state = getState();
    const cur = state.settings.currency;
    const privacy = state.settings.privacyMode || state.settings.defaultViewMode === 'privacy';
    const filteredTrades = getFilteredTrades(false);
    const metrics = computeDashboardMetrics(filteredTrades, getActiveAccountInitialBalance());
    const activeSession = ensureActiveSession();

    const sidebar = h(
      'aside',
      {
        className: 'tz-card flex-col gap-3',
        style: {
          padding: '14px',
          minHeight: '0',
          maxHeight: 'calc(100vh - 140px)',
          overflowY: 'auto',
        },
      },
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-primary w-full',
          onClick: () => {
            const newSess: ChatSession = {
              id: `chat-${Date.now()}`,
              title: 'New Coaching Session',
              createdAt: new Date().toISOString(),
              messages: [],
            };
            sessions.unshift(newSess);
            activeSessionId = newSess.id;
            saveSessions();
            renderView();
          },
        },
        icon('plus', 15),
        'New Chat',
      ),
      // Live Context Snapshot Badge
      h(
        'div',
        {
          style: {
            padding: '10px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--brand-soft)',
            border: '1px solid var(--brand-border)',
          },
        },
        h(
          'div',
          { className: 'flex items-center gap-2 text-xs font-semibold text-brand' },
          icon('activity', 13),
          `Analyzing ${filteredTrades.length} filtered trades`,
        ),
        h(
          'div',
          { className: 'text-2xs text-secondary', style: { marginTop: '3px' } },
          `${metrics.totalTradingDays} days · Zella Score ${metrics.zellaScore.score}/100`,
        ),
      ),
      // History
      h(
        'div',
        { className: 'flex-col gap-1' },
        h('div', { className: 'sidebar-nav-heading', style: { color: 'var(--text-muted)', padding: '2px 4px' } }, 'History'),
        ...sessions.map((sess) =>
          h(
            'div',
            {
              className: 'flex items-center gap-1',
            },
            h(
              'button',
              {
                type: 'button',
                className: clsx('tz-notebook-folder flex-1 truncate', sess.id === activeSession.id && 'active'),
                style: { padding: '6px 8px', fontSize: 'var(--text-xs)' },
                onClick: () => {
                  activeSessionId = sess.id;
                  renderView();
                },
              },
              h('span', { className: 'inline-flex items-center gap-2 truncate' }, icon('message-square', 13), sess.title),
            ),
            sessions.length > 1
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
                    title: 'Delete conversation',
                    onClick: () => {
                      if (isThinking && sess.id === activeSessionId) {
                        timerGeneration += 1;
                        if (pendingTimer) {
                          clearTimeout(pendingTimer);
                          pendingTimer = null;
                        }
                        isThinking = false;
                      }
                      sessions = sessions.filter((x) => x.id !== sess.id);
                      if (activeSessionId === sess.id) activeSessionId = sessions[0]?.id ?? '';
                      saveSessions();
                      renderView();
                    },
                  },
                  icon('x', 12),
                )
              : null,
          ),
        ),
      ),
      h('hr', { className: 'divider' }),
      // Starter prompts grouped by category
      h(
        'div',
        { className: 'flex-col gap-3' },
        ...PROMPT_GROUPS.map((grp) =>
          h(
            'div',
            { className: 'flex-col gap-1' },
            h(
              'div',
              { className: 'flex items-center gap-1 text-2xs font-bold uppercase text-muted', style: { paddingLeft: '4px' } },
              icon(grp.icon, 11),
              grp.category,
            ),
            ...grp.prompts.map((p) =>
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-dropdown-item',
                  style: {
                    fontSize: 'var(--text-xs)',
                    padding: '6px 8px',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border-subtle)',
                  },
                  onClick: () => sendPrompt(p),
                },
                p,
              ),
            ),
          ),
        ),
      ),
    );

    const messagesPane = h('div', {
      className: 'tz-ai-chat',
      style: { padding: '20px', minHeight: '420px', maxHeight: 'calc(100vh - 255px)' },
    });
    scrollRef = messagesPane;

    if (activeSession.messages.length === 0 && !isThinking) {
      messagesPane.appendChild(
        h(
          'div',
          {
            style: {
              margin: 'auto',
              maxWidth: '640px',
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: '16px',
              padding: '24px 12px',
            },
          },
          h(
            'div',
            {
              style: {
                width: '54px',
                height: '54px',
                borderRadius: '14px',
                background: 'var(--brand-gradient)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 8px 20px rgba(91, 74, 246, 0.25)',
              },
            },
            icon('sparkles', 26),
          ),
          h(
            'div',
            { className: 'flex-col gap-1' },
            h('h2', { className: 'text-2xl font-bold' }, 'Meet Zella AI, Your Trading Coach'),
            h('p', { className: 'text-sm text-muted' }, `Grounded live in ${filteredTrades.length} filtered trades — Net P&L ${formatCurrency(metrics.netPnl, cur, { signed: true, privacy })}, ${formatPercent(metrics.winRate, 1)} Win Rate, ${metrics.profitFactor.toFixed(2)} Profit Factor.`),
          ),
          h(
            'div',
            { className: 'grid grid-cols-2 gap-2 w-full', style: { marginTop: '6px', textAlign: 'left' } },
            ...[
              { label: 'Worst Day & Time', q: 'What is my worst day and time of day?', ic: 'clock' },
              { label: 'Top Performing Setup', q: 'Which setup makes me the most money?', ic: 'layers' },
              { label: 'Mistake Dollar Cost', q: 'How much are mistakes costing me?', ic: 'alert-triangle' },
              { label: 'Tilt & Revenge Check', q: 'Analyze my revenge trading and tilt patterns', ic: 'flame' },
              { label: 'Weekly Digest', q: 'Give me a weekly performance digest', ic: 'calendar' },
              { label: 'Prop Firm Health', q: 'Am I on track to pass my prop firm evaluations?', ic: 'shield' },
            ].map((item) =>
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-card tz-card-interactive',
                  style: { padding: '12px 14px', textAlign: 'left', gap: '4px' },
                  onClick: () => sendPrompt(item.q),
                },
                h('div', { className: 'flex items-center gap-2 text-xs font-bold text-brand' }, icon(item.ic, 13), item.label),
                h('div', { className: 'text-xs text-secondary' }, item.q),
              ),
            ),
          ),
        ),
      );
    } else {
      for (const msg of activeSession.messages) {
        if (msg.role === 'user') {
          messagesPane.appendChild(h('div', { className: 'tz-ai-msg tz-ai-msg-user' }, msg.text ?? ''));
        } else if (msg.response) {
          messagesPane.appendChild(renderAssistantBubble(msg.response));
        }
      }
      if (isThinking) {
        messagesPane.appendChild(
          h(
            'div',
            { className: 'tz-ai-msg tz-ai-msg-assistant flex items-center gap-2 text-xs text-muted' },
            h('span', { style: { animation: 'tz-pulse 1s infinite' } }, icon('sparkles', 14)),
            `Analyzing ${filteredTrades.length} filtered trades & computing insights…`,
          ),
        );
      }
    }

    const inputEl = h('input', {
      type: 'text',
      className: 'tz-input flex-1',
      placeholder: 'Ask Zella AI anything about your trades, setups, tilt, exits, or prop rules…',
      disabled: isThinking,
      onKeyDown: (e: Event) => {
        const ke = e as KeyboardEvent;
        if (ke.key === 'Enter' && !ke.shiftKey) {
          ke.preventDefault();
          sendPrompt(inputEl.value);
        }
      },
    }) as HTMLInputElement;
    inputRef = inputEl;

    const mainChatCard = h(
      'div',
      {
        className: 'tz-card overflow-hidden',
        style: { minHeight: '560px', display: 'flex', flexDirection: 'column' },
      },
      // Top chat header
      h(
        'div',
        { className: 'tz-card-header' },
        h(
          'div',
          { className: 'flex items-center gap-2 min-w-0' },
          icon('sparkles', 16),
          h('span', { className: 'tz-card-title truncate' }, activeSession.title),
          h('span', { className: 'tz-badge tz-badge-neutral num' }, `${activeSession.messages.length} msgs`),
        ),
        h(
          'div',
          { className: 'flex items-center gap-2' },
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-secondary tz-btn-sm',
              onClick: () => setRoute('agents'),
            },
            icon('bot', 13),
            'AI Agents Hub',
          ),
          activeSession.messages.length > 0
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-ghost tz-btn-sm',
                  onClick: () => {
                    activeSession.messages = [];
                    activeSession.title = 'New Coaching Session';
                    saveSessions();
                    renderView();
                  },
                },
                'Clear',
              )
            : null,
        ),
      ),
      messagesPane,
      // Sticky Composer Bar
      h(
        'form',
        {
          className: 'tz-ai-input-bar',
          onSubmit: (e: Event) => {
            e.preventDefault();
            sendPrompt(inputEl.value);
          },
        },
        inputEl,
        h(
          'button',
          {
            type: 'submit',
            className: 'tz-btn tz-btn-primary',
            disabled: isThinking,
          },
          icon('send', 15),
          'Send',
        ),
      ),
    );

    const page = h(
      'div',
      { className: 'page-container animate-fade-in' },
      h(
        'div',
        {
          className: 'grid gap-4 items-stretch',
          style: { gridTemplateColumns: 'minmax(240px, 280px) minmax(0, 1fr)' },
        },
        sidebar,
        mainChatCard,
      ),
    );

    // Responsive fallback for narrow screens
    gridRef = page.firstElementChild as HTMLElement | null;
    applyResponsiveLayout();

    container.appendChild(page);
    if (scrollRef) scrollRef.scrollTop = scrollRef.scrollHeight;
    if (!isThinking && inputRef) inputRef.focus();
  };

  renderView();
  return () => {
    timerGeneration += 1;
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    isThinking = false;
    window.removeEventListener('resize', applyResponsiveLayout);
    destroyCharts();
  };
}

/* ==========================================================================
   AI Agents Hub — Configurable Guardrail / Habit / Sentiment / Custom Agents
   ========================================================================== */

let agentFilter: string = 'all';
let severityFilter: 'all' | AIAgentAlert['severity'] = 'all';
let showDismissed = true;

function categoryBadge(cat: AIAgentCategory): string {
  switch (cat) {
    case 'Discipline':
      return 'tz-badge tz-badge-brand';
    case 'Guardrails':
      return 'tz-badge tz-badge-warn';
    case 'Mindset':
      return 'tz-badge tz-badge-info';
    default:
      return 'tz-badge tz-badge-neutral';
  }
}

function severityBadge(sev: AIAgentAlert['severity']): string {
  if (sev === 'critical') return 'tz-badge tz-badge-loss';
  if (sev === 'warning') return 'tz-badge tz-badge-warn';
  return 'tz-badge tz-badge-info';
}

export function renderAgentsPage(container: HTMLElement): () => void {
  const openAgentModal = (existing?: AIAgent) => {
    const isEdit = Boolean(existing);
    const nameIn = h('input', {
      className: 'tz-input',
      type: 'text',
      value: existing?.name ?? '',
      placeholder: 'e.g. Friday Afternoon Lock Agent',
    }) as HTMLInputElement;
    const catSel = h(
      'select',
      { className: 'tz-select' },
      ...(['Discipline', 'Guardrails', 'Mindset', 'Custom'] as AIAgentCategory[]).map((c) =>
        h('option', { value: c, selected: (existing?.category ?? 'Custom') === c }, c),
      ),
    ) as HTMLSelectElement;
    const descIn = h('textarea', {
      className: 'tz-textarea',
      rows: 2,
      value: existing?.description ?? '',
      placeholder: 'What behavior or risk condition does this agent monitor?',
    }) as HTMLTextAreaElement;
    const ruleIn = h('textarea', {
      className: 'tz-textarea',
      rows: 2,
      value: existing?.triggerRule ?? '',
      placeholder: 'e.g. Trigger when >2 consecutive losses occur or daily loss exceeds 1.5R',
    }) as HTMLTextAreaElement;
    const msgIn = h('textarea', {
      className: 'tz-textarea',
      rows: 2,
      value: existing?.actionMessage ?? '',
      placeholder: 'e.g. Step away from charts for 20 minutes and review your checklist.',
    }) as HTMLTextAreaElement;
    const activeChk = h('input', { type: 'checkbox', checked: existing?.active ?? true }) as HTMLInputElement;

    const modal = mountModal({
      title: isEdit ? `Configure ${existing!.name}` : 'Create Custom AI Agent',
      subtitle: 'Automate behavioral nudges, prop firm guardrails, and discipline checkpoints.',
      size: 'md',
      body: h(
        'div',
        { className: 'flex-col gap-3' },
        h(
          'div',
          { className: 'grid grid-cols-2 gap-3' },
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Agent Name'), nameIn),
          h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Category'), catSel),
        ),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Description'), descIn),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Trigger Rule'), ruleIn),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Action / Coaching Message'), msgIn),
        h(
          'label',
          { className: 'tz-toggle' },
          activeChk,
          h('span', { className: 'tz-toggle-track' }, h('span', { className: 'tz-toggle-thumb' })),
          h('span', { className: 'tz-toggle-label' }, 'Enable agent immediately'),
        ),
      ),
      footer: [
        h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Cancel'),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: () => {
              const name = nameIn.value.trim();
              if (!name) {
                toast('Please enter an agent name.', 'warning');
                return;
              }
              updateState((s) => {
                if (isEdit) {
                  const target = s.aiAgents.find((a) => a.id === existing!.id);
                  if (target) {
                    target.name = name;
                    target.category = catSel.value as AIAgentCategory;
                    target.description = descIn.value.trim() || target.description;
                    target.triggerRule = ruleIn.value.trim() || target.triggerRule;
                    target.actionMessage = msgIn.value.trim() || target.actionMessage;
                    target.active = activeChk.checked;
                  }
                } else {
                  s.aiAgents.push({
                    id: `agent-custom-${Date.now()}`,
                    name,
                    category: catSel.value as AIAgentCategory,
                    description: descIn.value.trim() || 'Custom automated trading discipline agent.',
                    active: activeChk.checked,
                    triggerRule: ruleIn.value.trim() || 'Custom rule condition evaluated after every trade import.',
                    actionMessage: msgIn.value.trim() || 'Pause and verify your playbook checklist before entering.',
                    triggersCount: 0,
                    isCustom: true,
                    alerts: [
                      {
                        id: `al-${Date.now()}`,
                        timestamp: new Date().toISOString(),
                        severity: 'info',
                        message: `${name} created and armed for live session monitoring.`,
                        dismissed: false,
                      },
                    ],
                  });
                }
              });
              toast(isEdit ? `Updated ${name}` : `Created AI Agent "${name}"`, 'success');
              modal.close();
            },
          },
          isEdit ? 'Save Agent' : 'Create Agent',
        ),
      ],
    });
  };

  const renderContent = () => {
    container.innerHTML = '';
    const agents = getState().aiAgents;
    const allAlerts = agents
      .flatMap((agent) => agent.alerts.map((alert) => ({ agent, alert })))
      .sort((a, b) => b.alert.timestamp.localeCompare(a.alert.timestamp));

    const unresolvedCount = allAlerts.filter((x) => !x.alert.dismissed).length;
    const criticalCount = allAlerts.filter((x) => !x.alert.dismissed && x.alert.severity === 'critical').length;
    const totalTriggers = agents.reduce((sum, a) => sum + a.triggersCount, 0);

    const filteredAlerts = allAlerts.filter(({ agent, alert }) => {
      if (agentFilter !== 'all' && agent.id !== agentFilter) return false;
      if (severityFilter !== 'all' && alert.severity !== severityFilter) return false;
      if (!showDismissed && alert.dismissed) return false;
      return true;
    });

    const page = h(
      'div',
      { className: 'page-container animate-fade-in' },
      // Header
      h(
        'div',
        { className: 'page-header' },
        h(
          'div',
          { className: 'flex-col' },
          h('h1', { className: 'page-title' }, 'AI Agents Hub'),
          h('p', { className: 'page-subtitle' }, 'Autonomous habit, risk guardrail, mindset, and custom trading agents monitoring your journal.'),
        ),
        h(
          'div',
          { className: 'page-actions' },
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => setRoute('ai-coach') },
            icon('sparkles', 15),
            'Open Zella AI Coach',
          ),
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-primary', onClick: () => openAgentModal() },
            icon('plus', 15),
            'Create Custom Agent',
          ),
        ),
      ),

      // Summary KPIs
      h(
        'div',
        { className: 'dashboard-kpi-grid' },
        h(
          'div',
          { className: 'tz-kpi-card' },
          h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Active Agents'), h('span', { className: 'tz-kpi-icon' }, icon('bot', 16))),
          h('div', { className: 'tz-kpi-value' }, `${agents.filter((a) => a.active).length} / ${agents.length}`),
          h('div', { className: 'tz-kpi-meta' }, h('span', null, 'Real-time rules armed')),
        ),
        h(
          'div',
          { className: 'tz-kpi-card' },
          h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Total Triggers'), h('span', { className: 'tz-kpi-icon' }, icon('zap', 16))),
          h('div', { className: 'tz-kpi-value' }, String(totalTriggers)),
          h('div', { className: 'tz-kpi-meta' }, h('span', null, 'Behavioral events caught')),
        ),
        h(
          'div',
          { className: 'tz-kpi-card' },
          h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Open Alerts'), h('span', { className: 'tz-kpi-icon' }, icon('bell', 16))),
          h('div', { className: clsx('tz-kpi-value', unresolvedCount > 0 ? 'text-warn' : 'text-profit') }, String(unresolvedCount)),
          h('div', { className: 'tz-kpi-meta' }, h('span', null, 'Pending your review')),
        ),
        h(
          'div',
          { className: 'tz-kpi-card' },
          h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Critical Flags'), h('span', { className: 'tz-kpi-icon', style: { color: criticalCount > 0 ? 'var(--loss-strong)' : 'var(--profit-strong)' } }, icon('alert-triangle', 16))),
          h('div', { className: clsx('tz-kpi-value', criticalCount > 0 ? 'text-loss' : 'text-profit') }, String(criticalCount)),
          h('div', { className: 'tz-kpi-meta' }, h('span', null, criticalCount > 0 ? 'Requires immediate check' : 'No critical breaches')),
        ),
      ),

      // Agent Cards Grid (balanced 2x2 on desktop, 1-col on mobile)
      h(
        'div',
        { className: 'grid grid-cols-2 gap-4' },
        ...agents.map((agent) => {
          const toggleIn = h('input', {
            type: 'checkbox',
            checked: agent.active,
            onChange: () => {
              const nextActive = !agent.active;
              updateState((s) => {
                const target = s.aiAgents.find((a) => a.id === agent.id);
                if (target) target.active = nextActive;
              });
              renderContent();
              toast(`${agent.name} ${nextActive ? 'activated' : 'paused'}`, 'info');
            },
          });

          const openAlertCount = agent.alerts.filter((al) => !al.dismissed).length;
          return h(
            'div',
            { className: 'tz-agent-card', style: { opacity: agent.active ? '1' : '0.82' } },
            h(
              'div',
              { className: 'flex items-start justify-between gap-2' },
              h(
                'div',
                { className: 'flex-col gap-1 min-w-0' },
                h(
                  'div',
                  { className: 'flex items-center gap-2 flex-wrap' },
                  h('span', { className: 'font-bold text-primary' }, agent.name),
                  h('span', { className: categoryBadge(agent.category) }, agent.category),
                ),
                h(
                  'div',
                  { className: 'flex items-center gap-2 text-2xs text-muted' },
                  h('span', { className: 'num font-semibold' }, `${agent.triggersCount} triggers`),
                  openAlertCount > 0 ? h('span', { className: 'tz-badge tz-badge-warn' }, `${openAlertCount} open`) : null,
                ),
              ),
              h(
                'label',
                { className: 'tz-toggle', title: agent.active ? 'Disable agent' : 'Enable agent' },
                toggleIn,
                h('span', { className: 'tz-toggle-track' }, h('span', { className: 'tz-toggle-thumb' })),
              ),
            ),
            h('p', { className: 'text-xs text-secondary' }, agent.description),
            h(
              'div',
              { style: { padding: '9px 10px', borderRadius: 'var(--radius-sm)', background: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' } },
              h('div', { className: 'text-2xs uppercase font-bold text-muted' }, 'Trigger Rule'),
              h('div', { className: 'text-xs text-primary', style: { marginTop: '2px' } }, agent.triggerRule),
            ),
            h(
              'div',
              { style: { padding: '9px 10px', borderRadius: 'var(--radius-sm)', background: 'var(--brand-soft)', border: '1px solid var(--brand-border)' } },
              h('div', { className: 'text-2xs uppercase font-bold text-brand' }, 'Response Message'),
              h('div', { className: 'text-xs text-primary', style: { marginTop: '2px' } }, agent.actionMessage),
            ),
            h(
              'div',
              { className: 'flex items-center justify-between gap-2 flex-wrap', style: { marginTop: 'auto', paddingTop: '4px' } },
              h('span', { className: 'text-2xs text-subtle num' }, agent.lastTriggered ? `Last: ${formatDateTime(agent.lastTriggered)}` : 'Never triggered'),
              h(
                'div',
                { className: 'flex items-center gap-1' },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-ghost tz-btn-sm',
                    title: 'Fire a test alert',
                    onClick: () => {
                      updateState((s) => {
                        const target = s.aiAgents.find((a) => a.id === agent.id);
                        if (!target) return;
                        target.triggersCount += 1;
                        target.lastTriggered = new Date().toISOString();
                        target.alerts.unshift({
                          id: `al-test-${Date.now()}`,
                          timestamp: target.lastTriggered,
                          severity: target.category === 'Guardrails' ? 'warning' : 'info',
                          message: `[Test Alert] ${target.actionMessage}`,
                          dismissed: false,
                        });
                      });
                      toast(`${agent.name} fired a test alert.`, 'info');
                    },
                  },
                  icon('zap', 12),
                  'Test',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-secondary tz-btn-sm',
                    onClick: () => openAgentModal(agent),
                  },
                  icon('edit-3', 12),
                  'Edit',
                ),
                (agent.isCustom ?? agent.id.startsWith('agent-custom-'))
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm text-loss',
                        title: 'Delete custom agent',
                        onClick: () => {
                          updateState((s) => {
                            s.aiAgents = s.aiAgents.filter((a) => a.id !== agent.id);
                          });
                          toast(`Deleted ${agent.name}`, 'info');
                        },
                      },
                      icon('trash-2', 13),
                    )
                  : null,
              ),
            ),
          );
        }),
      ),

      // Recent Agent Alerts Timeline
      h(
        'section',
        { className: 'tz-card' },
        h(
          'div',
          { className: 'tz-card-header flex-wrap' },
          h(
            'div',
            { className: 'flex-col' },
            h('div', { className: 'tz-card-title' }, icon('bell', 16), 'Recent Agent Alerts Timeline'),
            h('div', { className: 'tz-card-subtitle' }, `${filteredAlerts.length} alerts shown`),
          ),
          h(
            'div',
            { className: 'flex items-center gap-2 flex-wrap' },
            h(
              'select',
              {
                className: 'tz-select tz-select-sm',
                style: { width: '170px' },
                onChange: (e: Event) => {
                  agentFilter = (e.target as HTMLSelectElement).value;
                  renderContent();
                },
              },
              h('option', { value: 'all', selected: agentFilter === 'all' }, 'All Agents'),
              ...agents.map((a) => h('option', { value: a.id, selected: agentFilter === a.id }, a.name)),
            ),
            h(
              'div',
              { className: 'tz-segmented' },
              ...(['all', 'critical', 'warning', 'info'] as const).map((sev) =>
                h(
                  'button',
                  {
                    type: 'button',
                    className: severityFilter === sev ? 'active' : '',
                    onClick: () => {
                      severityFilter = sev;
                      renderContent();
                    },
                  },
                  sev === 'all' ? 'All' : sev[0].toUpperCase() + sev.slice(1),
                ),
              ),
            ),
            h(
              'button',
              {
                type: 'button',
                className: clsx('tz-chip', !showDismissed && 'tz-chip-active'),
                onClick: () => {
                  showDismissed = !showDismissed;
                  renderContent();
                },
              },
              showDismissed ? 'Hide Resolved' : 'Unresolved Only',
            ),
            unresolvedCount > 0
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-btn tz-btn-secondary tz-btn-sm',
                    onClick: () => {
                      updateState((s) => {
                        for (const a of s.aiAgents) {
                          for (const al of a.alerts) al.dismissed = true;
                        }
                      });
                      toast('All agent alerts marked resolved.', 'success');
                    },
                  },
                  icon('check', 13),
                  'Resolve All',
                )
              : null,
          ),
        ),
        h(
          'div',
          { className: 'tz-card-body flex-col gap-2' },
          filteredAlerts.length === 0
            ? h('div', { className: 'tz-empty', style: { padding: '24px' } }, h('div', { className: 'tz-empty-desc' }, 'No alerts match the current filter.'))
            : filteredAlerts.map(({ agent, alert }) =>
                h(
                  'div',
                  {
                    className: 'flex items-start justify-between gap-3 flex-wrap',
                    style: {
                      padding: '12px 14px',
                      borderRadius: 'var(--radius-md)',
                      background: alert.dismissed ? 'var(--bg-subtle)' : 'var(--bg-surface)',
                      border: `1px solid ${alert.severity === 'critical' && !alert.dismissed ? 'var(--loss-border)' : 'var(--border)'}`,
                      opacity: alert.dismissed ? '0.68' : '1',
                    },
                  },
                  h(
                    'div',
                    { className: 'flex-col gap-1 flex-1 min-w-0' },
                    h(
                      'div',
                      { className: 'flex items-center gap-2 flex-wrap' },
                      h('span', { className: severityBadge(alert.severity) }, alert.severity.toUpperCase()),
                      h('span', { className: categoryBadge(agent.category) }, agent.name),
                      h('span', { className: 'text-2xs text-muted num' }, formatDateTime(alert.timestamp)),
                      alert.dismissed ? h('span', { className: 'tz-badge tz-badge-win' }, 'Resolved') : null,
                    ),
                    h('p', { className: 'text-sm text-primary' }, alert.message),
                  ),
                  h(
                    'div',
                    { className: 'flex items-center gap-2 shrink-0' },
                    alert.tradeId
                      ? h(
                          'button',
                          {
                            type: 'button',
                            className: 'tz-btn tz-btn-ghost tz-btn-sm',
                            onClick: () => setRoute('trade-detail', { tradeId: alert.tradeId }),
                          },
                          'Inspect Trade',
                        )
                      : null,
                    h(
                      'button',
                      {
                        type: 'button',
                        className: clsx('tz-btn tz-btn-sm', alert.dismissed ? 'tz-btn-ghost' : 'tz-btn-secondary'),
                        onClick: () => {
                          updateState((s) => {
                            const ag = s.aiAgents.find((x) => x.id === agent.id);
                            const al = ag?.alerts.find((x) => x.id === alert.id);
                            if (al) al.dismissed = !al.dismissed;
                          });
                        },
                      },
                      icon(alert.dismissed ? 'rotate-ccw' : 'check', 13),
                      alert.dismissed ? 'Reopen' : 'Mark Resolved',
                    ),
                  ),
                ),
              ),
        ),
      ),
    );

    container.appendChild(page);
  };

  renderContent();
  return () => {
    // No timers or chart handles to clean up
  };
}
