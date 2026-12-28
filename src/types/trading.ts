export type AssetClass = 'Stocks' | 'Futures' | 'Options' | 'Forex' | 'Crypto';

export type TradeSide = 'Long' | 'Short';

export type TradeStatus = 'Win' | 'Loss' | 'Breakeven' | 'Open';

export type DashboardViewMode =
  | 'dollars'
  | 'percentage'
  | 'r_multiple'
  | 'ticks'
  | 'pips'
  | 'points'
  | 'privacy';

export type CurrencyCode = 'USD' | 'INR' | 'EUR' | 'GBP';

export type MarketSession =
  | 'Asian'
  | 'London'
  | 'NY Open'
  | 'NY Midday'
  | 'NY Close'
  | 'After Hours';

export type OptionType = 'Call' | 'Put';

export interface OptionDetails {
  strike: number;
  expiration: string; // YYYY-MM-DD
  type: OptionType;
}

export interface TradeAttachment {
  id: string;
  name: string;
  url: string;
  type: 'image' | 'link' | 'file';
  uploadedAt: string;
}

export interface Execution {
  id: string;
  timestamp: string; // ISO 8601
  action: 'Buy' | 'Sell';
  quantity: number;
  price: number;
  fee: number;
}

/**
 * Core trade record.
 * Sign conventions:
 * - `grossPnl`, `netPnl`, `bestExitPnl`: positive = profit, negative = loss (USD base).
 * - `commissions`, `fees`: positive cost values subtracted from grossPnl.
 * - `swap`: signed financing adjustment (+ credit, - debit).
 * - `netPnl = grossPnl - commissions - fees + swap`.
 * - `mae`, `maePct`: <= 0 (maximum adverse excursion in USD / %).
 * - `mfe`, `mfePct`: >= 0 (maximum favorable excursion in USD / %).
 * - `initialRisk`: > 0 USD risk to stop loss.
 * - `zellaScale`: 0..100 indicating where netPnl sits between MAE (0) and MFE (100).
 */
export interface Trade {
  id: string;
  accountId: string;
  symbol: string;
  assetClass: AssetClass;
  side: TradeSide;
  status: TradeStatus;
  openTime: string; // ISO 8601
  closeTime?: string; // ISO 8601, omitted for Open trades
  durationMinutes: number;
  entryPrice: number;
  exitPrice?: number;
  avgEntry: number;
  avgExit?: number;
  marketPrice?: number;
  quantity: number;
  commissions: number;
  fees: number;
  swap: number;
  grossPnl: number;
  netPnl: number;
  roiPct: number;
  initialRisk: number;
  stopLoss?: number;
  takeProfit?: number;
  plannedR: number;
  realizedR: number;
  ticks: number;
  pips: number;
  points: number;
  mae: number;
  mfe: number;
  maePct: number;
  mfePct: number;
  bestExitPrice: number;
  bestExitPnl: number;
  zellaScale: number;
  executions: Execution[];
  playbookId?: string;
  setup?: string;
  mistakes: string[];
  tags: string[];
  customTags: Record<string, string[]>;
  rating: 1 | 2 | 3 | 4 | 5;
  emotion: string;
  notes: string;
  attachments: TradeAttachment[];
  reviewed: boolean;
  isBacktest: boolean;
  optionDetails?: OptionDetails;
  contractMultiplier: number;
  tickSize?: number;
  tickValue?: number;
  pipSize?: number;
  session?: MarketSession;
  mt5PositionId?: string;
  mt5Ticket?: string;
  mt5OrderId?: string;
  mt5AccountLogin?: string;
  mt5Magic?: number;
  isReal?: boolean;
  isDemo?: boolean;
}

export type AccountType = 'Live' | 'Demo' | 'Funded' | 'Evaluation' | 'Backtest';

export interface TradingAccount {
  id: string;
  name: string;
  broker: string;
  type: AccountType;
  balance: number;
  initialBalance: number;
  currency: CurrencyCode | (string & {});
  archived: boolean;
  propFirm?: PropFirmName;
  color: string;
  accountNumber?: string;
  lastSyncedAt?: string;
  isReal?: boolean;
  isDemo?: boolean;
  mt5Login?: string;
  mt5Server?: string;
  equity?: number;
  leverage?: number;
  tradeMode?: string;
}

export type MarketBias = 'Bullish' | 'Bearish' | 'Neutral' | 'Volatile' | 'Rangebound';

export interface JournalChecklistItem {
  id: string;
  label: string;
  checked: boolean;
}

export interface DailyJournalEntry {
  date: string; // YYYY-MM-DD
  preMarketPlan: string;
  postMarketReview: string;
  rating: 1 | 2 | 3 | 4 | 5;
  mood: string;
  rulesFollowed: string[];
  rulesBroken: string[];
  lessons: string;
  attachments: TradeAttachment[];
  reviewed: boolean;
  marketBias: MarketBias;
  checklist?: JournalChecklistItem[];
  energyLevel?: number; // 1..5
}

export interface MissedTrade {
  id: string;
  symbol: string;
  date: string; // YYYY-MM-DD
  side: TradeSide;
  reason: string;
  estimatedR: number;
  estimatedPnl: number;
  notes: string;
}

export interface Playbook {
  id: string;
  name: string;
  description: string;
  emoji: string;
  color: string;
  assetClasses: AssetClass[];
  setupRules: string[];
  entryRules: string[];
  exitRules: string[];
  riskRules: string[];
  marketConditions: string[];
  targetRR: number;
  missedTrades: MissedTrade[];
  isShared: boolean;
  createdAt: string;
  timeframes?: string[];
  sessions?: MarketSession[];
}

export type NotebookTemplateType =
  | 'blank'
  | 'daily_plan'
  | 'trade_review'
  | 'weekly_recap'
  | 'mistake_audit'
  | 'playbook_spec';

export interface NotebookFolder {
  id: string;
  name: string;
  icon: string;
  color: string;
  isSystem?: boolean;
  order: number;
}

export interface NotebookNote {
  id: string;
  folderId: string;
  title: string;
  templateType: NotebookTemplateType;
  tags: string[];
  linkedTradeIds: string[];
  linkedDate?: string; // YYYY-MM-DD
  content: string; // Markdown
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
}

export interface NotebookTemplate {
  id: string;
  name: string;
  description: string;
  templateType: NotebookTemplateType;
  icon: string;
  content: string;
}

export type PropFirmName =
  | 'FTMO'
  | 'TopStep'
  | 'Apex'
  | 'FundedNext'
  | 'MyFundedFutures';

export type PropFirmPhase = 'Phase 1' | 'Phase 2' | 'Funded' | 'Combine';

export type PropFirmStatus = 'Active' | 'Passed' | 'Breached' | 'Warning';

export type PropDrawdownType = 'Trailing' | 'Static';

export interface PropFirmPayout {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number;
  status: 'Paid' | 'Pending' | 'Approved';
  method?: string;
}

export interface PropFirmAccount {
  id: string;
  accountId: string;
  firm: PropFirmName;
  program: string;
  phase: PropFirmPhase;
  accountSize: number;
  balance: number;
  profitTarget: number;
  currentProfit: number;
  dailyLossLimit: number;
  currentDailyLoss: number;
  maxDrawdown: number;
  currentDrawdown: number;
  drawdownType: PropDrawdownType;
  minTradingDays: number;
  tradingDaysCompleted: number;
  consistencyPct: number;
  maxConsistencyPct: number;
  payouts: PropFirmPayout[];
  startDate: string; // YYYY-MM-DD
  endDate?: string;
  status: PropFirmStatus;
  nextPayoutEligibleDate?: string;
  resetCount?: number;
  passProbability?: number;
}

export type AIAgentCategory = 'Discipline' | 'Guardrails' | 'Mindset' | 'Custom';

export interface AIAgentAlert {
  id: string;
  timestamp: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  tradeId?: string;
  dismissed: boolean;
}

export interface AIAgent {
  id: string;
  name: string;
  category: AIAgentCategory;
  description: string;
  active: boolean;
  triggerRule: string;
  actionMessage: string;
  triggersCount: number;
  lastTriggered?: string;
  alerts: AIAgentAlert[];
  isCustom?: boolean;
}

export interface SpaceRoom {
  id: string;
  name: string;
  description: string;
  category: string;
  memberCount: number;
  emoji: string;
  color: string;
  isPrivate: boolean;
  onlineCount: number;
  tags: string[];
}

export interface SpacePostComment {
  id: string;
  authorName: string;
  authorRole: string;
  authorInitials: string;
  authorColor: string;
  content: string;
  timestamp: string;
}

export interface SpacePost {
  id: string;
  roomId: string;
  authorName: string;
  authorHandle: string;
  authorRole: 'Mentor' | 'Funded Trader' | 'Pro Member' | 'Admin';
  authorInitials: string;
  authorColor: string;
  title: string;
  content: string;
  timestamp: string;
  tags: string[];
  tradeSnapshot?: {
    symbol: string;
    side: TradeSide;
    assetClass: AssetClass;
    netPnl: number;
    realizedR: number;
    setup: string;
    date: string;
  };
  likes: number;
  likedByMe?: boolean;
  comments: SpacePostComment[];
  pinned?: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  traderName: string;
  handle: string;
  initials: string;
  color: string;
  verified: boolean;
  isCurrentUser?: boolean;
  style: string;
  netPnl: number;
  winRate: number;
  profitFactor: number;
  avgR: number;
  consistencyScore: number;
  tradesCount: number;
  streak: number;
}

export interface MentorFeedback {
  id: string;
  tradeId: string;
  symbol: string;
  tradeDate: string;
  tradeNetPnl: number;
  mentorName: string;
  mentorTitle: string;
  mentorInitials: string;
  mentorColor: string;
  submittedAt: string;
  reviewedAt?: string;
  status: 'Reviewed' | 'Pending' | 'Action Needed';
  rating?: 1 | 2 | 3 | 4 | 5;
  summary: string;
  strengths: string[];
  improvements: string[];
  mentorNote: string;
}

export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1D';

export interface OHLCVBar {
  time: number; // Unix seconds UTC
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface OrderBookLevel {
  price: number;
  size: number;
  total: number;
  intensity: number; // 0..1 depth bar ratio
}

export interface OrderBook {
  midPrice: number;
  spread: number;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  totalBidSize: number;
  totalAskSize: number;
  imbalancePct: number; // -100..100
}

export interface TimeAndSalesPrint {
  id: string;
  time: string; // HH:MM:SS
  price: number;
  size: number;
  side: 'Buy' | 'Sell' | 'Mid';
  aggressive: boolean;
}

export interface ReplayTick {
  index: number;
  time: number; // Unix seconds UTC
  timestamp: string; // ISO
  bar: OHLCVBar;
  floatingPnl: number;
  floatingR: number;
  positionQty: number;
  phase: 'pre' | 'entry' | 'open' | 'exit' | 'post';
  eventLabel?: string;
}

export interface FairValueGap {
  id: string;
  type: 'Bullish' | 'Bearish';
  startTime: number;
  endTime: number;
  high: number;
  low: number;
  midpoint: number;
  mitigated: boolean;
  barIndex: number;
}

export interface IndicatorPoint {
  time: number;
  value: number;
}

export interface BollingerPoint {
  time: number;
  upper: number;
  middle: number;
  lower: number;
}

export interface BacktestIndicatorConfig {
  id: string;
  type: 'EMA' | 'SMA' | 'VWAP' | 'BB' | 'RSI' | 'FVG';
  period?: number;
  stdDev?: number;
  color: string;
  visible: boolean;
}

export interface BacktestDrawing {
  id: string;
  type: 'trendline' | 'ray' | 'horizontal' | 'fib' | 'long_position' | 'short_position' | 'rectangle' | 'text';
  color: string;
  points: { time: number; price: number }[];
  label?: string;
  locked?: boolean;
}

export interface BacktestTrade {
  id: string;
  symbol?: string;
  side: TradeSide;
  entryTime: number;
  exitTime?: number;
  entryPrice: number;
  exitPrice?: number;
  stopLoss?: number;
  initialStopLoss?: number;
  takeProfit?: number;
  quantity: number;
  initialRisk?: number;
  pnl: number;
  realizedR: number;
  status: 'Open' | 'Closed';
  notes?: string;
}

export interface BacktestSession {
  id: string;
  name: string;
  symbol: string;
  assetClass: AssetClass;
  timeframe: Timeframe;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  initialBalance: number;
  currentBalance: number;
  currentBarIndex: number;
  barCount?: number;
  speed: number;
  trades: BacktestTrade[];
  indicators: BacktestIndicatorConfig[];
  drawings: BacktestDrawing[];
  status: 'Active' | 'Paused' | 'Completed';
  playbookId?: string;
  updatedAt: string;
}

export type EventImpact = 'High' | 'Medium' | 'Low';

export interface EconomicEvent {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // e.g. "08:30 ET"
  currency: string;
  impact: EventImpact;
  title: string;
  forecast: string;
  previous: string;
  actual?: string;
}

export type DateRangePreset =
  | '7d'
  | '14d'
  | '30d'
  | '90d'
  | 'mtd'
  | 'ytd'
  | 'all'
  | 'custom';

export interface FilterState {
  dateRangePreset: DateRangePreset;
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
  accountIds: string[];
  assetClasses: AssetClass[];
  sides: TradeSide[];
  statuses: TradeStatus[];
  playbookIds: string[];
  mistakes: string[];
  tags: string[];
  search: string;
  includeBacktest: boolean;
  minRating?: number;
}

export type DashboardWidgetType =
  | 'kpi_net_pnl'
  | 'kpi_win_rate'
  | 'kpi_profit_factor'
  | 'kpi_day_win_rate'
  | 'kpi_avg_win_loss'
  | 'kpi_drawdown'
  | 'kpi_expectancy'
  | 'kpi_recovery_factor'
  | 'zella_score'
  | 'cumulative_pnl'
  | 'daily_net_pnl'
  | 'calendar'
  | 'progress_tracker'
  | 'recent_trades'
  | 'time_performance'
  | 'duration_performance'
  | 'account_balance'
  | 'drawdown_curve'
  | 'prop_challenge'
  | 'yearly_heatmap'
  | 'report_snapshot';

export type WidgetSize = 'sm' | 'md' | 'lg' | 'full';

export interface DashboardWidgetConfig {
  id: string;
  type: DashboardWidgetType;
  title: string;
  visible: boolean;
  size: WidgetSize;
  order: number;
  section: 'kpi' | 'main';
}

export interface DashboardTemplate {
  id: string;
  name: string;
  description?: string;
  widgets: DashboardWidgetConfig[];
}

export interface CustomTagCategory {
  id: string;
  name: string;
  color: string;
  values: string[];
}

export interface AppSettings {
  currency: CurrencyCode;
  breakevenThreshold: number; // USD abs threshold
  sidebarOrder: string[];
  defaultViewMode: DashboardViewMode;
  theme: 'light' | 'dark';
  privacyMode: boolean;
  commissionPerContract: number;
  activeAccountId?: string;
}

export interface BrokerInfo {
  id: string;
  name: string;
  shortName: string;
  category: 'Futures' | 'Stocks & Options' | 'Forex & CFD' | 'Crypto' | 'Prop Firm' | 'India Equities';
  syncType: 'Auto-Sync' | 'CSV Import' | 'Both';
  assetClasses: AssetClass[];
  color: string;
  popular?: boolean;
  region?: string;
  description: string;
}

export interface UserProfile {
  name: string;
  handle: string;
  email: string;
  plan: 'Pro' | 'Basic';
  initials: string;
  timezone: string;
  tradingSince: string;
}

export interface AppState {
  version: number;
  lastUpdatedAt: string;
  userProfile: UserProfile;
  trades: Trade[];
  accounts: TradingAccount[];
  journalEntries: DailyJournalEntry[];
  playbooks: Playbook[];
  notebookFolders: NotebookFolder[];
  notebookNotes: NotebookNote[];
  notebookTemplates: NotebookTemplate[];
  propAccounts: PropFirmAccount[];
  aiAgents: AIAgent[];
  spaceRooms: SpaceRoom[];
  spacePosts: SpacePost[];
  leaderboard: LeaderboardEntry[];
  mentorFeedback: MentorFeedback[];
  backtestSessions: BacktestSession[];
  economicEvents: EconomicEvent[];
  brokers: BrokerInfo[];
  dashboardTemplates: DashboardTemplate[];
  activeTemplateId: string;
  filters: FilterState;
  settings: AppSettings;
  customTagCategories: CustomTagCategory[];
}

/* ---------------- Analytics Result Types ---------------- */

export interface ZellaScoreComponents {
  winRateScore: number;
  profitFactorScore: number;
  avgWinLossScore: number;
  recoveryFactorScore: number;
  maxDrawdownScore: number;
  consistencyScore: number;
}

export interface ZellaScore {
  score: number; // 0..100
  grade: 'A+' | 'A' | 'B+' | 'B' | 'C' | 'D';
  components: ZellaScoreComponents;
}

export interface DashboardMetrics {
  netPnl: number;
  grossPnl: number;
  grossProfit: number;
  grossLoss: number; // Positive magnitude
  totalCommissions: number;
  totalFees: number;
  totalSwap: number;
  totalTrades: number; // Closed trades
  totalIncludingOpen: number;
  winningTrades: number;
  losingTrades: number;
  breakevenTrades: number;
  openTrades: number;
  winRate: number; // 0..100 of closed trades
  winRateExclBE: number; // 0..100 of wins + losses
  lossRate: number;
  breakevenRate: number;
  dayWinRate: number;
  winningDays: number;
  losingDays: number;
  breakevenDays: number;
  totalTradingDays: number;
  profitFactor: number;
  avgWin: number;
  avgLoss: number; // Positive magnitude
  avgWinLossRatio: number;
  expectancy: number;
  recoveryFactor: number;
  maxDrawdown: number; // Positive magnitude
  maxDrawdownPct: number; // 0..100
  currentDrawdown: number; // Positive magnitude
  currentDrawdownPct: number;
  largestWin: number;
  largestLoss: number; // Negative value
  maxWinStreak: number;
  maxLossStreak: number;
  currentStreak: number; // +N wins, -N losses
  maxDailyWinStreak: number;
  maxDailyLossStreak: number;
  avgHoldMinutes: number;
  avgWinHoldMinutes: number;
  avgLossHoldMinutes: number;
  avgRealizedR: number;
  totalR: number;
  avgVolume: number;
  totalVolume: number;
  avgExitEfficiency: number;
  totalMoneyLeftOnTable: number;
  sharpeApprox: number;
  sqn: number;
  zellaScore: ZellaScore;
  initialBalance: number;
  currentBalance: number;
  roiPct: number;
  avgDailyPnl: number;
  bestDayPnl: number;
  bestDayDate?: string;
  worstDayPnl: number;
  worstDayDate?: string;
}

export interface IntradayPoint {
  time: string; // HH:MM
  isoTime: string;
  pnl: number;
  tradeId: string;
  symbol: string;
}

export interface DailyAggregate {
  date: string; // YYYY-MM-DD
  netPnl: number;
  grossPnl: number;
  grossProfit: number;
  grossLoss: number;
  cumulativePnl: number;
  equity: number;
  drawdown: number;
  drawdownPct: number;
  tradeCount: number;
  winCount: number;
  lossCount: number;
  breakevenCount: number;
  winRate: number;
  totalR: number;
  totalCommissions: number;
  totalVolume: number;
  trades: Trade[];
  intradayCurve: IntradayPoint[];
}

export interface CalendarDayCell {
  date: string; // YYYY-MM-DD
  dayOfMonth: number;
  dayOfWeek: number; // 0=Sun..6=Sat
  inCurrentMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
  netPnl: number;
  tradeCount: number;
  winCount: number;
  lossCount: number;
  winRate: number;
  totalR: number;
  hasJournal: boolean;
  journalReviewed: boolean;
  aggregate?: DailyAggregate;
}

export interface CalendarWeekSummary {
  weekIndex: number;
  label: string;
  netPnl: number;
  tradingDays: number;
  tradeCount: number;
  winCount: number;
  lossCount: number;
  days: CalendarDayCell[];
}

export interface CalendarMonthData {
  year: number;
  month: number; // 0..11
  monthLabel: string;
  weeks: CalendarWeekSummary[];
  monthTotalPnl: number;
  monthTradingDays: number;
  monthTradeCount: number;
  monthWinRate: number;
  bestDay?: { date: string; netPnl: number };
  worstDay?: { date: string; netPnl: number };
}

export interface YearlyHeatmapCell {
  date: string; // YYYY-MM-DD
  netPnl: number;
  tradeCount: number;
  winCount: number;
  lossCount: number;
  intensity: -3 | -2 | -1 | 0 | 1 | 2 | 3;
}

export interface ProgressTrackerDay {
  date: string;
  score: number; // 0..100 adherence
  netPnl: number;
  tradeCount: number;
  journalDone: boolean;
  reviewed: boolean;
  noMistakes: boolean;
  rulesAdherencePct: number;
  metTarget: boolean;
}

export interface ProgressTrackerSummary {
  days: ProgressTrackerDay[];
  currentStreak: number;
  longestStreak: number;
  averageScore: number;
  todayScore: number;
  completedDays: number;
  totalActiveDays: number;
  overallRuleAdherencePct: number;
}

export type ReportDimension =
  | 'dayOfWeek'
  | 'hourOfDay'
  | 'month'
  | 'duration'
  | 'volume'
  | 'priceRange'
  | 'assetClass'
  | 'symbol'
  | 'side'
  | 'setup'
  | 'playbook'
  | 'mistake'
  | 'tag'
  | 'rMultipleBucket'
  | 'rating'
  | 'emotion'
  | 'optionExpiry'
  | 'account'
  | 'session';

export interface ReportRow {
  key: string;
  label: string;
  trades: number;
  winCount: number;
  lossCount: number;
  breakevenCount: number;
  winRate: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  avgPnl: number;
  avgWin: number;
  avgLoss: number;
  profitFactor: number;
  avgR: number;
  totalR: number;
  avgHoldMinutes: number;
  totalVolume: number;
  totalCommissions: number;
  avgExitEfficiency: number;
  shareOfPnlPct: number;
}

export type CrossTabMetric = 'netPnl' | 'winRate' | 'avgR' | 'profitFactor' | 'trades';

export interface CrossTabCell {
  value: number;
  trades: number;
  winRate: number;
  netPnl: number;
  avgR: number;
  profitFactor: number;
}

export interface CrossTabResult {
  rowDimension: ReportDimension;
  colDimension: ReportDimension;
  metric: CrossTabMetric;
  rows: { key: string; label: string }[];
  cols: { key: string; label: string }[];
  matrix: Record<string, Record<string, CrossTabCell>>;
  rowTotals: Record<string, CrossTabCell>;
  colTotals: Record<string, CrossTabCell>;
  minValue: number;
  maxValue: number;
}

export interface WinLossSideStats {
  count: number;
  totalPnl: number;
  avgPnl: number;
  medianPnl: number;
  largestPnl: number;
  avgHoldMinutes: number;
  avgVolume: number;
  avgRealizedR: number;
  avgMAE: number;
  avgMFE: number;
  avgExitEfficiency: number;
  avgCommissions: number;
  maxStreak: number;
  avgRating: number;
  avgMistakesPerTrade: number;
  bestDayPnl: number;
  bestDayDate?: string;
}

export interface WinLossComparison {
  wins: WinLossSideStats;
  losses: WinLossSideStats;
  breakevens: WinLossSideStats;
  payoffRatio: number;
  holdTimeRatio: number;
  riskRewardCapturePct: number;
}

export interface ZellaAIKPI {
  label: string;
  value: string;
  tone?: 'profit' | 'loss' | 'brand' | 'warning' | 'neutral';
}

export interface ZellaAIChartPoint {
  label: string;
  value: number;
  secondary?: number;
}

export interface ZellaAIResponse {
  id: string;
  query: string;
  category:
    | 'time_analysis'
    | 'playbook_analysis'
    | 'mistakes_leaks'
    | 'psychology_tilt'
    | 'weekly_review'
    | 'prop_firm'
    | 'exit_efficiency'
    | 'risk_sizing'
    | 'symbol_analysis'
    | 'overview';
  title: string;
  summary: string;
  kpis: ZellaAIKPI[];
  insights: string[];
  recommendations: string[];
  chartData?: ZellaAIChartPoint[];
  generatedAt: string;
}

/* ---------------- Real MetaTrader 5 Integration Types ---------------- */

export interface MT5SymbolMeta {
  symbol: string;
  rawSymbol: string;
  assetClass: AssetClass;
  contractMultiplier: number;
  pipSize: number;
  tickSize: number;
  tickValue: number;
  decimals: number;
}

export interface MT5AccountInfo {
  login?: string | number;
  name?: string;
  company?: string;
  server?: string;
  currency?: string;
  leverage?: number;
  balance?: number;
  equity?: number;
  credit?: number;
  margin?: number;
  freeMargin?: number;
  initialDeposit?: number;
  tradeMode?: string;
}

export interface MT5Deal {
  deal?: string | number;
  ticket?: string | number;
  order?: string | number;
  positionId?: string | number;
  position?: string | number;
  time: string | number;
  symbol?: string;
  type: string;
  direction?: string;
  volume?: number;
  price?: number;
  commission?: number;
  fee?: number;
  swap?: number;
  profit?: number;
  balance?: number;
  sl?: number;
  tp?: number;
  magic?: number;
  comment?: string;
}

export interface MT5Position {
  positionId?: string | number;
  ticket?: string | number;
  symbol: string;
  type: string;
  volume: number;
  openTime?: string | number;
  closeTime?: string | number;
  openPrice?: number;
  closePrice?: number;
  marketPrice?: number;
  sl?: number;
  tp?: number;
  commission?: number;
  fee?: number;
  swap?: number;
  profit?: number;
  magic?: number;
  comment?: string;
}

export interface MT5Order {
  orderId?: string | number;
  openTime?: string | null;
  symbol?: string;
  type?: string;
  volume?: number;
  price?: number;
  sl?: number;
  tp?: number;
  timeDone?: string | null;
  state?: string;
  comment?: string;
}

export interface MT5SyncPayload {
  source?: 'ea' | 'python' | 'html' | 'csv';
  isFinalBatch?: boolean;
  account?: MT5AccountInfo;
  positions?: MT5Position[];
  closedPositions?: MT5Position[];
  orders?: MT5Order[];
  deals?: MT5Deal[];
}

export interface MT5Connection {
  id: string;
  accountId: string;
  name: string;
  broker?: string;
  server?: string;
  login?: string;
  currency?: string;
  keyPreview?: string;
  apiKeyPreview?: string;
  syncStatus: 'connected' | 'waiting' | 'idle' | 'error' | (string & {});
  liveState?: 'connected' | 'waiting' | 'idle' | 'error' | (string & {});
  lastSyncAt?: string | null;
  lastHeartbeatAt?: string | null;
  lastError?: string | null;
  syncedTrades: number;
  openPositions: number;
  balance?: number;
  equity?: number;
  leverage?: number | null;
  tradeMode?: string | null;
  source?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface MT5ImportSummary {
  imported: number;
  updated: number;
  skipped: number;
  openPositions: number;
  deposits: number;
  withdrawals: number;
  grossPnl: number;
  netPnl: number;
  commissions: number;
  fees: number;
  swap: number;
  symbols: string[];
}

export interface MT5ImportResult {
  newTrades: Trade[];
  updatedTrades: Trade[];
  skippedCount: number;
  openPositionsCount: number;
  summary: MT5ImportSummary;
}

