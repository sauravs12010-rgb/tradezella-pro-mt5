import type {
  CalendarDayCell,
  CalendarMonthData,
  CalendarWeekSummary,
  CrossTabCell,
  CrossTabMetric,
  CrossTabResult,
  CurrencyCode,
  DailyAggregate,
  DailyJournalEntry,
  DashboardMetrics,
  FilterState,
  MarketSession,
  Playbook,
  ProgressTrackerDay,
  ProgressTrackerSummary,
  PropFirmAccount,
  ReportDimension,
  ReportRow,
  Trade,
  TradingAccount,
  WinLossComparison,
  WinLossSideStats,
  YearlyHeatmapCell,
  ZellaAIChartPoint,
  ZellaAIKPI,
  ZellaAIResponse,
  ZellaScore,
} from '../types/trading';
import {
  formatCurrency,
  formatDuration,
  formatPercent,
  formatProfitFactor,
  formatR,
  toDateKey,
} from './formatters';

function round2(n: number): number {
  const result = Math.round((n + Number.EPSILON) * 100) / 100;
  return result === 0 ? 0 : result;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function mean(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function stdDev(nums: number[]): number {
  if (nums.length < 2) return 0;
  const m = mean(nums);
  const variance = nums.reduce((acc, x) => acc + (x - m) ** 2, 0) / (nums.length - 1);
  return Math.sqrt(variance);
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

const NY_PARTS_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
  hourCycle: 'h23',
});

const WEEKDAY_SHORT_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

interface NYDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
  hour: number; // 0..23
  minute: number; // 0..59
  dayOfWeek: number; // 0=Sun..6=Sat
  dateKey: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
}

function parseTimestampMs(iso: string): number {
  if (!iso) return NaN;
  const ts = new Date(iso).getTime();
  return Number.isFinite(ts) ? ts : NaN;
}

function getNYDateParts(isoOrDate: string): NYDateParts | null {
  if (!isoOrDate) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) {
    const [y, m, day] = isoOrDate.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, day, 12, 0, 0));
    if (Number.isNaN(dt.getTime())) return null;
    return {
      year: y,
      month: m,
      day,
      hour: 12,
      minute: 0,
      dayOfWeek: dt.getUTCDay(),
      dateKey: isoOrDate,
      timeStr: '12:00',
    };
  }
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return null;
  const parts = NY_PARTS_FORMATTER.formatToParts(d);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let dayOfWeek = 0;
  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = Number(part.value);
        break;
      case 'month':
        month = Number(part.value);
        break;
      case 'day':
        day = Number(part.value);
        break;
      case 'hour':
        hour = Number(part.value);
        if (hour === 24) hour = 0;
        break;
      case 'minute':
        minute = Number(part.value);
        break;
      case 'weekday':
        dayOfWeek = WEEKDAY_SHORT_TO_INDEX[part.value] ?? 0;
        break;
    }
  }
  const dateKey = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { year, month, day, hour, minute, dayOfWeek, dateKey, timeStr };
}

function toNYDateKey(isoOrDate: string): string {
  if (!isoOrDate) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) return isoOrDate;
  const parts = getNYDateParts(isoOrDate);
  return parts ? parts.dateKey : toDateKey(isoOrDate);
}

function getLatestReferenceDate(trades: Trade[]): string {
  const today = toNYDateKey(new Date().toISOString());
  let latest = today;
  for (const t of trades) {
    const dk = toNYDateKey(t.closeTime || t.openTime);
    if (dk > latest) latest = dk;
  }
  return latest;
}

/**
 * Resolves market session using America/New_York (DST-aware EST/EDT).
 */
export function getMarketSession(isoTimestamp: string): MarketSession {
  const parts = getNYDateParts(isoTimestamp);
  if (!parts) return 'NY Open';
  const etTotalMinutes = parts.hour * 60 + parts.minute;
  if (etTotalMinutes >= 18 * 60 || etTotalMinutes < 3 * 60) return 'Asian';
  if (etTotalMinutes >= 3 * 60 && etTotalMinutes < 9 * 60 + 30) return 'London';
  if (etTotalMinutes >= 9 * 60 + 30 && etTotalMinutes < 11 * 60 + 30) return 'NY Open';
  if (etTotalMinutes >= 11 * 60 + 30 && etTotalMinutes < 14 * 60 + 30) return 'NY Midday';
  if (etTotalMinutes >= 14 * 60 + 30 && etTotalMinutes < 16 * 60) return 'NY Close';
  return 'After Hours';
}

export function resolveDateBounds(
  filters: FilterState,
  anchorDate: string,
): { start?: string; end?: string } {
  if (filters.dateRangePreset === 'all') return {};
  if (filters.dateRangePreset === 'custom') {
    return { start: filters.startDate, end: filters.endDate };
  }
  const end = anchorDate;
  const [y, m] = end.split('-').map(Number);
  switch (filters.dateRangePreset) {
    case '7d':
      return { start: shiftDateKey(end, -6), end };
    case '14d':
      return { start: shiftDateKey(end, -13), end };
    case '30d':
      return { start: shiftDateKey(end, -29), end };
    case '90d':
      return { start: shiftDateKey(end, -89), end };
    case 'mtd':
      return { start: `${y}-${String(m).padStart(2, '0')}-01`, end };
    case 'ytd':
      return { start: `${y}-01-01`, end };
    default:
      return {};
  }
}

export function filterTrades(
  trades: Trade[],
  filters: FilterState,
  anchorDate?: string,
): Trade[] {
  const refDate = anchorDate ?? getLatestReferenceDate(trades);
  const bounds = resolveDateBounds(filters, refDate);
  const searchLower = filters.search.trim().toLowerCase();

  return trades.filter((t) => {
    if (!filters.includeBacktest && t.isBacktest) return false;
    if (filters.accountIds.length > 0 && !filters.accountIds.includes(t.accountId)) return false;
    if (filters.assetClasses.length > 0 && !filters.assetClasses.includes(t.assetClass)) return false;
    if (filters.sides.length > 0 && !filters.sides.includes(t.side)) return false;
    if (filters.statuses.length > 0 && !filters.statuses.includes(t.status)) return false;
    if (filters.playbookIds.length > 0) {
      if (!t.playbookId || !filters.playbookIds.includes(t.playbookId)) return false;
    }
    if (filters.mistakes.length > 0) {
      if (!t.mistakes.some((m) => filters.mistakes.includes(m))) return false;
    }
    if (filters.tags.length > 0) {
      const allTags = [
        ...t.tags,
        ...Object.values(t.customTags).flat(),
      ];
      if (!allTags.some((tag) => filters.tags.includes(tag))) return false;
    }
    if (filters.minRating !== undefined && t.rating < filters.minRating) return false;

    const dk = toNYDateKey(t.closeTime || t.openTime);
    if (bounds.start && dk < bounds.start) return false;
    if (bounds.end && dk > bounds.end) return false;

    if (searchLower) {
      const haystack = [
        t.symbol,
        t.assetClass,
        t.side,
        t.setup ?? '',
        t.notes,
        t.emotion,
        ...t.mistakes,
        ...t.tags,
        ...Object.values(t.customTags).flat(),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(searchLower)) return false;
    }

    return true;
  });
}

function piecewiseScore(val: number, points: [number, number][]): number {
  if (!Number.isFinite(val)) return 0;
  if (val <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i += 1) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (val <= x1) {
      const t = (val - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return points[points.length - 1][1];
}

function computeZellaScore(params: {
  winRate: number;
  profitFactor: number;
  avgWinLossRatio: number;
  recoveryFactor: number;
  maxDrawdownPct: number;
  dailyPnls: number[];
  netPnl: number;
  totalTrades: number;
}): ZellaScore {
  if (params.totalTrades === 0) {
    return {
      score: 0,
      grade: 'D',
      components: {
        winRateScore: 0,
        profitFactorScore: 0,
        avgWinLossScore: 0,
        recoveryFactorScore: 0,
        maxDrawdownScore: 0,
        consistencyScore: 0,
      },
    };
  }

  // Official TradeZella formula (help.tradezella.com/en/articles/10305642)
  const winRateScore = round2(clamp((params.winRate / 60) * 100, 0, 100));

  const profitFactorScore = round2(
    piecewiseScore(Math.min(params.profitFactor, 3.0), [
      [0, 0],
      [1.0, 20],
      [1.8, 50],
      [1.9, 60],
      [2.0, 70],
      [2.2, 80],
      [2.4, 90],
      [2.6, 100],
    ]),
  );

  const avgWinLossScore = round2(
    piecewiseScore(Math.min(params.avgWinLossRatio, 3.0), [
      [0, 0],
      [1.0, 20],
      [1.8, 50],
      [1.9, 60],
      [2.0, 70],
      [2.2, 80],
      [2.4, 90],
      [2.6, 100],
    ]),
  );

  const recoveryFactorScore = round2(
    piecewiseScore(Math.max(0, Math.min(params.recoveryFactor, 5)), [
      [0, 0],
      [1.0, 1],
      [1.5, 30],
      [2.0, 50],
      [2.5, 60],
      [3.0, 70],
      [3.5, 100],
    ]),
  );

  const maxDrawdownScore = round2(
    piecewiseScore(params.maxDrawdownPct, [
      [0, 100],
      [2, 94],
      [5, 82],
      [8, 68],
      [12, 50],
      [20, 24],
      [35, 0],
    ]),
  );

  // Official consistency score: 0 if avg daily profit < 0, else max(0, 100 - StdDev(DailyProfit)/TotalProfit * 100)
  let consistencyScore = 0;
  if (params.dailyPnls.length === 1) {
    const totalProfit = params.dailyPnls[0];
    consistencyScore = totalProfit <= 0 ? 0 : 50;
  } else if (params.dailyPnls.length >= 2) {
    const avgDaily = mean(params.dailyPnls);
    const totalProfit = params.dailyPnls.reduce((a, b) => a + b, 0);
    if (avgDaily < 0 || totalProfit <= 0) {
      consistencyScore = 0;
    } else {
      const sd = stdDev(params.dailyPnls);
      consistencyScore = round2(clamp(100 - (sd / totalProfit) * 100, 0, 100));
    }
  }

  const score = Math.round(
    clamp(
      profitFactorScore * 0.25 +
        avgWinLossScore * 0.2 +
        maxDrawdownScore * 0.2 +
        winRateScore * 0.15 +
        recoveryFactorScore * 0.1 +
        consistencyScore * 0.1,
      0,
      100,
    ),
  );

  const grade: ZellaScore['grade'] =
    score >= 90
      ? 'A+'
      : score >= 80
        ? 'A'
        : score >= 70
          ? 'B+'
          : score >= 60
            ? 'B'
            : score >= 45
              ? 'C'
              : 'D';

  return {
    score,
    grade,
    components: {
      winRateScore,
      profitFactorScore,
      avgWinLossScore,
      recoveryFactorScore,
      maxDrawdownScore,
      consistencyScore,
    },
  };
}

function getClosedSorted(trades: Trade[]): Trade[] {
  return trades
    .filter((t) => t.status !== 'Open')
    .sort((a, b) => {
      const ta = parseTimestampMs(a.closeTime || a.openTime);
      const tb = parseTimestampMs(b.closeTime || b.openTime);
      const aValid = Number.isFinite(ta);
      const bValid = Number.isFinite(tb);
      if (aValid && bValid && ta !== tb) return ta - tb;
      if (aValid !== bValid) return aValid ? -1 : 1;
      const oa = parseTimestampMs(a.openTime);
      const ob = parseTimestampMs(b.openTime);
      if (Number.isFinite(oa) && Number.isFinite(ob) && oa !== ob) return oa - ob;
      return a.id.localeCompare(b.id);
    });
}

export function groupByDate(
  trades: Trade[],
  initialBalance = 100000,
): (DailyAggregate & { totalSwap: number })[] {
  const closed = getClosedSorted(trades);
  const byDay = new Map<string, Trade[]>();

  for (const t of closed) {
    const dk = toNYDateKey(t.closeTime || t.openTime);
    const list = byDay.get(dk);
    if (list) list.push(t);
    else byDay.set(dk, [t]);
  }

  const sortedDates = [...byDay.keys()].sort();
  let cumulativePnl = 0;
  let peakEquity = initialBalance;
  const result: (DailyAggregate & { totalSwap: number })[] = [];

  for (const date of sortedDates) {
    const dayTrades = byDay.get(date)!;
    let netPnl = 0;
    let grossPnl = 0;
    let grossProfit = 0;
    let grossLoss = 0;
    let winCount = 0;
    let lossCount = 0;
    let breakevenCount = 0;
    let totalR = 0;
    let totalCommissions = 0;
    let totalSwap = 0;
    let totalVolume = 0;
    let intradayRunning = 0;
    const intradayCurve = [];

    for (const t of dayTrades) {
      netPnl += t.netPnl;
      grossPnl += t.grossPnl;
      if (t.netPnl > 0) grossProfit += t.netPnl;
      else if (t.netPnl < 0) grossLoss += Math.abs(t.netPnl);

      if (t.status === 'Win') {
        winCount += 1;
      } else if (t.status === 'Loss') {
        lossCount += 1;
      } else {
        breakevenCount += 1;
      }
      totalR += t.realizedR;
      totalCommissions += t.commissions + t.fees;
      totalSwap += t.swap || 0;
      totalVolume += t.quantity;
      intradayRunning += t.netPnl;
      const iso = t.closeTime || t.openTime;
      const nyParts = getNYDateParts(iso);
      const timeStr = nyParts ? nyParts.timeStr : '00:00';
      intradayCurve.push({
        time: timeStr,
        isoTime: iso,
        pnl: round2(intradayRunning),
        tradeId: t.id,
        symbol: t.symbol,
      });
    }

    cumulativePnl += netPnl;
    const equity = initialBalance + cumulativePnl;
    if (equity > peakEquity) peakEquity = equity;
    const drawdown = Math.max(0, peakEquity - equity);
    const drawdownPct = peakEquity > 0 ? (drawdown / peakEquity) * 100 : drawdown > 0 ? 100 : 0;

    result.push({
      date,
      netPnl: round2(netPnl),
      grossPnl: round2(grossPnl),
      grossProfit: round2(grossProfit),
      grossLoss: round2(grossLoss),
      cumulativePnl: round2(cumulativePnl),
      equity: round2(equity),
      drawdown: round2(drawdown),
      drawdownPct: round2(drawdownPct),
      tradeCount: dayTrades.length,
      winCount,
      lossCount,
      breakevenCount,
      winRate: dayTrades.length > 0 ? round2((winCount / dayTrades.length) * 100) : 0,
      totalR: round2(totalR),
      totalCommissions: round2(totalCommissions),
      totalSwap: round2(totalSwap),
      totalVolume: round2(totalVolume),
      trades: dayTrades,
      intradayCurve,
    });
  }

  return result;
}

export function computeDashboardMetrics(
  trades: Trade[],
  initialBalance = 100000,
): DashboardMetrics {
  const closed = getClosedSorted(trades);
  const openTrades = trades.filter((t) => t.status === 'Open').length;

  let netPnl = 0;
  let grossPnl = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let winPnlSum = 0;
  let lossPnlSum = 0;
  let totalCommissions = 0;
  let totalFees = 0;
  let totalSwap = 0;
  let winningTrades = 0;
  let losingTrades = 0;
  let breakevenTrades = 0;
  let largestWin = 0;
  let largestLoss = 0;
  let totalHold = 0;
  let winHold = 0;
  let lossHold = 0;
  let totalR = 0;
  let totalVolume = 0;
  let totalZellaScale = 0;
  let totalMoneyLeft = 0;

  let maxWinStreak = 0;
  let maxLossStreak = 0;
  let runWin = 0;
  let runLoss = 0;
  let currentStreak = 0;

  let peakEquity = initialBalance;
  let runningEquity = initialBalance;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;
  const rValues: number[] = [];

  for (const t of closed) {
    netPnl += t.netPnl;
    grossPnl += t.grossPnl;
    totalCommissions += t.commissions;
    totalFees += t.fees;
    totalSwap += t.swap || 0;
    totalHold += t.durationMinutes;
    totalR += t.realizedR;
    rValues.push(t.realizedR);
    totalVolume += t.quantity;
    totalZellaScale += t.zellaScale;
    totalMoneyLeft += Math.max(0, t.bestExitPnl - t.netPnl);

    if (t.netPnl > 0) grossProfit += t.netPnl;
    else if (t.netPnl < 0) grossLoss += Math.abs(t.netPnl);

    if (t.status === 'Win') {
      winningTrades += 1;
      winPnlSum += t.netPnl;
      winHold += t.durationMinutes;
      if (t.netPnl > largestWin) largestWin = t.netPnl;
      runWin += 1;
      runLoss = 0;
      if (runWin > maxWinStreak) maxWinStreak = runWin;
      currentStreak = runWin;
    } else if (t.status === 'Loss') {
      losingTrades += 1;
      lossPnlSum += t.netPnl;
      lossHold += t.durationMinutes;
      if (t.netPnl < largestLoss) largestLoss = t.netPnl;
      runLoss += 1;
      runWin = 0;
      if (runLoss > maxLossStreak) maxLossStreak = runLoss;
      currentStreak = -runLoss;
    } else {
      breakevenTrades += 1;
      // Breakeven does not extend or flip streak
    }

    runningEquity += t.netPnl;
    if (runningEquity > peakEquity) peakEquity = runningEquity;
    const dd = Math.max(0, peakEquity - runningEquity);
    const ddPct = peakEquity > 0 ? (dd / peakEquity) * 100 : dd > 0 ? 100 : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
  }

  const totalTrades = closed.length;
  const winRate = totalTrades > 0 ? (winningTrades / totalTrades) * 100 : 0;
  const decisive = winningTrades + losingTrades;
  const winRateExclBE = decisive > 0 ? (winningTrades / decisive) * 100 : 0;
  const lossRate = totalTrades > 0 ? (losingTrades / totalTrades) * 100 : 0;
  const breakevenRate = totalTrades > 0 ? (breakevenTrades / totalTrades) * 100 : 0;

  const avgWin = winningTrades > 0 ? Math.max(0, winPnlSum / winningTrades) : 0;
  const avgLoss = losingTrades > 0 ? Math.max(0, -lossPnlSum / losingTrades) : 0;
  const avgWinLossRatio =
    avgLoss > 0
      ? avgWin / avgLoss
      : losingTrades === 0 && avgWin > 0
        ? 9.99
        : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99.99 : 0;
  const expectancy = totalTrades > 0 ? netPnl / totalTrades : 0;
  const recoveryFactor = maxDrawdown > 0 ? netPnl / maxDrawdown : netPnl > 0 ? 10 : 0;
  const currentDrawdown = Math.max(0, peakEquity - runningEquity);
  const currentDrawdownPct =
    peakEquity > 0 ? (currentDrawdown / peakEquity) * 100 : currentDrawdown > 0 ? 100 : 0;

  const daily = groupByDate(closed, initialBalance);
  const totalTradingDays = daily.length;
  let winningDays = 0;
  let losingDays = 0;
  let breakevenDays = 0;
  let maxDailyWinStreak = 0;
  let maxDailyLossStreak = 0;
  let dWinRun = 0;
  let dLossRun = 0;
  let bestDayPnl = 0;
  let bestDayDate: string | undefined;
  let worstDayPnl = 0;
  let worstDayDate: string | undefined;

  for (const d of daily) {
    if (d.netPnl > 0) {
      winningDays += 1;
      dWinRun += 1;
      dLossRun = 0;
      if (dWinRun > maxDailyWinStreak) maxDailyWinStreak = dWinRun;
    } else if (d.netPnl < 0) {
      losingDays += 1;
      dLossRun += 1;
      dWinRun = 0;
      if (dLossRun > maxDailyLossStreak) maxDailyLossStreak = dLossRun;
    } else {
      breakevenDays += 1;
    }
    if (bestDayDate === undefined || d.netPnl > bestDayPnl) {
      bestDayPnl = d.netPnl;
      bestDayDate = d.date;
    }
    if (worstDayDate === undefined || d.netPnl < worstDayPnl) {
      worstDayPnl = d.netPnl;
      worstDayDate = d.date;
    }
  }

  const dayWinRate = totalTradingDays > 0 ? (winningDays / totalTradingDays) * 100 : 0;
  const dailyPnls = daily.map((d) => d.netPnl);
  const dailyReturns: number[] = [];
  let prevEquity = initialBalance;
  for (const d of daily) {
    if (prevEquity > 0) {
      dailyReturns.push(d.netPnl / prevEquity);
    }
    prevEquity += d.netPnl;
  }
  let sharpeApprox = 0;
  if (dailyReturns.length >= 2) {
    const retSd = stdDev(dailyReturns);
    if (retSd > 0) {
      const startMs = Date.parse(`${daily[0].date}T00:00:00Z`);
      const endMs = Date.parse(`${daily[daily.length - 1].date}T00:00:00Z`);
      const spanDays =
        Number.isFinite(startMs) && Number.isFinite(endMs)
          ? Math.max(1, Math.round((endMs - startMs) / 86400000) + 1)
          : daily.length;
      const observedAnnualFreq = clamp((daily.length / spanDays) * 365, 1, 252);
      const rawSharpe = (mean(dailyReturns) / retSd) * Math.sqrt(observedAnnualFreq);
      sharpeApprox = Number.isFinite(rawSharpe) ? rawSharpe : 0;
    }
  }
  const rSd = stdDev(rValues);
  const avgRealizedR = totalTrades > 0 ? totalR / totalTrades : 0;
  const sqn = rSd > 0 && totalTrades > 1 ? Math.sqrt(Math.min(totalTrades, 100)) * (avgRealizedR / rSd) : 0;

  const zellaScore = computeZellaScore({
    winRate,
    profitFactor,
    avgWinLossRatio,
    recoveryFactor,
    maxDrawdownPct,
    dailyPnls,
    netPnl,
    totalTrades,
  });

  const currentBalance = round2(initialBalance + netPnl);

  return {
    netPnl: round2(netPnl),
    grossPnl: round2(grossPnl),
    grossProfit: round2(grossProfit),
    grossLoss: round2(grossLoss),
    totalCommissions: round2(totalCommissions),
    totalFees: round2(totalFees),
    totalSwap: round2(totalSwap),
    totalTrades,
    totalIncludingOpen: totalTrades + openTrades,
    winningTrades,
    losingTrades,
    breakevenTrades,
    openTrades,
    winRate: round2(winRate),
    winRateExclBE: round2(winRateExclBE),
    lossRate: round2(lossRate),
    breakevenRate: round2(breakevenRate),
    dayWinRate: round2(dayWinRate),
    winningDays,
    losingDays,
    breakevenDays,
    totalTradingDays,
    profitFactor: round2(profitFactor),
    avgWin: round2(avgWin),
    avgLoss: round2(avgLoss),
    avgWinLossRatio: round2(avgWinLossRatio),
    expectancy: round2(expectancy),
    recoveryFactor: round2(recoveryFactor),
    maxDrawdown: round2(maxDrawdown),
    maxDrawdownPct: round2(maxDrawdownPct),
    currentDrawdown: round2(currentDrawdown),
    currentDrawdownPct: round2(currentDrawdownPct),
    largestWin: round2(largestWin),
    largestLoss: round2(largestLoss),
    maxWinStreak,
    maxLossStreak,
    currentStreak,
    maxDailyWinStreak,
    maxDailyLossStreak,
    avgHoldMinutes: totalTrades > 0 ? round2(totalHold / totalTrades) : 0,
    avgWinHoldMinutes: winningTrades > 0 ? round2(winHold / winningTrades) : 0,
    avgLossHoldMinutes: losingTrades > 0 ? round2(lossHold / losingTrades) : 0,
    avgRealizedR: round2(avgRealizedR),
    totalR: round2(totalR),
    avgVolume: totalTrades > 0 ? round2(totalVolume / totalTrades) : 0,
    totalVolume: round2(totalVolume),
    avgExitEfficiency: totalTrades > 0 ? round2(totalZellaScale / totalTrades) : 0,
    totalMoneyLeftOnTable: round2(totalMoneyLeft),
    sharpeApprox: round2(sharpeApprox),
    sqn: round2(sqn),
    zellaScore,
    initialBalance: round2(initialBalance),
    currentBalance,
    roiPct: initialBalance > 0 ? round2((netPnl / initialBalance) * 100) : 0,
    avgDailyPnl: totalTradingDays > 0 ? round2(netPnl / totalTradingDays) : 0,
    bestDayPnl: round2(bestDayPnl),
    bestDayDate,
    worstDayPnl: round2(worstDayPnl),
    worstDayDate,
  };
}

export function buildCalendarMonth(
  trades: Trade[],
  year: number,
  month: number,
  journalEntries: DailyJournalEntry[] = [],
  todayDate?: string,
  initialBalance = 100000,
): CalendarMonthData {
  const dailyList = groupByDate(trades, initialBalance);
  const dailyMap = new Map(dailyList.map((d) => [d.date, d]));
  const journalMap = new Map(journalEntries.map((j) => [j.date, j]));
  const today = todayDate ?? toNYDateKey(new Date().toISOString());

  const firstOfMonth = new Date(Date.UTC(year, month, 1));
  const startDow = firstOfMonth.getUTCDay(); // 0=Sun
  const startDate = new Date(Date.UTC(year, month, 1 - startDow));

  const weeks: CalendarWeekSummary[] = [];
  let monthTotalPnl = 0;
  let monthTradingDays = 0;
  let monthTradeCount = 0;
  let monthWins = 0;
  let bestDay: { date: string; netPnl: number } | undefined;
  let worstDay: { date: string; netPnl: number } | undefined;

  for (let w = 0; w < 6; w += 1) {
    const days: CalendarDayCell[] = [];
    let weekPnl = 0;
    let weekDays = 0;
    let weekTrades = 0;
    let weekWins = 0;
    let weekLosses = 0;
    let anyInMonth = false;

    for (let d = 0; d < 7; d += 1) {
      const cur = new Date(startDate.getTime());
      cur.setUTCDate(startDate.getUTCDate() + w * 7 + d);
      const yy = cur.getUTCFullYear();
      const mm = cur.getUTCMonth();
      const dd = cur.getUTCDate();
      const key = `${yy}-${String(mm + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
      const inCurrentMonth = mm === month && yy === year;
      if (inCurrentMonth) anyInMonth = true;

      const agg = dailyMap.get(key);
      const journal = journalMap.get(key);

      const cell: CalendarDayCell = {
        date: key,
        dayOfMonth: dd,
        dayOfWeek: d,
        inCurrentMonth,
        isToday: key === today,
        isWeekend: d === 0 || d === 6,
        netPnl: agg?.netPnl ?? 0,
        tradeCount: agg?.tradeCount ?? 0,
        winCount: agg?.winCount ?? 0,
        lossCount: agg?.lossCount ?? 0,
        winRate: agg?.winRate ?? 0,
        totalR: agg?.totalR ?? 0,
        hasJournal: Boolean(journal),
        journalReviewed: Boolean(journal?.reviewed),
        aggregate: agg,
      };
      days.push(cell);

      if (inCurrentMonth && agg) {
        monthTotalPnl += agg.netPnl;
        monthTradingDays += 1;
        monthTradeCount += agg.tradeCount;
        monthWins += agg.winCount;
        weekPnl += agg.netPnl;
        weekDays += 1;
        weekTrades += agg.tradeCount;
        weekWins += agg.winCount;
        weekLosses += agg.lossCount;
        if (!bestDay || agg.netPnl > bestDay.netPnl) bestDay = { date: key, netPnl: agg.netPnl };
        if (!worstDay || agg.netPnl < worstDay.netPnl) worstDay = { date: key, netPnl: agg.netPnl };
      }
    }

    if (w >= 5 && !anyInMonth) break;

    weeks.push({
      weekIndex: w,
      label: `Week ${w + 1}`,
      netPnl: round2(weekPnl),
      tradingDays: weekDays,
      tradeCount: weekTrades,
      winCount: weekWins,
      lossCount: weekLosses,
      days,
    });
  }

  const monthLabel = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(firstOfMonth);

  return {
    year,
    month,
    monthLabel,
    weeks,
    monthTotalPnl: round2(monthTotalPnl),
    monthTradingDays,
    monthTradeCount,
    monthWinRate: monthTradeCount > 0 ? round2((monthWins / monthTradeCount) * 100) : 0,
    bestDay,
    worstDay,
  };
}

export function buildYearlyCalendar(
  trades: Trade[],
  year: number,
  initialBalance = 100000,
): YearlyHeatmapCell[] {
  const dailyMap = new Map(groupByDate(trades, initialBalance).map((d) => [d.date, d]));
  const absPnls = [...dailyMap.values()]
    .filter((d) => d.date.startsWith(`${year}-`))
    .map((d) => Math.abs(d.netPnl));
  const maxAbs = Math.max(1000, ...absPnls);

  const cells: YearlyHeatmapCell[] = [];
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year, 11, 31));

  for (let dt = new Date(start.getTime()); dt <= end; dt.setUTCDate(dt.getUTCDate() + 1)) {
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
    const agg = dailyMap.get(key);
    if (!agg) {
      cells.push({ date: key, netPnl: 0, tradeCount: 0, winCount: 0, lossCount: 0, intensity: 0 });
      continue;
    }
    const ratio = agg.netPnl / maxAbs;
    let intensity: YearlyHeatmapCell['intensity'] = 0;
    if (ratio > 0.55) intensity = 3;
    else if (ratio > 0.2) intensity = 2;
    else if (ratio > 0) intensity = 1;
    else if (ratio < -0.55) intensity = -3;
    else if (ratio < -0.2) intensity = -2;
    else if (ratio < 0) intensity = -1;

    cells.push({
      date: key,
      netPnl: agg.netPnl,
      tradeCount: agg.tradeCount,
      winCount: agg.winCount,
      lossCount: agg.lossCount,
      intensity,
    });
  }

  return cells;
}

function hasMeaningfulJournal(journal?: DailyJournalEntry): boolean {
  if (!journal) return false;
  return Boolean(
    journal.preMarketPlan.trim().length > 0 ||
      journal.postMarketReview.trim().length > 0 ||
      journal.lessons.trim().length > 0 ||
      journal.reviewed ||
      journal.rulesFollowed.length > 0 ||
      journal.rulesBroken.length > 0 ||
      (journal.checklist?.some((c) => c.checked) ?? false),
  );
}

export function buildProgressTracker(
  trades: Trade[],
  journalEntries: DailyJournalEntry[],
  playbooks: Playbook[],
  days = 90,
  anchorDate?: string,
  initialBalance = 100000,
): ProgressTrackerSummary {
  const endKey = anchorDate ?? getLatestReferenceDate(trades);
  const dailyMap = new Map(groupByDate(trades, initialBalance).map((d) => [d.date, d]));
  const journalMap = new Map(journalEntries.map((j) => [j.date, j]));
  const validPlaybookIds = new Set(playbooks.map((p) => p.id));

  const items: ProgressTrackerDay[] = [];
  const activeFlags: boolean[] = [];
  let currentStreak = 0;
  let longestStreak = 0;
  let runStreak = 0;
  let completedDays = 0;
  let activeDays = 0;
  let scoreSum = 0;
  let adherenceSum = 0;

  for (let i = days - 1; i >= 0; i -= 1) {
    const date = shiftDateKey(endKey, -i);
    const agg = dailyMap.get(date);
    const journal = journalMap.get(date);

    const hasActivity = Boolean(agg || hasMeaningfulJournal(journal));
    activeFlags.push(hasActivity);
    const tradeCount = agg?.tradeCount ?? 0;
    const tradesWithoutMistakes = agg
      ? agg.trades.filter((t) => t.mistakes.length === 0).length
      : 0;
    const tradesWithPlaybook = agg
      ? agg.trades.filter((t) => t.playbookId && validPlaybookIds.has(t.playbookId)).length
      : 0;

    const noMistakes = tradeCount > 0 ? tradesWithoutMistakes === tradeCount : false;
    const journalDone = Boolean(
      journal && (journal.preMarketPlan.trim().length > 0 || journal.postMarketReview.trim().length > 0),
    );
    const reviewed = Boolean(
      journal?.reviewed || (agg && agg.trades.length > 0 && agg.trades.every((t) => t.reviewed)),
    );

    let rulesAdherencePct = 0;
    if (journal && journal.rulesFollowed.length + journal.rulesBroken.length > 0) {
      rulesAdherencePct =
        (journal.rulesFollowed.length /
          (journal.rulesFollowed.length + journal.rulesBroken.length)) *
        100;
    } else if (tradeCount > 0) {
      rulesAdherencePct =
        ((tradesWithoutMistakes / tradeCount) * 0.65 + (tradesWithPlaybook / tradeCount) * 0.35) *
        100;
    }

    let score = 0;
    if (hasActivity) {
      activeDays += 1;
      score = Math.round(
        clamp(
          (journalDone ? 25 : 0) +
            (reviewed ? 20 : 0) +
            (tradeCount > 0
              ? noMistakes
                ? 25
                : (tradesWithoutMistakes / tradeCount) * 25
              : 0) +
            rulesAdherencePct * 0.3,
          0,
          100,
        ),
      );
      scoreSum += score;
      adherenceSum += rulesAdherencePct;
    }

    const metTarget = hasActivity && score >= 65;
    if (metTarget) {
      completedDays += 1;
      runStreak += 1;
      if (runStreak > longestStreak) longestStreak = runStreak;
    } else if (hasActivity) {
      runStreak = 0;
    }

    items.push({
      date,
      score,
      netPnl: agg?.netPnl ?? 0,
      tradeCount,
      journalDone,
      reviewed,
      noMistakes,
      rulesAdherencePct: round2(rulesAdherencePct),
      metTarget,
    });
  }

  // Compute current active streak backwards over active days using the same hasActivity criterion
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (!activeFlags[i]) continue;
    if (items[i].metTarget) currentStreak += 1;
    else break;
  }

  return {
    days: items,
    currentStreak,
    longestStreak,
    averageScore: activeDays > 0 ? round2(scoreSum / activeDays) : 0,
    todayScore: items[items.length - 1]?.score ?? 0,
    completedDays,
    totalActiveDays: activeDays,
    overallRuleAdherencePct: activeDays > 0 ? round2(adherenceSum / activeDays) : 0,
  };
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getDimensionBuckets(
  trade: Trade,
  dimension: ReportDimension,
  accountMap: Map<string, string>,
  playbookMap: Map<string, string>,
): { key: string; label: string; sortOrder?: number }[] {
  const nyParts = getNYDateParts(trade.openTime);

  switch (dimension) {
    case 'dayOfWeek': {
      if (!nyParts) return [{ key: 'unknown', label: 'Unknown Day', sortOrder: 8 }];
      const dow = nyParts.dayOfWeek;
      return [{ key: String(dow), label: WEEKDAYS[dow], sortOrder: dow === 0 ? 7 : dow }];
    }
    case 'hourOfDay': {
      if (!nyParts) return [{ key: 'unknown', label: 'Unknown Hour', sortOrder: 24 }];
      const h = nyParts.hour;
      const label = `${h % 12 === 0 ? 12 : h % 12}:00 ${h >= 12 ? 'PM' : 'AM'}`;
      return [{ key: String(h).padStart(2, '0'), label, sortOrder: h }];
    }
    case 'month': {
      if (!nyParts) return [{ key: 'unknown', label: 'Unknown Month', sortOrder: 999999 }];
      const y = nyParts.year;
      const m = nyParts.month - 1;
      return [{ key: `${y}-${String(m + 1).padStart(2, '0')}`, label: `${MONTH_NAMES[m]} ${y}`, sortOrder: y * 100 + m }];
    }
    case 'duration': {
      const m = trade.durationMinutes;
      if (m < 5) return [{ key: '1', label: 'Under 5 min', sortOrder: 1 }];
      if (m < 15) return [{ key: '2', label: '5–15 min', sortOrder: 2 }];
      if (m < 30) return [{ key: '3', label: '15–30 min', sortOrder: 3 }];
      if (m < 60) return [{ key: '4', label: '30–60 min', sortOrder: 4 }];
      if (m < 240) return [{ key: '5', label: '1–4 hours', sortOrder: 5 }];
      if (m < 1440) return [{ key: '6', label: '4–24 hours', sortOrder: 6 }];
      return [{ key: '7', label: 'Multi-day', sortOrder: 7 }];
    }
    case 'volume': {
      const q = trade.quantity;
      if (q < 0.1) return [{ key: '0.1', label: '<0.1 lots', sortOrder: 1 }];
      if (q < 0.5) return [{ key: '0.5', label: '0.1–0.5 lots', sortOrder: 2 }];
      if (q < 1) return [{ key: '0.9', label: '0.5–1 lots', sortOrder: 3 }];
      if (q <= 1) return [{ key: '1', label: '1 unit', sortOrder: 4 }];
      if (q <= 2) return [{ key: '2', label: '2 units', sortOrder: 5 }];
      if (q <= 5) return [{ key: '3', label: '3–5 units', sortOrder: 6 }];
      if (q <= 20) return [{ key: '4', label: '6–20 units', sortOrder: 7 }];
      if (q <= 100) return [{ key: '5', label: '21–100 units', sortOrder: 8 }];
      return [{ key: '6', label: '100+ units', sortOrder: 9 }];
    }
    case 'priceRange': {
      const p = trade.avgEntry;
      if (p < 5) return [{ key: '1', label: 'Under $5', sortOrder: 1 }];
      if (p < 50) return [{ key: '2', label: '$5–$50', sortOrder: 2 }];
      if (p < 200) return [{ key: '3', label: '$50–$200', sortOrder: 3 }];
      if (p < 1000) return [{ key: '4', label: '$200–$1,000', sortOrder: 4 }];
      if (p < 10000) return [{ key: '5', label: '$1K–$10K', sortOrder: 5 }];
      return [{ key: '6', label: '$10K+', sortOrder: 6 }];
    }
    case 'assetClass':
      return [{ key: trade.assetClass, label: trade.assetClass }];
    case 'symbol':
      return [{ key: trade.symbol, label: trade.symbol }];
    case 'side':
      return [{ key: trade.side, label: trade.side }];
    case 'setup':
      return [{ key: trade.setup || 'Unassigned', label: trade.setup || 'Unassigned' }];
    case 'playbook': {
      const label = trade.playbookId
        ? playbookMap.get(trade.playbookId) ?? trade.setup ?? trade.playbookId
        : 'No Playbook';
      return [{ key: trade.playbookId || 'none', label }];
    }
    case 'mistake': {
      const uniqueMistakes = [...new Set(trade.mistakes)];
      if (uniqueMistakes.length === 0) {
        return [{ key: '__clean__', label: 'No Mistakes (Clean)' }];
      }
      return uniqueMistakes.map((ms) => ({ key: ms, label: ms }));
    }
    case 'tag': {
      const tags = [...new Set([...trade.tags, ...Object.values(trade.customTags).flat()])];
      if (tags.length === 0) return [{ key: '__untagged__', label: 'Untagged' }];
      return tags.map((tag) => ({ key: tag, label: tag }));
    }
    case 'rMultipleBucket': {
      const r = trade.realizedR;
      if (r < -1.5) return [{ key: '1', label: 'Below -1.5R', sortOrder: 1 }];
      if (r < -0.75) return [{ key: '2', label: '-1.5R to -0.75R', sortOrder: 2 }];
      if (r < 0) return [{ key: '3', label: '-0.75R to 0R', sortOrder: 3 }];
      if (r < 1) return [{ key: '4', label: '0R to +1R', sortOrder: 4 }];
      if (r < 2) return [{ key: '5', label: '+1R to +2R', sortOrder: 5 }];
      if (r < 3) return [{ key: '6', label: '+2R to +3R', sortOrder: 6 }];
      return [{ key: '7', label: '+3R+', sortOrder: 7 }];
    }
    case 'rating':
      return [{ key: String(trade.rating), label: `${trade.rating} ★`, sortOrder: trade.rating }];
    case 'emotion':
      return [{ key: trade.emotion || 'Neutral', label: trade.emotion || 'Neutral' }];
    case 'optionExpiry': {
      if (!trade.optionDetails) {
        return [{ key: 'non_option', label: 'Non-Option Trades', sortOrder: Number.MAX_SAFE_INTEGER }];
      }
      const exp = trade.optionDetails.expiration;
      const parsed = Date.parse(exp);
      return [
        {
          key: exp,
          label: exp,
          sortOrder: Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER - 1,
        },
      ];
    }
    case 'account': {
      const label = accountMap.get(trade.accountId) ?? trade.accountId;
      return [{ key: trade.accountId, label }];
    }
    case 'session': {
      const s = trade.session ?? getMarketSession(trade.openTime);
      const orderMap: Record<MarketSession, number> = {
        Asian: 1,
        London: 2,
        'NY Open': 3,
        'NY Midday': 4,
        'NY Close': 5,
        'After Hours': 6,
      };
      return [{ key: s, label: s, sortOrder: orderMap[s] }];
    }
    default:
      return [{ key: 'all', label: 'All' }];
  }
}

function summarizeBucket(
  key: string,
  label: string,
  trades: Trade[],
  totalNetPnlAbs: number,
): ReportRow & { totalSwap: number } {
  let netPnl = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let winPnlSum = 0;
  let lossPnlSum = 0;
  let winCount = 0;
  let lossCount = 0;
  let breakevenCount = 0;
  let totalR = 0;
  let totalHold = 0;
  let totalVolume = 0;
  let totalCommissions = 0;
  let totalSwap = 0;
  let totalScale = 0;

  for (const t of trades) {
    netPnl += t.netPnl;
    if (t.netPnl > 0) grossProfit += t.netPnl;
    else if (t.netPnl < 0) grossLoss += Math.abs(t.netPnl);

    if (t.status === 'Win') {
      winCount += 1;
      winPnlSum += t.netPnl;
    } else if (t.status === 'Loss') {
      lossCount += 1;
      lossPnlSum += t.netPnl;
    } else {
      breakevenCount += 1;
    }
    totalR += t.realizedR;
    totalHold += t.durationMinutes;
    totalVolume += t.quantity;
    totalCommissions += t.commissions + t.fees;
    totalSwap += t.swap || 0;
    totalScale += t.zellaScale;
  }

  const n = trades.length;
  const avgWin = winCount > 0 ? Math.max(0, winPnlSum / winCount) : 0;
  const avgLoss = lossCount > 0 ? Math.max(0, -lossPnlSum / lossCount) : 0;
  const pf = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99.99 : 0;

  return {
    key,
    label,
    trades: n,
    winCount,
    lossCount,
    breakevenCount,
    winRate: n > 0 ? round2((winCount / n) * 100) : 0,
    netPnl: round2(netPnl),
    grossProfit: round2(grossProfit),
    grossLoss: round2(grossLoss),
    avgPnl: n > 0 ? round2(netPnl / n) : 0,
    avgWin: round2(avgWin),
    avgLoss: round2(avgLoss),
    profitFactor: round2(pf),
    avgR: n > 0 ? round2(totalR / n) : 0,
    totalR: round2(totalR),
    avgHoldMinutes: n > 0 ? round2(totalHold / n) : 0,
    totalVolume: round2(totalVolume),
    totalCommissions: round2(totalCommissions),
    totalSwap: round2(totalSwap),
    avgExitEfficiency: n > 0 ? round2(totalScale / n) : 0,
    shareOfPnlPct: totalNetPnlAbs > 0 ? round2((netPnl / totalNetPnlAbs) * 100) : 0,
  };
}

export function computeReportBreakdown(
  trades: Trade[],
  dimension: ReportDimension,
  accounts: TradingAccount[] = [],
  playbooks: Playbook[] = [],
): (ReportRow & { totalSwap: number })[] {
  const closed = getClosedSorted(trades);
  const accountMap = new Map(accounts.map((a) => [a.id, a.name]));
  const playbookMap = new Map(playbooks.map((p) => [p.id, p.name]));
  const buckets = new Map<string, { label: string; sortOrder?: number; trades: Trade[] }>();

  for (const t of closed) {
    const entries = getDimensionBuckets(t, dimension, accountMap, playbookMap);
    for (const e of entries) {
      const existing = buckets.get(e.key);
      if (existing) existing.trades.push(t);
      else buckets.set(e.key, { label: e.label, sortOrder: e.sortOrder, trades: [t] });
    }
  }

  const totalAbs = Math.abs(closed.reduce((acc, t) => acc + t.netPnl, 0));
  const rows = [...buckets.entries()].map(([key, meta]) => ({
    row: summarizeBucket(key, meta.label, meta.trades, totalAbs),
    sortOrder: meta.sortOrder,
  }));

  const hasExplicitOrder = rows.some((r) => r.sortOrder !== undefined);
  rows.sort((a, b) => {
    if (hasExplicitOrder) {
      return (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER);
    }
    return b.row.netPnl - a.row.netPnl;
  });

  return rows.map((r) => r.row);
}

function cellMetricValue(cell: CrossTabCell, metric: CrossTabMetric): number {
  switch (metric) {
    case 'netPnl':
      return cell.netPnl;
    case 'winRate':
      return cell.winRate;
    case 'avgR':
      return cell.avgR;
    case 'profitFactor':
      return cell.profitFactor;
    case 'trades':
      return cell.trades;
  }
}

export function computeCrossTab(
  trades: Trade[],
  rowDimension: ReportDimension,
  colDimension: ReportDimension,
  metric: CrossTabMetric = 'netPnl',
  accounts: TradingAccount[] = [],
  playbooks: Playbook[] = [],
): CrossTabResult {
  const closed = getClosedSorted(trades);
  const accountMap = new Map(accounts.map((a) => [a.id, a.name]));
  const playbookMap = new Map(playbooks.map((p) => [p.id, p.name]));

  const rowMeta = new Map<string, { label: string; sortOrder?: number }>();
  const colMeta = new Map<string, { label: string; sortOrder?: number }>();
  const grid = new Map<string, Trade[]>();
  const rowAll = new Map<string, Trade[]>();
  const colAll = new Map<string, Trade[]>();

  for (const t of closed) {
    const rList = getDimensionBuckets(t, rowDimension, accountMap, playbookMap);
    const cList = getDimensionBuckets(t, colDimension, accountMap, playbookMap);
    for (const r of rList) {
      if (!rowMeta.has(r.key)) rowMeta.set(r.key, { label: r.label, sortOrder: r.sortOrder });
      const rl = rowAll.get(r.key) ?? [];
      rl.push(t);
      rowAll.set(r.key, rl);

      for (const c of cList) {
        if (!colMeta.has(c.key)) colMeta.set(c.key, { label: c.label, sortOrder: c.sortOrder });
        const gk = `${r.key}|||${c.key}`;
        const gl = grid.get(gk) ?? [];
        gl.push(t);
        grid.set(gk, gl);
      }
    }
    for (const c of cList) {
      const cl = colAll.get(c.key) ?? [];
      cl.push(t);
      colAll.set(c.key, cl);
    }
  }

  const sortMeta = (entries: [string, { label: string; sortOrder?: number }][]) => {
    const hasOrder = entries.some(([, m]) => m.sortOrder !== undefined);
    return entries
      .sort((a, b) =>
        hasOrder
          ? (a[1].sortOrder ?? Number.MAX_SAFE_INTEGER) - (b[1].sortOrder ?? Number.MAX_SAFE_INTEGER)
          : a[1].label.localeCompare(b[1].label),
      )
      .map(([key, m]) => ({ key, label: m.label }));
  };

  const rows = sortMeta([...rowMeta.entries()]);
  const cols = sortMeta([...colMeta.entries()]);

  const makeCell = (ts: Trade[]): CrossTabCell => {
    if (ts.length === 0) {
      return { value: 0, trades: 0, winRate: 0, netPnl: 0, avgR: 0, profitFactor: 0 };
    }
    const r = summarizeBucket('', '', ts, 1);
    const cell: CrossTabCell = {
      value: 0,
      trades: r.trades,
      winRate: r.winRate,
      netPnl: r.netPnl,
      avgR: r.avgR,
      profitFactor: r.profitFactor,
    };
    cell.value = cellMetricValue(cell, metric);
    return cell;
  };

  const matrix: Record<string, Record<string, CrossTabCell>> = {};
  const rowTotals: Record<string, CrossTabCell> = {};
  const colTotals: Record<string, CrossTabCell> = {};
  let minValue = Infinity;
  let maxValue = -Infinity;

  for (const r of rows) {
    matrix[r.key] = {};
    rowTotals[r.key] = makeCell(rowAll.get(r.key) ?? []);
    for (const c of cols) {
      const cell = makeCell(grid.get(`${r.key}|||${c.key}`) ?? []);
      matrix[r.key][c.key] = cell;
      if (cell.trades > 0) {
        if (cell.value < minValue) minValue = cell.value;
        if (cell.value > maxValue) maxValue = cell.value;
      }
    }
  }
  for (const c of cols) {
    colTotals[c.key] = makeCell(colAll.get(c.key) ?? []);
  }

  return {
    rowDimension,
    colDimension,
    metric,
    rows,
    cols,
    matrix,
    rowTotals,
    colTotals,
    minValue: Number.isFinite(minValue) ? minValue : 0,
    maxValue: Number.isFinite(maxValue) ? maxValue : 0,
  };
}

function buildSideStats(
  sideTrades: Trade[],
  allClosed: Trade[],
  targetStatus: 'Win' | 'Loss' | 'Breakeven',
): WinLossSideStats & { totalSwap: number } {
  let maxStreak = 0;
  let run = 0;
  for (const t of allClosed) {
    if (t.status === targetStatus) {
      run += 1;
      if (run > maxStreak) maxStreak = run;
    } else if (t.status !== 'Breakeven') {
      run = 0;
    }
  }

  if (sideTrades.length === 0) {
    return {
      count: 0,
      totalPnl: 0,
      avgPnl: 0,
      medianPnl: 0,
      largestPnl: 0,
      avgHoldMinutes: 0,
      avgVolume: 0,
      avgRealizedR: 0,
      avgMAE: 0,
      avgMFE: 0,
      avgExitEfficiency: 0,
      avgCommissions: 0,
      totalSwap: 0,
      maxStreak: 0,
      avgRating: 0,
      avgMistakesPerTrade: 0,
      bestDayPnl: 0,
    };
  }

  const pnls = sideTrades.map((t) => t.netPnl);
  let largestPnl = pnls[0];
  let pnlSum = 0;
  let totalSwap = 0;
  for (let i = 0; i < sideTrades.length; i += 1) {
    const p = pnls[i];
    pnlSum += p;
    totalSwap += sideTrades[i].swap || 0;
    if (targetStatus === 'Loss') {
      if (p < largestPnl) largestPnl = p;
    } else if (p > largestPnl) {
      largestPnl = p;
    }
  }
  const daily = groupByDate(sideTrades);
  const extremeDay =
    daily.length > 0
      ? daily.reduce((acc, d) =>
          targetStatus === 'Loss'
            ? d.netPnl < acc.netPnl ? d : acc
            : d.netPnl > acc.netPnl ? d : acc,
        )
      : undefined;

  return {
    count: sideTrades.length,
    totalPnl: round2(pnlSum),
    avgPnl: round2(mean(pnls)),
    medianPnl: round2(median(pnls)),
    largestPnl: round2(largestPnl),
    avgHoldMinutes: round2(mean(sideTrades.map((t) => t.durationMinutes))),
    avgVolume: round2(mean(sideTrades.map((t) => t.quantity))),
    avgRealizedR: round2(mean(sideTrades.map((t) => t.realizedR))),
    avgMAE: round2(mean(sideTrades.map((t) => t.mae))),
    avgMFE: round2(mean(sideTrades.map((t) => t.mfe))),
    avgExitEfficiency: round2(mean(sideTrades.map((t) => t.zellaScale))),
    avgCommissions: round2(mean(sideTrades.map((t) => t.commissions + t.fees))),
    totalSwap: round2(totalSwap),
    maxStreak,
    avgRating: round2(mean(sideTrades.map((t) => t.rating))),
    avgMistakesPerTrade: round2(mean(sideTrades.map((t) => t.mistakes.length))),
    bestDayPnl: extremeDay ? extremeDay.netPnl : 0,
    bestDayDate: extremeDay?.date,
  };
}

export function computeWinLossComparison(trades: Trade[]): WinLossComparison {
  const closed = getClosedSorted(trades);
  const wins = buildSideStats(closed.filter((t) => t.status === 'Win'), closed, 'Win');
  const losses = buildSideStats(closed.filter((t) => t.status === 'Loss'), closed, 'Loss');
  const breakevens = buildSideStats(closed.filter((t) => t.status === 'Breakeven'), closed, 'Breakeven');

  const payoffRatio =
    losses.avgPnl < 0
      ? round2(wins.avgPnl / Math.abs(losses.avgPnl))
      : losses.count === 0 && wins.avgPnl > 0
        ? 9.99
        : 0;
  const holdTimeRatio =
    losses.avgHoldMinutes > 0
      ? round2(wins.avgHoldMinutes / losses.avgHoldMinutes)
      : losses.count === 0 && wins.avgHoldMinutes > 0
        ? Infinity
        : 0;
  const riskRewardCapturePct = wins.avgMFE > 0 ? round2((wins.avgPnl / wins.avgMFE) * 100) : 0;

  return { wins, losses, breakevens, payoffRatio, holdTimeRatio, riskRewardCapturePct };
}

export function computePlaybookStats(
  trades: Trade[],
  playbookId: string,
  initialBalance = 50000,
) {
  const pbTrades = trades.filter((t) => t.playbookId === playbookId && t.status !== 'Open');
  const metrics = computeDashboardMetrics(pbTrades, initialBalance);
  const daily = groupByDate(pbTrades, 0);
  return {
    metrics,
    trades: pbTrades,
    equityCurve: daily.map((d) => ({ date: d.date, cumulativePnl: d.cumulativePnl, netPnl: d.netPnl })),
  };
}

export interface ZellaAIOptions {
  currency?: CurrencyCode;
  privacy?: boolean;
  initialBalance?: number;
}

function fmtPayoff(ratio: number, losingTrades: number): string {
  if (!Number.isFinite(ratio)) return '∞';
  if (losingTrades === 0 && ratio >= 9.99) return '∞';
  return ratio.toFixed(2);
}

/**
 * Data-grounded Zella AI analytics engine.
 * Computes real metrics directly from the user's filtered trades, journal, playbooks, and prop accounts.
 */
export function generateZellaAIResponse(
  query: string,
  trades: Trade[],
  journalEntries: DailyJournalEntry[] = [],
  playbooks: Playbook[] = [],
  propAccounts: PropFirmAccount[] = [],
  opts?: ZellaAIOptions,
): ZellaAIResponse {
  const currency: CurrencyCode = opts?.currency ?? 'USD';
  const privacy = opts?.privacy ?? false;
  const initialBalance = opts?.initialBalance ?? 100000;
  const fmtCur = (
    amount: number,
    options?: { compact?: boolean; signed?: boolean; decimals?: number },
  ) => formatCurrency(amount, currency, { ...options, privacy });

  const q = query.toLowerCase();
  const closed = getClosedSorted(trades);
  const metrics = computeDashboardMetrics(closed, initialBalance);
  const id = `ai-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const generatedAt = new Date().toISOString();

  if (closed.length === 0) {
    return {
      id,
      query,
      category: 'overview',
      title: 'No Closed Trades in Active Filter',
      summary: 'I need at least one closed trade inside your current filter scope to compute accurate analytics. Try expanding your date range or clearing account filters.',
      kpis: [{ label: 'Closed Trades', value: '0', tone: 'neutral' }],
      insights: ['Your active filters currently return zero closed trades.'],
      recommendations: ['Switch Date Range to "All Time" or "90D" to unlock full AI coaching insights.'],
      generatedAt,
    };
  }

  const isExecutiveOverview =
    /executive.*(snapshot|summary|overview|risk)|risk\s*(?:&|and)\s*drawdown\s*snapshot/.test(q);

  // 1. Worst/best day / time / session
  if (
    !isExecutiveOverview &&
    /\b(worst|best)\s+(?:trading\s+)?(day|weekday|time|hour|session|window)\b|\bwhen do i\b|time of day|day of week|\bhour\b/.test(
      q,
    )
  ) {
    const byDow = computeReportBreakdown(closed, 'dayOfWeek', [], playbooks);
    const bySession = computeReportBreakdown(closed, 'session', [], playbooks);
    const byHour = computeReportBreakdown(closed, 'hourOfDay', [], playbooks);
    const worstDay = [...byDow].sort((a, b) => a.netPnl - b.netPnl)[0];
    const bestDay = [...byDow].sort((a, b) => b.netPnl - a.netPnl)[0];
    const worstHour = [...byHour].sort((a, b) => a.netPnl - b.netPnl)[0];
    const bestSession = [...bySession].sort((a, b) => b.netPnl - a.netPnl)[0];

    const chartData: ZellaAIChartPoint[] = byDow.map((r) => ({
      label: r.label.slice(0, 3),
      value: r.netPnl,
      secondary: r.winRate,
    }));

    return {
      id,
      query,
      category: 'time_analysis',
      title: 'Time-of-Day & Weekday Performance Audit',
      summary: `Your strongest trading day is **${bestDay.label}** (${fmtCur(bestDay.netPnl, { signed: true })} across ${bestDay.trades} trades, ${formatPercent(bestDay.winRate, 1)} win rate). Your biggest leak occurs on **${worstDay.label}** (${fmtCur(worstDay.netPnl, { signed: true })}) and specifically during the **${worstHour.label}** ET window (${fmtCur(worstHour.netPnl, { signed: true })}).`,
      kpis: [
        { label: 'Best Day', value: `${bestDay.label.slice(0, 3)} ${fmtCur(bestDay.netPnl, { compact: true, signed: true })}`, tone: 'profit' },
        { label: 'Worst Day', value: `${worstDay.label.slice(0, 3)} ${fmtCur(worstDay.netPnl, { compact: true, signed: true })}`, tone: 'loss' },
        { label: 'Top Session', value: `${bestSession.label} (${bestSession.winRate.toFixed(0)}%)`, tone: 'brand' },
        { label: 'Worst Hour (ET)', value: `${worstHour.label} (${fmtCur(worstHour.netPnl, { compact: true, signed: true })})`, tone: worstHour.netPnl < 0 ? 'loss' : 'neutral' },
      ],
      insights: [
        `${bestSession.label} generates ${fmtCur(bestSession.netPnl, { signed: true })} with a ${formatProfitFactor(bestSession.profitFactor)} profit factor across ${bestSession.trades} trades.`,
        worstHour.netPnl < 0
          ? `Eliminating trades opened around ${worstHour.label} ET would have improved your net P&L by ${fmtCur(Math.abs(worstHour.netPnl))}.`
          : `Even your slowest hour (${worstHour.label} ET) remains profitable at ${fmtCur(worstHour.netPnl, { signed: true })}.`,
        `Average holding time on winners is ${formatDuration(metrics.avgWinHoldMinutes)} vs ${formatDuration(metrics.avgLossHoldMinutes)} on losers.`,
      ],
      recommendations: [
        `Cut position size by 50% (or avoid new entries) on ${worstDay.label}s until win rate exceeds 50%.`,
        `Concentrate A+ risk during ${bestSession.label} when your edge is statistically sharpest.`,
        `Set a Risk Guardrail agent alert to lock entries during the ${worstHour.label} ET lull.`,
      ],
      chartData,
      generatedAt,
    };
  }

  // 2. Setup / Playbook performance
  if (
    !isExecutiveOverview &&
    /\bsetups?\b|\bplaybooks?\b|\bstrateg(y|ies)\b|most money|best edge|profitable setup/.test(q)
  ) {
    const byPb = computeReportBreakdown(closed, 'playbook', [], playbooks);
    const top = byPb[0];
    const bottom = byPb[byPb.length - 1];
    const chartData: ZellaAIChartPoint[] = byPb.map((r) => ({
      label: r.label.split(' ')[0],
      value: r.netPnl,
      secondary: r.winRate,
    }));

    return {
      id,
      query,
      category: 'playbook_analysis',
      title: 'Playbook Edge & Expectancy Breakdown',
      summary: `**${top.label}** is your undisputed profit engine, delivering ${fmtCur(top.netPnl, { signed: true })} (${formatPercent(top.winRate, 1)} WR, ${formatProfitFactor(top.profitFactor)} PF, ${formatR(top.avgR)} avg R) across ${top.trades} executions. At the bottom, **${bottom.label}** sits at ${fmtCur(bottom.netPnl, { signed: true })} (${formatPercent(bottom.winRate, 1)} WR).`,
      kpis: [
        { label: 'Top Playbook', value: top.label.slice(0, 18), tone: 'profit' },
        { label: 'Top Net P&L', value: fmtCur(top.netPnl, { compact: true, signed: true }), tone: 'profit' },
        { label: 'Top Avg R', value: formatR(top.avgR), tone: 'brand' },
        { label: 'Weakest Setup', value: fmtCur(bottom.netPnl, { compact: true, signed: true }), tone: bottom.netPnl < 0 ? 'loss' : 'warning' },
      ],
      insights: byPb.slice(0, 4).map(
        (r) =>
          `${r.label}: ${r.trades} trades, ${fmtCur(r.netPnl, { signed: true })}, WR ${r.winRate.toFixed(1)}%, PF ${formatProfitFactor(r.profitFactor)}, avg ${formatR(r.avgR)}.`,
      ),
      recommendations: [
        `Increase allocation by +0.25R solely on **${top.label}** A+ setups during its peak session.`,
        bottom.netPnl < 0
          ? `Pause **${bottom.label}** in live/funded accounts and replay 20 historical samples in Backtesting Studio.`
          : `Standardize pre-entry checklist rules to push **${bottom.label}** closer to ${top.label}'s ${formatProfitFactor(top.profitFactor)} PF.`,
      ],
      chartData,
      generatedAt,
    };
  }

  // 3. Mistakes / leaks cost
  if (
    !isExecutiveOverview &&
    /\bmistakes?\b|\bcost(s|ing)?\b|\bleaks?\b|\berrors?\b|\bfomo\b|moved stop|oversiz/.test(q)
  ) {
    const byMistake = computeReportBreakdown(closed, 'mistake', [], playbooks);
    const cleanRow = byMistake.find((r) => r.key === '__clean__');
    const errorRows = byMistake.filter((r) => r.key !== '__clean__').sort((a, b) => a.netPnl - b.netPnl);
    const mistakeTrades = closed.filter((t) => t.mistakes.length > 0);
    const mistakePnl = mistakeTrades.reduce((acc, t) => acc + t.netPnl, 0);
    const worstMistake = errorRows[0];

    const chartData: ZellaAIChartPoint[] = errorRows.slice(0, 6).map((r) => ({
      label: r.label.split(' ').slice(0, 2).join(' '),
      value: r.netPnl,
      secondary: r.trades,
    }));

    return {
      id,
      query,
      category: 'mistakes_leaks',
      title: 'Mistake Cost & Profit Leak Analysis',
      summary: `Trades tagged with at least one mistake (${mistakeTrades.length} of ${closed.length}, ${((mistakeTrades.length / closed.length) * 100).toFixed(1)}%) produced **${fmtCur(mistakePnl, { signed: true })}**. Meanwhile, clean rule-abiding trades generated **${fmtCur(cleanRow?.netPnl ?? 0, { signed: true })}** (${formatPercent(cleanRow?.winRate ?? 0, 1)} win rate).${worstMistake ? ` Your costliest habit is **${worstMistake.label}** (${fmtCur(worstMistake.netPnl, { signed: true })} across ${worstMistake.trades} trades).` : ''}`,
      kpis: [
        { label: 'Clean Trades P&L', value: fmtCur(cleanRow?.netPnl ?? 0, { compact: true, signed: true }), tone: 'profit' },
        { label: 'Mistake Trades P&L', value: fmtCur(mistakePnl, { compact: true, signed: true }), tone: mistakePnl < 0 ? 'loss' : 'warning' },
        { label: 'Error Frequency', value: `${((mistakeTrades.length / closed.length) * 100).toFixed(1)}%`, tone: 'warning' },
        { label: 'Costliest Mistake', value: worstMistake?.label ?? 'None', tone: 'loss' },
      ],
      insights: errorRows.slice(0, 4).map(
        (r) => `${r.label}: ${r.trades} occurrences, ${fmtCur(r.netPnl, { signed: true })} total (${fmtCur(r.avgPnl, { signed: true })}/trade, ${r.winRate.toFixed(0)}% WR).`,
      ),
      recommendations: [
        worstMistake
          ? `Make eliminating **${worstMistake.label}** your #1 sprint goal for the next 10 sessions — worth roughly ${fmtCur(Math.abs(Math.min(0, worstMistake.netPnl)))} in preserved equity.`
          : 'Continue tagging every execution honestly during end-of-day reviews.',
        `If you had simply skipped mistake-tagged entries, your net P&L would sit at ${fmtCur(cleanRow?.netPnl ?? 0, { signed: true })}.`,
      ],
      chartData,
      generatedAt,
    };
  }

  // 4. Revenge trading / tilt / psychology / emotions
  if (
    !isExecutiveOverview &&
    /\brevenge\b|\btilt\b|\bemotion|\bpsych|\bmindset\b|\bcalm\b|\bfomo\b|frustrat|anxious/.test(q)
  ) {
    const REVENGE_REENTRY_MINUTES = 25;
    const byEmotion = computeReportBreakdown(closed, 'emotion', [], playbooks);
    const revengeTrades = closed.filter((t) =>
      t.mistakes.some((m) => m.toLowerCase().includes('revenge')) ||
      t.emotion.toLowerCase().includes('tilt') ||
      t.emotion.toLowerCase().includes('frustrat'),
    );
    // Trades entered within REVENGE_REENTRY_MINUTES after the most recent prior losing trade's close
    const byOpenTime = [...closed].sort((a, b) => {
      const oa = parseTimestampMs(a.openTime);
      const ob = parseTimestampMs(b.openTime);
      if (Number.isFinite(oa) && Number.isFinite(ob) && oa !== ob) return oa - ob;
      if (Number.isFinite(oa) !== Number.isFinite(ob)) return Number.isFinite(oa) ? -1 : 1;
      return a.id.localeCompare(b.id);
    });
    const lossCloseTimes: number[] = [];
    for (const t of closed) {
      if (t.status === 'Loss' && t.closeTime) {
        const ct = parseTimestampMs(t.closeTime);
        if (Number.isFinite(ct)) lossCloseTimes.push(ct);
      }
    }
    lossCloseTimes.sort((a, b) => a - b);

    let quickAfterLoss = 0;
    let quickAfterLossPnl = 0;
    let lossIdx = 0;
    let lastPriorLossClose: number | null = null;
    for (const cur of byOpenTime) {
      const openMs = parseTimestampMs(cur.openTime);
      if (!Number.isFinite(openMs)) continue;
      while (lossIdx < lossCloseTimes.length && lossCloseTimes[lossIdx] <= openMs) {
        lastPriorLossClose = lossCloseTimes[lossIdx];
        lossIdx += 1;
      }
      if (lastPriorLossClose !== null) {
        const gapMin = (openMs - lastPriorLossClose) / 60000;
        if (gapMin >= 0 && gapMin <= REVENGE_REENTRY_MINUTES) {
          quickAfterLoss += 1;
          quickAfterLossPnl += cur.netPnl;
        }
      }
    }

    const bestEmo = [...byEmotion].sort((a, b) => b.netPnl - a.netPnl)[0];
    const worstEmo = [...byEmotion].sort((a, b) => a.netPnl - b.netPnl)[0];

    return {
      id,
      query,
      category: 'psychology_tilt',
      title: 'Tilt, Emotion & Revenge-Trading Diagnostics',
      summary: `I detected **${quickAfterLoss} rapid re-entries** opened within ${REVENGE_REENTRY_MINUTES} minutes of a losing trade, totaling **${fmtCur(quickAfterLossPnl, { signed: true })}**. Emotionally, you peak when feeling **${bestEmo?.label ?? 'Focused'}** (${fmtCur(bestEmo?.netPnl ?? 0, { signed: true })}) and struggle most when **${worstEmo?.label ?? 'Impatient'}** (${fmtCur(worstEmo?.netPnl ?? 0, { signed: true })}).`,
      kpis: [
        { label: 'Rapid Re-entries', value: String(quickAfterLoss), tone: quickAfterLoss > 5 ? 'loss' : 'warning' },
        { label: 'Re-entry P&L', value: fmtCur(quickAfterLossPnl, { compact: true, signed: true }), tone: quickAfterLossPnl < 0 ? 'loss' : 'neutral' },
        { label: 'Revenge-Tagged', value: String(revengeTrades.length), tone: revengeTrades.length > 0 ? 'loss' : 'profit' },
        { label: 'Peak Mindset', value: bestEmo?.label ?? 'Focused', tone: 'profit' },
      ],
      insights: byEmotion.slice(0, 4).map(
        (r) => `When **${r.label}** (${r.trades} trades): ${fmtCur(r.netPnl, { signed: true })}, ${r.winRate.toFixed(1)}% WR, avg ${formatR(r.avgR)}.`,
      ),
      recommendations: [
        `Enforce a mandatory ${REVENGE_REENTRY_MINUTES}-minute screen-lock cooldown after any losing trade exceeding -1R.`,
        'Enable the **Habit Agent** & **Sentiment Agent** to prompt a pre-trade breath check before re-entry.',
      ],
      chartData: byEmotion.map((r) => ({ label: r.label, value: r.netPnl, secondary: r.winRate })),
      generatedAt,
    };
  }

  // 5. Prop firm rules / funded status
  if (
    !isExecutiveOverview &&
    (/\b(prop|ftmo|topstep|apex|fundednext|myfundedfutures|funded|consistency)\b|\bprop\s*firm\b|\bpass(ing)?\b.*(prop|challenge|eval|funded|account|rule)|\bdrawdown\b.*(limit|buffer|rule|prop|challenge|breach|trailing)/.test(
      q,
    ))
  ) {
    const activeProps = propAccounts.length > 0 ? propAccounts : [];
    const lines = activeProps.map((p) => {
      const targetPct = p.profitTarget > 0 ? clamp((p.currentProfit / p.profitTarget) * 100, 0, 100) : 100;
      const ddUsedPct = p.maxDrawdown > 0 ? (p.currentDrawdown / p.maxDrawdown) * 100 : 0;
      const dllUsedPct = p.dailyLossLimit > 0 ? (p.currentDailyLoss / p.dailyLossLimit) * 100 : 0;
      return `${p.firm} ${p.program} (${p.phase}): ${fmtCur(p.currentProfit, { signed: true })} / ${fmtCur(p.profitTarget)} target (${targetPct.toFixed(0)}%), DD used ${ddUsedPct.toFixed(0)}%, DLL used ${dllUsedPct.toFixed(0)}%, Consistency ${p.consistencyPct.toFixed(1)}% (cap ${p.maxConsistencyPct}%), Days ${p.tradingDaysCompleted}/${p.minTradingDays}.`;
    });
    const atRisk = activeProps.filter((p) => {
      const ddUsedPct = p.maxDrawdown > 0 ? (p.currentDrawdown / p.maxDrawdown) * 100 : 0;
      const dllUsedPct = p.dailyLossLimit > 0 ? (p.currentDailyLoss / p.dailyLossLimit) * 100 : 0;
      return (
        p.status === 'Breached' ||
        p.status === 'Warning' ||
        ddUsedPct >= 75 ||
        dllUsedPct >= 75 ||
        (p.maxConsistencyPct > 0 && p.consistencyPct > p.maxConsistencyPct * 0.85)
      );
    });

    return {
      id,
      query,
      category: 'prop_firm',
      title: 'Prop Firm Compliance & Pass Forecast',
      summary:
        activeProps.length > 0
          ? `Tracking **${activeProps.length} prop firm accounts**. ${atRisk.length > 0 ? `⚠️ **${atRisk.length}** account(s) need attention around breached status, consistency, or drawdown buffers.` : 'All active accounts remain safely within daily loss and max trailing drawdown limits.'} Your overall realized max drawdown across filtered trades is **${fmtCur(metrics.maxDrawdown)}** (${formatPercent(metrics.maxDrawdownPct, 2)}).`
          : `No prop accounts linked yet. Across your filtered trades, max drawdown is ${fmtCur(metrics.maxDrawdown)} with a ${formatProfitFactor(metrics.profitFactor)} profit factor.`,
      kpis: [
        { label: 'Active Challenges', value: String(activeProps.filter((p) => p.status === 'Active' || p.status === 'Warning').length), tone: 'brand' },
        { label: 'Total Payouts', value: fmtCur(activeProps.reduce((s, p) => s + p.payouts.filter((x) => x.status === 'Paid').reduce((a, b) => a + b.amount, 0), 0), { compact: true }), tone: 'profit' },
        { label: 'Warnings', value: String(atRisk.length), tone: atRisk.length > 0 ? 'warning' : 'profit' },
        { label: 'Current DD', value: fmtCur(metrics.currentDrawdown, { compact: true }), tone: metrics.currentDrawdownPct > 4 ? 'loss' : 'neutral' },
      ],
      insights: lines.length > 0 ? lines : ['Connect FTMO, TopStep, or Apex inside Prop Firm Sync for live rule monitoring.'],
      recommendations: [
        'Keep single-day profits below 25% of total target to comfortably clear prop consistency checks.',
        'Cap risk at 0.5% per trade on accounts sitting within 1.5% of their profit target.',
      ],
      chartData: activeProps.map((p) => ({
        label: p.firm,
        value: p.profitTarget > 0 ? Math.round(clamp((p.currentProfit / p.profitTarget) * 100, 0, 100)) : 100,
        secondary: p.maxDrawdown > 0 ? Math.round((p.currentDrawdown / p.maxDrawdown) * 100) : 0,
      })),
      generatedAt,
    };
  }

  // 6. Best exit / money left on table / MAE & MFE
  if (!isExecutiveOverview && /exit|mfe|mae|table|early|runner|scale|zella scale/.test(q)) {
    const comp = computeWinLossComparison(closed);
    const totalLeft = metrics.totalMoneyLeftOnTable;
    const earlyExits = closed.filter((t) => t.status === 'Win' && t.zellaScale < 60);
    const holdInsight =
      comp.losses.count === 0
        ? `No losing trades in active filter (average winner hold time: ${formatDuration(comp.wins.avgHoldMinutes)}).`
        : comp.losses.avgHoldMinutes <= 0
          ? `Average winner hold time is ${formatDuration(comp.wins.avgHoldMinutes)} (average loser hold time: <1m).`
          : `Average winner hold time (${formatDuration(comp.wins.avgHoldMinutes)}) is ${comp.holdTimeRatio.toFixed(2)}× loser hold time (${formatDuration(comp.losses.avgHoldMinutes)}).`;

    return {
      id,
      query,
      category: 'exit_efficiency',
      title: 'Best Exit Efficiency & MFE Capture Analysis',
      summary: `Your average Zella Exit Scale is **${metrics.avgExitEfficiency.toFixed(1)}/100**. Across winners, you capture **${comp.riskRewardCapturePct.toFixed(1)}%** of available MFE — leaving an estimated **${fmtCur(totalLeft)}** on the table relative to peak intra-trade excursions. **${earlyExits.length}** winning trades closed below 60% of their peak range.`,
      kpis: [
        { label: 'Avg Exit Scale', value: `${metrics.avgExitEfficiency.toFixed(1)}/100`, tone: metrics.avgExitEfficiency >= 65 ? 'profit' : 'warning' },
        { label: 'MFE Capture', value: `${comp.riskRewardCapturePct.toFixed(1)}%`, tone: 'brand' },
        { label: 'Left on Table', value: fmtCur(totalLeft, { compact: true }), tone: 'warning' },
        { label: 'Early Winners', value: String(earlyExits.length), tone: 'neutral' },
      ],
      insights: [
        `Winning trades average MFE of ${fmtCur(comp.wins.avgMFE)} while closing at ${fmtCur(comp.wins.avgPnl)}.`,
        `Losing trades average MAE of ${fmtCur(comp.losses.avgMAE)} while closing at ${fmtCur(comp.losses.avgPnl)}.`,
        holdInsight,
      ],
      recommendations: [
        'Test a 50% partial exit at +1.5R and trail the remaining 50% behind 5m structure swings.',
        'Review your top 5 lowest Zella-Scale winners in Trade Replay to identify premature exit triggers.',
      ],
      chartData: [
        { label: 'Avg Win', value: comp.wins.avgPnl, secondary: comp.wins.avgMFE },
        { label: 'Avg Loss', value: Math.abs(comp.losses.avgPnl), secondary: Math.abs(comp.losses.avgMAE) },
      ],
      generatedAt,
    };
  }

  // 7. Weekly review / digest
  if (!isExecutiveOverview && /week|digest|recap|summary|recent/.test(q)) {
    const endKey = getLatestReferenceDate(closed);
    const startKey = shiftDateKey(endKey, -6);
    const weekTrades = closed.filter((t) => {
      const dk = toNYDateKey(t.closeTime || t.openTime);
      return dk >= startKey && dk <= endKey;
    });
    const wm = computeDashboardMetrics(weekTrades, initialBalance);
    const weekDaily = groupByDate(weekTrades, 0);
    const weekJournals = journalEntries.filter((j) => j.date >= startKey && j.date <= endKey);
    const reviewDenom = Math.max(weekJournals.length, wm.totalTradingDays);

    return {
      id,
      query,
      category: 'weekly_review',
      title: `7-Day Performance Digest (${startKey} → ${endKey})`,
      summary: `Over the last 7 days you logged **${wm.totalTrades} closed trades** across **${wm.totalTradingDays} trading days**, netting **${fmtCur(wm.netPnl, { signed: true })}** (${formatPercent(wm.winRate, 1)} WR, ${formatProfitFactor(wm.profitFactor)} PF, Zella Score **${wm.zellaScore.score}/100**). You completed **${weekJournals.filter((j) => j.reviewed).length}/${reviewDenom}** journal reviews.`,
      kpis: [
        { label: 'Weekly Net P&L', value: fmtCur(wm.netPnl, { compact: true, signed: true }), tone: wm.netPnl >= 0 ? 'profit' : 'loss' },
        { label: 'Weekly Win Rate', value: `${wm.winRate.toFixed(1)}%`, tone: wm.winRate >= 50 ? 'profit' : 'warning' },
        { label: 'Profit Factor', value: formatProfitFactor(wm.profitFactor), tone: 'brand' },
        { label: 'Zella Score', value: `${wm.zellaScore.score}/100`, tone: wm.zellaScore.score >= 70 ? 'profit' : 'warning' },
      ],
      insights: [
        `Best day: ${wm.bestDayDate ?? '—'} (${fmtCur(wm.bestDayPnl, { signed: true })}) · Worst day: ${wm.worstDayDate ?? '—'} (${fmtCur(wm.worstDayPnl, { signed: true })}).`,
        `Total R captured: ${formatR(wm.totalR)} (avg ${formatR(wm.avgRealizedR)}/trade).`,
        `Total commissions & fees paid: ${fmtCur(wm.totalCommissions + wm.totalFees)}.`,
      ],
      recommendations: [
        'Tag any unreviewed trades from this week before Monday open.',
        'Archive your best winning setup screenshot into your Playbook examples folder.',
      ],
      chartData: weekDaily.map((d) => ({ label: d.date.slice(5), value: d.netPnl })),
      generatedAt,
    };
  }

  // 8. Symbol performance
  if (
    !isExecutiveOverview &&
    /\b(symbols?|tickers?|instruments?|stocks?|pairs?|nq|mnq|es|mes|nvda|eurusd|gbpusd|xauusd|btc|btcusd|ethusd)\b/.test(
      q,
    )
  ) {
    const bySym = computeReportBreakdown(closed, 'symbol', [], playbooks);
    const top = bySym[0];
    const bottom = bySym[bySym.length - 1];
    return {
      id,
      query,
      category: 'symbol_analysis',
      title: 'Instrument & Symbol Edge Breakdown',
      summary: `Across **${bySym.length} traded symbols**, **${top.label}** leads with **${fmtCur(top.netPnl, { signed: true })}** (${top.trades} trades, ${top.winRate.toFixed(1)}% WR, ${formatProfitFactor(top.profitFactor)} PF). **${bottom.label}** trails at **${fmtCur(bottom.netPnl, { signed: true })}**.`,
      kpis: [
        { label: 'Top Symbol', value: top.label, tone: 'profit' },
        { label: 'Top P&L', value: fmtCur(top.netPnl, { compact: true, signed: true }), tone: 'profit' },
        { label: 'Worst Symbol', value: bottom.label, tone: bottom.netPnl < 0 ? 'loss' : 'neutral' },
        { label: 'Symbols Traded', value: String(bySym.length), tone: 'brand' },
      ],
      insights: bySym.slice(0, 5).map(
        (s) => `${s.label}: ${fmtCur(s.netPnl, { signed: true })} across ${s.trades} trades (${s.winRate.toFixed(0)}% WR, avg ${formatR(s.avgR)}).`,
      ),
      recommendations: [
        `Double down on your top 3 tickers (${bySym.slice(0, 3).map((x) => x.label).join(', ')}) where execution fluency is highest.`,
        bottom.netPnl < 0 ? `Trim or paper-trade **${bottom.label}** until expectancy turns positive.` : 'Maintain balanced exposure across uncorrelated instruments.',
      ],
      chartData: bySym.slice(0, 8).map((s) => ({ label: s.label, value: s.netPnl, secondary: s.winRate })),
      generatedAt,
    };
  }

  // Default: Executive Coach Overview
  const byPb = computeReportBreakdown(closed, 'playbook', [], playbooks);
  const byDay = computeReportBreakdown(closed, 'dayOfWeek', [], playbooks);
  const topPb = byPb[0];
  const worstDay = [...byDay].sort((a, b) => a.netPnl - b.netPnl)[0];

  return {
    id,
    query,
    category: 'overview',
    title: 'Executive AI Coaching Snapshot',
    summary: `Across **${metrics.totalTrades} closed trades** (${metrics.totalTradingDays} days), your Net P&L is **${fmtCur(metrics.netPnl, { signed: true })}** with a **${formatPercent(metrics.winRate, 1)}** win rate, **${formatProfitFactor(metrics.profitFactor)}** profit factor, **${formatR(metrics.avgRealizedR)}** expectancy in R, and a **${metrics.zellaScore.score}/100 (${metrics.zellaScore.grade})** Zella Score.`,
    kpis: [
      { label: 'Zella Score', value: `${metrics.zellaScore.score} (${metrics.zellaScore.grade})`, tone: metrics.zellaScore.score >= 70 ? 'profit' : 'brand' },
      { label: 'Net P&L', value: fmtCur(metrics.netPnl, { compact: true, signed: true }), tone: metrics.netPnl >= 0 ? 'profit' : 'loss' },
      { label: 'Profit Factor', value: formatProfitFactor(metrics.profitFactor), tone: 'brand' },
      { label: 'Max Drawdown', value: `${metrics.maxDrawdownPct.toFixed(1)}%`, tone: metrics.maxDrawdownPct > 8 ? 'loss' : 'warning' },
    ],
    insights: [
      `Avg Win ${fmtCur(metrics.avgWin)} vs Avg Loss ${fmtCur(metrics.avgLoss)} (${fmtPayoff(metrics.avgWinLossRatio, metrics.losingTrades)}× payoff ratio).`,
      topPb ? `Best Playbook: **${topPb.label}** (${fmtCur(topPb.netPnl, { signed: true })}, ${topPb.winRate.toFixed(0)}% WR).` : 'Assign playbooks to more trades for deeper setup diagnostics.',
      worstDay ? `Weakest weekday: **${worstDay.label}** (${fmtCur(worstDay.netPnl, { signed: true })}).` : 'Steady performance across weekdays.',
      `SQN score: ${metrics.sqn.toFixed(2)} · Estimated annualized Sharpe: ${metrics.sharpeApprox.toFixed(2)} · Exit efficiency: ${metrics.avgExitEfficiency.toFixed(0)}/100.`,
    ],
    recommendations: [
      'Ask me: "How much are mistakes costing me?", "What is my worst day/time?", "Analyze my revenge trading", or "Am I passing my prop firm rules?"',
      `Focus on scaling clean A+ trades in **${topPb?.label ?? 'your top setup'}** while tightening premature exits.`,
    ],
    chartData: byPb.slice(0, 5).map((r) => ({ label: r.label.split(' ')[0], value: r.netPnl })),
    generatedAt,
  };
}
