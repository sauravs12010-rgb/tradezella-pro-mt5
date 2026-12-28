import type {
  NotebookFolder,
  NotebookNote,
  NotebookTemplate,
} from '../types/trading';
import { formatDate, formatDateTime } from '../utils/formatters';
import { clsx, debounce, escapeHtml, h, mountModal, setHtml, toast } from '../lib/dom';
import { icon } from '../lib/icons';
import {
  formatDisplayMetric,
  getState,
  getUI,
  setRoute,
  updateState,
  updateUI,
} from '../lib/store';

type FolderFilter = 'all' | 'pinned' | string;
type NoteSort = 'updated' | 'created' | 'title';
type EditorMode = 'write' | 'split' | 'preview';

const FOLDER_COLORS = [
  '#5B4AF6',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
];

let activeFolder: FolderFilter = 'all';
let noteSearch = '';
let noteSort: NoteSort = 'updated';
let editorMode: EditorMode = 'split';
let lastConsumedNotebookId: string | null = null;

/**
 * Escapes all raw HTML first, then converts safe Markdown (fenced code blocks,
 * headings, checklists, lists, blockquotes, bold/italic/strike, inline code,
 * horizontal rules, and https:// links) to clean HTML.
 */
function renderSafeMarkdown(raw: string): string {
  if (!raw) return '<p class="text-muted">Nothing to preview yet.</p>';

  const normalized = raw.replace(/\r\n?/g, '\n');

  // Generate a collision-free sentinel for fenced code blocks
  let blockSentinel = '\u0000TZB';
  while (normalized.includes(blockSentinel)) blockSentinel += 'X';

  // Pull out fenced code blocks before inline formatting
  const codeBlocks: string[] = [];
  const withPlaceholders = normalized.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_m, lang: string, body: string) => {
    const idx = codeBlocks.length;
    const langTag = lang ? `<div class="text-2xs text-muted uppercase" style="margin-bottom:4px">${escapeHtml(lang)}</div>` : '';
    codeBlocks.push(
      `<pre style="background:var(--bg-subtle);border:1px solid var(--border);border-radius:var(--radius-md);padding:10px 12px;overflow-x:auto;font-size:12px;line-height:1.5">${langTag}<code>${escapeHtml(body.replace(/\n$/, ''))}</code></pre>`,
    );
    return `${blockSentinel}${idx}${blockSentinel}`;
  });

  const escaped = escapeHtml(withPlaceholders);
  const lines = escaped.split('\n');
  const html: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) {
      html.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      html.push('</ol>');
      inOl = false;
    }
  };

  const applyEmphasis = (text: string): string =>
    text
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/__([^_]+)__/g, '<strong>$1</strong>')
      .replace(/~~([^~]+)~~/g, '<s>$1</s>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');

  const inline = (line: string): string => {
    let codeSentinel = '\u0000TZC';
    while (line.includes(codeSentinel)) codeSentinel += 'X';
    let linkSentinel = '\u0000TZL';
    while (line.includes(linkSentinel)) linkSentinel += 'X';

    const codeTokens: string[] = [];
    const linkTokens: string[] = [];

    // Extract inline code spans first so backticks protect links and emphasis markers
    let work = line.replace(/`([^`]+)`/g, (_m, code: string) => {
      const idx = codeTokens.length;
      codeTokens.push(`<code>${code}</code>`);
      return `${codeSentinel}${idx}${codeSentinel}`;
    });

    // Extract Markdown links before bold/italic/strike so URLs with __, *, or ~~ aren't corrupted
    work = work.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      (_m, label: string, url: string) => {
        const idx = linkTokens.length;
        linkTokens.push(`<a href="${url}" target="_blank" rel="noopener noreferrer">${applyEmphasis(label)}</a>`);
        return `${linkSentinel}${idx}${linkSentinel}`;
      },
    );

    work = applyEmphasis(work);

    work = work.replace(
      new RegExp(`${linkSentinel}(\\d+)${linkSentinel}`, 'g'),
      (_m, idx: string) => linkTokens[Number(idx)] ?? '',
    );
    work = work.replace(
      new RegExp(`${codeSentinel}(\\d+)${codeSentinel}`, 'g'),
      (_m, idx: string) => codeTokens[Number(idx)] ?? '',
    );
    return work;
  };

  const blockTokenRegex = new RegExp(`^${blockSentinel}(\\d+)${blockSentinel}$`);

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      closeLists();
      continue;
    }

    const codeToken = line.trim().match(blockTokenRegex);
    if (codeToken) {
      closeLists();
      html.push(codeBlocks[Number(codeToken[1])] ?? '');
      continue;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      closeLists();
      const lvl = Math.min(3, headingMatch[1].length);
      html.push(`<h${lvl}>${inline(headingMatch[2])}</h${lvl}>`);
      continue;
    }

    const quoteMatch = line.match(/^&gt;\s?(.*)$/);
    if (quoteMatch) {
      closeLists();
      html.push(`<blockquote>${inline(quoteMatch[1])}</blockquote>`);
      continue;
    }

    const checkMatch = line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (checkMatch) {
      if (inOl) {
        html.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        html.push('<ul style="list-style:none;padding-left:0">');
        inUl = true;
      }
      const checked = checkMatch[1].toLowerCase() === 'x';
      html.push(
        `<li><span style="margin-right:6px;color:${checked ? 'var(--profit-strong)' : 'var(--text-subtle)'}">${checked ? '☑' : '☐'}</span>${checked ? `<s style="opacity:0.7">${inline(checkMatch[2])}</s>` : inline(checkMatch[2])}</li>`,
      );
      continue;
    }

    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      if (inOl) {
        html.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        html.push('<ul>');
        inUl = true;
      }
      html.push(`<li>${inline(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = line.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (inUl) {
        html.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        html.push('<ol>');
        inOl = true;
      }
      html.push(`<li>${inline(olMatch[1])}</li>`);
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      closeLists();
      html.push('<hr class="divider" style="margin:12px 0" />');
      continue;
    }

    closeLists();
    html.push(`<p>${inline(line)}</p>`);
  }

  closeLists();
  return html.join('');
}

function stripMarkdownExcerpt(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/[-*]\s+\[[ xX]\]\s+/g, '')
    .replace(/[*_`~>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).length;
}

function mapTemplateToFolder(template: NotebookTemplate, folders: NotebookFolder[]): string {
  const preferred: Record<NotebookTemplate['templateType'], string> = {
    blank: 'fld-daily',
    daily_plan: 'fld-premarket',
    trade_review: 'fld-reviews',
    weekly_recap: 'fld-weekly',
    mistake_audit: 'fld-mistakes',
    playbook_spec: 'fld-playbooks',
  };
  const target = folders.find((f) => f.id === preferred[template.templateType]);
  return target?.id ?? folders[0]?.id ?? 'fld-daily';
}

function noteMatchesFolder(note: NotebookNote, folder: FolderFilter): boolean {
  if (folder === 'all') return true;
  if (folder === 'pinned') return note.pinned;
  return note.folderId === folder;
}

export function renderNotebookPage(container: HTMLElement): () => void {
  let disposed = false;
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let flushPendingFn: (() => void) | null = null;
  let cancelSearchDebounce: (() => void) | null = null;

  const cancelPending = () => {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    flushPendingFn = null;
  };

  const flushPending = () => {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (flushPendingFn) {
      const fn = flushPendingFn;
      flushPendingFn = null;
      fn();
    }
  };

  const getFilteredNotes = (): NotebookNote[] => {
    const notes = getState().notebookNotes;
    const q = noteSearch.trim().toLowerCase();

    const filtered = notes.filter((n) => {
      if (!noteMatchesFolder(n, activeFolder)) return false;
      if (q) {
        const hay = `${n.title} ${n.content} ${n.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (noteSort === 'title') return a.title.localeCompare(b.title);
      if (noteSort === 'created') return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  };

  const createNote = (template?: NotebookTemplate) => {
    flushPending();
    if (disposed) return;

    const state = getState();
    const nowIso = new Date().toISOString();
    const folderId = template
      ? mapTemplateToFolder(template, state.notebookFolders)
      : activeFolder !== 'all' && activeFolder !== 'pinned'
        ? activeFolder
        : state.notebookFolders[0]?.id ?? 'fld-daily';

    const newId = `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const newNote: NotebookNote = {
      id: newId,
      folderId,
      title: template ? `${template.name} — ${formatDate(nowIso.slice(0, 10), 'short')}` : 'Untitled Note',
      templateType: template?.templateType ?? 'blank',
      tags: template ? [template.name.split(' ')[0]] : [],
      linkedTradeIds: [],
      content: template?.content ?? '',
      createdAt: nowIso,
      updatedAt: nowIso,
      pinned: false,
    };

    if (!noteMatchesFolder(newNote, activeFolder)) {
      activeFolder = 'all';
    }
    lastConsumedNotebookId = newId;
    updateState((s) => {
      s.notebookNotes.unshift(newNote);
    });
    updateUI({ activeNotebookId: newId });
    toast(template ? `Created note from "${template.name}"` : 'Created new note', 'success');
  };

  const openNewFolderModal = () => {
    let selectedColor = FOLDER_COLORS[0];
    const nameInput = h('input', {
      type: 'text',
      className: 'tz-input',
      placeholder: 'e.g., Earnings Research or Macro Notes',
    }) as HTMLInputElement;

    const swatches = h('div', { className: 'flex items-center gap-2 flex-wrap' });
    const drawSwatches = () => {
      swatches.innerHTML = '';
      for (const col of FOLDER_COLORS) {
        swatches.appendChild(
          h('button', {
            type: 'button',
            'aria-label': `Color ${col}`,
            style: {
              width: '26px',
              height: '26px',
              borderRadius: '9999px',
              background: col,
              border: selectedColor === col ? '3px solid var(--text-primary)' : '2px solid transparent',
            },
            onClick: () => {
              selectedColor = col;
              drawSwatches();
            },
          }),
        );
      }
    };
    drawSwatches();

    const mh = mountModal({
      title: 'Create Notebook Folder',
      size: 'sm',
      body: h(
        'div',
        { className: 'flex-col gap-3' },
        h('label', { className: 'tz-field' }, h('span', { className: 'tz-label' }, 'Folder Name'), nameInput),
        h('div', { className: 'flex-col gap-1' }, h('span', { className: 'tz-label' }, 'Accent Color'), swatches),
      ),
      footer: [
        h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => mh.close() }, 'Cancel'),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary',
            onClick: () => {
              const name = nameInput.value.trim();
              if (!name) {
                toast('Enter a folder name', 'warning');
                return;
              }
              const fid = `fld-${Date.now().toString(36)}`;
              updateState((s) => {
                s.notebookFolders.push({
                  id: fid,
                  name,
                  icon: 'Folder',
                  color: selectedColor,
                  isSystem: false,
                  order: s.notebookFolders.length,
                });
              });
              activeFolder = fid;
              mh.close();
              toast(`Created folder "${name}"`, 'success');
              render();
            },
          },
          icon('plus', 14),
          'Create Folder',
        ),
      ],
    });
  };

  const openTemplatesModal = () => {
    const templates = getState().notebookTemplates;
    const grid = h('div', {
      style: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
        gap: '12px',
      },
    });

    const mh = mountModal({
      title: 'Notebook Templates',
      subtitle: 'Start with a structured TradeZella workflow template.',
      size: 'lg',
      body: grid,
    });

    for (const tpl of templates) {
      grid.appendChild(
        h(
          'button',
          {
            type: 'button',
            className: 'tz-card tz-card-interactive tz-card-padded',
            style: { textAlign: 'left', gap: '8px', cursor: 'pointer' },
            onClick: () => {
              mh.close();
              createNote(tpl);
            },
          },
          h(
            'div',
            { className: 'flex items-center gap-2' },
            h('span', { className: 'tz-kpi-icon', style: { background: 'var(--brand-soft)', color: 'var(--brand-text)' } }, icon('file-text', 16)),
            h('span', { className: 'font-display font-semibold text-sm' }, tpl.name),
          ),
          h('p', { className: 'text-xs text-muted' }, tpl.description),
          h(
            'span',
            { className: 'tz-badge tz-badge-brand', style: { alignSelf: 'flex-start', marginTop: 'auto' } },
            'Use Template →',
          ),
        ),
      );
    }
  };

  const openLinkTradeModal = (note: NotebookNote) => {
    let q = '';
    const viewMode = getState().settings.privacyMode ? 'privacy' : 'dollars';
    const searchEl = h('input', {
      type: 'search',
      className: 'tz-input tz-input-sm',
      placeholder: 'Search trades by symbol, setup, date...',
    }) as HTMLInputElement;
    const listWrap = h('div', { className: 'flex-col gap-2', style: { maxHeight: '380px', overflowY: 'auto' } });

    const drawList = () => {
      listWrap.innerHTML = '';
      const latestNote = getState().notebookNotes.find((n) => n.id === note.id) ?? note;
      const linkedSet = new Set(latestNote.linkedTradeIds);
      const ql = q.trim().toLowerCase();
      const trades = [...getState().trades]
        .sort((a, b) => new Date(b.openTime).getTime() - new Date(a.openTime).getTime())
        .filter((t) => {
          if (!ql) return true;
          return `${t.symbol} ${t.setup ?? ''} ${t.openTime} ${t.side} ${t.assetClass}`.toLowerCase().includes(ql);
        })
        .slice(0, 60);

      for (const tr of trades) {
        const isLinked = linkedSet.has(tr.id);
        listWrap.appendChild(
          h(
            'button',
            {
              type: 'button',
              className: 'tz-leaderboard-row',
              style: {
                width: '100%',
                cursor: 'pointer',
                borderColor: isLinked ? 'var(--brand)' : 'var(--border-subtle)',
                background: isLinked ? 'var(--brand-soft)' : 'var(--bg-surface)',
              },
              onClick: () => {
                updateState((s) => {
                  const target = s.notebookNotes.find((n) => n.id === note.id);
                  if (!target) return;
                  if (target.linkedTradeIds.includes(tr.id)) {
                    target.linkedTradeIds = target.linkedTradeIds.filter((id) => id !== tr.id);
                  } else {
                    target.linkedTradeIds.push(tr.id);
                  }
                  target.updatedAt = new Date().toISOString();
                });
                drawList();
              },
            },
            h(
              'div',
              { className: 'flex items-center gap-2' },
              h('span', { className: 'font-bold text-sm' }, tr.symbol),
              h('span', { className: tr.side === 'Long' ? 'tz-pill-long' : 'tz-pill-short' }, tr.side),
              h('span', { className: 'text-xs text-muted' }, formatDate(tr.openTime, 'short')),
            ),
            h(
              'div',
              { className: 'flex items-center gap-2' },
              h(
                'span',
                {
                  className: 'num text-xs font-bold',
                  style: { color: tr.netPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)' },
                },
                formatDisplayMetric(tr.netPnl, viewMode, { signed: true }),
              ),
              h(
                'span',
                { className: clsx('tz-badge', isLinked ? 'tz-badge-brand' : 'tz-badge-neutral') },
                isLinked ? '✓ Linked' : '+ Link',
              ),
            ),
          ),
        );
      }
    };

    searchEl.addEventListener('input', () => {
      q = searchEl.value;
      drawList();
    });
    drawList();

    mountModal({
      title: 'Link Trades to Note',
      subtitle: 'Attach relevant trades so you can jump between notes and executions.',
      size: 'md',
      body: h('div', { className: 'flex-col gap-3' }, searchEl, listWrap),
      onClose: () => render(),
    });
  };

  const render = () => {
    if (disposed) return;
    flushPending();
    if (disposed) return;
    cancelSearchDebounce?.();
    cancelSearchDebounce = null;
    container.innerHTML = '';

    const state = getState();
    const ui = getUI();
    const viewMode = state.settings.privacyMode ? 'privacy' : 'dollars';
    const folders = [...state.notebookFolders].sort((a, b) => a.order - b.order);
    const folderMap = new Map(folders.map((f) => [f.id, f]));

    // Honor route navigation param ui.activeNotebookId
    if (ui.activeNotebookId && ui.activeNotebookId !== lastConsumedNotebookId) {
      lastConsumedNotebookId = ui.activeNotebookId;
      const targetNote = state.notebookNotes.find((n) => n.id === ui.activeNotebookId);
      if (targetNote && !noteMatchesFolder(targetNote, activeFolder)) {
        activeFolder = 'all';
      }
    }

    const filteredNotes = getFilteredNotes();
    let activeNote = ui.activeNotebookId
      ? state.notebookNotes.find((n) => n.id === ui.activeNotebookId)
      : undefined;
    if (!activeNote && filteredNotes.length > 0) {
      activeNote = filteredNotes[0];
    }

    const shell = h('div', {
      className: 'three-pane-layout animate-fade-in',
      style: {
        height: window.innerWidth <= 1024 ? 'auto' : 'calc(100vh - var(--topbar-height))',
        overflow: window.innerWidth <= 1024 ? 'visible' : 'hidden',
      },
    });

    // ================= LEFT PANE: FOLDERS =================
    const leftPane = h('aside', {
      className: 'tz-notebook-pane',
      style: { padding: '14px 10px', gap: '4px', background: 'var(--bg-app)' },
    });

    leftPane.appendChild(
      h(
        'div',
        { className: 'flex items-center justify-between', style: { padding: '0 6px 10px' } },
        h('span', { className: 'font-display font-bold text-md' }, 'Notebook'),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
            title: 'New Folder',
            onClick: openNewFolderModal,
          },
          icon('plus', 15),
        ),
      ),
    );

    const renderFolderBtn = (id: FolderFilter, label: string, count: number, color?: string, isCustom = false) =>
      h(
        'div',
        { className: 'flex items-center gap-1' },
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-notebook-folder', activeFolder === id && 'active'),
            onClick: () => {
              activeFolder = id;
              render();
            },
          },
          h(
            'span',
            { className: 'inline-flex items-center gap-2 truncate' },
            color
              ? h('span', { style: { width: '8px', height: '8px', borderRadius: '9999px', background: color, flexShrink: '0' } })
              : icon(id === 'pinned' ? 'pin' : 'layers', 14),
            h('span', { className: 'truncate' }, label),
          ),
          h('span', { className: 'tz-badge tz-badge-neutral num', style: { padding: '0 6px', fontSize: '10px' } }, String(count)),
        ),
        isCustom
          ? h(
              'button',
              {
                type: 'button',
                className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm text-muted',
                style: { width: '24px', height: '24px', flexShrink: '0' },
                title: 'Delete folder',
                onClick: (e: Event) => {
                  e.stopPropagation();
                  const fallbackId = folders.find((f) => f.id !== id)?.id ?? 'fld-daily';
                  updateState((s) => {
                    s.notebookFolders = s.notebookFolders.filter((f) => f.id !== id);
                    for (const n of s.notebookNotes) {
                      if (n.folderId === id) n.folderId = fallbackId;
                    }
                  });
                  if (activeFolder === id) activeFolder = 'all';
                  toast('Deleted custom folder', 'info');
                  render();
                },
              },
              icon('trash-2', 12),
            )
          : null,
      );

    leftPane.appendChild(renderFolderBtn('all', 'All Notes', state.notebookNotes.length));
    leftPane.appendChild(renderFolderBtn('pinned', 'Pinned', state.notebookNotes.filter((n) => n.pinned).length));
    leftPane.appendChild(h('div', { className: 'tz-dropdown-divider', style: { margin: '8px 4px' } }));
    leftPane.appendChild(h('div', { className: 'tz-dropdown-label' }, 'Folders'));

    for (const f of folders) {
      const cnt = state.notebookNotes.filter((n) => n.folderId === f.id).length;
      leftPane.appendChild(renderFolderBtn(f.id, f.name, cnt, f.color, !f.isSystem));
    }

    leftPane.appendChild(
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-ghost tz-btn-sm',
          style: { marginTop: '10px', justifyContent: 'flex-start', color: 'var(--brand-text)' },
          onClick: openNewFolderModal,
        },
        icon('plus', 14),
        'New Folder',
      ),
    );

    // ================= MIDDLE PANE: NOTE LIST =================
    const midPane = h('div', { className: 'tz-notebook-pane' });

    const searchInput = h('input', {
      type: 'search',
      className: 'tz-input tz-input-sm',
      placeholder: 'Search notes...',
      value: noteSearch,
    }) as HTMLInputElement;

    const noteCardsContainer = h('div', { className: 'flex-col', style: { flex: '1 1 0%', overflowY: 'auto' } });

    const sortSelect = h(
      'select',
      { className: 'tz-select tz-select-sm', style: { width: '108px' }, 'aria-label': 'Sort notes' },
      h('option', { value: 'updated', selected: noteSort === 'updated' }, 'Updated'),
      h('option', { value: 'created', selected: noteSort === 'created' }, 'Created'),
      h('option', { value: 'title', selected: noteSort === 'title' }, 'Title'),
    ) as HTMLSelectElement;
    sortSelect.addEventListener('change', () => {
      noteSort = sortSelect.value as NoteSort;
      drawNoteCards();
    });

    const midHeader = h(
      'div',
      {
        style: {
          padding: '12px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          flexShrink: '0',
        },
      },
      h(
        'div',
        { className: 'flex items-center gap-2' },
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-primary tz-btn-sm flex-1',
            onClick: () => createNote(),
          },
          icon('plus', 14),
          'New Note',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-secondary tz-btn-sm',
            onClick: openTemplatesModal,
          },
          icon('file-text', 13),
          'Templates',
        ),
      ),
      h(
        'div',
        { className: 'flex items-center gap-2' },
        h(
          'div',
          { className: 'tz-input-wrap flex-1' },
          h('span', { className: 'tz-input-icon' }, icon('search', 13)),
          searchInput,
        ),
        sortSelect,
      ),
    );

    const drawNoteCards = () => {
      noteCardsContainer.innerHTML = '';
      const list = getFilteredNotes();
      if (list.length === 0) {
        noteCardsContainer.appendChild(
          h(
            'div',
            { className: 'tz-empty', style: { padding: '28px 16px' } },
            h('span', { className: 'text-sm font-medium text-primary' }, 'No notes found'),
            h('span', { className: 'text-xs text-muted' }, 'Create a new note or start from a template.'),
          ),
        );
        return;
      }

      for (const n of list) {
        const fld = folderMap.get(n.folderId);
        const isActive = activeNote?.id === n.id;
        noteCardsContainer.appendChild(
          h(
            'button',
            {
              type: 'button',
              dataset: { noteId: n.id },
              className: clsx('tz-notebook-note-item', isActive && 'active'),
              onClick: () => {
                if (activeNote?.id === n.id && ui.activeNotebookId === n.id) return;
                flushPending();
                if (disposed) return;
                lastConsumedNotebookId = n.id;
                updateUI({ activeNotebookId: n.id });
              },
            },
            h(
              'div',
              { className: 'flex items-center justify-between gap-2 w-full' },
              h('span', { className: 'font-semibold text-sm truncate', style: { color: 'var(--text-primary)' } }, n.title || 'Untitled Note'),
              n.pinned ? h('span', { style: { color: 'var(--brand)' } }, icon('pin', 12)) : null,
            ),
            h(
              'p',
              {
                className: 'text-xs text-muted',
                style: {
                  display: '-webkit-box',
                  WebkitLineClamp: '2',
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  lineHeight: '1.4',
                  margin: '2px 0 4px',
                },
              },
              stripMarkdownExcerpt(n.content) || 'Empty note...',
            ),
            h(
              'div',
              { className: 'flex items-center justify-between gap-2 w-full text-2xs text-subtle' },
              h(
                'div',
                { className: 'inline-flex items-center gap-1 truncate' },
                fld
                  ? h(
                      'span',
                      { className: 'tz-badge tz-badge-neutral', style: { fontSize: '10px', padding: '0 6px' } },
                      h('span', { style: { width: '5px', height: '5px', borderRadius: '9999px', background: fld.color } }),
                      fld.name,
                    )
                  : null,
                n.linkedTradeIds.length > 0
                  ? h('span', { className: 'tz-badge tz-badge-brand num', style: { fontSize: '10px', padding: '0 5px' } }, `${n.linkedTradeIds.length} trd`)
                  : null,
              ),
              h('span', { className: 'nowrap num' }, formatDate(n.updatedAt, 'short')),
            ),
          ),
        );
      }
    };

    const onSearchDebounced = debounce(() => {
      if (disposed) return;
      noteSearch = searchInput.value;
      drawNoteCards();
    }, 150);
    cancelSearchDebounce = () => onSearchDebounced.cancel();
    searchInput.addEventListener('input', onSearchDebounced);

    drawNoteCards();
    midPane.append(midHeader, noteCardsContainer);

    // ================= RIGHT PANE: MARKDOWN EDITOR =================
    const editorPane = h('section', { className: 'tz-notebook-editor', style: { minWidth: '0', overflow: 'hidden' } });

    if (!activeNote) {
      editorPane.appendChild(
        h(
          'div',
          { className: 'tz-empty', style: { margin: 'auto' } },
          h('div', { className: 'tz-empty-icon' }, icon('book-open', 24)),
          h('div', { className: 'tz-empty-title' }, 'Select or create a note'),
          h('div', { className: 'tz-empty-desc' }, 'Document pre-market plans, trade reviews, weekly recaps, and strategy research with linked trades.'),
          h(
            'div',
            { className: 'flex items-center gap-2' },
            h('button', { type: 'button', className: 'tz-btn tz-btn-primary tz-btn-sm', onClick: () => createNote() }, icon('plus', 14), 'New Note'),
            h('button', { type: 'button', className: 'tz-btn tz-btn-secondary tz-btn-sm', onClick: openTemplatesModal }, 'Browse Templates'),
          ),
        ),
      );
      shell.append(leftPane, midPane, editorPane);
      container.appendChild(shell);
      return;
    }

    const noteRef = activeNote;
    const statusPill = h('span', { className: 'tz-badge tz-badge-win' }, 'Saved');
    const wordCountEl = h('span', { className: 'text-2xs text-muted num nowrap' }, `${countWords(noteRef.content)} words`);

    const titleInput = h('input', {
      type: 'text',
      value: noteRef.title,
      placeholder: 'Note title...',
      style: {
        width: '100%',
        border: '0',
        background: 'transparent',
        fontFamily: 'var(--font-display)',
        fontSize: '1.35rem',
        fontWeight: '700',
        color: 'var(--text-primary)',
        padding: '2px 0',
        outline: 'none',
      },
    }) as HTMLInputElement;

    const folderSelect = h(
      'select',
      { className: 'tz-select tz-select-sm', style: { width: '160px' }, 'aria-label': 'Note folder' },
      ...folders.map((f) => h('option', { value: f.id, selected: noteRef.folderId === f.id }, f.name)),
    ) as HTMLSelectElement;
    folderSelect.addEventListener('change', () => {
      flushPending();
      if (disposed) return;
      const nextFolderId = folderSelect.value;
      updateState((s) => {
        const target = s.notebookNotes.find((n) => n.id === noteRef.id);
        if (target) {
          target.folderId = nextFolderId;
          target.updatedAt = new Date().toISOString();
        }
      });
      toast('Moved note', 'info');
      render();
    });

    const contentArea = h('textarea', {
      value: noteRef.content,
      placeholder: 'Start writing in Markdown...\nUse # Headings, **bold**, - [ ] checklists, > quotes, or ```code```',
      style: {
        width: '100%',
        height: '100%',
        minHeight: '320px',
        border: '0',
        background: 'transparent',
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-mono)',
        fontSize: '13px',
        lineHeight: '1.65',
        padding: '16px 20px',
        resize: 'none',
        outline: 'none',
      },
    }) as HTMLTextAreaElement;

    const previewDiv = h('div', {
      className: 'tz-markdown',
      style: {
        padding: '16px 22px',
        overflowY: 'auto',
        height: '100%',
        minHeight: '320px',
      },
    });
    setHtml(previewDiv, renderSafeMarkdown(noteRef.content));

    const scheduleSave = () => {
      statusPill.className = 'tz-badge tz-badge-warn';
      statusPill.textContent = 'Saving...';
      wordCountEl.textContent = `${countWords(contentArea.value)} words`;
      if (editorMode !== 'write') {
        setHtml(previewDiv, renderSafeMarkdown(contentArea.value));
      }
      cancelPending();
      const persistNow = () => {
        const nextTitle = titleInput.value || 'Untitled Note';
        const nextContent = contentArea.value;
        const nowIso = new Date().toISOString();
        updateState((s) => {
          const target = s.notebookNotes.find((n) => n.id === noteRef.id);
          if (!target) return;
          target.title = nextTitle;
          target.content = nextContent;
          target.updatedAt = nowIso;
        });
        statusPill.className = 'tz-badge tz-badge-win';
        statusPill.textContent = 'Saved';
        // Patch active list card in-place so editor focus stays undisturbed
        const cardBtn = noteCardsContainer.querySelector<HTMLElement>(`[data-note-id="${noteRef.id}"]`);
        if (cardBtn) {
          const titleSpan = cardBtn.querySelector('.font-semibold');
          if (titleSpan) titleSpan.textContent = nextTitle;
          const excerptEl = cardBtn.querySelector('p');
          if (excerptEl) excerptEl.textContent = stripMarkdownExcerpt(nextContent) || 'Empty note...';
        }
      };
      flushPendingFn = persistNow;
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        flushPendingFn = null;
        if (disposed) return;
        persistNow();
      }, 350);
    };

    titleInput.addEventListener('input', scheduleSave);
    contentArea.addEventListener('input', scheduleSave);

    // Editor toolbar row
    const topToolbar = h(
      'div',
      {
        style: {
          padding: '10px 18px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          flexShrink: '0',
        },
      },
      h(
        'div',
        { className: 'flex items-center gap-2 flex-wrap' },
        folderSelect,
        wordCountEl,
        statusPill,
      ),
      h(
        'div',
        { className: 'flex items-center gap-2 flex-wrap' },
        h(
          'div',
          { className: 'tz-segmented' },
          ...(['write', 'split', 'preview'] as EditorMode[]).map((mode) =>
            h(
              'button',
              {
                type: 'button',
                className: editorMode === mode ? 'active' : '',
                onClick: () => {
                  editorMode = mode;
                  syncEditorMode();
                  topToolbar.querySelectorAll('.tz-segmented button').forEach((b, i) => {
                    b.classList.toggle('active', (['write', 'split', 'preview'] as EditorMode[])[i] === mode);
                  });
                },
              },
              mode === 'write' ? 'Write' : mode === 'split' ? 'Split' : 'Preview',
            ),
          ),
        ),
        h(
          'button',
          {
            type: 'button',
            className: clsx('tz-btn tz-btn-sm', noteRef.pinned ? 'tz-btn-primary' : 'tz-btn-secondary'),
            title: noteRef.pinned ? 'Unpin note' : 'Pin note',
            onClick: () => {
              const nextPin = !noteRef.pinned;
              updateState((s) => {
                const target = s.notebookNotes.find((n) => n.id === noteRef.id);
                if (target) target.pinned = nextPin;
              });
              toast(nextPin ? 'Note pinned' : 'Note unpinned', 'info');
              render();
            },
          },
          icon('pin', 13),
          noteRef.pinned ? 'Pinned' : 'Pin',
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-danger tz-btn-sm',
            title: 'Delete note',
            onClick: () => {
              const mh = mountModal({
                title: 'Delete Note?',
                size: 'sm',
                body: h('p', { className: 'text-sm text-secondary' }, `Permanently delete "${noteRef.title}"?`),
                footer: [
                  h('button', { type: 'button', className: 'tz-btn tz-btn-secondary', onClick: () => mh.close() }, 'Cancel'),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'tz-btn tz-btn-danger',
                      onClick: () => {
                        cancelPending();
                        const hadActiveId = getUI().activeNotebookId !== null;
                        updateState((s) => {
                          s.notebookNotes = s.notebookNotes.filter((n) => n.id !== noteRef.id);
                        });
                        lastConsumedNotebookId = null;
                        updateUI({ activeNotebookId: null });
                        mh.close();
                        toast('Note deleted', 'success');
                        if (!hadActiveId) render();
                      },
                    },
                    icon('trash-2', 14),
                    'Delete',
                  ),
                ],
              });
            },
          },
          icon('trash-2', 13),
        ),
      ),
    );

    // Title + Tags + Linked Trades header block
    const tagsRow = h('div', { className: 'flex items-center gap-1 flex-wrap' });
    const tagInput = h('input', {
      type: 'text',
      className: 'tz-input tz-input-sm',
      placeholder: '+ Tag (Enter)',
      style: { width: '115px', height: '24px', fontSize: '11px', padding: '0 8px' },
    }) as HTMLInputElement;
    tagsRow.appendChild(tagInput);

    const drawTags = () => {
      while (tagsRow.firstChild && tagsRow.firstChild !== tagInput) {
        tagsRow.removeChild(tagsRow.firstChild);
      }
      const latest = getState().notebookNotes.find((n) => n.id === noteRef.id) ?? noteRef;
      for (const tg of latest.tags) {
        tagsRow.insertBefore(
          h(
            'span',
            { className: 'tz-badge tz-badge-neutral tz-chip-removable', style: { padding: '2px 7px' } },
            `#${tg}`,
            h(
              'button',
              {
                type: 'button',
                onClick: () => {
                  updateState((s) => {
                    const target = s.notebookNotes.find((n) => n.id === noteRef.id);
                    if (target) target.tags = target.tags.filter((x) => x !== tg);
                  });
                  drawTags();
                },
              },
              '×',
            ),
          ),
          tagInput,
        );
      }
    };
    tagInput.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const val = tagInput.value.trim();
        if (!val) return;
        updateState((s) => {
          const target = s.notebookNotes.find((n) => n.id === noteRef.id);
          if (target && !target.tags.includes(val)) {
            target.tags.push(val);
            target.updatedAt = new Date().toISOString();
          }
        });
        tagInput.value = '';
        drawTags();
      }
    });
    drawTags();

    // Linked Trades panel
    const linkedRow = h('div', { className: 'flex items-center gap-1 flex-wrap' });
    const drawLinkedTrades = () => {
      linkedRow.innerHTML = '';
      const latest = getState().notebookNotes.find((n) => n.id === noteRef.id) ?? noteRef;
      const tradeMap = new Map(getState().trades.map((t) => [t.id, t]));
      for (const tid of latest.linkedTradeIds) {
        const tr = tradeMap.get(tid);
        if (!tr) continue;
        linkedRow.appendChild(
          h(
            'span',
            { className: 'tz-badge tz-badge-brand tz-chip-removable', style: { padding: '3px 8px', gap: '5px' } },
            h(
              'button',
              {
                type: 'button',
                style: { border: '0', background: 'transparent', padding: '0', color: 'inherit', fontWeight: '600', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' },
                onClick: () => setRoute('trade-detail', { tradeId: tr.id }),
              },
              tr.symbol,
              h(
                'span',
                {
                  className: 'num',
                  style: { color: tr.netPnl >= 0 ? 'var(--profit-strong)' : 'var(--loss-strong)' },
                },
                formatDisplayMetric(tr.netPnl, viewMode, { signed: true }),
              ),
            ),
            h(
              'button',
              {
                type: 'button',
                title: 'Unlink trade',
                onClick: () => {
                  updateState((s) => {
                    const target = s.notebookNotes.find((n) => n.id === noteRef.id);
                    if (target) target.linkedTradeIds = target.linkedTradeIds.filter((id) => id !== tid);
                  });
                  drawLinkedTrades();
                  drawNoteCards();
                },
              },
              '×',
            ),
          ),
        );
      }
      linkedRow.appendChild(
        h(
          'button',
          {
            type: 'button',
            className: 'tz-chip',
            style: { height: '24px', fontSize: '11px', borderStyle: 'dashed' },
            onClick: () => openLinkTradeModal(noteRef),
          },
          icon('link', 11),
          'Link Trade',
        ),
      );
    };
    drawLinkedTrades();

    const metaBlock = h(
      'div',
      {
        style: {
          padding: '14px 20px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          flexShrink: '0',
        },
      },
      titleInput,
      h(
        'div',
        { className: 'flex items-center justify-between flex-wrap gap-2 text-2xs text-muted' },
        h('span', null, `Updated ${formatDateTime(noteRef.updatedAt)}`),
        noteRef.linkedDate
          ? h(
              'button',
              {
                type: 'button',
                className: 'tz-badge tz-badge-neutral',
                style: { cursor: 'pointer' },
                onClick: () => setRoute('daily-journal', { date: noteRef.linkedDate }),
              },
              icon('calendar', 11),
              `Jump to ${noteRef.linkedDate}`,
            )
          : null,
      ),
      tagsRow,
      linkedRow,
    );

    // Quick Markdown formatting toolbar
    const insertSnippet = (before: string, after = '') => {
      const start = contentArea.selectionStart ?? contentArea.value.length;
      const end = contentArea.selectionEnd ?? start;
      const selected = contentArea.value.slice(start, end);
      const next =
        contentArea.value.slice(0, start) + before + selected + after + contentArea.value.slice(end);
      contentArea.value = next;
      contentArea.focus();
      contentArea.selectionStart = start + before.length;
      contentArea.selectionEnd = start + before.length + selected.length;
      scheduleSave();
    };

    const mdToolbar = h(
      'div',
      {
        style: {
          padding: '6px 18px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-subtle)',
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '4px',
          flexShrink: '0',
        },
      },
      ...(
        [
          ['H2', '## '],
          ['B', '**', '**'],
          ['I', '*', '*'],
          ['Strike', '~~', '~~'],
          ['• List', '- '],
          ['☐ Check', '- [ ] '],
          ['“Quote”', '> '],
          ['Code', '`', '`'],
          ['Rule', '\n---\n'],
        ] as [string, string, string?][]
      ).map(([lbl, before, after]) =>
        h(
          'button',
          {
            type: 'button',
            className: 'tz-btn tz-btn-ghost tz-btn-sm',
            style: { height: '26px', padding: '0 8px', fontSize: '11.5px', fontFamily: lbl === 'Code' ? 'var(--font-mono)' : undefined },
            onClick: () => insertSnippet(before, after ?? ''),
          },
          lbl,
        ),
      ),
    );

    // Editor body split area
    const bodySplit = h('div', {
      style: {
        display: 'grid',
        flex: '1 1 0%',
        minHeight: '0',
        overflow: 'hidden',
      },
    });

    const writeWrap = h('div', { style: { minHeight: '0', overflow: 'auto', borderRight: '1px solid var(--border-subtle)' } }, contentArea);
    const previewWrap = h('div', { style: { minHeight: '0', overflow: 'auto', background: 'var(--bg-app)' } }, previewDiv);

    const syncEditorMode = () => {
      bodySplit.innerHTML = '';
      mdToolbar.style.display = editorMode === 'preview' ? 'none' : 'flex';
      if (editorMode === 'write') {
        bodySplit.style.gridTemplateColumns = 'minmax(0, 1fr)';
        writeWrap.style.borderRight = '0';
        bodySplit.appendChild(writeWrap);
      } else if (editorMode === 'preview') {
        setHtml(previewDiv, renderSafeMarkdown(contentArea.value));
        bodySplit.style.gridTemplateColumns = 'minmax(0, 1fr)';
        bodySplit.appendChild(previewWrap);
      } else {
        setHtml(previewDiv, renderSafeMarkdown(contentArea.value));
        bodySplit.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
        writeWrap.style.borderRight = '1px solid var(--border-subtle)';
        bodySplit.append(writeWrap, previewWrap);
      }
    };
    syncEditorMode();

    editorPane.append(topToolbar, metaBlock, mdToolbar, bodySplit);
    shell.append(leftPane, midPane, editorPane);
    container.appendChild(shell);
  };

  render();

  return () => {
    cancelSearchDebounce?.();
    cancelSearchDebounce = null;
    flushPending();
    disposed = true;
  };
}
