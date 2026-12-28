//+------------------------------------------------------------------+
//|                                             TradeZellaBridge.mq5 |
//|                                  Copyright 2026, TradeZella Pro  |
//|         Zero-DLL MetaTrader 5 Live Trade Journal Sync Bridge     |
//+------------------------------------------------------------------+
#property copyright "TradeZella Pro"
#property link      "https://tradezella.local"
#property version   "1.00"
#property description "Synchronizes real MetaTrader 5 account metrics, open positions, and closed deal history to TradeZella Pro via native WebRequest() with zero DLL dependencies."

//--- Input parameters
input string InpServerUrl         = "http://127.0.0.1:8080/api/mt5/sync"; // Sync Endpoint URL
input string InpApiKey            = "";                                   // TradeZella MT5 Sync API Key
input int    InpSyncIntervalSec   = 15;                                   // Heartbeat / Open Positions Interval (sec)
input int    InpLookbackDays      = 365;                                  // Initial History Lookback Days (0 = All)
input bool   InpSendOpenPositions = true;                                 // Include Open Positions in Sync
input int    InpBatchSize         = 150;                                  // Deals per HTTP Batch (1-500)
input bool   InpDebugLog          = false;                                // Verbose Journal Logging

//--- Cached order SL/TP entry (avoids calling HistoryOrderSelect during deal loop)
struct OrderSlTp
{
   ulong  ticket;
   double sl;
   double tp;
};

//--- Deal reference used for deduplication and position-grouped batching
struct DealRef
{
   ulong    ticket;
   long     posId;
   datetime time;
};

//--- Cached entry commission/fee totals per open positionId
struct PosCommFee
{
   long   posId;
   double commission;
   double fee;
};

//--- Bridge runtime state
string   g_serverUrl       = "";
string   g_apiKey          = "";
string   g_status          = "Initializing...";
string   g_lastErrorText   = "";
datetime g_lastSyncTime    = 0;
ulong    g_lastSyncTick    = 0;
ulong    g_lastTimerSync   = 0;
ulong    g_lastEventTick   = 0;
bool     g_pendingSync     = false;
bool     g_initialDone     = false;
bool     g_isSyncing       = false;
int      g_totalDealsSent  = 0;
int      g_lastOpenCount   = 0;
int      g_lastHttpCode    = 0;
int      g_lastImported    = 0;
int      g_lastUpdated     = 0;
int      g_lastSkipped     = 0;
int      g_consecutiveErrs = 0;

//+------------------------------------------------------------------+
//| Helper: Trim leading and trailing whitespace                     |
//+------------------------------------------------------------------+
string TrimString(const string s)
{
   string out = s;
   StringTrimLeft(out);
   StringTrimRight(out);
   return out;
}

//+------------------------------------------------------------------+
//| Helper: Refresh trimmed URL / API key strings                    |
//+------------------------------------------------------------------+
void RefreshConfigStrings()
{
   g_serverUrl = TrimString(InpServerUrl);
   g_apiKey    = TrimString(InpApiKey);
}

//+------------------------------------------------------------------+
//| Helper: Current broker server time with fallback to TimeCurrent  |
//+------------------------------------------------------------------+
datetime GetServerNow()
{
   datetime now = TimeTradeServer();
   if(now <= 0)
      now = TimeCurrent();
   return now;
}

//+------------------------------------------------------------------+
//| Helper: Format positionId, returning "" instead of "0"           |
//+------------------------------------------------------------------+
string FormatPositionId(const long posId)
{
   if(posId <= 0)
      return "";
   return IntegerToString(posId);
}

//+------------------------------------------------------------------+
//| Helper: Capped exponential backoff (5s, 10s, 20s, 40s, max 60s)  |
//+------------------------------------------------------------------+
ulong GetRetryBackoffMs()
{
   if(g_consecutiveErrs <= 0)
      return 0;
   int exp = MathMin(g_consecutiveErrs - 1, 4);
   int sec = 5 * (1 << exp);
   if(sec > 60)
      sec = 60;
   return (ulong)sec * 1000;
}

//+------------------------------------------------------------------+
//| Helper: Extract base origin (scheme://host[:port]) for error msg |
//+------------------------------------------------------------------+
string ExtractOrigin(const string url)
{
   int schemePos = StringFind(url, "://");
   if(schemePos < 0)
      return url;
   int pathPos = StringFind(url, "/", schemePos + 3);
   if(pathPos < 0)
      return url;
   return StringSubstr(url, 0, pathPos);
}

//+------------------------------------------------------------------+
//| Helper: Mask API key for safe chart display & logs               |
//+------------------------------------------------------------------+
string MaskApiKey(const string key)
{
   int len = StringLen(key);
   if(len == 0)
      return "(not set)";
   if(len <= 8)
      return "****";
   return StringSubstr(key, 0, 7) + "..." + StringSubstr(key, len - 4);
}

//+------------------------------------------------------------------+
//| Helper: Escape string safely for RFC 8259 JSON                   |
//+------------------------------------------------------------------+
string JsonEscape(const string text)
{
   int len = StringLen(text);
   if(len == 0)
      return "";
   string out = "";
   for(int i = 0; i < len; i++)
   {
      ushort ch = StringGetCharacter(text, i);
      switch(ch)
      {
         case '\"': out += "\\\""; break;
         case '\\': out += "\\\\"; break;
         case 8:    out += "\\b";  break;
         case 12:   out += "\\f";  break;
         case '\n': out += "\\n";  break;
         case '\r': out += "\\r";  break;
         case '\t': out += "\\t";  break;
         default:
            if(ch < 32)
               out += StringFormat("\\u%04x", (int)ch);
            else
               out += ShortToString(ch);
            break;
      }
   }
   return out;
}

//+------------------------------------------------------------------+
//| Helper: Format finite double safely for JSON                     |
//+------------------------------------------------------------------+
string FormatJsonDouble(const double val, const int digits = 8)
{
   if(!MathIsValidNumber(val))
      return "0";
   if(val == 0.0)
      return "0";

   string s = DoubleToString(val, digits);
   if(StringFind(s, ".") >= 0)
   {
      int end = StringLen(s) - 1;
      while(end > 0 && StringGetCharacter(s, end) == '0')
         end--;
      if(end > 0 && StringGetCharacter(s, end) == '.')
         end--;
      s = StringSubstr(s, 0, end + 1);
   }
   if(s == "-0" || s == "")
      return "0";
   return s;
}

//+------------------------------------------------------------------+
//| Helper: Format datetime as MT5 standard dot timestamp            |
//+------------------------------------------------------------------+
string FormatTimestamp(const datetime dt)
{
   if(dt <= 0)
      return "";
   return TimeToString(dt, TIME_DATE | TIME_SECONDS);
}

//+------------------------------------------------------------------+
//| Helper: Map ENUM_ACCOUNT_TRADE_MODE to lowercase string          |
//+------------------------------------------------------------------+
string TradeModeToString(const long mode)
{
   switch((int)mode)
   {
      case ACCOUNT_TRADE_MODE_REAL:    return "real";
      case ACCOUNT_TRADE_MODE_CONTEST: return "contest";
      case ACCOUNT_TRADE_MODE_DEMO:
      default:                         return "demo";
   }
}

//+------------------------------------------------------------------+
//| Helper: Map ENUM_DEAL_TYPE to lowercase string                   |
//+------------------------------------------------------------------+
string DealTypeToString(const long dtype)
{
   switch((int)dtype)
   {
      case DEAL_TYPE_BUY:                     return "buy";
      case DEAL_TYPE_SELL:                    return "sell";
      case DEAL_TYPE_BALANCE:                 return "balance";
      case DEAL_TYPE_CREDIT:                  return "credit";
      case DEAL_TYPE_CHARGE:                  return "charge";
      case DEAL_TYPE_CORRECTION:              return "correction";
      case DEAL_TYPE_BONUS:                   return "bonus";
      case DEAL_TYPE_COMMISSION:
      case DEAL_TYPE_COMMISSION_DAILY:
      case DEAL_TYPE_COMMISSION_MONTHLY:
      case DEAL_TYPE_COMMISSION_AGENT_DAILY:
      case DEAL_TYPE_COMMISSION_AGENT_MONTHLY:return "commission";
      case DEAL_TYPE_INTEREST:                return "interest";
      case DEAL_TYPE_BUY_CANCELED:
      case DEAL_TYPE_SELL_CANCELED:           return "canceled";
      default:                                return "other";
   }
}

//+------------------------------------------------------------------+
//| Helper: Map ENUM_DEAL_ENTRY to lowercase string                  |
//+------------------------------------------------------------------+
string DealEntryToString(const long entry)
{
   switch((int)entry)
   {
      case DEAL_ENTRY_IN:     return "in";
      case DEAL_ENTRY_OUT:    return "out";
      case DEAL_ENTRY_INOUT:  return "inout";
      case DEAL_ENTRY_OUT_BY: return "out_by";
      default:                return "in";
   }
}

//+------------------------------------------------------------------+
//| Helper: Minimal integer field parser for server JSON responses   |
//+------------------------------------------------------------------+
int ParseJsonIntField(const string json, const string fieldName, const int fallback = 0)
{
   string needle = "\"" + fieldName + "\"";
   int needleLen = StringLen(needle);
   int len = StringLen(json);
   int searchFrom = 0;

   while(searchFrom < len)
   {
      int pos = StringFind(json, needle, searchFrom);
      if(pos < 0)
         return fallback;

      int cur = pos + needleLen;
      while(cur < len)
      {
         ushort ws = StringGetCharacter(json, cur);
         if(ws == ' ' || ws == '\t' || ws == '\r' || ws == '\n')
            cur++;
         else
            break;
      }

      if(cur >= len || StringGetCharacter(json, cur) != ':')
      {
         searchFrom = pos + needleLen;
         continue;
      }

      cur++; // skip ':'
      while(cur < len)
      {
         ushort ws = StringGetCharacter(json, cur);
         if(ws == ' ' || ws == '\t' || ws == '\r' || ws == '\n')
            cur++;
         else
            break;
      }

      string numStr = "";
      while(cur < len)
      {
         ushort ch = StringGetCharacter(json, cur);
         if((ch >= '0' && ch <= '9') || (ch == '-' && numStr == ""))
         {
            numStr += ShortToString(ch);
            cur++;
         }
         else
            break;
      }

      if(numStr == "" || numStr == "-")
      {
         searchFrom = cur;
         continue;
      }
      return (int)StringToInteger(numStr);
   }
   return fallback;
}

//+------------------------------------------------------------------+
//| Build JSON for MT5 Account Snapshot                              |
//+------------------------------------------------------------------+
string BuildAccountJson()
{
   ulong  login      = (ulong)AccountInfoInteger(ACCOUNT_LOGIN);
   string name       = AccountInfoString(ACCOUNT_NAME);
   string company    = AccountInfoString(ACCOUNT_COMPANY);
   string server     = AccountInfoString(ACCOUNT_SERVER);
   string currency   = AccountInfoString(ACCOUNT_CURRENCY);
   long   leverage   = AccountInfoInteger(ACCOUNT_LEVERAGE);
   double balance    = AccountInfoDouble(ACCOUNT_BALANCE);
   double equity     = AccountInfoDouble(ACCOUNT_EQUITY);
   double margin     = AccountInfoDouble(ACCOUNT_MARGIN);
   double freeMargin = AccountInfoDouble(ACCOUNT_MARGIN_FREE);
   long   tradeMode  = AccountInfoInteger(ACCOUNT_TRADE_MODE);

   string json = "{";
   json += "\"login\":\""      + StringFormat("%I64u", login) + "\",";
   json += "\"name\":\""       + JsonEscape(name) + "\",";
   json += "\"company\":\""    + JsonEscape(company) + "\",";
   json += "\"server\":\""     + JsonEscape(server) + "\",";
   json += "\"currency\":\""   + JsonEscape(currency) + "\",";
   json += "\"leverage\":"     + IntegerToString(leverage) + ",";
   json += "\"balance\":"      + FormatJsonDouble(balance, 2) + ",";
   json += "\"equity\":"       + FormatJsonDouble(equity, 2) + ",";
   json += "\"margin\":"       + FormatJsonDouble(margin, 2) + ",";
   json += "\"freeMargin\":"   + FormatJsonDouble(freeMargin, 2) + ",";
   json += "\"tradeMode\":\""  + TradeModeToString(tradeMode) + "\"";
   json += "}";
   return json;
}

//+------------------------------------------------------------------+
//| Lookup cached entry commission/fee for a positionId              |
//+------------------------------------------------------------------+
void LookupPosCommFee(const PosCommFee &cache[], const int count, const long posId, double &outComm, double &outFee)
{
   outComm = 0.0;
   outFee  = 0.0;
   if(posId <= 0 || count <= 0)
      return;
   for(int i = 0; i < count; i++)
   {
      if(cache[i].posId == posId)
      {
         outComm = cache[i].commission;
         outFee  = cache[i].fee;
         return;
      }
   }
}

//+------------------------------------------------------------------+
//| Collect unique positive positionIds from currently open trades   |
//+------------------------------------------------------------------+
int CollectOpenPositionIds(long &outPosIds[])
{
   if(ArrayResize(outPosIds, 0) < 0)
      return -1;
   if(!InpSendOpenPositions)
      return 0;

   int total = PositionsTotal();
   if(total <= 0)
      return 0;

   if(ArrayResize(outPosIds, total) < 0)
      return -1;

   int count = 0;
   for(int i = 0; i < total; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0)
         continue;
      long posId = PositionGetInteger(POSITION_IDENTIFIER);
      if(posId <= 0)
         continue;
      bool dup = false;
      for(int j = 0; j < count; j++)
      {
         if(outPosIds[j] == posId)
         {
            dup = true;
            break;
         }
      }
      if(!dup)
      {
         outPosIds[count] = posId;
         count++;
      }
   }
   if(count < total)
   {
      if(ArrayResize(outPosIds, count) < 0)
         return -1;
   }
   return count;
}

//+------------------------------------------------------------------+
//| Accumulate entry commission/fee from currently selected history  |
//+------------------------------------------------------------------+
bool AddEntryCostsFromSelectedHistory(const long posId, PosCommFee &cache[], int &count)
{
   if(posId <= 0)
      return true;
   int total = HistoryDealsTotal();
   double comm = 0.0;
   double fee  = 0.0;
   bool foundEntry = false;

   for(int i = 0; i < total; i++)
   {
      ulong dticket = HistoryDealGetTicket(i);
      if(dticket == 0)
         continue;
      if(HistoryDealGetInteger(dticket, DEAL_ENTRY) == DEAL_ENTRY_IN)
      {
         comm += HistoryDealGetDouble(dticket, DEAL_COMMISSION);
         fee  += HistoryDealGetDouble(dticket, DEAL_FEE);
         foundEntry = true;
      }
   }

   if(!foundEntry)
      return true;

   for(int i = 0; i < count; i++)
   {
      if(cache[i].posId == posId)
      {
         cache[i].commission = comm;
         cache[i].fee        = fee;
         return true;
      }
   }

   if(ArrayResize(cache, count + 1, 32) < 0)
      return false;
   cache[count].posId      = posId;
   cache[count].commission = comm;
   cache[count].fee        = fee;
   count++;
   return true;
}

//+------------------------------------------------------------------+
//| Build JSON Array for Open Positions                              |
//+------------------------------------------------------------------+
string BuildPositionsJson(int &outCount, const PosCommFee &commCache[], const int commCount)
{
   outCount = 0;
   if(!InpSendOpenPositions)
      return "[]";

   int total = PositionsTotal();
   string json = "[";
   bool first = true;

   for(int i = 0; i < total; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0)
         continue;

      long     posId       = PositionGetInteger(POSITION_IDENTIFIER);
      string   symbol      = PositionGetString(POSITION_SYMBOL);
      long     ptype       = PositionGetInteger(POSITION_TYPE);
      double   volume      = PositionGetDouble(POSITION_VOLUME);
      double   openPrice   = PositionGetDouble(POSITION_PRICE_OPEN);
      double   currPrice   = PositionGetDouble(POSITION_PRICE_CURRENT);
      double   sl          = PositionGetDouble(POSITION_SL);
      double   tp          = PositionGetDouble(POSITION_TP);
      double   profit      = PositionGetDouble(POSITION_PROFIT);
      double   swap        = PositionGetDouble(POSITION_SWAP);
      datetime openTime    = (datetime)PositionGetInteger(POSITION_TIME);
      string   comment     = PositionGetString(POSITION_COMMENT);
      long     magic       = PositionGetInteger(POSITION_MAGIC);

      double entryComm = 0.0;
      double entryFee  = 0.0;
      LookupPosCommFee(commCache, commCount, posId, entryComm, entryFee);

      if(!first) json += ",";
      first = false;

      json += "{";
      json += "\"ticket\":\""       + StringFormat("%I64u", ticket) + "\",";
      json += "\"positionId\":\""   + FormatPositionId(posId) + "\",";
      json += "\"symbol\":\""       + JsonEscape(symbol) + "\",";
      json += "\"type\":\""         + ((ptype == POSITION_TYPE_SELL) ? "sell" : "buy") + "\",";
      json += "\"volume\":"         + FormatJsonDouble(volume, 4) + ",";
      json += "\"openPrice\":"      + FormatJsonDouble(openPrice, 8) + ",";
      json += "\"marketPrice\":"    + FormatJsonDouble(currPrice, 8) + ",";
      json += "\"sl\":"             + FormatJsonDouble(sl, 8) + ",";
      json += "\"tp\":"             + FormatJsonDouble(tp, 8) + ",";
      json += "\"profit\":"         + FormatJsonDouble(profit, 2) + ",";
      json += "\"swap\":"           + FormatJsonDouble(swap, 2) + ",";
      json += "\"commission\":"     + FormatJsonDouble(entryComm, 2) + ",";
      json += "\"fee\":"            + FormatJsonDouble(entryFee, 2) + ",";
      json += "\"openTime\":\""     + FormatTimestamp(openTime) + "\",";
      json += "\"comment\":\""      + JsonEscape(comment) + "\",";
      json += "\"magic\":"          + IntegerToString(magic);
      json += "}";
      outCount++;
   }

   json += "]";
   return json;
}

//+------------------------------------------------------------------+
//| Sort OrderSlTp cache by ticket (quicksort) for fast lookups      |
//+------------------------------------------------------------------+
void SortOrderCache(OrderSlTp &arr[], const int left, const int right)
{
   int i = left;
   int j = right;
   ulong pivot = arr[(left + right) / 2].ticket;

   while(i <= j)
   {
      while(arr[i].ticket < pivot) i++;
      while(arr[j].ticket > pivot) j--;
      if(i <= j)
      {
         OrderSlTp tmp = arr[i];
         arr[i] = arr[j];
         arr[j] = tmp;
         i++;
         j--;
      }
   }
   if(left < j)  SortOrderCache(arr, left, j);
   if(i < right) SortOrderCache(arr, i, right);
}

//+------------------------------------------------------------------+
//| Sort and deduplicate OrderSlTp cache by ticket                   |
//+------------------------------------------------------------------+
int DedupeOrderCache(OrderSlTp &cache[], const int count)
{
   if(count <= 1)
      return count;
   SortOrderCache(cache, 0, count - 1);
   int writeIdx = 1;
   for(int i = 1; i < count; i++)
   {
      if(cache[i].ticket != cache[writeIdx - 1].ticket)
      {
         if(writeIdx != i)
            cache[writeIdx] = cache[i];
         writeIdx++;
      }
   }
   if(writeIdx < count)
   {
      if(ArrayResize(cache, writeIdx) < 0)
         return -1;
   }
   return writeIdx;
}

//+------------------------------------------------------------------+
//| Binary search OrderSlTp cache by order ticket                    |
//+------------------------------------------------------------------+
bool LookupOrderSlTp(const OrderSlTp &arr[], const int count, const ulong ticket, double &outSl, double &outTp)
{
   outSl = 0.0;
   outTp = 0.0;
   if(ticket == 0 || count <= 0)
      return false;

   int lo = 0;
   int hi = count - 1;
   while(lo <= hi)
   {
      int mid = (lo + hi) / 2;
      if(arr[mid].ticket == ticket)
      {
         outSl = arr[mid].sl;
         outTp = arr[mid].tp;
         return true;
      }
      if(arr[mid].ticket < ticket)
         lo = mid + 1;
      else
         hi = mid - 1;
   }
   return false;
}

//+------------------------------------------------------------------+
//| Append order SL/TP entries from currently selected history       |
//+------------------------------------------------------------------+
bool AppendOrderSlTpCache(OrderSlTp &cache[], int &count)
{
   int totalOrders = HistoryOrdersTotal();
   if(totalOrders <= 0)
      return true;

   int cap = ArraySize(cache);
   if(count + totalOrders > cap)
   {
      if(ArrayResize(cache, count + totalOrders, 256) < 0)
      {
         Print("[TradeZellaBridge] ERROR: ArrayResize failed for order SL/TP cache.");
         return false;
      }
   }

   for(int i = 0; i < totalOrders; i++)
   {
      ulong orderTicket = HistoryOrderGetTicket(i);
      if(orderTicket == 0)
         continue;
      double sl = HistoryOrderGetDouble(orderTicket, ORDER_SL);
      double tp = HistoryOrderGetDouble(orderTicket, ORDER_TP);
      if(sl > 0.0 || tp > 0.0)
      {
         cache[count].ticket = orderTicket;
         cache[count].sl     = sl;
         cache[count].tp     = tp;
         count++;
      }
   }
   return true;
}

//+------------------------------------------------------------------+
//| Build order SL/TP lookup cache from currently selected history   |
//+------------------------------------------------------------------+
int BuildOrderSlTpCache(OrderSlTp &cache[])
{
   int totalOrders = HistoryOrdersTotal();
   if(totalOrders <= 0)
   {
      if(ArrayResize(cache, 0) < 0)
      {
         Print("[TradeZellaBridge] ERROR: ArrayResize(cache, 0) failed.");
         return -1;
      }
      return 0;
   }

   if(ArrayResize(cache, totalOrders) < 0)
   {
      Print("[TradeZellaBridge] ERROR: ArrayResize(cache, ", totalOrders, ") failed.");
      return -1;
   }

   int count = 0;
   for(int i = 0; i < totalOrders; i++)
   {
      ulong orderTicket = HistoryOrderGetTicket(i);
      if(orderTicket == 0)
         continue;
      double sl = HistoryOrderGetDouble(orderTicket, ORDER_SL);
      double tp = HistoryOrderGetDouble(orderTicket, ORDER_TP);
      if(sl > 0.0 || tp > 0.0)
      {
         cache[count].ticket = orderTicket;
         cache[count].sl     = sl;
         cache[count].tp     = tp;
         count++;
      }
   }

   if(count < totalOrders)
   {
      if(ArrayResize(cache, count) < 0)
      {
         Print("[TradeZellaBridge] ERROR: ArrayResize shrink failed for order SL/TP cache.");
         return -1;
      }
   }
   if(count > 1)
      SortOrderCache(cache, 0, count - 1);
   return count;
}

//+------------------------------------------------------------------+
//| Sort DealRef array by ticket for fast deduplication              |
//+------------------------------------------------------------------+
void SortDealRefsByTicket(DealRef &arr[], const int left, const int right)
{
   int i = left;
   int j = right;
   ulong pivot = arr[(left + right) / 2].ticket;

   while(i <= j)
   {
      while(arr[i].ticket < pivot) i++;
      while(arr[j].ticket > pivot) j--;
      if(i <= j)
      {
         DealRef tmp = arr[i];
         arr[i] = arr[j];
         arr[j] = tmp;
         i++;
         j--;
      }
   }
   if(left < j)  SortDealRefsByTicket(arr, left, j);
   if(i < right) SortDealRefsByTicket(arr, i, right);
}

//+------------------------------------------------------------------+
//| Compare two DealRef entries to group positive positionIds first  |
//+------------------------------------------------------------------+
int CompareDealRefForBatching(const DealRef &a, const DealRef &b)
{
   bool aHasPos = (a.posId > 0);
   bool bHasPos = (b.posId > 0);
   if(aHasPos && !bHasPos) return -1;
   if(!aHasPos && bHasPos) return 1;
   if(aHasPos && bHasPos && a.posId != b.posId)
      return (a.posId < b.posId) ? -1 : 1;
   if(a.time != b.time)
      return (a.time < b.time) ? -1 : 1;
   if(a.ticket != b.ticket)
      return (a.ticket < b.ticket) ? -1 : 1;
   return 0;
}

//+------------------------------------------------------------------+
//| Sort DealRef array by (hasPos, posId, time, ticket)              |
//+------------------------------------------------------------------+
void SortDealRefsForBatching(DealRef &arr[], const int left, const int right)
{
   int i = left;
   int j = right;
   DealRef pivot = arr[(left + right) / 2];

   while(i <= j)
   {
      while(CompareDealRefForBatching(arr[i], pivot) < 0) i++;
      while(CompareDealRefForBatching(arr[j], pivot) > 0) j--;
      if(i <= j)
      {
         DealRef tmp = arr[i];
         arr[i] = arr[j];
         arr[j] = tmp;
         i++;
         j--;
      }
   }
   if(left < j)  SortDealRefsForBatching(arr, left, j);
   if(i < right) SortDealRefsForBatching(arr, i, right);
}

//+------------------------------------------------------------------+
//| Deduplicate DealRef array by ticket                              |
//+------------------------------------------------------------------+
int DedupeDealRefs(DealRef &arr[], const int count)
{
   if(count <= 1)
      return count;
   SortDealRefsByTicket(arr, 0, count - 1);
   int writeIdx = 1;
   for(int i = 1; i < count; i++)
   {
      if(arr[i].ticket != arr[writeIdx - 1].ticket)
      {
         if(writeIdx != i)
            arr[writeIdx] = arr[i];
         writeIdx++;
      }
   }
   if(writeIdx < count)
   {
      if(ArrayResize(arr, writeIdx) < 0)
         return -1;
   }
   return writeIdx;
}

//+------------------------------------------------------------------+
//| Append deals from currently selected history into DealRef array  |
//+------------------------------------------------------------------+
bool AppendDealsFromSelectedHistory(DealRef &refs[], int &count)
{
   int total = HistoryDealsTotal();
   if(total <= 0)
      return true;
   int cap = ArraySize(refs);
   if(count + total > cap)
   {
      if(ArrayResize(refs, count + total, 256) < 0)
         return false;
   }
   for(int i = 0; i < total; i++)
   {
      ulong ticket = HistoryDealGetTicket(i);
      if(ticket == 0)
         continue;
      refs[count].ticket = ticket;
      refs[count].posId  = HistoryDealGetInteger(ticket, DEAL_POSITION_ID);
      refs[count].time   = (datetime)HistoryDealGetInteger(ticket, DEAL_TIME);
      count++;
   }
   return true;
}

//+------------------------------------------------------------------+
//| Sort long array ascending                                        |
//+------------------------------------------------------------------+
void SortLongs(long &arr[], const int left, const int right)
{
   int i = left;
   int j = right;
   long pivot = arr[(left + right) / 2];

   while(i <= j)
   {
      while(arr[i] < pivot) i++;
      while(arr[j] > pivot) j--;
      if(i <= j)
      {
         long tmp = arr[i];
         arr[i] = arr[j];
         arr[j] = tmp;
         i++;
         j--;
      }
   }
   if(left < j)  SortLongs(arr, left, j);
   if(i < right) SortLongs(arr, i, right);
}

//+------------------------------------------------------------------+
//| Serialize a single selected history deal to JSON                 |
//+------------------------------------------------------------------+
string BuildSingleDealJson(const ulong dealTicket, const OrderSlTp &orderCache[], const int cacheCount)
{
   ulong    orderTicket = (ulong)HistoryDealGetInteger(dealTicket, DEAL_ORDER);
   long     posId       = HistoryDealGetInteger(dealTicket, DEAL_POSITION_ID);
   string   symbol      = HistoryDealGetString(dealTicket, DEAL_SYMBOL);
   long     dtype       = HistoryDealGetInteger(dealTicket, DEAL_TYPE);
   long     entry       = HistoryDealGetInteger(dealTicket, DEAL_ENTRY);
   double   volume      = HistoryDealGetDouble(dealTicket, DEAL_VOLUME);
   double   price       = HistoryDealGetDouble(dealTicket, DEAL_PRICE);
   double   profit      = HistoryDealGetDouble(dealTicket, DEAL_PROFIT);
   double   commission  = HistoryDealGetDouble(dealTicket, DEAL_COMMISSION);
   double   fee         = HistoryDealGetDouble(dealTicket, DEAL_FEE);
   double   swap        = HistoryDealGetDouble(dealTicket, DEAL_SWAP);
   datetime dealTime    = (datetime)HistoryDealGetInteger(dealTicket, DEAL_TIME);
   string   comment     = HistoryDealGetString(dealTicket, DEAL_COMMENT);
   long     magic       = HistoryDealGetInteger(dealTicket, DEAL_MAGIC);

   double sl = 0.0;
   double tp = 0.0;
   LookupOrderSlTp(orderCache, cacheCount, orderTicket, sl, tp);

   string json = "{";
   json += "\"deal\":\""        + StringFormat("%I64u", dealTicket) + "\",";
   json += "\"ticket\":\""      + StringFormat("%I64u", dealTicket) + "\",";
   json += "\"order\":\""       + StringFormat("%I64u", orderTicket) + "\",";
   json += "\"positionId\":\""  + FormatPositionId(posId) + "\",";
   json += "\"symbol\":\""      + JsonEscape(symbol) + "\",";
   json += "\"type\":\""        + DealTypeToString(dtype) + "\",";
   json += "\"direction\":\""   + DealEntryToString(entry) + "\",";
   json += "\"volume\":"        + FormatJsonDouble(volume, 4) + ",";
   json += "\"price\":"         + FormatJsonDouble(price, 8) + ",";
   json += "\"sl\":"            + FormatJsonDouble(sl, 8) + ",";
   json += "\"tp\":"            + FormatJsonDouble(tp, 8) + ",";
   json += "\"profit\":"        + FormatJsonDouble(profit, 2) + ",";
   json += "\"commission\":"    + FormatJsonDouble(commission, 2) + ",";
   json += "\"fee\":"           + FormatJsonDouble(fee, 2) + ",";
   json += "\"swap\":"          + FormatJsonDouble(swap, 2) + ",";
   json += "\"time\":\""        + FormatTimestamp(dealTime) + "\",";
   json += "\"comment\":\""     + JsonEscape(comment) + "\",";
   json += "\"magic\":"         + IntegerToString(magic);
   json += "}";
   return json;
}

//+------------------------------------------------------------------+
//| Send JSON payload via native WebRequest()                        |
//+------------------------------------------------------------------+
bool SendPayload(const string jsonPayload, const int dealsInBatch, const bool isFinalBatch,
                 int &outImported, int &outUpdated, int &outSkipped)
{
   outImported = 0;
   outUpdated  = 0;
   outSkipped  = 0;

   uchar postData[];
   int encodedLen = StringToCharArray(jsonPayload, postData, 0, WHOLE_ARRAY, CP_UTF8);
   if(encodedLen <= 0)
   {
      g_lastErrorText = "UTF-8 payload encoding failed";
      Print("[TradeZellaBridge] ERROR: ", g_lastErrorText);
      return false;
   }
   // Strip trailing null byte added by StringToCharArray(..., WHOLE_ARRAY)
   if(postData[encodedLen - 1] == 0)
   {
      if(ArrayResize(postData, encodedLen - 1) < 0)
      {
         g_lastErrorText = "Failed to trim JSON payload buffer";
         Print("[TradeZellaBridge] ERROR: ", g_lastErrorText);
         return false;
      }
   }

   string headers = "Content-Type: application/json\r\nX-MT5-Key: " + g_apiKey + "\r\n";
   uchar  resultData[];
   string resultHeaders = "";

   ResetLastError();
   int httpCode = WebRequest("POST", g_serverUrl, headers, 10000, postData, resultData, resultHeaders);
   g_lastHttpCode = httpCode;

   if(httpCode == -1)
   {
      int err = GetLastError();
      g_consecutiveErrs++;
      if(err == 4014)
      {
         string origin = ExtractOrigin(g_serverUrl);
         g_lastErrorText = "Error 4014: URL not whitelisted in MT5";
         Print("[TradeZellaBridge] ERROR 4014: WebRequest is not allowed for ", g_serverUrl);
         Print("[TradeZellaBridge] FIX: Open MT5 -> Tools -> Options -> Expert Advisors");
         Print("[TradeZellaBridge]      Check 'Allow WebRequest for listed URL' and add: ", origin);
      }
      else if(err == 5200 || err == 5201 || err == 5203)
      {
         g_lastErrorText = "Network/HTTP error " + IntegerToString(err) + " connecting to server";
         Print("[TradeZellaBridge] ERROR ", err, ": Cannot reach ", g_serverUrl, ". Check server is running.");
      }
      else if(err == 4006)
      {
         g_lastErrorText = "Error 4006: Invalid WebRequest URL or headers";
         Print("[TradeZellaBridge] ERROR 4006: Check InpServerUrl format: ", g_serverUrl);
      }
      else
      {
         g_lastErrorText = "WebRequest failed (err=" + IntegerToString(err) + ")";
         Print("[TradeZellaBridge] ERROR: WebRequest failed with code ", err, " URL=", g_serverUrl);
      }
      g_status = "Error (" + IntegerToString(err) + ")";
      UpdateDashboard();
      return false;
   }

   string responseText = "";
   if(ArraySize(resultData) > 0)
      responseText = CharArrayToString(resultData, 0, WHOLE_ARRAY, CP_UTF8);

   if(httpCode >= 200 && httpCode < 300)
   {
      outImported       = ParseJsonIntField(responseText, "imported", 0);
      outUpdated        = ParseJsonIntField(responseText, "updated", 0);
      outSkipped        = ParseJsonIntField(responseText, "skipped", 0);
      g_lastErrorText   = "";
      g_lastSyncTime    = TimeLocal();
      g_lastSyncTick    = GetTickCount64();
      g_lastImported    = outImported;
      g_lastUpdated     = outUpdated;
      g_lastSkipped     = outSkipped;
      g_status          = "Connected (HTTP " + IntegerToString(httpCode) + ")";

      if(InpDebugLog || (dealsInBatch > 0 && isFinalBatch) || outImported > 0 || outUpdated > 0)
      {
         Print("[TradeZellaBridge] Sync OK (HTTP ", httpCode, ") batchDeals=", dealsInBatch,
               " imported=", outImported, " updated=", outUpdated,
               " skipped=", outSkipped, " openPos=", g_lastOpenCount,
               " final=", (isFinalBatch ? "true" : "false"));
      }
      UpdateDashboard();
      return true;
   }

   g_consecutiveErrs++;
   if(httpCode == 401 || httpCode == 403)
   {
      g_lastErrorText = "Unauthorized (HTTP " + IntegerToString(httpCode) + ") — check InpApiKey";
      g_status = "Auth Error (" + IntegerToString(httpCode) + ")";
   }
   else
   {
      g_lastErrorText = "Server returned HTTP " + IntegerToString(httpCode);
      g_status = "HTTP Error " + IntegerToString(httpCode);
   }

   string snippet = StringLen(responseText) > 240 ? StringSubstr(responseText, 0, 240) + "..." : responseText;
   Print("[TradeZellaBridge] ERROR: HTTP ", httpCode, " from ", g_serverUrl, " | Response: ", snippet);
   UpdateDashboard();
   return false;
}

//+------------------------------------------------------------------+
//| Synchronize account, open positions, and chunked deal history    |
//+------------------------------------------------------------------+
bool SyncHistory(const int lookbackDays, const bool includeHistoryDeals, const string reason)
{
   if(g_isSyncing)
      return false;

   RefreshConfigStrings();
   if(StringLen(g_apiKey) == 0)
   {
      g_status = "Config Needed: Set InpApiKey";
      g_lastErrorText = "Open EA Inputs (F7) and paste your TradeZella MT5 Sync API Key";
      UpdateDashboard();
      return false;
   }

   if(StringLen(g_serverUrl) == 0)
   {
      g_status = "Config Needed: Set InpServerUrl";
      g_lastErrorText = "Open EA Inputs (F7) and set InpServerUrl";
      UpdateDashboard();
      return false;
   }

   long login = AccountInfoInteger(ACCOUNT_LOGIN);
   if(login <= 0 || !TerminalInfoInteger(TERMINAL_CONNECTED))
   {
      g_status = (login <= 0) ? "Waiting for MT5 login..." : "Terminal disconnected";
      g_lastErrorText = (login <= 0) ? "Log in to an MT5 account to sync" : "Waiting for broker server connection";
      UpdateDashboard();
      return false;
   }

   g_isSyncing = true;
   g_status    = "Syncing (" + reason + ")...";
   UpdateDashboard();

   string accountJson = BuildAccountJson();
   bool   allOk       = true;
   int    batchSize   = MathMax(1, MathMin(500, InpBatchSize));

   long openPosIds[];
   int openPosIdCount = CollectOpenPositionIds(openPosIds);
   if(openPosIdCount < 0)
   {
      g_lastErrorText = "Failed to allocate open position list";
      g_status = "Memory Error";
      g_isSyncing = false;
      UpdateDashboard();
      return false;
   }

   PosCommFee commCache[];
   int commCount = 0;

   if(!includeHistoryDeals)
   {
      for(int i = 0; i < openPosIdCount; i++)
      {
         if(HistorySelectByPosition(openPosIds[i]))
         {
            if(!AddEntryCostsFromSelectedHistory(openPosIds[i], commCache, commCount))
               Print("[TradeZellaBridge] WARNING: Could not cache entry costs for position ", openPosIds[i]);
         }
      }

      int openCount = 0;
      string positionsJson = BuildPositionsJson(openCount, commCache, commCount);
      g_lastOpenCount = openCount;

      string payload = "{";
      payload += "\"source\":\"ea\",";
      payload += "\"isFinalBatch\":true,";
      payload += "\"account\":" + accountJson + ",";
      payload += "\"positions\":" + positionsJson + ",";
      payload += "\"deals\":[]";
      payload += "}";

      int imp = 0, upd = 0, skp = 0;
      allOk = SendPayload(payload, 0, true, imp, upd, skp);
      if(allOk)
         g_consecutiveErrs = 0;
      g_isSyncing = false;
      UpdateDashboard();
      return allOk;
   }

   datetime serverNow = GetServerNow();
   datetime fromTime = 0;
   if(lookbackDays > 0)
      fromTime = (datetime)((long)serverNow - (long)lookbackDays * 86400);
   // Add +1 day buffer using TimeTradeServer() so broker timezone shifts / weekends never drop deals
   datetime toTime = (datetime)((long)serverNow + 86400);

   if(!HistorySelect(fromTime, toTime))
   {
      g_consecutiveErrs++;
      g_lastErrorText = "HistorySelect() failed (err=" + IntegerToString(GetLastError()) + ")";
      g_status = "History Error";
      Print("[TradeZellaBridge] ERROR: ", g_lastErrorText);
      g_isSyncing = false;
      UpdateDashboard();
      return false;
   }

   // Build order SL/TP lookup cache from initial range
   OrderSlTp orderCache[];
   int cacheCount = BuildOrderSlTpCache(orderCache);
   if(cacheCount < 0)
   {
      g_lastErrorText = "Order SL/TP cache allocation failed";
      g_status = "Memory Error";
      g_isSyncing = false;
      UpdateDashboard();
      return false;
   }

   DealRef dealRefs[];
   int validDeals = 0;
   if(!AppendDealsFromSelectedHistory(dealRefs, validDeals))
   {
      g_lastErrorText = "Deal buffer allocation failed";
      g_status = "Memory Error";
      g_isSyncing = false;
      UpdateDashboard();
      return false;
   }

   // Collect unique positive positionIds to expand full history (avoids orphan out deals for trades held > 7d)
   long expandIds[];
   int expandCount = 0;
   if(lookbackDays > 0)
   {
      int maxExpand = validDeals + openPosIdCount;
      if(maxExpand > 0)
      {
         if(ArrayResize(expandIds, maxExpand) < 0)
         {
            g_lastErrorText = "Position expansion list allocation failed";
            g_status = "Memory Error";
            g_isSyncing = false;
            UpdateDashboard();
            return false;
         }
         for(int i = 0; i < validDeals; i++)
         {
            if(dealRefs[i].posId > 0)
               expandIds[expandCount++] = dealRefs[i].posId;
         }
         for(int i = 0; i < openPosIdCount; i++)
         {
            if(openPosIds[i] > 0)
               expandIds[expandCount++] = openPosIds[i];
         }
      }
   }
   else if(openPosIdCount > 0)
   {
      if(ArrayResize(expandIds, openPosIdCount) < 0)
      {
         g_lastErrorText = "Open position cost list allocation failed";
         g_status = "Memory Error";
         g_isSyncing = false;
         UpdateDashboard();
         return false;
      }
      for(int i = 0; i < openPosIdCount; i++)
      {
         if(openPosIds[i] > 0)
            expandIds[expandCount++] = openPosIds[i];
      }
   }

   if(expandCount > 0)
   {
      if(expandCount > 1)
         SortLongs(expandIds, 0, expandCount - 1);

      long prevPid = -1;
      for(int i = 0; i < expandCount; i++)
      {
         long pid = expandIds[i];
         if(pid <= 0 || pid == prevPid)
            continue;
         prevPid = pid;

         if(HistorySelectByPosition(pid))
         {
            if(!AddEntryCostsFromSelectedHistory(pid, commCache, commCount))
               Print("[TradeZellaBridge] WARNING: Could not cache entry costs for position ", pid);

            if(lookbackDays > 0)
            {
               if(!AppendDealsFromSelectedHistory(dealRefs, validDeals))
               {
                  g_lastErrorText = "Deal expansion buffer allocation failed";
                  g_status = "Memory Error";
                  g_isSyncing = false;
                  UpdateDashboard();
                  return false;
               }
               if(!AppendOrderSlTpCache(orderCache, cacheCount))
               {
                  g_lastErrorText = "Order SL/TP expansion buffer allocation failed";
                  g_status = "Memory Error";
                  g_isSyncing = false;
                  UpdateDashboard();
                  return false;
               }
            }
         }
      }
   }

   if(cacheCount > 1)
   {
      cacheCount = DedupeOrderCache(orderCache, cacheCount);
      if(cacheCount < 0)
      {
         g_lastErrorText = "Order SL/TP deduplication failed";
         g_status = "Memory Error";
         g_isSyncing = false;
         UpdateDashboard();
         return false;
      }
   }

   if(validDeals > 1)
   {
      validDeals = DedupeDealRefs(dealRefs, validDeals);
      if(validDeals < 0)
      {
         g_lastErrorText = "Deal deduplication failed";
         g_status = "Memory Error";
         g_isSyncing = false;
         UpdateDashboard();
         return false;
      }
      SortDealRefsForBatching(dealRefs, 0, validDeals - 1);
   }

   // Build open positions JSON after entry commission/fee cache is populated
   int openCount = 0;
   string positionsJson = BuildPositionsJson(openCount, commCache, commCount);
   g_lastOpenCount = openCount;

   if(InpDebugLog)
      Print("[TradeZellaBridge] Starting ", reason, " sync: deals=", validDeals,
            " cachedOrderSlTp=", cacheCount, " openPos=", openCount, " batchSize=", batchSize);

   // Even when there are 0 historical deals, send one heartbeat/positions batch
   if(validDeals == 0)
   {
      string payload = "{";
      payload += "\"source\":\"ea\",";
      payload += "\"isFinalBatch\":true,";
      payload += "\"account\":" + accountJson + ",";
      payload += "\"positions\":" + positionsJson + ",";
      payload += "\"deals\":[]";
      payload += "}";

      int imp = 0, upd = 0, skp = 0;
      allOk = SendPayload(payload, 0, true, imp, upd, skp);
      if(allOk)
         g_consecutiveErrs = 0;
      g_isSyncing = false;
      UpdateDashboard();
      return allOk;
   }

   // Group deals by positionId before batch chunking (never split a position across HTTP requests)
   int sentCount     = 0;
   int totalImported = 0;
   int totalUpdated  = 0;
   int totalSkipped  = 0;
   int cursor        = 0;

   while(cursor < validDeals)
   {
      int batchStart = cursor;
      int batchEnd   = cursor;

      while(batchEnd < validDeals)
      {
         long curPosId = dealRefs[batchEnd].posId;
         int groupEnd  = batchEnd + 1;
         if(curPosId > 0)
         {
            while(groupEnd < validDeals && dealRefs[groupEnd].posId == curPosId)
               groupEnd++;
         }

         int currentLen = batchEnd - batchStart;
         int groupLen   = groupEnd - batchEnd;

         if(currentLen > 0 && (currentLen + groupLen) > batchSize)
            break;

         batchEnd = groupEnd;
         if((batchEnd - batchStart) >= batchSize)
            break;
      }

      bool isFinal = (batchEnd >= validDeals);
      string dealsJson = "[";
      bool first = true;
      int batchDeals = 0;

      for(int idx = batchStart; idx < batchEnd; idx++)
      {
         ulong dticket = dealRefs[idx].ticket;
         if(!HistoryDealSelect(dticket))
            continue;
         if(!first) dealsJson += ",";
         first = false;
         dealsJson += BuildSingleDealJson(dticket, orderCache, cacheCount);
         batchDeals++;
      }
      dealsJson += "]";

      string payload = "{";
      payload += "\"source\":\"ea\",";
      payload += "\"isFinalBatch\":" + (isFinal ? "true" : "false") + ",";
      payload += "\"account\":" + accountJson + ",";
      payload += "\"positions\":" + (isFinal ? positionsJson : "[]") + ",";
      payload += "\"deals\":" + dealsJson;
      payload += "}";

      int imp = 0, upd = 0, skp = 0;
      if(!SendPayload(payload, batchDeals, isFinal, imp, upd, skp))
      {
         allOk = false;
         break;
      }

      totalImported += imp;
      totalUpdated  += upd;
      totalSkipped  += skp;
      sentCount     += batchDeals;
      cursor         = batchEnd;
   }

   if(allOk)
   {
      g_consecutiveErrs = 0;
      g_lastImported    = totalImported;
      g_lastUpdated     = totalUpdated;
      g_lastSkipped     = totalSkipped;
      if(reason == "initial" || reason == "initial-retry")
         g_totalDealsSent = sentCount;
      else
         g_totalDealsSent = MathMax(g_totalDealsSent, sentCount);
   }

   g_isSyncing = false;
   UpdateDashboard();
   return allOk;
}

//+------------------------------------------------------------------+
//| Update tiny status dashboard comment on the MT5 chart            |
//+------------------------------------------------------------------+
void UpdateDashboard()
{
   string lastSyncStr = (g_lastSyncTime > 0) ? TimeToString(g_lastSyncTime, TIME_DATE | TIME_SECONDS) : "Never";
   string lines = "";
   lines += "=== TradeZella Pro MT5 Bridge v1.00 ===\n";
   lines += "Status         : " + g_status + "\n";
   lines += "Server URL     : " + g_serverUrl + "\n";
   lines += "API Key        : " + MaskApiKey(g_apiKey) + "\n";
   lines += "Account Login  : " + StringFormat("%I64u", (ulong)AccountInfoInteger(ACCOUNT_LOGIN)) +
            " (" + TradeModeToString(AccountInfoInteger(ACCOUNT_TRADE_MODE)) + ")\n";
   lines += "Last Sync Time : " + lastSyncStr + "\n";
   lines += "Deals Synced   : " + IntegerToString(g_totalDealsSent) +
            " (last +" + IntegerToString(g_lastImported) +
            " / upd " + IntegerToString(g_lastUpdated) +
            " / skip " + IntegerToString(g_lastSkipped) + ")\n";
   lines += "Open Positions : " + IntegerToString(g_lastOpenCount) + "\n";
   lines += "Sync Interval  : " + IntegerToString(MathMax(1, InpSyncIntervalSec)) + "s | Lookback: " +
            (InpLookbackDays <= 0 ? "ALL" : IntegerToString(InpLookbackDays) + "d");

   if(StringLen(g_lastErrorText) > 0)
      lines += "\nLast Error     : " + g_lastErrorText;

   Comment(lines);
}

//+------------------------------------------------------------------+
//| Expert initialization function                                   |
//+------------------------------------------------------------------+
int OnInit()
{
   RefreshConfigStrings();
   if(StringLen(g_serverUrl) == 0)
   {
      Print("[TradeZellaBridge] ERROR: InpServerUrl cannot be empty.");
      return(INIT_PARAMETERS_INCORRECT);
   }

   int intervalSec = MathMax(1, InpSyncIntervalSec);
   EventSetTimer(1); // 1s tick enables fast debounced deal sync + exact interval tracking

   Print("[TradeZellaBridge] Initialized v1.00 | URL=", g_serverUrl,
         " | Interval=", intervalSec, "s | Lookback=", InpLookbackDays, "d",
         " | BatchSize=", MathMax(1, MathMin(500, InpBatchSize)));

   if(StringLen(g_apiKey) == 0)
   {
      g_status = "Config Needed: Set InpApiKey";
      g_lastErrorText = "Paste your MT5 Sync API Key in EA Inputs (F7)";
      Print("[TradeZellaBridge] WARNING: InpApiKey is empty. Open EA Inputs (F7) and paste your TradeZella Sync Key.");
      UpdateDashboard();
      return(INIT_SUCCEEDED);
   }

   // Full initial history + open positions sync
   g_initialDone   = SyncHistory(InpLookbackDays, true, "initial");
   g_lastTimerSync = GetTickCount64();

   return(INIT_SUCCEEDED);
}

//+------------------------------------------------------------------+
//| Expert deinitialization function                                 |
//+------------------------------------------------------------------+
void OnDeinit(const int reason)
{
   EventKillTimer();
   Comment("");
   Print("[TradeZellaBridge] Stopped (reason=", reason, ").");
}

//+------------------------------------------------------------------+
//| Periodic heartbeat, open positions, and debounced event flush    |
//+------------------------------------------------------------------+
void OnTimer()
{
   RefreshConfigStrings();
   if(StringLen(g_apiKey) == 0)
      return;

   ulong nowTick = GetTickCount64();

   // Retry initial history sync if startup failed (with capped exponential backoff)
   if(!g_initialDone)
   {
      ulong retryWaitMs = (g_consecutiveErrs > 0) ? GetRetryBackoffMs() : 5000;
      if(nowTick - g_lastTimerSync >= retryWaitMs)
      {
         g_lastTimerSync = nowTick;
         g_initialDone   = SyncHistory(InpLookbackDays, true, "initial-retry");
      }
      return;
   }

   // Flush pending real-time deal event after debounce; retain g_pendingSync on failure with backoff
   if(g_pendingSync && (nowTick - g_lastEventTick >= 1500))
   {
      ulong retryWaitMs = GetRetryBackoffMs();
      if(g_consecutiveErrs == 0 || (nowTick - g_lastTimerSync >= retryWaitMs))
      {
         g_lastTimerSync = nowTick;
         if(SyncHistory(7, true, "deal-event"))
            g_pendingSync = false;
         else
            g_pendingSync = true;
      }
      return;
   }

   // Periodic heartbeat + live open positions sync (respects backoff after failures)
   ulong intervalMs = (ulong)MathMax(1, InpSyncIntervalSec) * 1000;
   ulong waitMs     = (g_consecutiveErrs > 0) ? MathMax(intervalMs, GetRetryBackoffMs()) : intervalMs;
   if(nowTick - g_lastTimerSync >= waitMs)
   {
      g_lastTimerSync = nowTick;
      SyncHistory(0, false, "heartbeat");
   }
}

//+------------------------------------------------------------------+
//| Real-time sync trigger when new deals execute                    |
//+------------------------------------------------------------------+
void OnTradeTransaction(const MqlTradeTransaction &trans,
                        const MqlTradeRequest     &request,
                        const MqlTradeResult      &result)
{
   if(trans.type != TRADE_TRANSACTION_DEAL_ADD)
      return;

   RefreshConfigStrings();
   if(StringLen(g_apiKey) == 0)
      return;

   if(InpDebugLog)
      Print("[TradeZellaBridge] TRADE_TRANSACTION_DEAL_ADD ticket=", StringFormat("%I64u", trans.deal),
            " symbol=", trans.symbol, " type=", EnumToString(trans.deal_type));

   ulong nowTick = GetTickCount64();
   g_lastEventTick = nowTick;

   if(!g_initialDone)
   {
      g_pendingSync = true;
      return;
   }

   // Sync immediately if cooldown & error backoff elapsed; otherwise keep pending for OnTimer() flush
   ulong retryWaitMs = GetRetryBackoffMs();
   if(!g_isSyncing && (nowTick - g_lastSyncTick >= 2000) &&
      (g_consecutiveErrs == 0 || (nowTick - g_lastTimerSync >= retryWaitMs)))
   {
      g_lastTimerSync = nowTick;
      if(SyncHistory(7, true, "deal-live"))
         g_pendingSync = false;
      else
         g_pendingSync = true;
   }
   else
   {
      g_pendingSync = true;
   }
}
//+------------------------------------------------------------------+
