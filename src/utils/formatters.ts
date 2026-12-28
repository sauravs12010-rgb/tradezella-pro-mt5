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
  currency?: CurrencyCode | (string & {});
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

function getCurrencyMeta(currency: CurrencyCode | (string & {}) = 'USD'): {
  code: string;
  symbol: string;
  rateFromUsd: number;
  locale: string;
  label: string;
} {
  const code = (currency || 'USD').toUpperCase();
  if (code in CURRENCY_META) {
    return { code, ...CURRENCY_META[code as CurrencyCode] };
  }
  return { code, symbol: `${code} `, rateFromUsd: 1, locale: 'en-US', label: code };
}

export function normalizeZero(value: number): number {
  return Math.abs(value) < 1e-9 ? 0 : value;
}

function roundToDecimals(value: number, decimals: number): number {
  const factor = 10 ** Math.max(0, decimals);
  const rounded = Math.round((value + (value >= 0 ? Number.EPSILON : -Number.EPSILON)) * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}

function signForRounded(rounded: number, signed: boolean): string {
  if (rounded < 0) return '-';
  if (signed && rounded > 0) return '+';
  return '';
}

export function convertCurrency(
  amountUsd: number,
  currency: CurrencyCode | (string & {}) = 'USD',
): number {
  if (!Number.isFinite(amountUsd)) return Number.NaN;
  return amountUsd * getCurrencyMeta(currency).rateFromUsd;
}

function formatCompactMagnitude(absVal: number, currency: string): string {
  if (currency.toUpperCase() === 'INR') {
    if (absVal >= 1e7) return `${(absVal / 1e7).toFixed(2)}Cr`;
    if (absVal >= 1e5) {
      if (roundToDecimals(absVal / 1e5, 2) >= 100) return `${(absVal / 1e7).toFixed(2)}Cr`;
      return `${(absVal / 1e5).toFixed(2)}L`;
    }
    if (absVal >= 1e3) {
      if (roundToDecimals(absVal / 1e3, 1) >= 100) return `${(absVal / 1e5).toFixed(2)}L`;
      return `${(absVal / 1e3).toFixed(1)}K`;
    }
    if (absVal >= 100) {
      if (Math.round(absVal) >= 1000) return '1.0K';
      return absVal.toFixed(0);
    }
    if (roundToDecimals(absVal, 2) >= 100) return '100';
    return absVal.toFixed(2);
  }

  if (absVal >= 1e9) return `${(absVal / 1e9).toFixed(2)}B`;
  if (absVal >= 1e6) {
    if (roundToDecimals(absVal / 1e6, 2) >= 1000) return `${(absVal / 1e9).toFixed(2)}B`;
    return `${(absVal / 1e6).toFixed(2)}M`;
  }
  if (absVal >= 1e3) {
    const k = absVal / 1e3;
    if (k >= 100) {
      if (Math.round(k) >= 1000) return `${(absVal / 1e6).toFixed(2)}M`;
      return `${k.toFixed(0)}K`;
    }
    if (roundToDecimals(k, 1) >= 100) return `${k.toFixed(0)}K`;
    return `${k.toFixed(1)}K`;
  }
  if (absVal >= 100) {
    if (Math.round(absVal) >= 1000) return '1.0K';
    return absVal.toFixed(0);
  }
  if (roundToDecimals(absVal, 2) >= 100) return '100';
  return absVal.toFixed(2);
}

/**
 * Formats an amount already denominated in `currency` (no USD conversion applied).
 */
export function formatNativeCurrency(
  amount: number,
  currency: CurrencyCode | (string & {}) = 'USD',
  options: FormatCurrencyOptions = {},
): string {
  if (options.privacy) return '••••';
  if (!Number.isFinite(amount)) return '—';

  const meta = getCurrencyMeta(currency);
  const clean = normalizeZero(amount);
  const absRaw = Math.abs(clean);

  if (options.compact) {
    const compactText = formatCompactMagnitude(absRaw, meta.code);
    const roundedForSign = compactText === '0.00' || compactText === '0' ? 0 : clean;
    const sign = signForRounded(roundedForSign, Boolean(options.signed));
    return meta.code === 'EUR'
      ? `${sign}${compactText} ${meta.symbol}`
      : `${sign}${meta.symbol}${compactText}`;
  }

  const decimals = options.decimals ?? (absRaw >= 10000 ? 0 : 2);
  const rounded = roundToDecimals(clean, decimals);
  const sign = signForRounded(rounded, Boolean(options.signed));
  const formatted = new Intl.NumberFormat(meta.locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(rounded));

  return meta.code === 'EUR'
    ? `${sign}${formatted} ${meta.symbol}`
    : `${sign}${meta.symbol}${formatted}`;
}

export function formatCurrency(
  amountUsd: number,
  currency: CurrencyCode | (string & {}) = 'USD',
  options: FormatCurrencyOptions = {},
): string {
  if (options.privacy) return '••••';
  if (!Number.isFinite(amountUsd)) return '—';
  const converted = convertCurrency(amountUsd, currency);
  return formatNativeCurrency(converted, currency, options);
}

export function formatCompactCurrency(
  amountUsd: number,
  currency: CurrencyCode | (string & {}) = 'USD',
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
  if (!Number.isFinite(value)) return '—';
  const rounded = roundToDecimals(normalizeZero(value), decimals);
  const sign = signForRounded(rounded, signed);
  return `${sign}${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(rounded))}`;
}

export function formatPercent(
  value: number,
  decimals = 2,
  signed = false,
): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = roundToDecimals(normalizeZero(value), decimals);
  const sign = signForRounded(rounded, signed);
  return `${sign}${Math.abs(rounded).toFixed(decimals)}%`;
}

export function formatR(
  value: number,
  decimals = 2,
  signed = true,
): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = roundToDecimals(normalizeZero(value), decimals);
  const sign = signForRounded(rounded, signed);
  return `${sign}${Math.abs(rounded).toFixed(decimals)}R`;
}

export function formatTicks(
  value: number,
  decimals = 1,
  signed = true,
): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = roundToDecimals(normalizeZero(value), decimals);
  const sign = signForRounded(rounded, signed);
  const absRounded = Math.abs(rounded);
  const body = Number.isInteger(absRounded) ? absRounded.toString() : absRounded.toFixed(decimals);
  return `${sign}${body} tks`;
}

export function formatPips(
  value: number,
  decimals = 1,
  signed = true,
): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = roundToDecimals(normalizeZero(value), decimals);
  const sign = signForRounded(rounded, signed);
  return `${sign}${Math.abs(rounded).toFixed(decimals)} pips`;
}

export function formatPoints(
  value: number,
  decimals = 2,
  signed = true,
): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = roundToDecimals(normalizeZero(value), decimals);
  const sign = signForRounded(rounded, signed);
  return `${sign}${Math.abs(rounded).toFixed(decimals)} pts`;
}

const FX_CODES = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'AUD', 'NZD', 'CAD', 'CHF',
  'XAU', 'XAG', 'XPT', 'XPD',
  'SGD', 'HKD', 'SEK', 'NOK', 'DKK', 'ZAR', 'MXN', 'PLN', 'TRY', 'CNH', 'CNY', 'INR',
]);

function normalizeSymbolForPrice(raw: string): string {
  let sym = raw.trim().toUpperCase().replace(/[.#+].*$/, '').replace(/[\/\-_\s]/g, '');
  if (sym.length === 7 && FX_CODES.has(sym.slice(0, 3)) && FX_CODES.has(sym.slice(3, 6))) {
    sym = sym.slice(0, 6);
  }
  return sym;
}

export function formatPrice(
  price: number,
  symbolOrAssetClass?: string | AssetClass,
): string {
  if (!Number.isFinite(price)) return '—';
  const s = symbolOrAssetClass ? normalizeSymbolForPrice(symbolOrAssetClass) : '';
  const isSixLetterFx =
    s.length === 6 &&
    FX_CODES.has(s.slice(0, 3)) &&
    FX_CODES.has(s.slice(3, 6)) &&
    s.slice(0, 3) !== s.slice(3, 6);

  let decimals = 2;
  if (s === 'XAUUSD' || s === 'XAU') {
    decimals = 2;
  } else if (s === 'XAGUSD' || s === 'XAG') {
    decimals = 3;
  } else if (s.endsWith('JPY') && (s === 'JPY' || isSixLetterFx || s.length === 6)) {
    decimals = 3;
  } else if (s === 'FOREX' || isSixLetterFx) {
    decimals = 5;
  } else if (s === 'BTCUSD' || s === 'ETHUSD' || s === 'NQ' || s === 'ES' || s === 'MNQ' || s === 'MES' || s === 'YM' || s === 'RTY') {
    decimals = 2;
  } else if (Math.abs(price) > 0 && Math.abs(price) < 0.01) {
    const exp = Math.floor(Math.log10(Math.abs(price)));
    decimals = Math.min(8, Math.max(4, -exp + 2));
  } else if (Math.abs(price) < 5 && price !== 0) {
    decimals = 4;
  }

  const clean = roundToDecimals(normalizeZero(price), decimals);
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(clean);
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
      const pct = context.pct ?? context.roiPct ?? trade?.roiPct;
      if (pct === undefined || !Number.isFinite(pct)) return '—';
      return formatPercent(pct, context.decimals ?? 2, signed);
    }

    case 'r_multiple': {
      let r = context.realizedR ?? trade?.realizedR;
      if (r === undefined) {
        const risk = context.initialRisk ?? trade?.initialRisk;
        r = risk && risk > 0 && Number.isFinite(value) ? value / risk : undefined;
      }
      if (r === undefined || !Number.isFinite(r)) return '—';
      return formatR(r, context.decimals ?? 2, signed);
    }

    case 'ticks': {
      const ticks = context.ticks ?? trade?.ticks;
      if (ticks === undefined || !Number.isFinite(ticks)) return '—';
      return formatTicks(ticks, context.decimals ?? 1, signed);
    }

    case 'pips': {
      const pips = context.pips ?? trade?.pips;
      if (pips === undefined || !Number.isFinite(pips)) return '—';
      return formatPips(pips, context.decimals ?? 1, signed);
    }

    case 'points': {
      const points = context.points ?? trade?.points;
      if (points === undefined || !Number.isFinite(points)) return '—';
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
  if (!Number.isFinite(minutes)) return '—';
  if (minutes <= 0) return '0m';
  if (minutes < 1) {
    const secs = Math.max(1, Math.round(minutes * 60));
    if (secs >= 60) return '1m';
    return `${secs}s`;
  }
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded}m`;
  const days = Math.floor(rounded / 1440);
  const hours = Math.floor((rounded % 1440) / 60);
  const mins = rounded % 60;
  if (days > 0) {
    const parts = [`${days}d`];
    if (hours > 0) parts.push(`${hours}h`);
    if (mins > 0) parts.push(`${mins}m`);
    return parts.join(' ');
  }
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

function isDateOnlyString(str: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(str.trim());
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return (
    !Number.isNaN(check.getTime()) &&
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

function parseDateSafe(isoOrDate: string): Date | null {
  if (!isoOrDate) return null;
  const trimmed = isoOrDate.trim();
  if (!trimmed) return null;

  const dateOnlyMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    const y = Number(dateOnlyMatch[1]);
    const m = Number(dateOnlyMatch[2]);
    const d = Number(dateOnlyMatch[3]);
    if (!isValidCalendarDate(y, m, d)) return null;
    return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  }

  const isoPrefix = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})[T ]/);
  if (isoPrefix) {
    const y = Number(isoPrefix[1]);
    const m = Number(isoPrefix[2]);
    const d = Number(isoPrefix[3]);
    if (!isValidCalendarDate(y, m, d)) return null;
  }

  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

const NY_TIME_12H = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const NY_TIME_24H = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const NY_DATETIME_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

const NY_DATEKEY_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const NY_DATE_SHORT_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: 'short',
  day: 'numeric',
});

const NY_DATE_MEDIUM_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const NY_DATE_WEEKDAY_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
});

const NY_DATE_LONG_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
});

function formatNyDateKeyFromDate(date: Date): string {
  const parts = NY_DATEKEY_FMT.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  if (!year || !month || !day) return '';
  return `${year}-${month}-${day}`;
}

export function formatDate(
  isoOrDate: string,
  style: 'short' | 'medium' | 'long' | 'iso' | 'weekday' = 'medium',
): string {
  const date = parseDateSafe(isoOrDate);
  if (!date) return '—';

  if (style === 'iso') {
    return isDateOnlyString(isoOrDate)
      ? isoOrDate.trim()
      : formatNyDateKeyFromDate(date) || '—';
  }
  if (style === 'weekday') return NY_DATE_WEEKDAY_FMT.format(date);
  if (style === 'short') return NY_DATE_SHORT_FMT.format(date);
  if (style === 'long') return NY_DATE_LONG_FMT.format(date);
  return NY_DATE_MEDIUM_FMT.format(date);
}

export function formatTime(iso: string, use24h = false): string {
  if (!iso || isDateOnlyString(iso)) return '—';
  const date = parseDateSafe(iso);
  if (!date) return '—';

  if (use24h) {
    const parts = NY_TIME_24H.formatToParts(date);
    const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const hh = String(rawHour % 24).padStart(2, '0');
    const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
    return `${hh}:${mm}`;
  }
  return NY_TIME_12H.format(date);
}

export function formatDateTime(iso: string): string {
  if (!iso) return '—';
  const date = parseDateSafe(iso);
  if (!date) return '—';
  if (isDateOnlyString(iso)) {
    return NY_DATE_SHORT_FMT.format(date);
  }
  const parts = NY_DATETIME_FMT.formatToParts(date);
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '';
  const dayPeriod = parts.find((p) => p.type === 'dayPeriod')?.value ?? '';
  return `${month} ${day}, ${hour}:${minute} ${dayPeriod}`;
}

export function getPnlColorClass(value: number, breakevenThreshold = 0): string {
  if (value > breakevenThreshold) return 'pnl-win';
  if (value < -breakevenThreshold) return 'pnl-loss';
  return 'pnl-be';
}

export function formatProfitFactor(pf: number): string {
  if (Number.isNaN(pf) || pf === -Infinity) return '—';
  if (pf === Infinity || pf >= 99.99) return '∞';
  const rounded = roundToDecimals(normalizeZero(pf), 2);
  return rounded.toFixed(2);
}

export function toDateKey(iso: string): string {
  if (!iso) return '';
  const trimmed = iso.trim();
  if (!trimmed) return '';
  if (isDateOnlyString(trimmed)) {
    return parseDateSafe(trimmed) ? trimmed : '';
  }
  const d = parseDateSafe(trimmed);
  if (!d) return '';
  return formatNyDateKeyFromDate(d);
}
