import type {
  LeaderboardEntry,
  MentorFeedback,
  SpacePost,
  SpacePostComment,
  Trade,
} from '../types/trading';
import { computeDashboardMetrics } from '../utils/analytics';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatPercent,
  formatR,
  toDateKey,
} from '../utils/formatters';
import { clsx, copyToClipboard, h, mountModal, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import { getFilteredTrades, getState, setRoute, updateState } from '../lib/store';

/* ==========================================================================
   Spaces Community Rooms, Challenges, Leaderboard & Mentor Mode
   ========================================================================== */

interface ExtraReactions {
  [postId: string]: {
    fire: number;
    fireByMe: boolean;
    rocket: number;
    rocketByMe: boolean;
  };
}

interface CommunityChallenge {
  id: string;
  title: string;
  badge: string;
  description: string;
  daysLeft: number;
  participants: number;
  reward: string;
  goalLabel: string;
  computeProgress: (trades: Trade[]) => { pct: number; text: string };
}

const REACTIONS_KEY = 'tz_space_reactions_v1';
const CHALLENGES_KEY = 'tz_joined_challenges_v1';
const MENTOR_REPLIES_KEY = 'tz_mentor_replies_v1';
const PRIVATE_ROOMS_KEY = 'tz_joined_rooms_v1';

const CHALLENGES: CommunityChallenge[] = [
  {
    id: 'ch-zero-mistake',
    title: '20-Day Zero-Mistake Sprint',
    badge: 'Discipline',
    description: 'Execute your A+ playbook checklist with zero FOMO, revenge, or moved-stop tags.',
    daysLeft: 6,
    participants: 428,
    reward: 'Emerald Badge · +500 Zella Pts',
    goalLabel: 'Clean trade rate >= 90%',
    computeProgress: (trades) => {
      const closed = trades.filter((t) => t.status !== 'Open');
      if (!closed.length) return { pct: 0, text: '0 clean trades yet' };
      const clean = closed.filter((t) => t.mistakes.length === 0).length;
      const pct = Math.min(100, Math.round((clean / closed.length) * 100));
      return { pct, text: `${clean}/${closed.length} clean executions (${pct}%)` };
    },
  },
  {
    id: 'ch-cap-trades',
    title: 'Max 3 Trades / Day Consistency Week',
    badge: 'Prop Focus',
    description: 'Protect funded trailing drawdown by capping daily volume at 3 high-conviction trades.',
    daysLeft: 4,
    participants: 312,
    reward: 'Funded Guardrail Ribbon',
    goalLabel: 'Stay <= 3 trades per session',
    computeProgress: (trades) => {
      const byDay = new Map<string, number>();
      for (const t of trades) {
        if (t.status === 'Open') continue;
        const dk = toDateKey(t.closeTime ?? t.openTime);
        byDay.set(dk, (byDay.get(dk) ?? 0) + 1);
      }
      const totalDays = byDay.size;
      if (!totalDays) return { pct: 0, text: '0 trading days logged' };
      const compliant = [...byDay.values()].filter((c) => c <= 3).length;
      const pct = Math.min(100, Math.round((compliant / totalDays) * 100));
      return { pct, text: `${compliant}/${totalDays} compliant days (${pct}%)` };
    },
  },
  {
    id: 'ch-green-week',
    title: 'Positive Expectancy Dec Rally',
    badge: 'Performance',
    description: 'Finish with a positive average R-multiple and documented post-market review every session.',
    daysLeft: 9,
    participants: 615,
    reward: 'Pro Leaderboard Spotlight',
    goalLabel: 'Avg realized R >= +0.35R',
    computeProgress: (trades) => {
      const m = computeDashboardMetrics(trades.filter((t) => t.status !== 'Open'));
      const pct = Math.max(0, Math.min(100, Math.round((m.avgRealizedR / 0.35) * 100)));
      return { pct, text: `Avg ${formatR(m.avgRealizedR)} across ${m.totalTrades} trades` };
    },
  },
];

function loadReactions(): ExtraReactions {
  try {
    return JSON.parse(localStorage.getItem(REACTIONS_KEY) || '{}') as ExtraReactions;
  } catch {
    return {};
  }
}

function saveReactions(map: ExtraReactions): void {
  try {
    localStorage.setItem(REACTIONS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage failures
  }
}

function loadJoinedChallenges(): Set<string> {
  try {
    const arr = JSON.parse(localStorage.getItem(CHALLENGES_KEY) || '["ch-zero-mistake"]');
    return new Set(Array.isArray(arr) ? arr : ['ch-zero-mistake']);
  } catch {
    return new Set(['ch-zero-mistake']);
  }
}

function saveJoinedChallenges(set: Set<string>): void {
  try {
    localStorage.setItem(CHALLENGES_KEY, JSON.stringify([...set]));
  } catch {
    // Ignore storage failures
  }
}

function loadJoinedRooms(): Set<string> {
  try {
    const arr = JSON.parse(localStorage.getItem(PRIVATE_ROOMS_KEY) || '[]');
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveJoinedRooms(set: Set<string>): void {
  try {
    localStorage.setItem(PRIVATE_ROOMS_KEY, JSON.stringify([...set]));
  } catch {
    // Ignore storage failures
  }
}

interface ThreadReply {
  id: string;
  author: string;
  text: string;
  timestamp: string;
}

function loadMentorReplies(): Record<string, ThreadReply[]> {
  try {
    return JSON.parse(localStorage.getItem(MENTOR_REPLIES_KEY) || '{}') as Record<string, ThreadReply[]>;
  } catch {
    return {};
  }
}

function saveMentorReplies(map: Record<string, ThreadReply[]>): void {
  try {
    localStorage.setItem(MENTOR_REPLIES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage failures
  }
}

function getPostReactions(postId: string, map: ExtraReactions) {
  if (!map[postId]) {
    map[postId] = {
      fire: 0,
      fireByMe: false,
      rocket: 0,
      rocketByMe: false,
    };
  }
  return map[postId];
}

function isCurrentUserAuthor(
  authorName: string,
  userProfile: { name: string; handle: string },
  authorHandle?: string,
): boolean {
  const normName = userProfile.name.trim().toLowerCase();
  const normHandle = userProfile.handle.replace(/^@/, '').trim().toLowerCase();
  if (authorHandle) {
    const targetHandle = authorHandle.replace(/^@/, '').trim().toLowerCase();
    if (normHandle && targetHandle === normHandle) return true;
  }
  return Boolean(normName && authorName.trim().toLowerCase() === normName);
}

let activeRoomId = '';
let activeSpaceTab: 'feed' | 'challenges' | 'leaderboard' = 'feed';
let expandedComments = new Set<string>();
let leaderboardSort: 'netPnl' | 'winRate' | 'avgR' | 'zella' = 'netPnl';
let activeTagFilter = '';
let feedSearchQuery = '';

function roleBadgeClass(role: SpacePost['authorRole']): string {
  switch (role) {
    case 'Mentor':
    case 'Admin':
      return 'tz-badge tz-badge-brand';
    case 'Funded Trader':
      return 'tz-badge tz-badge-win';
    default:
      return 'tz-badge tz-badge-neutral';
  }
}

function computeTraderZellaScore(entry: LeaderboardEntry, userScore: number): number {
  if (entry.isCurrentUser) return Math.max(0, Math.min(100, Math.round(userScore)));
  const wr = Math.max(0, Math.min(100, (entry.winRate / 60) * 100));
  const pf = Math.max(0, Math.min(100, entry.profitFactor * 36));
  const score = Math.round(entry.consistencyScore * 0.4 + wr * 0.3 + pf * 0.3);
  return Math.max(0, Math.min(100, score));
}

export function renderSpacesPage(container: HTMLElement): () => void {
  const reactionsMap = loadReactions();
  const joinedChallenges = loadJoinedChallenges();
  const joinedPrivateRooms = loadJoinedRooms();

  const openShareTradeModal = () => {
    const state = getState();
    const closedTrades = state.trades
      .filter((t) => t.status !== 'Open')
      .slice()
      .sort((a, b) => (b.closeTime ?? b.openTime).localeCompare(a.closeTime ?? a.openTime))
      .slice(0, 60);

    const roomSel = h(
      'select',
      { className: 'tz-select' },
      ...state.spaceRooms.map((rm) =>
        h('option', { value: rm.id, selected: rm.id === (activeRoomId || state.spaceRooms[0]?.id) }, `${rm.emoji} ${rm.name}`),
      ),
    ) as HTMLSelectElement;

    const tradeSel = h(
      'select',
      { className: 'tz-select' },
      h('option', { value: '' }, 'No trade attached (text post only)'),
      ...closedTrades.map((t) =>
        h(
          'option',
          { value: t.id },
          `${toDateKey(t.closeTime ?? t.openTime)} · ${t.symbol} ${t.side} · ${formatCurrency(t.netPnl, state.settings.currency, { signed: true })} (${formatR(t.realizedR)})`,
        ),
      ),
    ) as HTMLSelectElement;

    const titleIn = h('input', {
      className: 'tz-input',
      type: 'text',
      placeholder: 'e.g. Clean NQ ORB breakout at NY Open — held for 2.4R',
    }) as HTMLInputElement;

    const contentIn = h('textarea', {
      className: 'tz-textarea',
      rows: 4,
      placeholder: 'Share your thesis, execution notes, what went well, or ask for feedback…',
    }) as HTMLTextAreaElement;

    const tagsIn = h('input', {
      className: 'tz-input',
      type: 'text',
      placeholder: 'ORB, A+, Futures (comma separated)',
    }) as HTMLInputElement;

    const previewBox = h('div', { style: { display: 'none' } });
    const updatePreview = () => {
      const t = closedTrades.find((x) => x.id === tradeSel.value);
      if (!t) {
        previewBox.style.display = 'none';
        previewBox.innerHTML = '';
        return;
      }
      previewBox.style.display = 'block';
      previewBox.innerHTML = '';
      previewBox.appendChild(
        h(
          'div',
          {
            style: {
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
            },
          },
          h(
            'div',
            { className: 'flex items-center gap-2 flex-wrap' },
            h('strong', { className: 'text-sm' }, t.symbol),
            h('span', { className: t.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, t.side),
            h('span', { className: 'tz-pill-asset' }, t.assetClass),
            t.setup ? h('span', { className: 'tz-badge tz-badge-brand' }, t.setup) : null,
          ),
          h(
            'div',
            { className: 'flex items-center gap-2 num' },
            h('span', { className: clsx('font-bold text-sm', t.netPnl >= 0 ? 'text-profit' : 'text-loss') }, formatCurrency(t.netPnl, state.settings.currency, { signed: true })),
            h('span', { className: 'tz-badge tz-badge-neutral' }, formatR(t.realizedR)),
          ),
        ),
      );
    };
    tradeSel.addEventListener('change', updatePreview);

    const modal = mountModal({
      title: 'Share Trade to Space',
      subtitle: 'Post a real execution snapshot and gather peer or mentor feedback.',
      size: 'md',
      body: h(
        'div',
        { className: 'flex-col gap-3' },
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Target Space Room'), roomSel),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Attach Real Trade'), tradeSel),
        previewBox,
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Post Headline'), titleIn),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Commentary'), contentIn),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Tags'), tagsIn),
      ),
      footer: [
        h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Cancel'),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: () => {
              const title = titleIn.value.trim();
              const content = contentIn.value.trim();
              if (!title || !content) {
                toast('Please add both a headline and commentary.', 'warning');
                return;
              }
              const targetRoom = state.spaceRooms.find((r) => r.id === roomSel.value);
              if (targetRoom?.isPrivate && !joinedPrivateRooms.has(targetRoom.id)) {
                toast(`Join "${targetRoom.name}" first before posting in this private room.`, 'warning');
                return;
              }
              const trade = closedTrades.find((x) => x.id === tradeSel.value);
              const prof = state.userProfile;
              const newPost: SpacePost = {
                id: `post-${Date.now()}`,
                roomId: roomSel.value,
                authorName: prof.name,
                authorHandle: prof.handle,
                authorRole: 'Pro Member',
                authorInitials: prof.initials,
                authorColor: '#5B4AF6',
                title,
                content,
                timestamp: new Date().toISOString(),
                tags: tagsIn.value.split(',').map((s) => s.trim()).filter(Boolean),
                tradeSnapshot: trade
                  ? {
                      symbol: trade.symbol,
                      side: trade.side,
                      assetClass: trade.assetClass,
                      netPnl: trade.netPnl,
                      realizedR: trade.realizedR,
                      setup: trade.setup ?? 'Discretionary',
                      date: toDateKey(trade.closeTime ?? trade.openTime),
                    }
                  : undefined,
                likes: 1,
                likedByMe: true,
                comments: [],
              };
              reactionsMap[newPost.id] = {
                fire: 0,
                fireByMe: false,
                rocket: 0,
                rocketByMe: false,
              };
              saveReactions(reactionsMap);
              activeRoomId = newPost.roomId;
              activeSpaceTab = 'feed';
              updateState((s) => {
                s.spacePosts.unshift(newPost);
              });
              renderContent();
              toast('Shared post to Space room!', 'success');
              modal.close();
            },
          },
          icon('send', 14),
          'Publish Post',
        ),
      ],
    });
  };

  const renderPostCard = (post: SpacePost): HTMLElement => {
    const state = getState();
    const cur = state.settings.currency;
    const privacy = state.settings.privacyMode || state.settings.defaultViewMode === 'privacy';
    const rx = getPostReactions(post.id, reactionsMap);
    const isExpanded = expandedComments.has(post.id);
    const canDeletePost = isCurrentUserAuthor(post.authorName, state.userProfile, post.authorHandle);

    const commentIn = h('input', {
      type: 'text',
      className: 'tz-input tz-input-sm flex-1',
      placeholder: 'Write a thoughtful comment…',
    }) as HTMLInputElement;

    const addComment = () => {
      const txt = commentIn.value.trim();
      if (!txt) return;
      commentIn.value = '';
      const prof = getState().userProfile;
      const comment: SpacePostComment = {
        id: `cmt-${Date.now()}`,
        authorName: prof.name,
        authorRole: 'Pro Member',
        authorInitials: prof.initials,
        authorColor: '#5B4AF6',
        content: txt,
        timestamp: new Date().toISOString(),
      };
      expandedComments.add(post.id);
      updateState((s) => {
        const target = s.spacePosts.find((p) => p.id === post.id);
        if (target) target.comments.push(comment);
      });
      renderContent();
      toast('Comment posted.', 'success');
    };

    return h(
      'article',
      { className: 'tz-post-card' },
      // Author row
      h(
        'div',
        { className: 'flex items-start justify-between gap-2' },
        h(
          'div',
          { className: 'flex items-center gap-3 min-w-0' },
          h(
            'div',
            {
              className: 'tz-avatar',
              style: { background: post.authorColor, color: '#ffffff' },
            },
            post.authorInitials,
          ),
          h(
            'div',
            { className: 'flex-col min-w-0' },
            h(
              'div',
              { className: 'flex items-center gap-2 flex-wrap' },
              h('strong', { className: 'text-sm text-primary' }, post.authorName),
              h('span', { className: 'text-xs text-muted' }, `@${post.authorHandle.replace(/^@/, '')}`),
              h('span', { className: roleBadgeClass(post.authorRole) }, post.authorRole),
              post.pinned ? h('span', { className: 'tz-badge tz-badge-warn' }, icon('pin', 10), 'Pinned') : null,
            ),
            h('span', { className: 'text-2xs text-subtle num' }, formatDateTime(post.timestamp)),
          ),
        ),
        canDeletePost
          ? h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm text-loss',
                title: 'Delete post',
                onClick: () => {
                  updateState((s) => {
                    s.spacePosts = s.spacePosts.filter((p) => p.id !== post.id);
                  });
                  if (reactionsMap[post.id]) {
                    delete reactionsMap[post.id];
                    saveReactions(reactionsMap);
                  }
                  expandedComments.delete(post.id);
                  renderContent();
                  toast('Post deleted.', 'info');
                },
              },
              icon('trash-2', 13),
            )
          : null,
      ),

      // Body
      h('h3', { className: 'text-md font-bold text-primary' }, post.title),
      h('p', { className: 'text-sm text-secondary', style: { lineHeight: '1.55' } }, post.content),

      // Embedded Trade Snapshot Card
      post.tradeSnapshot
        ? h(
            'div',
            {
              style: {
                padding: '12px 14px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-subtle)',
                border: `1px solid ${post.tradeSnapshot.netPnl >= 0 ? 'var(--profit-border)' : 'var(--loss-border)'}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
              },
            },
            h(
              'div',
              { className: 'flex items-center gap-2 flex-wrap' },
              h('span', { className: 'font-bold text-base text-primary mono' }, post.tradeSnapshot.symbol),
              h('span', { className: post.tradeSnapshot.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, post.tradeSnapshot.side),
              h('span', { className: 'tz-pill-asset' }, post.tradeSnapshot.assetClass),
              h('span', { className: 'tz-badge tz-badge-brand' }, post.tradeSnapshot.setup),
              h('span', { className: 'text-xs text-muted num' }, formatDate(post.tradeSnapshot.date, 'short')),
            ),
            h(
              'div',
              { className: 'flex items-center gap-2 num' },
              h(
                'span',
                { className: clsx('tz-badge font-bold', post.tradeSnapshot.realizedR >= 0 ? 'tz-badge-win' : 'tz-badge-loss') },
                formatR(post.tradeSnapshot.realizedR),
              ),
              h(
                'span',
                { className: clsx('text-base font-bold', post.tradeSnapshot.netPnl >= 0 ? 'text-profit' : 'text-loss') },
                formatCurrency(post.tradeSnapshot.netPnl, cur, { signed: true, privacy }),
              ),
            ),
          )
        : null,

      // Clickable Filter Tags
      post.tags.length > 0
        ? h(
            'div',
            { className: 'flex items-center gap-1 flex-wrap' },
            ...post.tags.map((tag) => {
              const isTagActive = activeTagFilter.toLowerCase() === tag.toLowerCase();
              return h(
                'button',
                {
                  type: 'button',
                  className: clsx('tz-chip', isTagActive && 'tz-chip-active'),
                  style: { height: '22px', fontSize: '11px', padding: '0 8px' },
                  title: isTagActive ? `Clear #${tag} filter` : `Filter feed by #${tag}`,
                  onClick: () => {
                    activeTagFilter = isTagActive ? '' : tag;
                    renderContent();
                  },
                },
                `#${tag}`,
              );
            }),
          )
        : null,

      // Reaction bar
      h(
        'div',
        { className: 'tz-reaction-bar' },
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-chip', post.likedByMe && 'tz-chip-active'),
            onClick: () => {
              updateState((s) => {
                const target = s.spacePosts.find((p) => p.id === post.id);
                if (!target) return;
                target.likedByMe = !target.likedByMe;
                target.likes = Math.max(0, target.likes + (target.likedByMe ? 1 : -1));
              });
            },
          },
          icon('thumbs-up', 12),
          h('span', { className: 'num' }, String(post.likes)),
        ),
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-chip', rx.fireByMe && 'tz-chip-active'),
            onClick: () => {
              rx.fireByMe = !rx.fireByMe;
              rx.fire = Math.max(0, rx.fire + (rx.fireByMe ? 1 : -1));
              saveReactions(reactionsMap);
              renderContent();
            },
          },
          '🔥 ',
          h('span', { className: 'num' }, String(rx.fire)),
        ),
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-chip', rx.rocketByMe && 'tz-chip-active'),
            onClick: () => {
              rx.rocketByMe = !rx.rocketByMe;
              rx.rocket = Math.max(0, rx.rocket + (rx.rocketByMe ? 1 : -1));
              saveReactions(reactionsMap);
              renderContent();
            },
          },
          '🚀 ',
          h('span', { className: 'num' }, String(rx.rocket)),
        ),
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-chip', isExpanded && 'tz-chip-active'),
            style: { marginLeft: 'auto' },
            onClick: () => {
              if (expandedComments.has(post.id)) expandedComments.delete(post.id);
              else expandedComments.add(post.id);
              renderContent();
            },
          },
          icon('message-square', 12),
          `${post.comments.length} ${post.comments.length === 1 ? 'Comment' : 'Comments'}`,
        ),
      ),

      // Expandable Comment Thread
      isExpanded
        ? h(
            'div',
            { className: 'flex-col gap-2', style: { paddingTop: '8px', borderTop: '1px solid var(--border-subtle)' } },
            ...post.comments.map((c) => {
              const canDeleteComment = isCurrentUserAuthor(c.authorName, state.userProfile);
              return h(
                'div',
                {
                  className: 'flex items-start gap-2',
                  style: { padding: '8px 10px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)' },
                },
                h(
                  'div',
                  { className: 'tz-avatar tz-avatar-sm', style: { background: c.authorColor, color: '#fff' } },
                  c.authorInitials,
                ),
                h(
                  'div',
                  { className: 'flex-col flex-1 min-w-0' },
                  h(
                    'div',
                    { className: 'flex items-center gap-2 flex-wrap' },
                    h('strong', { className: 'text-xs text-primary' }, c.authorName),
                    h('span', { className: 'tz-badge tz-badge-neutral', style: { fontSize: '10px' } }, c.authorRole),
                    h('span', { className: 'text-2xs text-subtle num' }, formatDateTime(c.timestamp)),
                  ),
                  h('p', { className: 'text-xs text-secondary', style: { marginTop: '2px' } }, c.content),
                ),
                canDeleteComment
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm text-loss',
                        title: 'Delete comment',
                        onClick: () => {
                          updateState((s) => {
                            const target = s.spacePosts.find((p) => p.id === post.id);
                            if (target) target.comments = target.comments.filter((x) => x.id !== c.id);
                          });
                          renderContent();
                          toast('Comment deleted.', 'info');
                        },
                      },
                      icon('trash-2', 12),
                    )
                  : null,
              );
            }),
            h(
              'form',
              {
                className: 'flex items-center gap-2',
                style: { marginTop: '4px' },
                onSubmit: (e: Event) => {
                  e.preventDefault();
                  addComment();
                },
              },
              commentIn,
              h('button', { type: 'submit', className: 'tz-btn tz-btn-primary tz-btn-sm' }, 'Post'),
            ),
          )
        : null,
    );
  };

  const renderContent = () => {
    container.innerHTML = '';
    const state = getState();
    const cur = state.settings.currency;
    const privacy = state.settings.privacyMode || state.settings.defaultViewMode === 'privacy';
    const rooms = state.spaceRooms;
    if (!activeRoomId || !rooms.some((r) => r.id === activeRoomId)) {
      activeRoomId = rooms[0]?.id ?? '';
    }
    const activeRoom = rooms.find((r) => r.id === activeRoomId);
    const isRoomLocked = Boolean(activeRoom?.isPrivate && !joinedPrivateRooms.has(activeRoom.id));
    const roomPostsAll = state.spacePosts
      .filter((p) => p.roomId === activeRoomId)
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.timestamp.localeCompare(a.timestamp));

    const filterPosts = (posts: SpacePost[]) => {
      const q = feedSearchQuery.trim().toLowerCase();
      const tagQ = activeTagFilter.trim().toLowerCase();
      return posts.filter((p) => {
        if (tagQ && !p.tags.some((t) => t.toLowerCase() === tagQ)) return false;
        if (!q) return true;
        return (
          p.title.toLowerCase().includes(q) ||
          p.content.toLowerCase().includes(q) ||
          p.authorName.toLowerCase().includes(q) ||
          p.authorHandle.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q)) ||
          Boolean(p.tradeSnapshot?.symbol.toLowerCase().includes(q)) ||
          Boolean(p.tradeSnapshot?.setup.toLowerCase().includes(q))
        );
      });
    };

    const userMetrics = computeDashboardMetrics(getFilteredTrades(false), 100000);

    const togglePrivateRoom = (roomId: string, roomName: string) => {
      if (joinedPrivateRooms.has(roomId)) {
        joinedPrivateRooms.delete(roomId);
        toast(`Left private room "${roomName}".`, 'info');
      } else {
        joinedPrivateRooms.add(roomId);
        toast(`Joined "${roomName}"! You can now view and post.`, 'success');
      }
      saveJoinedRooms(joinedPrivateRooms);
      renderContent();
    };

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
          h('h1', { className: 'page-title' }, 'Spaces Community'),
          h('p', { className: 'page-subtitle' }, 'Private trading rooms, verified trade snapshots, accountability challenges & ranked leaderboards.'),
        ),
        h(
          'div',
          { className: 'page-actions' },
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => setRoute('mentor') },
            icon('graduation-cap', 15),
            'Mentor Mode',
          ),
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-primary', onClick: openShareTradeModal },
            icon('plus', 15),
            'Share Trade',
          ),
        ),
      ),

      // Room Switcher Tabs
      h(
        'div',
        { className: 'grid gap-3', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' } },
        ...rooms.map((rm) => {
          const isJoinedRm = rm.isPrivate && joinedPrivateRooms.has(rm.id);
          const memberCount = rm.memberCount + (isJoinedRm ? 1 : 0);
          const onlineCount = rm.onlineCount + (isJoinedRm ? 1 : 0);
          return h(
            'button',
            {
              type: 'button',
              className: 'tz-space-card tz-card-interactive',
              style: {
                textAlign: 'left',
                cursor: 'pointer',
                borderColor: rm.id === activeRoomId ? 'var(--brand)' : 'var(--border)',
                background: rm.id === activeRoomId ? 'var(--brand-soft)' : 'var(--bg-surface)',
              },
              onClick: () => {
                activeRoomId = rm.id;
                renderContent();
              },
            },
            h(
              'div',
              { className: 'flex items-center justify-between gap-2 w-full' },
              h(
                'div',
                { className: 'flex items-center gap-2' },
                h('span', { style: { fontSize: '18px' } }, rm.emoji),
                h('strong', { className: 'text-sm text-primary' }, rm.name),
              ),
              rm.isPrivate
                ? isJoinedRm
                  ? h('span', { className: 'tz-badge tz-badge-win' }, 'Joined')
                  : h('span', { className: 'tz-badge tz-badge-neutral' }, icon('lock', 10), 'Private')
                : null,
            ),
            h('p', { className: 'text-xs text-muted' }, rm.description),
            h(
              'div',
              { className: 'flex items-center justify-between text-2xs text-muted w-full' },
              h(
                'span',
                { className: 'inline-flex items-center gap-1' },
                h('span', { style: { width: '7px', height: '7px', borderRadius: '999px', background: 'var(--profit)' } }),
                `${onlineCount} online`,
              ),
              h('span', { className: 'num' }, `${memberCount.toLocaleString()} members`),
            ),
          );
        }),
      ),

      // Room Sub-tabs
      h(
        'div',
        { className: 'tz-tabs' },
        (
          [
            { id: 'feed', label: `Feed (${isRoomLocked ? 'Locked' : roomPostsAll.length})`, ic: 'message-square' },
            { id: 'challenges', label: `Group Challenges (${CHALLENGES.length})`, ic: 'trophy' },
            { id: 'leaderboard', label: 'Leaderboard', ic: 'award' },
          ] as const
        ).map((tab) =>
          h(
            'button',
            {
              type: 'button',
              className: clsx('tz-tab', activeSpaceTab === tab.id && 'tz-tab-active'),
              onClick: () => {
                activeSpaceTab = tab.id;
                renderContent();
              },
            },
            icon(tab.ic, 14),
            tab.label,
          ),
        ),
      ),
    );

    if (activeSpaceTab === 'feed') {
      const sideCol = h(
        'aside',
        { className: 'flex-col gap-4' },
        // Active room summary card
        activeRoom
          ? h(
              'div',
              { className: 'tz-card tz-card-padded flex-col gap-3' },
              h('div', { className: 'flex items-center gap-2' }, h('span', { style: { fontSize: '20px' } }, activeRoom.emoji), h('h3', { className: 'text-sm font-bold' }, activeRoom.name)),
              h('p', { className: 'text-xs text-secondary' }, activeRoom.description),
              h(
                'div',
                { className: 'flex items-center gap-1 flex-wrap' },
                ...activeRoom.tags.map((t) => {
                  const isTagActive = activeTagFilter.toLowerCase() === t.toLowerCase();
                  return h(
                    'button',
                    {
                      type: 'button',
                      className: clsx('tz-chip', isTagActive && 'tz-chip-active'),
                      style: { height: '22px', fontSize: '11px', padding: '0 8px' },
                      onClick: () => {
                        activeTagFilter = isTagActive ? '' : t;
                        renderContent();
                      },
                    },
                    `#${t}`,
                  );
                }),
              ),
              activeRoom.isPrivate
                ? isRoomLocked
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'tz-btn tz-btn-primary tz-btn-sm w-full',
                        onClick: () => togglePrivateRoom(activeRoom.id, activeRoom.name),
                      },
                      icon('lock', 13),
                      'Join Private Room',
                    )
                  : h(
                      'div',
                      { className: 'flex-col gap-2' },
                      h(
                        'button',
                        { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm w-full', onClick: openShareTradeModal },
                        icon('plus', 13),
                        'Post a Trade Review',
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'tz-btn tz-btn-ghost tz-btn-sm w-full',
                          onClick: () => togglePrivateRoom(activeRoom.id, activeRoom.name),
                        },
                        'Leave Room',
                      ),
                    )
                : h(
                    'button',
                    { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm w-full', onClick: openShareTradeModal },
                    icon('plus', 13),
                    'Post a Trade Review',
                  ),
            )
          : null,
        // Quick Mini-Leaderboard (sorted descending by netPnl)
        h(
          'div',
          { className: 'tz-card tz-card-padded flex-col gap-2' },
          h(
            'div',
            { className: 'flex items-center justify-between' },
            h('span', { className: 'tz-card-title' }, icon('trophy', 15), 'Top Traders'),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-ghost tz-btn-sm',
                onClick: () => {
                  activeSpaceTab = 'leaderboard';
                  renderContent();
                },
              },
              'View All',
            ),
          ),
          ...state.leaderboard
            .slice()
            .sort((a, b) => b.netPnl - a.netPnl)
            .slice(0, 4)
            .map((lb, idx) =>
              h(
                'div',
                { className: 'tz-leaderboard-row' },
                h(
                  'div',
                  { className: 'flex items-center gap-2 min-w-0' },
                  h('span', { className: 'text-xs font-bold text-muted num', style: { width: '16px' } }, `#${idx + 1}`),
                  h('div', { className: 'tz-avatar tz-avatar-sm', style: { background: lb.color, color: '#fff' } }, lb.initials),
                  h('span', { className: 'text-xs font-semibold truncate' }, lb.traderName),
                ),
                h('span', { className: clsx('text-xs font-bold num', lb.netPnl >= 0 ? 'text-profit' : 'text-loss') }, formatCurrency(lb.netPnl, cur, { compact: true, signed: true, privacy })),
              ),
            ),
        ),
      );

      let feedCol: HTMLElement;
      if (isRoomLocked && activeRoom) {
        feedCol = h(
          'div',
          { className: 'flex-col gap-3' },
          h(
            'div',
            { className: 'tz-card' },
            h(
              'div',
              { className: 'tz-empty' },
              h('div', { className: 'tz-empty-icon' }, icon('lock', 22)),
              h('div', { className: 'tz-empty-title' }, `${activeRoom.name} is a Private Room`),
              h('div', { className: 'tz-empty-desc' }, 'Join this community circle to read discussions, share verified trades, and comment on setups.'),
              h(
                'button',
                {
                  type: 'button',
                  className: 'tz-btn tz-btn-primary tz-btn-sm',
                  onClick: () => togglePrivateRoom(activeRoom.id, activeRoom.name),
                },
                icon('lock', 13),
                'Join Room to Unlock',
              ),
            ),
          ),
        );
      } else {
        const postsContainer = h('div', { className: 'flex-col gap-3' });
        const renderPostsList = () => {
          postsContainer.innerHTML = '';
          const visible = filterPosts(roomPostsAll);
          if (visible.length === 0) {
            postsContainer.appendChild(
              h(
                'div',
                { className: 'tz-card' },
                h(
                  'div',
                  { className: 'tz-empty' },
                  h('div', { className: 'tz-empty-icon' }, icon('message-square', 22)),
                  h('div', { className: 'tz-empty-title' }, roomPostsAll.length === 0 ? 'Start the conversation' : 'No matching posts'),
                  h(
                    'div',
                    { className: 'tz-empty-desc' },
                    roomPostsAll.length === 0
                      ? 'Be the first to share a setup or trade review in this room.'
                      : 'Try clearing your search query or active #tag filter.',
                  ),
                  roomPostsAll.length === 0
                    ? h('button', { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm', onClick: openShareTradeModal }, 'Share Trade')
                    : h(
                        'button',
                        {
                          type: 'button',
                          className: 'tz-btn tz-btn-secondary tz-btn-sm',
                          onClick: () => {
                            activeTagFilter = '';
                            feedSearchQuery = '';
                            renderContent();
                          },
                        },
                        'Clear Filters',
                      ),
                ),
              ),
            );
          } else {
            for (const p of visible) {
              postsContainer.appendChild(renderPostCard(p));
            }
          }
        };
        renderPostsList();

        const searchIn = h('input', {
          type: 'search',
          className: 'tz-input tz-input-sm flex-1',
          placeholder: 'Search posts, setups, authors, or #tags…',
          value: feedSearchQuery,
          onInput: (e: Event) => {
            feedSearchQuery = (e.target as HTMLInputElement).value;
            renderPostsList();
          },
        }) as HTMLInputElement;

        feedCol = h(
          'div',
          { className: 'flex-col gap-3' },
          h(
            'div',
            { className: 'flex items-center gap-2 flex-wrap' },
            searchIn,
            activeTagFilter
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'tz-chip tz-chip-active',
                    title: 'Clear tag filter',
                    onClick: () => {
                      activeTagFilter = '';
                      renderContent();
                    },
                  },
                  `#${activeTagFilter} ×`,
                )
              : null,
          ),
          postsContainer,
        );
      }

      page.appendChild(h('div', { className: 'two-pane-layout' }, feedCol, sideCol));
    } else if (activeSpaceTab === 'challenges') {
      const userTrades = getFilteredTrades(false);
      page.appendChild(
        h(
          'div',
          { className: 'grid gap-4', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))' } },
          ...CHALLENGES.map((ch) => {
            const isJoined = joinedChallenges.has(ch.id);
            const displayedParticipants = ch.participants + (isJoined ? 1 : 0);
            const prog = ch.computeProgress(userTrades);
            return h(
              'div',
              { className: 'tz-card tz-card-padded flex-col gap-3' },
              h(
                'div',
                { className: 'flex items-center justify-between gap-2' },
                h('span', { className: 'tz-badge tz-badge-brand' }, ch.badge),
                h('span', { className: 'text-2xs text-muted num' }, `${ch.daysLeft}d left · ${displayedParticipants} joined`),
              ),
              h('h3', { className: 'text-md font-bold text-primary' }, ch.title),
              h('p', { className: 'text-xs text-secondary' }, ch.description),
              h(
                'div',
                { className: 'flex-col gap-1' },
                h(
                  'div',
                  { className: 'flex items-center justify-between text-xs' },
                  h('span', { className: 'text-muted font-medium' }, ch.goalLabel),
                  h('span', { className: 'num font-bold text-primary' }, `${prog.pct}%`),
                ),
                h('div', { className: 'tz-progress tz-progress-lg' }, h('div', { className: clsx('tz-progress-bar', prog.pct >= 80 ? 'tz-progress-profit' : 'tz-progress-brand'), style: { width: `${prog.pct}%` } })),
                h('span', { className: 'text-2xs text-muted num' }, prog.text),
              ),
              h(
                'div',
                { className: 'flex items-center justify-between gap-2', style: { marginTop: 'auto', paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' } },
                h('span', { className: 'text-2xs font-semibold text-profit' }, icon('award', 12), ' ', ch.reward),
                h(
                  'button',
                  {
                    type: 'button',
                    className: clsx('tz-btn tz-btn-sm', isJoined ? 'tz-btn-success' : 'tz-btn-primary'),
                    onClick: () => {
                      if (joinedChallenges.has(ch.id)) {
                        joinedChallenges.delete(ch.id);
                        toast(`Left "${ch.title}"`, 'info');
                      } else {
                        joinedChallenges.add(ch.id);
                        toast(`Joined "${ch.title}"! Progress synced live.`, 'success');
                      }
                      saveJoinedChallenges(joinedChallenges);
                      renderContent();
                    },
                  },
                  isJoined ? 'Joined ✓' : 'Join Challenge',
                ),
              ),
            );
          }),
        ),
      );
    } else {
      // Leaderboard Tab
      const ranked = state.leaderboard
        .map((entry) => ({
          entry,
          zella: computeTraderZellaScore(entry, userMetrics.zellaScore.score),
          totalR: Math.round(entry.avgR * entry.tradesCount * 10) / 10,
        }))
        .sort((a, b) => {
          if (leaderboardSort === 'winRate') return b.entry.winRate - a.entry.winRate;
          if (leaderboardSort === 'avgR') return b.totalR - a.totalR;
          if (leaderboardSort === 'zella') return b.zella - a.zella;
          return b.entry.netPnl - a.entry.netPnl;
        });

      page.appendChild(
        h(
          'div',
          { className: 'flex items-center justify-between gap-2 flex-wrap' },
          h('span', { className: 'text-sm text-secondary' }, 'Verified trader rankings grounded in tracked broker performance'),
          h(
            'div',
            { className: 'tz-segmented' },
            (
              [
                { id: 'netPnl', label: 'Net P&L' },
                { id: 'zella', label: 'Zella Score' },
                { id: 'winRate', label: 'Win %' },
                { id: 'avgR', label: 'Total R' },
              ] as const
            ).map((opt) =>
              h(
                'button',
                {
                  type: 'button',
                  className: leaderboardSort === opt.id ? 'active' : '',
                  onClick: () => {
                    leaderboardSort = opt.id;
                    renderContent();
                  },
                },
                opt.label,
              ),
            ),
          ),
        ),
      );

      page.appendChild(
        h(
          'div',
          { className: 'tz-table-wrap' },
          h(
            'table',
            { className: 'tz-table' },
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                h('th', null, 'Rank'),
                h('th', null, 'Trader'),
                h('th', null, 'Style'),
                h('th', { className: 'text-right' }, 'Zella Score'),
                h('th', { className: 'text-right' }, 'Win %'),
                h('th', { className: 'text-right' }, 'PF'),
                h('th', { className: 'text-right' }, 'Total R'),
                h('th', { className: 'text-right' }, 'Net P&L'),
                h('th', { className: 'text-right' }, 'Streak'),
              ),
            ),
            h(
              'tbody',
              null,
              ...ranked.map(({ entry, zella, totalR }, idx) => {
                const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
                return h(
                  'tr',
                  { className: entry.isCurrentUser ? 'tz-table-row-selected' : '' },
                  h('td', { className: 'font-bold num' }, medal),
                  h(
                    'td',
                    null,
                    h(
                      'div',
                      { className: 'flex items-center gap-2' },
                      h('div', { className: 'tz-avatar tz-avatar-sm', style: { background: entry.color, color: '#fff' } }, entry.initials),
                      h(
                        'div',
                        { className: 'flex-col' },
                        h(
                          'div',
                          { className: 'flex items-center gap-1' },
                          h('span', { className: 'font-semibold text-sm' }, entry.traderName),
                          entry.verified ? h('span', { title: 'Verified broker record', style: { color: 'var(--brand)' } }, icon('check-circle', 13)) : null,
                          entry.isCurrentUser ? h('span', { className: 'tz-badge tz-badge-brand' }, 'YOU') : null,
                        ),
                        h('span', { className: 'text-2xs text-muted' }, `@${entry.handle.replace(/^@/, '')}`),
                      ),
                    ),
                  ),
                  h('td', { className: 'text-xs text-secondary' }, entry.style),
                  h('td', { className: 'text-right num' }, h('span', { className: clsx('tz-badge', zella >= 80 ? 'tz-badge-win' : zella >= 65 ? 'tz-badge-brand' : 'tz-badge-warn') }, `${zella}/100`)),
                  h('td', { className: 'text-right num' }, formatPercent(entry.winRate, 1)),
                  h('td', { className: 'text-right num font-medium' }, entry.profitFactor.toFixed(2)),
                  h('td', { className: clsx('text-right num font-semibold', totalR >= 0 ? 'text-profit' : 'text-loss') }, formatR(totalR, 1)),
                  h('td', { className: clsx('text-right num font-bold', entry.netPnl >= 0 ? 'text-profit' : 'text-loss') }, formatCurrency(entry.netPnl, cur, { signed: true, privacy })),
                  h('td', { className: 'text-right num' }, entry.streak > 0 ? `🔥 ${entry.streak}W` : entry.streak < 0 ? `${Math.abs(entry.streak)}L` : '—'),
                );
              }),
            ),
          ),
        ),
      );
    }

    container.appendChild(page);
  };

  renderContent();
  return () => {
    // No charts to destroy
  };
}

/* ==========================================================================
   Mentor Mode — Review Queue, Invite Link Generator & Request Feedback Modal
   ========================================================================== */

let mentorStatusFilter: 'All' | MentorFeedback['status'] = 'All';
let inviteHideDollars = true;
let inviteIncludeJournal = true;
let inviteIncludePlaybooks = true;
function generateInviteCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return `MNT-${100000 + (arr[0] % 900000)}`;
}

let inviteCode = generateInviteCode();

function mentorStatusClass(status: MentorFeedback['status']): string {
  if (status === 'Reviewed') return 'tz-badge tz-badge-win tz-badge-dot';
  if (status === 'Action Needed') return 'tz-badge tz-badge-warn tz-badge-dot';
  return 'tz-badge tz-badge-info tz-badge-dot';
}

export function renderMentorPage(container: HTMLElement): () => void {
  const repliesMap = loadMentorReplies();

  const openRequestReviewModal = () => {
    const state = getState();
    const closed = state.trades
      .filter((t) => t.status !== 'Open')
      .slice()
      .sort((a, b) => (b.closeTime ?? b.openTime).localeCompare(a.closeTime ?? a.openTime))
      .slice(0, 60);

    const tradeSel = h(
      'select',
      { className: 'tz-select' },
      ...closed.map((t) =>
        h(
          'option',
          { value: t.id },
          `${toDateKey(t.closeTime ?? t.openTime)} · ${t.symbol} ${t.side} · ${formatCurrency(t.netPnl, state.settings.currency, { signed: true })} (${formatR(t.realizedR)})`,
        ),
      ),
    ) as HTMLSelectElement;

    const mentorSel = h(
      'select',
      { className: 'tz-select' },
      h('option', { value: 'Marcus Sterling|Lead Futures Mentor|MS|#5B4AF6' }, 'Marcus Sterling — Lead Futures Mentor'),
      h('option', { value: 'Elena Rostova|Options & Risk Coach|ER|#10B981' }, 'Elena Rostova — Options & Risk Coach'),
      h('option', { value: 'Vikram Patel|Prop Firm Specialist|VP|#0EA5E9' }, 'Vikram Patel — Prop Firm Specialist'),
    ) as HTMLSelectElement;

    const questionIn = h('textarea', {
      className: 'tz-textarea',
      rows: 3,
      placeholder: 'What should your mentor review? (e.g., entry timing, stop placement, early exit)',
    }) as HTMLTextAreaElement;

    const modal = mountModal({
      title: 'Request Mentor Review',
      subtitle: 'Send any closed execution to your assigned coach with full journal context.',
      size: 'md',
      body: h(
        'div',
        { className: 'flex-col gap-3' },
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Select Trade'), tradeSel),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Assign Mentor'), mentorSel),
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Review Question / Focus'), questionIn),
      ),
      footer: [
        h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => modal.close() }, 'Cancel'),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: () => {
              const trade = closed.find((t) => t.id === tradeSel.value);
              if (!trade) {
                toast('Please select a trade to review.', 'warning');
                return;
              }
              const [mName, mTitle, mInit, mColor] = mentorSel.value.split('|');
              const item: MentorFeedback = {
                id: `mf-${Date.now()}`,
                tradeId: trade.id,
                symbol: trade.symbol,
                tradeDate: toDateKey(trade.closeTime ?? trade.openTime),
                tradeNetPnl: trade.netPnl,
                mentorName: mName,
                mentorTitle: mTitle,
                mentorInitials: mInit,
                mentorColor: mColor,
                submittedAt: new Date().toISOString(),
                status: 'Pending',
                summary: questionIn.value.trim() || `Requested execution & exit review on ${trade.symbol} ${trade.side}.`,
                strengths: [],
                improvements: [],
                mentorNote: 'Awaiting mentor critique. You can add pre-review notes below.',
              };
              updateState((s) => {
                s.mentorFeedback.unshift(item);
              });
              toast(`Review request sent to ${mName}!`, 'success');
              modal.close();
            },
          },
          icon('send', 14),
          'Submit Request',
        ),
      ],
    });
  };

  const renderContent = () => {
    container.innerHTML = '';
    const state = getState();
    const cur = state.settings.currency;
    const privacy = state.settings.privacyMode || state.settings.defaultViewMode === 'privacy';
    const items = state.mentorFeedback;

    const pendingCount = items.filter((m) => m.status === 'Pending').length;
    const reviewedCount = items.filter((m) => m.status === 'Reviewed').length;
    const actionCount = items.filter((m) => m.status === 'Action Needed').length;
    const rated = items.filter((m) => typeof m.rating === 'number');
    const avgRating = rated.length > 0 ? rated.reduce((s, m) => s + (m.rating ?? 0), 0) / rated.length : 0;

    const filtered = mentorStatusFilter === 'All' ? items : items.filter((m) => m.status === mentorStatusFilter);
    const reviewUrl = `https://app.tradezella.com/review/${inviteCode}?p=${inviteHideDollars ? 1 : 0}&j=${inviteIncludeJournal ? 1 : 0}&pb=${inviteIncludePlaybooks ? 1 : 0}`;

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
          h('h1', { className: 'page-title' }, 'Mentor Mode'),
          h('p', { className: 'page-subtitle' }, 'Collaborate privately with trading coaches through structured execution reviews and feedback threads.'),
        ),
        h(
          'div',
          { className: 'page-actions' },
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => setRoute('spaces') },
            icon('users', 15),
            'Community Spaces',
          ),
          h(
            'button',
            { type: 'button', className: 'tz-btn tz-btn-primary', onClick: openRequestReviewModal },
            icon('plus', 15),
            'Request Mentor Review',
          ),
        ),
      ),

      // Top KPIs
      h(
        'div',
        { className: 'dashboard-kpi-grid' },
        h('div', { className: 'tz-kpi-card' }, h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Open / Pending'), h('span', { className: 'tz-kpi-icon' }, icon('clock', 16))), h('div', { className: 'tz-kpi-value' }, String(pendingCount))),
        h('div', { className: 'tz-kpi-card' }, h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Reviewed'), h('span', { className: 'tz-kpi-icon', style: { color: 'var(--profit-strong)' } }, icon('check-circle', 16))), h('div', { className: 'tz-kpi-value text-profit' }, String(reviewedCount))),
        h('div', { className: 'tz-kpi-card' }, h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Action Needed'), h('span', { className: 'tz-kpi-icon', style: { color: 'var(--warning-strong)' } }, icon('alert-triangle', 16))), h('div', { className: clsx('tz-kpi-value', actionCount > 0 ? 'text-warn' : 'text-primary') }, String(actionCount))),
        h('div', { className: 'tz-kpi-card' }, h('div', { className: 'tz-kpi-header' }, h('span', { className: 'tz-kpi-label' }, 'Avg Execution Score'), h('span', { className: 'tz-kpi-icon', style: { color: 'var(--brand)' } }, icon('star', 16))), h('div', { className: 'tz-kpi-value' }, rated.length > 0 ? `${avgRating.toFixed(1)} / 5` : '—')),
      ),

      // Invite Mentor / Generate Review Link Card
      h(
        'section',
        { className: 'tz-card' },
        h(
          'div',
          { className: 'tz-card-header' },
          h(
            'div',
            { className: 'flex-col' },
            h('div', { className: 'tz-card-title' }, icon('link', 16), 'Invite Mentor / Generate Private Review Link'),
            h('div', { className: 'tz-card-subtitle' }, 'Grant read-only review access with optional P&L privacy masking'),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'tz-btn tz-btn-ghost tz-btn-sm',
              onClick: () => {
                inviteCode = generateInviteCode();
                toast('Generated fresh mentor invite link.', 'info');
                renderContent();
              },
            },
            icon('refresh-cw', 13),
            'Regenerate',
          ),
        ),
        h(
          'div',
          { className: 'tz-card-body flex-col gap-3' },
          h(
            'div',
            { className: 'flex items-center gap-2 flex-wrap' },
            h('input', { type: 'text', className: 'tz-input mono flex-1', readOnly: true, value: reviewUrl, style: { minWidth: '240px', fontSize: 'var(--text-xs)' } }),
            h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-primary',
                onClick: async () => {
                  await copyToClipboard(reviewUrl);
                  toast('Mentor review link copied to clipboard!', 'success');
                },
              },
              icon('copy', 14),
              'Copy Link',
            ),
          ),
          h(
            'div',
            { className: 'flex items-center gap-4 flex-wrap' },
            h(
              'label',
              { className: 'tz-toggle' },
              h('input', {
                type: 'checkbox',
                checked: inviteHideDollars,
                onChange: () => {
                  inviteHideDollars = !inviteHideDollars;
                  renderContent();
                },
              }),
              h('span', { className: 'tz-toggle-track' }, h('span', { className: 'tz-toggle-thumb' })),
              h('span', { className: 'tz-toggle-label text-xs' }, 'Hide Dollar P&L (show R / % only)'),
            ),
            h(
              'label',
              { className: 'tz-toggle' },
              h('input', {
                type: 'checkbox',
                checked: inviteIncludeJournal,
                onChange: () => {
                  inviteIncludeJournal = !inviteIncludeJournal;
                  renderContent();
                },
              }),
              h('span', { className: 'tz-toggle-track' }, h('span', { className: 'tz-toggle-thumb' })),
              h('span', { className: 'tz-toggle-label text-xs' }, 'Include Daily Notes'),
            ),
            h(
              'label',
              { className: 'tz-toggle' },
              h('input', {
                type: 'checkbox',
                checked: inviteIncludePlaybooks,
                onChange: () => {
                  inviteIncludePlaybooks = !inviteIncludePlaybooks;
                  renderContent();
                },
              }),
              h('span', { className: 'tz-toggle-track' }, h('span', { className: 'tz-toggle-thumb' })),
              h('span', { className: 'tz-toggle-label text-xs' }, 'Include Playbook Checklists'),
            ),
          ),
        ),
      ),

      // Queue Filter
      h(
        'div',
        { className: 'flex items-center justify-between gap-2 flex-wrap' },
        h('h2', { className: 'text-md font-bold' }, `Review Queue (${filtered.length})`),
        h(
          'div',
          { className: 'tz-segmented' },
          ...(['All', 'Pending', 'Action Needed', 'Reviewed'] as const).map((st) =>
            h(
              'button',
              {
                type: 'button',
                className: mentorStatusFilter === st ? 'active' : '',
                onClick: () => {
                  mentorStatusFilter = st;
                  renderContent();
                },
              },
              st === 'Pending' ? 'Open / Pending' : st,
            ),
          ),
        ),
      ),

      // Review Queue Cards
      filtered.length === 0
        ? h(
            'div',
            { className: 'tz-card' },
            h(
              'div',
              { className: 'tz-empty' },
              h('div', { className: 'tz-empty-icon' }, icon('graduation-cap', 22)),
              h('div', { className: 'tz-empty-title' }, 'No reviews in this queue'),
              h('button', { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm', onClick: openRequestReviewModal }, 'Request Mentor Review'),
            ),
          )
        : h(
            'div',
            { className: 'flex-col gap-4' },
            ...filtered.map((mf) => {
              const thread = repliesMap[mf.id] ?? [];
              const replyIn = h('input', {
                type: 'text',
                className: 'tz-input tz-input-sm flex-1',
                placeholder: 'Reply to mentor or log action takeaway…',
              }) as HTMLInputElement;

              const postReply = () => {
                const txt = replyIn.value.trim();
                if (!txt) return;
                replyIn.value = '';
                if (!repliesMap[mf.id]) repliesMap[mf.id] = [];
                repliesMap[mf.id].push({
                  id: `rep-${Date.now()}`,
                  author: state.userProfile.name,
                  text: txt,
                  timestamp: new Date().toISOString(),
                });
                saveMentorReplies(repliesMap);
                toast('Reply added to review thread.', 'success');
                renderContent();
              };

              return h(
                'article',
                { className: 'tz-mentor-card' },
                // Top trade snapshot + mentor badge
                h(
                  'div',
                  { className: 'flex items-start justify-between gap-3 flex-wrap' },
                  h(
                    'div',
                    { className: 'flex items-center gap-3' },
                    h('div', { className: 'tz-avatar', style: { background: mf.mentorColor, color: '#fff' } }, mf.mentorInitials),
                    h(
                      'div',
                      { className: 'flex-col' },
                      h(
                        'div',
                        { className: 'flex items-center gap-2 flex-wrap' },
                        h('strong', { className: 'text-sm text-primary' }, mf.mentorName),
                        h('span', { className: 'text-xs text-muted' }, mf.mentorTitle),
                        h('span', { className: mentorStatusClass(mf.status) }, mf.status === 'Pending' ? 'Open' : mf.status),
                      ),
                      h('span', { className: 'text-2xs text-subtle num' }, `Submitted ${formatDateTime(mf.submittedAt)}${mf.reviewedAt ? ` · Reviewed ${formatDateTime(mf.reviewedAt)}` : ''}`),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'flex items-center gap-2 flex-wrap' },
                    typeof mf.rating === 'number'
                      ? (() => {
                          const clamped = Math.max(0, Math.min(5, Math.round(mf.rating)));
                          return h('span', { className: 'tz-badge tz-badge-brand num' }, '★'.repeat(clamped) + '☆'.repeat(5 - clamped));
                        })()
                      : null,
                    h(
                      'button',
                      {
                        type: 'button',
                        className: clsx('tz-btn tz-btn-sm', mf.status === 'Reviewed' ? 'tz-btn-ghost' : 'tz-btn-success'),
                        onClick: () => {
                          const wasReviewed = mf.status === 'Reviewed';
                          updateState((s) => {
                            const target = s.mentorFeedback.find((x) => x.id === mf.id);
                            if (!target) return;
                            if (wasReviewed) {
                              target.status = 'Action Needed';
                            } else {
                              target.status = 'Reviewed';
                              target.reviewedAt = target.reviewedAt ?? new Date().toISOString();
                            }
                          });
                          renderContent();
                          toast(wasReviewed ? 'Marked Action Needed.' : 'Marked Reviewed / Resolved!', 'success');
                        },
                      },
                      icon(mf.status === 'Reviewed' ? 'rotate-ccw' : 'check', 13),
                      mf.status === 'Reviewed' ? 'Reopen' : 'Mark Resolved',
                    ),
                  ),
                ),

                // Trade Snapshot Bar
                h(
                  'div',
                  {
                    className: 'flex items-center justify-between gap-2 flex-wrap',
                    style: { padding: '10px 12px', borderRadius: 'var(--radius-md)', background: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)' },
                  },
                  h(
                    'div',
                    { className: 'flex items-center gap-3' },
                    h('span', { className: 'font-bold mono text-primary' }, mf.symbol),
                    h('span', { className: 'text-xs text-muted num' }, formatDate(mf.tradeDate, 'medium')),
                    h('span', { className: clsx('font-bold num text-sm', mf.tradeNetPnl >= 0 ? 'text-profit' : 'text-loss') }, formatCurrency(mf.tradeNetPnl, cur, { signed: true, privacy })),
                  ),
                  h(
                    'div',
                    { className: 'flex items-center gap-2' },
                    h('button', { type: 'button', className: 'tz-btn tz-btn-ghost tz-btn-sm', onClick: () => setRoute('trade-replay', { replayTradeId: mf.tradeId }) }, icon('replay', 12), 'Replay'),
                    h('button', { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: () => setRoute('trade-detail', { tradeId: mf.tradeId }) }, icon('external-link', 12), 'Open Trade'),
                  ),
                ),

                // Summary & Detailed Critique
                h('p', { className: 'text-sm font-medium text-primary' }, mf.summary),
                mf.strengths.length > 0 || mf.improvements.length > 0
                  ? h(
                      'div',
                      { className: 'grid grid-cols-2 gap-3' },
                      h(
                        'div',
                        { style: { padding: '10px', borderRadius: 'var(--radius-md)', background: 'var(--profit-bg)', border: '1px solid var(--profit-border)' } },
                        h('div', { className: 'text-2xs uppercase font-bold text-profit', style: { marginBottom: '4px' } }, 'Strengths'),
                        h('ul', { style: { margin: '0', paddingLeft: '16px', fontSize: 'var(--text-xs)' } }, ...mf.strengths.map((s) => h('li', null, s))),
                      ),
                      h(
                        'div',
                        { style: { padding: '10px', borderRadius: 'var(--radius-md)', background: 'var(--warning-bg)', border: '1px solid var(--warning-border)' } },
                        h('div', { className: 'text-2xs uppercase font-bold text-warn', style: { marginBottom: '4px' } }, 'Areas to Sharpen'),
                        h('ul', { style: { margin: '0', paddingLeft: '16px', fontSize: 'var(--text-xs)' } }, ...mf.improvements.map((s) => h('li', null, s))),
                      ),
                    )
                  : null,
                h(
                  'blockquote',
                  {
                    style: {
                      margin: '0',
                      padding: '10px 12px',
                      borderLeft: '3px solid var(--brand)',
                      background: 'var(--bg-subtle)',
                      borderRadius: '0 var(--radius-sm) var(--radius-sm) 0',
                      fontSize: 'var(--text-xs)',
                      color: 'var(--text-secondary)',
                    },
                  },
                  mf.mentorNote,
                ),

                // Replies
                thread.length > 0
                  ? h(
                      'div',
                      { className: 'flex-col gap-1' },
                      ...thread.map((r) =>
                        h(
                          'div',
                          { style: { padding: '7px 10px', borderRadius: 'var(--radius-sm)', background: 'var(--brand-soft)', fontSize: 'var(--text-xs)' } },
                          h('strong', { className: 'text-brand' }, `${r.author}: `),
                          h('span', { className: 'text-primary' }, r.text),
                          h('span', { className: 'text-2xs text-subtle num', style: { marginLeft: '8px' } }, formatDateTime(r.timestamp)),
                        ),
                      ),
                    )
                  : null,
                h(
                  'form',
                  {
                    className: 'flex items-center gap-2',
                    onSubmit: (e: Event) => {
                      e.preventDefault();
                      postReply();
                    },
                  },
                  replyIn,
                  h('button', { type: 'submit', className: 'tz-btn tz-btn-secondary tz-btn-sm' }, icon('send', 12), 'Reply'),
                ),
              );
            }),
          ),
    );

    container.appendChild(page);
  };

  renderContent();
  return () => {
    // Nothing to dispose
  };
}
