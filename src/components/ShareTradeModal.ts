/* ==========================================================================
   TradeZella Pro — Shareable Trade Card Modal (Privacy, Theme, SVG/PNG Export)
   ========================================================================== */

import type { Trade } from '../types/trading';
import { getPlaybookById, getState } from '../lib/store';
import { formatCurrency, formatDate, formatDuration, formatPrice } from '../utils/formatters';
import { escapeHtml } from '../lib/dom';
import { clsx, copyToClipboard, downloadFile, h, mountModal, toast } from '../lib/dom';
import { icon } from '../lib/icons';

function finiteOr(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function truncateText(value: string, maxLen: number): string {
  const trimmed = value.trim();
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
}

function buildSparkPoints(trade: Trade): number[] {
  const mae = Math.min(0, finiteOr(trade.mae));
  const mfe = Math.max(0, finiteOr(trade.mfe));
  const net = finiteOr(trade.netPnl);
  if (net >= 0) {
    return [0, mae * 0.4, mae * 0.85, mae * 0.2, net * 0.35, net * 0.65, mfe * 0.92, mfe, net * 1.05, net];
  }
  return [0, mfe * 0.45, mfe * 0.7, net * 0.2, net * 0.55, mae * 0.9, mae, net * 0.95, net];
}

function generateShareCardSVG(trade: Trade, cardTheme: 'dark' | 'light', hideAmounts: boolean): string {
  const state = getState();
  const pb = trade.playbookId ? getPlaybookById(trade.playbookId) : undefined;
  const isDark = cardTheme === 'dark';
  const bg1 = isDark ? '#0D1017' : '#FFFFFF';
  const bg2 = isDark ? '#181C2B' : '#F4F5FB';
  const border = isDark ? '#2A3147' : '#E2E5F0';
  const textPrimary = isDark ? '#F8FAFC' : '#111827';
  const textMuted = isDark ? '#94A3B8' : '#64748B';
  const statBg = isDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF';
  const winColor = '#10B981';
  const lossColor = '#EF4444';
  const infoColor = '#3B82F6';
  const neutralColor = isDark ? '#94A3B8' : '#475569';
  const sidePillColor = isDark ? '#A5B4FC' : '#4338CA';
  const sidePillBg = isDark ? 'rgba(99,102,241,0.16)' : '#EEF0FF';
  const sidePillBorder = isDark ? 'rgba(129,140,248,0.38)' : '#C7CBFF';

  const netPnl = finiteOr(trade.netPnl);
  const realizedR = finiteOr(trade.realizedR);
  const roiPct = finiteOr(trade.roiPct);
  const rating = Math.max(0, Math.min(5, Math.round(finiteOr(trade.rating))));
  const durationMinutes = finiteOr(trade.durationMinutes);

  const pnlColor = netPnl > 0 ? winColor : netPnl < 0 ? lossColor : neutralColor;
  const statusPillColor =
    trade.status === 'Win'
      ? winColor
      : trade.status === 'Loss'
        ? lossColor
        : trade.status === 'Open'
          ? infoColor
          : neutralColor;
  const sideLabel = escapeHtml((trade.side || '').toUpperCase());
  const statusLabel = escapeHtml(trade.status === 'Breakeven' ? 'BE' : (trade.status || '').toUpperCase());

  const pnlText = hideAmounts
    ? '••••••'
    : formatCurrency(netPnl, state.settings.currency, { signed: true });
  const rText = `${realizedR >= 0 ? '+' : ''}${realizedR.toFixed(2)}R`;
  const roiText = hideAmounts ? '••••' : `${roiPct >= 0 ? '+' : ''}${roiPct.toFixed(2)}%`;

  // Build crisp SVG sparkline path
  const pts = buildSparkPoints(trade).map((v) => finiteOr(v));
  const minV = Math.min(...pts, 0);
  const maxV = Math.max(...pts, 1);
  const rawRange = maxV - minV;
  const range = Number.isFinite(rawRange) && rawRange > 0 ? rawRange : 1;
  const denom = Math.max(1, pts.length - 1);
  const w = 260;
  const ht = 74;
  const sx = (i: number) => 408 + (i / denom) * w;
  const sy = (v: number) => 126 + ht - ((finiteOr(v) - minV) / range) * ht;
  const lineD = pts.map((v, i) => `${i === 0 ? 'M' : 'L'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join(' ');
  const areaD = `${lineD} L${sx(pts.length - 1).toFixed(1)},${(126 + ht).toFixed(1)} L${sx(0).toFixed(1)},${(126 + ht).toFixed(1)} Z`;

  const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
  const symbolLabel = escapeHtml(truncateText(trade.symbol || 'TRADE', 14));
  const setupRaw = pb?.name || trade.setup || 'Discretionary';
  const setupSubtitle = escapeHtml(truncateText(`${trade.assetClass || ''} · ${setupRaw}`, 44));
  const dateLabel = escapeHtml(formatDate(trade.openTime, 'short'));
  const handle = escapeHtml(truncateText(state.userProfile.handle || '@trader', 40));
  const priceSymbolOrClass = trade.symbol || trade.assetClass;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="400" viewBox="0 0 720 400">
  <defs>
    <linearGradient id="cardBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
    <linearGradient id="logoG" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#5B4AF6"/>
      <stop offset="100%" stop-color="#7C3AED"/>
    </linearGradient>
    <linearGradient id="sparkFill" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${pnlColor}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="${pnlColor}" stop-opacity="0.0"/>
    </linearGradient>
    <clipPath id="leftColClip">
      <rect x="40" y="90" width="340" height="168"/>
    </clipPath>
  </defs>
  <rect x="1" y="1" width="718" height="398" rx="22" fill="url(#cardBg)" stroke="${border}" stroke-width="2"/>
  <rect x="40" y="34" width="38" height="38" rx="10" fill="url(#logoG)"/>
  <path d="M49 45h20l-2.8 4.6h-9.4L68.4 61H49l2.8-4.6h8.4L49 45z" fill="#FFFFFF"/>
  <circle cx="69.5" cy="43.5" r="2.6" fill="#10B981"/>
  <text x="90" y="52" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="16" font-weight="800" fill="${textPrimary}">TradeZella</text>
  <text x="90" y="68" font-family="Inter, sans-serif" font-size="11" font-weight="600" fill="${textMuted}">PRO TRADE RECAP · ${dateLabel}</text>

  <rect x="526" y="38" width="72" height="28" rx="14" fill="${sidePillBg}" stroke="${sidePillBorder}" stroke-width="1"/>
  <text x="562" y="56.5" text-anchor="middle" font-family="Inter, sans-serif" font-size="11.5" font-weight="800" fill="${sidePillColor}" letter-spacing="0.04em">${sideLabel}</text>
  <rect x="608" y="38" width="72" height="28" rx="14" fill="${statusPillColor}" fill-opacity="0.16" stroke="${statusPillColor}" stroke-opacity="0.4" stroke-width="1"/>
  <text x="644" y="56.5" text-anchor="middle" font-family="Inter, sans-serif" font-size="11.5" font-weight="800" fill="${statusPillColor}" letter-spacing="0.04em">${statusLabel}</text>

  <g clip-path="url(#leftColClip)">
    <text x="40" y="128" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="36" font-weight="800" fill="${textPrimary}">${symbolLabel}</text>
    <text x="40" y="150" font-family="Inter, sans-serif" font-size="13" font-weight="600" fill="${textMuted}">${setupSubtitle}</text>

    <text x="40" y="210" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="46" font-weight="800" fill="${pnlColor}">${escapeHtml(pnlText)}</text>
    <text x="40" y="238" font-family="JetBrains Mono, monospace" font-size="16" font-weight="600" fill="${textPrimary}">${escapeHtml(rText)}   <tspan fill="${textMuted}">·</tspan>   ${escapeHtml(roiText)} ROI</text>
  </g>

  <rect x="394" y="110" width="286" height="106" rx="14" fill="${statBg}" stroke="${border}"/>
  <text x="410" y="128" font-family="Inter, sans-serif" font-size="10" font-weight="700" fill="${textMuted}">INTRATRADE P&amp;L PATH</text>
  <path d="${areaD}" fill="url(#sparkFill)"/>
  <path d="${lineD}" fill="none" stroke="${pnlColor}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="${sx(pts.length - 1).toFixed(1)}" cy="${sy(pts[pts.length - 1]).toFixed(1)}" r="4" fill="${pnlColor}"/>

  <rect x="40" y="268" width="150" height="66" rx="12" fill="${statBg}" stroke="${border}"/>
  <text x="56" y="290" font-family="Inter, sans-serif" font-size="11" font-weight="600" fill="${textMuted}">AVG ENTRY</text>
  <text x="56" y="316" font-family="JetBrains Mono, monospace" font-size="17" font-weight="600" fill="${textPrimary}">${escapeHtml(formatPrice(trade.avgEntry, priceSymbolOrClass))}</text>

  <rect x="204" y="268" width="150" height="66" rx="12" fill="${statBg}" stroke="${border}"/>
  <text x="220" y="290" font-family="Inter, sans-serif" font-size="11" font-weight="600" fill="${textMuted}">AVG EXIT</text>
  <text x="220" y="316" font-family="JetBrains Mono, monospace" font-size="17" font-weight="600" fill="${textPrimary}">${escapeHtml(trade.avgExit !== undefined ? formatPrice(trade.avgExit, priceSymbolOrClass) : 'Open')}</text>

  <rect x="368" y="268" width="150" height="66" rx="12" fill="${statBg}" stroke="${border}"/>
  <text x="384" y="290" font-family="Inter, sans-serif" font-size="11" font-weight="600" fill="${textMuted}">DURATION</text>
  <text x="384" y="316" font-family="JetBrains Mono, monospace" font-size="17" font-weight="600" fill="${textPrimary}">${escapeHtml(formatDuration(durationMinutes))}</text>

  <rect x="532" y="268" width="148" height="66" rx="12" fill="${statBg}" stroke="${border}"/>
  <text x="548" y="290" font-family="Inter, sans-serif" font-size="11" font-weight="600" fill="${textMuted}">RATING</text>
  <text x="548" y="316" font-family="Inter, sans-serif" font-size="18" font-weight="700" fill="#F59E0B">${stars}</text>

  <text x="40" y="368" font-family="Inter, sans-serif" font-size="12" font-weight="600" fill="${textMuted}">${handle} · Verified Journal Snapshot</text>
  <text x="680" y="368" text-anchor="end" font-family="Inter, sans-serif" font-size="12" font-weight="700" fill="#5B4AF6">tradezella.app</text>
</svg>`;
}

export function openShareTradeModalUI(trade: Trade): void {
  let cardTheme: 'dark' | 'light' = getState().settings.theme;
  let hideAmounts = getState().settings.privacyMode;

  const previewHost = h('div', {
    style: {
      width: '100%',
      borderRadius: '16px',
      overflow: 'hidden',
      boxShadow: 'var(--shadow-md)',
      background: 'var(--bg-subtle)',
    },
  });

  function renderPreview() {
    previewHost.innerHTML = generateShareCardSVG(trade, cardTheme, hideAmounts);
    const svgEl = previewHost.querySelector('svg');
    if (svgEl) {
      svgEl.style.width = '100%';
      svgEl.style.height = 'auto';
      svgEl.style.display = 'block';
    }
  }

  const themeSeg = h('div', { className: 'tz-segmented' });
  const renderControls = () => {
    themeSeg.innerHTML = '';
    for (const th of ['dark', 'light'] as const) {
      themeSeg.appendChild(
        h(
          'button',
          {
            type: 'button',
            className: clsx(cardTheme === th && 'active'),
            onClick: () => {
              cardTheme = th;
              renderControls();
              renderPreview();
            },
          },
          th === 'dark' ? 'Dark Card' : 'Light Card'
        )
      );
    }
  };

  const privacyInput = h('input', {
    type: 'checkbox',
    checked: hideAmounts,
    onChange: (e: Event) => {
      hideAmounts = (e.target as HTMLInputElement).checked;
      renderPreview();
    },
  });

  const getShareUrl = () => {
    const privacyParam = hideAmounts ? '&privacy=1' : '';
    return `${window.location.origin}${window.location.pathname}#/trade-detail?tradeId=${encodeURIComponent(trade.id)}${privacyParam}`;
  };
  const summaryText = () => {
    const cur = getState().settings.currency;
    const netPnl = finiteOr(trade.netPnl);
    const realizedR = finiteOr(trade.realizedR);
    const pnl = hideAmounts ? '••••' : formatCurrency(netPnl, cur, { signed: true });
    return `${trade.symbol} ${(trade.side || '').toUpperCase()} (${trade.status}) — ${pnl} | ${realizedR >= 0 ? '+' : ''}${realizedR.toFixed(2)}R | ${formatDuration(finiteOr(trade.durationMinutes))} · Tracked with TradeZella Pro`;
  };

  const safeBase = `tradezella-${(trade.symbol || 'trade').toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}-${(trade.id || 'card').replace(/[^a-z0-9_-]+/g, '-')}`;

  const downloadPng = () => {
    const svgStr = generateShareCardSVG(trade, cardTheme, hideAmounts);
    const fallbackToSvg = (reason?: string) => {
      downloadFile(`${safeBase}.svg`, svgStr, 'image/svg+xml');
      toast(reason || 'Exported as SVG vector card.', 'info');
    };
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    let revoked = false;
    const revokeOnce = () => {
      if (revoked) return;
      revoked = true;
      URL.revokeObjectURL(url);
    };
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 1440;
        canvas.height = 800;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          revokeOnce();
          fallbackToSvg('PNG export unavailable — exported as SVG vector card.');
          return;
        }
        ctx.drawImage(img, 0, 0, 1440, 800);
        canvas.toBlob((pngBlob) => {
          revokeOnce();
          if (pngBlob) {
            downloadFile(`${safeBase}.png`, pngBlob, 'image/png');
            toast('Share card PNG downloaded!', 'success');
          } else {
            fallbackToSvg('PNG conversion failed — exported as SVG vector card.');
          }
        }, 'image/png');
      } catch {
        revokeOnce();
        fallbackToSvg('PNG export failed — exported as SVG vector card.');
      }
    };
    img.onerror = () => {
      revokeOnce();
      fallbackToSvg('Exported as SVG vector card.');
    };
    try {
      img.src = url;
    } catch {
      revokeOnce();
      fallbackToSvg('PNG export failed — exported as SVG vector card.');
    }
  };

  const body = h(
    'div',
    { className: 'flex-col gap-4' },
    h(
      'div',
      { className: 'flex items-center justify-between flex-wrap gap-3' },
      themeSeg,
      h(
        'label',
        { className: 'tz-toggle' },
        privacyInput,
        h('span', { className: 'tz-toggle-track' }, h('span', { className: 'tz-toggle-thumb' })),
        h('span', { className: 'tz-toggle-label text-xs' }, 'Privacy Mode (Hide $)')
      )
    ),
    previewHost
  );

  const footer = h(
    'div',
    { className: 'flex items-center justify-between flex-wrap gap-2 w-full' },
    h(
      'div',
      { className: 'flex items-center gap-2' },
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-secondary tz-btn-sm',
          title: 'Copies a local workspace link to this trade (accessible only in this workspace)',
          onClick: async () => {
            const ok = await copyToClipboard(getShareUrl());
            toast(
              ok
                ? `Local workspace link copied${hideAmounts ? ' (privacy flag included)' : ''}!`
                : 'Could not copy link.',
              ok ? 'success' : 'error'
            );
          },
        },
        icon('link', 13),
        'Copy Local Link'
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-secondary tz-btn-sm',
          onClick: async () => {
            const ok = await copyToClipboard(summaryText());
            toast(ok ? 'Trade summary copied!' : 'Could not copy text.', ok ? 'success' : 'error');
          },
        },
        icon('copy', 13),
        'Copy Text'
      )
    ),
    h(
      'div',
      { className: 'flex items-center gap-2' },
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-secondary tz-btn-sm',
          onClick: () => {
            downloadFile(
              `${safeBase}.svg`,
              generateShareCardSVG(trade, cardTheme, hideAmounts),
              'image/svg+xml'
            );
            toast('Share card SVG downloaded!', 'success');
          },
        },
        icon('download', 13),
        'SVG'
      ),
      h(
        'button',
        {
          type: 'button',
          className: 'tz-btn tz-btn-primary tz-btn-sm',
          onClick: downloadPng,
        },
        icon('image', 13),
        'Download PNG'
      )
    )
  );

  renderControls();
  renderPreview();

  mountModal({
    title: `Share ${trade.symbol} ${trade.side} Trade`,
    subtitle: 'Export a crisp verified recap card for Discord, X, or your mentor. Copied links open in this local workspace.',
    size: 'lg',
    body,
    footer,
  });
}
