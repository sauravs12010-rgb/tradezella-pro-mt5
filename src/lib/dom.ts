/* ==========================================================================
   TradeZella Pro — Lightweight Zero-Dependency DOM Utility Library
   ========================================================================== */

export type DomChild =
  | Node
  | string
  | number
  | boolean
  | null
  | undefined
  | DomChild[];

export interface DomAttrs {
  className?: string;
  class?: string;
  id?: string;
  title?: string;
  role?: string;
  type?: string;
  name?: string;
  value?: string | number;
  placeholder?: string;
  href?: string;
  target?: string;
  rel?: string;
  src?: string;
  alt?: string;
  for?: string;
  htmlFor?: string;
  tabIndex?: number;
  colSpan?: number;
  rowSpan?: number;
  min?: string | number;
  max?: string | number;
  step?: string | number;
  rows?: number;
  cols?: number;
  checked?: boolean;
  disabled?: boolean;
  selected?: boolean;
  readOnly?: boolean;
  required?: boolean;
  hidden?: boolean;
  multiple?: boolean;
  autofocus?: boolean;
  style?: string | (Partial<CSSStyleDeclaration> & Record<string, string | number | undefined>);
  dataset?: Record<string, string | number | boolean | undefined>;
  ref?: (el: HTMLElement) => void;
  [key: string]: unknown;
}

const BOOL_ATTRS = new Set([
  'checked',
  'disabled',
  'selected',
  'readonly',
  'required',
  'hidden',
  'multiple',
  'autofocus',
  'open',
  'novalidate',
]);

/**
 * Joins truthy class name strings, supporting nested arrays or objects.
 */
export function clsx(
  ...parts: Array<string | number | false | null | undefined | Record<string, boolean> | unknown[]>
): string {
  const out: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    if (typeof part === 'string' || typeof part === 'number') {
      const s = String(part).trim();
      if (s) out.push(s);
    } else if (Array.isArray(part)) {
      const nested = clsx(...(part as Array<string | false | null | undefined>));
      if (nested) out.push(nested);
    } else if (typeof part === 'object') {
      for (const [k, v] of Object.entries(part)) {
        if (v) out.push(k);
      }
    }
  }
  return out.join(' ');
}

/**
 * Escapes HTML special characters to prevent XSS in template strings.
 */
export function escapeHtml(input: unknown): string {
  const str = String(input ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Converts a safe subset of Markdown (headings, bold, italic, code, lists,
 * blockquotes, links, line breaks) into HTML after escaping raw markup first.
 */
export function formatSafeHtml(raw: string): string {
  if (!raw) return '';
  const escaped = escapeHtml(raw);
  const lines = escaped.replace(/\r\n/g, '\n').split('\n');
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

  const inline = (line: string): string => {
    const codeTokens: string[] = [];
    let sentinel = '\u0000C';
    while (line.includes(sentinel)) sentinel += 'X';
    const withCodePlaceholders = line.replace(/`([^`]+)`/g, (_, code: string) => {
      const idx = codeTokens.length;
      codeTokens.push(`<code>${code}</code>`);
      return `${sentinel}${idx}${sentinel}`;
    });
    const formatted = withCodePlaceholders
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\w\\])__([^_]+)__(?=$|[^\w])/g, '$1<strong>$2</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/(^|[^\w\\])_([^_]+)_(?=$|[^\w])/g, '$1<em>$2</em>');
    return formatted.replace(
      new RegExp(`${sentinel}(\\d+)${sentinel}`, 'g'),
      (_, idx: string) => codeTokens[Number(idx)] ?? ''
    );
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      closeLists();
      continue;
    }

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      closeLists();
      const level = headingMatch[1].length;
      html.push(`<h${level}>${inline(headingMatch[2])}</h${level}>`);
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
        `<li><span style="margin-right:6px;color:${checked ? 'var(--profit-strong)' : 'var(--text-subtle)'}">${checked ? '☑' : '☐'}</span>${checked ? `<s style="opacity:0.7">${inline(checkMatch[2])}</s>` : inline(checkMatch[2])}</li>`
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
      html.push('<hr class="divider" style="margin:10px 0" />');
      continue;
    }

    closeLists();
    html.push(`<p>${inline(line)}</p>`);
  }

  closeLists();
  return html.join('');
}

/**
 * Explicitly assigns trusted/escaped HTML to an element.
 */
export function setHtml(el: Element, html: string): void {
  el.innerHTML = html;
}

function appendChild(parent: Node, child: DomChild): void {
  if (child === null || child === undefined || child === false || child === true) return;
  if (Array.isArray(child)) {
    for (const item of child) appendChild(parent, item);
    return;
  }
  if (child instanceof Node) {
    parent.appendChild(child);
    return;
  }
  parent.appendChild(document.createTextNode(String(child)));
}

/**
 * Lightweight typed element factory supporting events, styles, datasets,
 * boolean properties, refs, and nested children.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: DomAttrs | null,
  ...children: DomChild[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);

  let deferredSelectValue: string | undefined;

  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === undefined || val === null) continue;

      if (key === 'className' || key === 'class') {
        if (val) el.className = String(val);
        continue;
      }

      if (key === 'htmlFor') {
        el.setAttribute('for', String(val));
        continue;
      }

      if (key === 'ref' && typeof val === 'function') {
        (val as (node: HTMLElement) => void)(el);
        continue;
      }

      if (key === 'dataset' && typeof val === 'object') {
        for (const [dk, dv] of Object.entries(val as Record<string, unknown>)) {
          if (dv === undefined || dv === null) continue;
          el.dataset[dk] = String(dv);
        }
        continue;
      }

      if (key === 'style') {
        if (typeof val === 'string') {
          el.setAttribute('style', val);
        } else if (typeof val === 'object') {
          for (const [sk, sv] of Object.entries(val as Record<string, unknown>)) {
            if (sv === undefined || sv === null) continue;
            if (sk.startsWith('--')) {
              el.style.setProperty(sk, String(sv));
            } else {
              (el.style as unknown as Record<string, string>)[sk] = String(sv);
            }
          }
        }
        continue;
      }

      if (key.startsWith('on') && typeof val === 'function') {
        const eventName = key.slice(2).toLowerCase();
        el.addEventListener(eventName, val as EventListener);
        continue;
      }

      if (key === 'value' && (tag === 'input' || tag === 'textarea' || tag === 'select')) {
        if (tag === 'select') {
          deferredSelectValue = String(val);
        } else {
          (el as HTMLInputElement | HTMLTextAreaElement).value = String(val);
        }
        continue;
      }

      const lower = key.toLowerCase();
      if (BOOL_ATTRS.has(lower)) {
        const boolVal = Boolean(val);
        if (boolVal) el.setAttribute(lower, '');
        else el.removeAttribute(lower);
        if (lower === 'checked' && 'checked' in el) (el as HTMLInputElement).checked = boolVal;
        if (lower === 'disabled' && 'disabled' in el) (el as HTMLButtonElement).disabled = boolVal;
        if (lower === 'selected' && 'selected' in el) (el as HTMLOptionElement).selected = boolVal;
        continue;
      }

      if (val === false) continue;
      el.setAttribute(key, val === true ? '' : String(val));
    }
  }

  for (const child of children) appendChild(el, child);
  if (tag === 'select' && deferredSelectValue !== undefined) {
    (el as HTMLSelectElement).value = deferredSelectValue;
  }
  return el;
}

export type DebouncedFunction<T extends (...args: never[]) => unknown> = ((
  ...args: Parameters<T>
) => void) & {
  cancel: () => void;
};

/**
 * Debounces calls to a function by `waitMs`.
 */
export function debounce<T extends (...args: never[]) => unknown>(
  fn: T,
  waitMs = 200
): DebouncedFunction<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const debounced = ((...args: Parameters<T>) => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, waitMs);
  }) as DebouncedFunction<T>;
  debounced.cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return debounced;
}

/* ---------- Toast Notifications ---------- */
export type ToastType = 'info' | 'success' | 'error' | 'warning';

function ensureToastStack(): HTMLElement {
  let stack = document.querySelector<HTMLElement>('.tz-toast-stack');
  if (!stack) {
    stack = h('div', { className: 'tz-toast-stack', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(stack);
  }
  return stack;
}

/**
 * Shows a transient non-blocking toast notification.
 */
export function toast(message: string, type: ToastType = 'info', durationMs = 3400): () => void {
  const stack = ensureToastStack();
  const colorMap: Record<ToastType, string> = {
    info: 'var(--info)',
    success: 'var(--profit)',
    warning: 'var(--warning)',
    error: 'var(--loss)',
  };
  const glyphMap: Record<ToastType, string> = {
    info: 'ℹ',
    success: '✓',
    warning: '!',
    error: '✕',
  };

  let closed = false;
  const node = h(
    'div',
    {
      className: 'tz-toast',
      style: { borderLeft: `3px solid ${colorMap[type]}` },
    },
    h(
      'span',
      {
        style: {
          width: '20px',
          height: '20px',
          borderRadius: '9999px',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '11px',
          fontWeight: '700',
          flexShrink: '0',
          background: `color-mix(in srgb, ${colorMap[type]} 14%, transparent)`,
          color: colorMap[type],
        },
      },
      glyphMap[type]
    ),
    h('span', { className: 'flex-1 text-sm' }, message),
    h(
      'button',
      {
        className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
        type: 'button',
        'aria-label': 'Dismiss notification',
        onClick: () => dismiss(),
      },
      '×'
    )
  );

  const dismiss = () => {
    if (closed) return;
    closed = true;
    node.style.opacity = '0';
    node.style.transform = 'translateY(6px)';
    node.style.transition = 'opacity 160ms ease, transform 160ms ease';
    setTimeout(() => node.remove(), 170);
  };

  stack.appendChild(node);
  if (durationMs > 0) setTimeout(dismiss, durationMs);
  return dismiss;
}

/**
 * Triggers a browser file download with the specified content and MIME type.
 */
export function downloadFile(
  filename: string,
  content: string | Blob,
  mime = 'text/plain;charset=utf-8'
): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: filename, style: { display: 'none' } });
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 10000);
}

/**
 * Copies text to the system clipboard with an execCommand fallback.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy
  }
  try {
    const ta = h('textarea', {
      value: text,
      readOnly: true,
      style: { position: 'fixed', left: '-9999px', top: '0', opacity: '0' },
    });
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ---------- Modal & Drawer ---------- */
export interface ModalOptions {
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  body: DomChild;
  footer?: DomChild;
  className?: string;
  closeOnBackdrop?: boolean;
  onClose?: () => void;
}

export interface OverlayHandle {
  el: HTMLElement;
  bodyEl: HTMLElement;
  close: () => void;
}

interface OverlayEntry {
  panel: HTMLElement;
  close: () => void;
}

const overlayStack: OverlayEntry[] = [];
let overlayKeyListenerBound = false;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(', ');

function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden || el.closest('[hidden]')) return false;
  const style = window.getComputedStyle(el);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    isElementVisible
  );
}

function handleOverlayKeyDown(e: KeyboardEvent): void {
  const top = overlayStack[overlayStack.length - 1];
  if (!top) return;

  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    top.close();
    return;
  }

  if (e.key === 'Tab') {
    const focusables = getFocusableElements(top.panel);
    if (focusables.length === 0) {
      e.preventDefault();
      top.panel.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (e.shiftKey) {
      if (!active || active === first || !top.panel.contains(active)) {
        e.preventDefault();
        last.focus();
      }
    } else if (!active || active === last || !top.panel.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  }
}

function pushOverlay(entry: OverlayEntry): void {
  overlayStack.push(entry);
  if (!overlayKeyListenerBound) {
    overlayKeyListenerBound = true;
    // Capture phase ensures topmost overlay intercepts Escape before Shell's bubble listener
    document.addEventListener('keydown', handleOverlayKeyDown, true);
  }
  document.body.style.overflow = 'hidden';
}

function popOverlay(entry: OverlayEntry): void {
  const idx = overlayStack.indexOf(entry);
  if (idx >= 0) overlayStack.splice(idx, 1);
  if (overlayStack.length === 0) {
    document.body.style.overflow = '';
    if (overlayKeyListenerBound) {
      overlayKeyListenerBound = false;
      document.removeEventListener('keydown', handleOverlayKeyDown, true);
    }
  }
}

/**
 * Mounts an accessible modal dialog with Escape handling and backdrop close.
 */
export function mountModal(opts: ModalOptions): OverlayHandle {
  const previousFocus = document.activeElement as HTMLElement | null;
  const sizeClass =
    opts.size && opts.size !== 'md' ? `tz-modal-${opts.size}` : '';

  const closeBtn = h(
    'button',
    {
      type: 'button',
      className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
      'aria-label': 'Close modal',
    },
    '✕'
  );

  const bodyEl = h('div', { className: 'tz-modal-body' }, opts.body);
  const dialog = h(
    'div',
    {
      className: clsx('tz-modal', sizeClass, opts.className),
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': opts.title,
      tabIndex: -1,
      onClick: (e: Event) => e.stopPropagation(),
    },
    h(
      'div',
      { className: 'tz-modal-header' },
      h(
        'div',
        { className: 'flex-col min-w-0' },
        h('h2', { className: 'tz-modal-title' }, opts.title),
        opts.subtitle
          ? h('p', { className: 'text-xs text-muted', style: { marginTop: '2px' } }, opts.subtitle)
          : null
      ),
      closeBtn
    ),
    bodyEl,
    opts.footer !== undefined && opts.footer !== null
      ? h('div', { className: 'tz-modal-footer' }, opts.footer)
      : null
  );

  let backdropMouseDown = false;
  const backdrop = h(
    'div',
    {
      className: 'tz-modal-backdrop',
      onMouseDown: (e: MouseEvent) => {
        backdropMouseDown = e.target === backdrop;
      },
      onClick: (e: MouseEvent) => {
        const shouldClose = backdropMouseDown && e.target === backdrop;
        backdropMouseDown = false;
        if (shouldClose && opts.closeOnBackdrop !== false) close();
      },
    },
    dialog
  );

  let isClosed = false;
  const entry: OverlayEntry = { panel: dialog, close };

  function close() {
    if (isClosed) return;
    isClosed = true;
    backdrop.remove();
    popOverlay(entry);
    opts.onClose?.();
    if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
      previousFocus.focus();
    }
  }

  closeBtn.addEventListener('click', close);
  pushOverlay(entry);
  document.body.appendChild(backdrop);
  closeBtn.focus();

  return { el: backdrop, bodyEl, close };
}

export interface DrawerOptions {
  title: string;
  subtitle?: string;
  side?: 'left' | 'right';
  width?: string;
  body: DomChild;
  footer?: DomChild;
  onClose?: () => void;
}

/**
 * Mounts a slide-over drawer panel anchored left or right.
 */
export function mountDrawer(opts: DrawerOptions): OverlayHandle {
  const side = opts.side || 'right';
  const previousFocus = document.activeElement as HTMLElement | null;

  const closeBtn = h(
    'button',
    {
      type: 'button',
      className: 'tz-btn tz-btn-ghost tz-btn-icon tz-btn-sm',
      'aria-label': 'Close drawer',
    },
    '✕'
  );

  const bodyEl = h('div', { className: 'tz-drawer-body' }, opts.body);
  const drawer = h(
    'aside',
    {
      className: clsx('tz-drawer', side === 'left' ? 'tz-drawer-left' : 'tz-drawer-right'),
      style: opts.width ? { width: `min(${opts.width}, 100vw)` } : undefined,
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': opts.title,
      tabIndex: -1,
      onClick: (e: Event) => e.stopPropagation(),
    },
    h(
      'div',
      { className: 'tz-drawer-header' },
      h(
        'div',
        { className: 'flex-col min-w-0' },
        h('h2', { className: 'tz-modal-title', style: { fontSize: 'var(--text-md)' } }, opts.title),
        opts.subtitle ? h('p', { className: 'text-xs text-muted' }, opts.subtitle) : null
      ),
      closeBtn
    ),
    bodyEl,
    opts.footer !== undefined && opts.footer !== null
      ? h('div', { className: 'tz-modal-footer' }, opts.footer)
      : null
  );

  let backdropMouseDown = false;
  const backdrop = h(
    'div',
    {
      className: 'tz-drawer-backdrop',
      onMouseDown: (e: MouseEvent) => {
        backdropMouseDown = e.target === backdrop;
      },
      onClick: (e: MouseEvent) => {
        const shouldClose = backdropMouseDown && e.target === backdrop;
        backdropMouseDown = false;
        if (shouldClose) close();
      },
    },
    drawer
  );

  let isClosed = false;
  const entry: OverlayEntry = { panel: drawer, close };

  function close() {
    if (isClosed) return;
    isClosed = true;
    backdrop.remove();
    popOverlay(entry);
    opts.onClose?.();
    if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
      previousFocus.focus();
    }
  }

  closeBtn.addEventListener('click', close);
  pushOverlay(entry);
  document.body.appendChild(backdrop);
  closeBtn.focus();
  if (document.activeElement !== closeBtn) {
    getFocusableElements(drawer)[0]?.focus();
  }

  return { el: backdrop, bodyEl, close };
}
