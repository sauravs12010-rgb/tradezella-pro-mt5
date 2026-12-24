import type {
  AssetClass,
  CurrencyCode,
  DashboardViewMode,
  Trade,
} from '../types/trading';

export const CURRENCY_META: Record<
  CurrencyCode,
  { symbol: string; rateFromUsd: number; locale: string; label: string }
> = {
  USD: { symbol: '$', rateFromUsd: 1, locale: 'en-US', label: 'US Dollar' },
  INR: { symbol: '₹', rateFromUsd: 84.5, locale: 'en-IN', label: 'Indian Rupee' },
  EUR: { symbol: '€', rateFromUsd: 0.92, locale: 'de-DE', label: 'Euro' },
  GBP: { symbol: '£', rateFromUsd: 0.79, locale: 'en-GB', label: 'British Pound' },
};

export interface FormatCurrencyOptions {
  compact?: boolean;
  signed?: boolean;
  decimals?: number;
  privacy?: boolean;
}

export interface MetricFormatContext {
  currency?: CurrencyCode;
  signed?: boolean;
  compact?: boolean;
  decimals?: number;
  trade?: Partial<Trade>;
  roiPct?: number;
  pct?: number;
  realizedR?: number;
  initialRisk?: number;
  ticks?: number;
  pips?: number;
  points?: number;
  privacy?: boolean;
}

export function normalizeZero(value: number): number {
  return Math.abs(value) < 1e-9 ? 0 : value;
}

export function convertCurrency(amountUsd: number, currency: CurrencyCode = 'USD'): number {
  if (!Number.isFinite(amountUsd)) return 0;
  return amountUsd * CURRENCY_META[currency].rateFromUsd;
}

export function formatCurrency(
  amountUsd: number,
  currency: CurrencyCode = 'USD',
  options: FormatCurrencyOptions = {},
): string {
  if (options.privacy) return '••••';
  const meta = CURRENCY_META[currency];
  const converted = normalizeZero(convertCurrency(amountUsd, currency));
  const absVal = Math.abs(converted);
  const sign = converted < 0 ? '-' : options.signed && converted > 0 ? '+' : '';

  if (options.compact) {
    return `${sign}${meta.symbol}${formatCompactMagnitude(absVal, currency)}`;
  }

  const decimals = options.decimals ?? (absVal >= 10000 ? 0 : 2);
  const formatted = new Intl.NumberFormat(meta.locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(absVal);

  return `${sign}${meta.symbol}${formatted}`;
}

function formatCompactMagnitude(absVal: number, currency: CurrencyCode): string {
  if (currency === 'INR') {
    if (absVal >= 1e7) return `${(absVal / 1e7).toFixed(2)}Cr`;
    if (absVal >= 1e5) return `${(absVal / 1e5).toFixed(2)}L`;
    if (absVal >= 1e3) return `${(absVal / 1e3).toFixed(1)}K`;
    return absVal.toFixed(absVal >= 100 ? 0 : 2);
  }
  if (absVal >= 1e9) return `${(absVal / 1e9).toFixed(2)}B`;
  if (absVal >= 1e6) return `${(absVal / 1e6).toFixed(2)}M`;
  if (absVal >= 1e3) {
    const k = absVal / 1e3;
    return `${k >= 100 ? k.toFixed(0) : k.toFixed(1)}K`;
  }
  return absVal.toFixed(absVal >= 100 ? 0 : 2);
}

export function formatCompactCurrency(
  amountUsd: number,
  currency: CurrencyCode = 'USD',
  signed = true,
  privacy = false,
): string {
  return formatCurrency(amountUsd, currency, { compact: true, signed, privacy });
}

export function formatNumber(
  value: number,
  decimals = 2,
  signed = false,
): string {
  if (!Number.isFinite(value)) return '0';
  const clean = normalizeZero(value);
  const sign = clean < 0 ? '-' : signed && clean > 0 ? '+' : '';
  return `${sign}${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(clean))}`;
}

export function formatPercent(
  value: number,
  decimals = 2,
  signed = false,
): string {
  if (!Number.isFinite(value)) return '0.00%';
  const clean = normalizeZero(value);
  const sign = clean < 0 ? '-' : signed && clean > 0 ? '+' : '';
  return `${sign}${Math.abs(clean).toFixed(decimals)}%`;
}

export function formatR(
  value: number,
  decimals = 2,
  signed = true,
): string {
  if (!Number.isFinite(value)) return '0.00R';
  const clean = normalizeZero(value);
  const sign = clean < 0 ? '-' : signed && clean > 0 ? '+' : '';
  return `${sign}${Math.abs(clean).toFixed(decimals)}R`;
}

export function formatTicks(
  value: number,
  decimals = 1,
  signed = true,
): string {
  if (!Number.isFinite(value)) return '0 tks';
  const clean = normalizeZero(value);
  const sign = clean < 0 ? '-' : signed && clean > 0 ? '+' : '';
  const body = Number.isInteger(clean) ? Math.abs(clean).toString() : Math.abs(clean).toFixed(decimals);
  return `${sign}${body} tks`;
}

export function formatPips(
  value: number,
  decimals = 1,
  signed = true,
): string {
  if (!Number.isFinite(value)) return '0.0 pips';
  const clean = normalizeZero(value);
  const sign = clean < 0 ? '-' : signed && clean > 0 ? '+' : '';
  return `${sign}${Math.abs(clean).toFixed(decimals)} pips`;
}

export function formatPoints(
  value: number,
  decimals = 2,
  signed = true,
): string {
  if (!Number.isFinite(value)) return '0.00 pts';
  const clean = normalizeZero(value);
  const sign = clean < 0 ? '-' : signed && clean > 0 ? '+' : '';
  return `${sign}${Math.abs(clean).toFixed(decimals)} pts`;
}

export function formatPrice(
  price: number,
  symbolOrAssetClass?: string | AssetClass,
): string {
  if (!Number.isFinite(price)) return '—';
  const s = (symbolOrAssetClass ?? '').toUpperCase();
  let decimals = 2;
  if (s === 'FOREX' || s === 'EURUSD' || s === 'GBPUSD' || s === 'AUDUSD' || s === 'USDCAD') {
    decimals = 5;
  } else if (s === 'USDJPY' || s === 'EURJPY') {
    decimals = 3;
  } else if (s === 'BTCUSD' || s === 'ETHUSD' || s === 'XAUUSD' || s === 'NQ' || s === 'ES' || s === 'MNQ' || s === 'MES') {
    decimals = 2;
  } else if (Math.abs(price) < 5 && price !== 0) {
    decimals = 4;
  }
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(price);
}

/**
 * Formats a value according to the active TradeZella global view switcher.
 * Supports all 7 modes: dollars, percentage, r_multiple, ticks, pips, points, privacy.
 */
export function formatMetric(
  value: number,
  mode: DashboardViewMode,
  context: MetricFormatContext = {},
): string {
  if (mode === 'privacy' || context.privacy) {
    return '••••';
  }
  const signed = context.signed ?? true;
  const currency = context.currency ?? 'USD';
  const trade = context.trade;

  switch (mode) {
    case 'dollars':
      return formatCurrency(value, currency, {
        compact: context.compact,
        signed,
        decimals: context.decimals,
      });

    case 'percentage': {
      const pct = context.pct ?? context.roiPct ?? trade?.roiPct ?? value;
      return formatPercent(pct, context.decimals ?? 2, signed);
    }

    case 'r_multiple': {
      let r = context.realizedR ?? trade?.realizedR;
      if (r === undefined) {
        const risk = context.initialRisk ?? trade?.initialRisk;
        r = risk && risk > 0 ? value / risk : value;
      }
      return formatR(r, context.decimals ?? 2, signed);
    }

    case 'ticks': {
      const ticks = context.ticks ?? trade?.ticks ?? value;
      return formatTicks(ticks, context.decimals ?? 1, signed);
    }

    case 'pips': {
      const pips = context.pips ?? trade?.pips ?? value;
      return formatPips(pips, context.decimals ?? 1, signed);
    }

    case 'points': {
      const points = context.points ?? trade?.points ?? value;
      return formatPoints(points, context.decimals ?? 2, signed);
    }

    default:
      return formatCurrency(value, currency, {
        compact: context.compact,
        signed,
        decimals: context.decimals,
      });
  }
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '<1m';
  if (minutes < 1) {
    const secs = Math.max(1, Math.round(minutes * 60));
    return `${secs}s`;
  }
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded}m`;
  const days = Math.floor(rounded / 1440);
  const hours = Math.floor((rounded % 1440) / 60);
  const mins = rounded % 60;
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

function parseDateSafe(isoOrDate: string): Date | null {
  if (!isoOrDate) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) {
    const [y, m, d] = isoOrDate.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  }
  const d = new Date(isoOrDate);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(
  isoOrDate: string,
  style: 'short' | 'medium' | 'long' | 'iso' | 'weekday' = 'medium',
): string {
  const date = parseDateSafe(isoOrDate);
  if (!date) return isoOrDate || '—';

  if (style === 'iso') {
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (style === 'weekday') {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }
  if (style === 'short') {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }
  if (style === 'long') {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

export function formatTime(iso: string, use24h = false): string {
  const date = parseDateSafe(iso);
  if (!date) return '—';
  // Display in UTC-5 (ET) for trading market consistency
  const etMs = date.getTime() - 5 * 3600 * 1000;
  const et = new Date(etMs);
  const hh = et.getUTCHours();
  const mm = String(et.getUTCMinutes()).padStart(2, '0');
  if (use24h) {
    return `${String(hh).padStart(2, '0')}:${mm}`;
  }
  const period = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${mm} ${period}`;
}

export function formatDateTime(iso: string): string {
  if (!iso) return '—';
  return `${formatDate(iso, 'short')}, ${formatTime(iso)}`;
}

export function getPnlColorClass(value: number, breakevenThreshold = 0): string {
  if (value > breakevenThreshold) return 'pnl-win';
  if (value < -breakevenThreshold) return 'pnl-loss';
  return 'pnl-be';
}

export function formatProfitFactor(pf: number): string {
  if (!Number.isFinite(pf) || pf >= 99) return '∞';
  return pf.toFixed(2);
}

export function toDateKey(iso: string): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  // Shift to ET (UTC-5) so late-evening US trades stay on the right session day
  const et = new Date(d.getTime() - 5 * 3600 * 1000);
  const y = et.getUTCFullYear();
  const m = String(et.getUTCMonth() + 1).padStart(2, '0');
  const day = String(et.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
