#!/usr/bin/env python3
"""
TradeZella Pro — MetaTrader 5 Local Python Sync Bridge (Windows).

Uses the official `MetaTrader5` Python package and Python stdlib only
(`urllib.request`, `json`, `argparse`, `datetime`, `time`, `os`, `sys`).
Zero extra HTTP dependencies required.

Usage:
    pip install MetaTrader5
    python mt5_local_sync.py --url http://127.0.0.1:8080/api/mt5/sync --key tz_mt5_...

Optional environment variables for headless/auto-login:
    MT5_LOGIN      Numeric MT5 account login
    MT5_PASSWORD   MT5 investor (read-only) password recommended
    MT5_SERVER     Broker server name (e.g. ICMarketsSC-Demo)
    MT5_PATH       Optional path to terminal64.exe
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import signal
import sys
import time
import urllib.error
import urllib.request
from typing import Any

# Graceful shutdown flag for Ctrl+C / SIGTERM
_RUNNING = True


def _handle_signal(signum: int, _frame: Any) -> None:
    global _RUNNING
    _RUNNING = False
    print(f"\n[mt5-bridge] Received signal {signum}, stopping cleanly...", flush=True)


def _import_mt5():
    """Import MetaTrader5 package with a friendly cross-platform error."""
    try:
        import MetaTrader5 as mt5  # type: ignore[import-not-found]
        return mt5
    except ImportError:
        print(
            "[mt5-bridge] ERROR: The 'MetaTrader5' Python package is not installed or unavailable on this OS.\n"
            "  • The official MetaTrader5 package only runs on 64-bit Windows with MetaTrader 5 Desktop installed.\n"
            "  • Install on Windows: pip install MetaTrader5\n"
            "  • On macOS/Linux (or VPS), use the TradeZellaBridge.mq5 Expert Advisor or upload an MT5 HTML/CSV report.",
            file=sys.stderr,
        )
        return None


def _format_timestamp(unix_seconds: int | float | None) -> str:
    """Format MT5 unix seconds into standard MT5 dot timestamp (YYYY.MM.DD HH:MM:SS)."""
    if not unix_seconds or unix_seconds <= 0:
        return ""
    return dt.datetime.fromtimestamp(float(unix_seconds), tz=dt.timezone.utc).strftime(
        "%Y.%m.%d %H:%M:%S"
    )


def _map_trade_mode(mt5: Any, mode: int | None) -> str:
    if mode == getattr(mt5, "ACCOUNT_TRADE_MODE_REAL", 2):
        return "real"
    if mode == getattr(mt5, "ACCOUNT_TRADE_MODE_CONTEST", 1):
        return "contest"
    return "demo"


def _map_deal_type(mt5: Any, dtype: int | None) -> str:
    mapping = {
        getattr(mt5, "DEAL_TYPE_BUY", 0): "buy",
        getattr(mt5, "DEAL_TYPE_SELL", 1): "sell",
        getattr(mt5, "DEAL_TYPE_BALANCE", 2): "balance",
        getattr(mt5, "DEAL_TYPE_CREDIT", 3): "credit",
        getattr(mt5, "DEAL_TYPE_CHARGE", 4): "charge",
        getattr(mt5, "DEAL_TYPE_CORRECTION", 5): "correction",
        getattr(mt5, "DEAL_TYPE_BONUS", 6): "bonus",
        getattr(mt5, "DEAL_TYPE_COMMISSION", 7): "commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_DAILY", 8): "commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_MONTHLY", 9): "commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_AGENT_DAILY", 10): "commission",
        getattr(mt5, "DEAL_TYPE_COMMISSION_AGENT_MONTHLY", 11): "commission",
        getattr(mt5, "DEAL_TYPE_INTEREST", 12): "interest",
        getattr(mt5, "DEAL_TYPE_BUY_CANCELED", 13): "canceled",
        getattr(mt5, "DEAL_TYPE_SELL_CANCELED", 14): "canceled",
    }
    return mapping.get(dtype, "other")


def _map_deal_entry(mt5: Any, entry: int | None) -> str:
    mapping = {
        getattr(mt5, "DEAL_ENTRY_IN", 0): "in",
        getattr(mt5, "DEAL_ENTRY_OUT", 1): "out",
        getattr(mt5, "DEAL_ENTRY_INOUT", 2): "inout",
        getattr(mt5, "DEAL_ENTRY_OUT_BY", 3): "out_by",
    }
    return mapping.get(entry, "in")


def _safe_float(value: Any, digits: int | None = None) -> float:
    try:
        num = float(value or 0.0)
        if num != num or num in (float("inf"), float("-inf")):
            return 0.0
        return round(num, digits) if digits is not None else num
    except (TypeError, ValueError):
        return 0.0


class AuthError(RuntimeError):
    """Raised on HTTP 401/403 authentication or authorization failures."""


class MT5IPCError(RuntimeError):
    """Raised when an MT5 terminal IPC call returns None."""


def _format_pos_id(value: Any) -> str:
    """Format MT5 position_id, returning '' instead of '0' when unset."""
    if value is None:
        return ""
    try:
        ival = int(value)
        return "" if ival <= 0 else str(ival)
    except (TypeError, ValueError):
        text = str(value).strip()
        return "" if text in ("", "0") else text


def init_mt5_terminal(mt5: Any, debug: bool = False) -> bool:
    """Initialize MT5 terminal using optional MT5_LOGIN/MT5_PASSWORD/MT5_SERVER env vars."""
    init_kwargs: dict[str, Any] = {}
    terminal_path = os.environ.get("MT5_PATH", "").strip()
    if terminal_path:
        init_kwargs["path"] = terminal_path

    raw_login = os.environ.get("MT5_LOGIN", "").strip()
    password = os.environ.get("MT5_PASSWORD", "")
    server = os.environ.get("MT5_SERVER", "").strip()

    if raw_login or password or server:
        if not (raw_login and password and server):
            print(
                "[mt5-bridge] ERROR: Partial MT5_LOGIN/MT5_PASSWORD/MT5_SERVER env vars set. "
                "Provide all three, or unset all three to attach to the already logged-in terminal.",
                file=sys.stderr,
            )
            return False
        try:
            init_kwargs["login"] = int(raw_login)
            init_kwargs["password"] = password
            init_kwargs["server"] = server
        except ValueError:
            print(
                "[mt5-bridge] ERROR: MT5_LOGIN must be numeric (got invalid value).",
                file=sys.stderr,
            )
            return False

    if debug:
        safe_keys = {k: ("***" if k == "password" else v) for k, v in init_kwargs.items()}
        print(f"[mt5-bridge] Calling mt5.initialize({safe_keys})", flush=True)

    if not mt5.initialize(**init_kwargs):
        err = mt5.last_error()
        print(
            f"[mt5-bridge] ERROR: Failed to initialize MetaTrader 5 terminal: {err}\n"
            "  • Ensure MetaTrader 5 Desktop is open and logged in on this Windows machine.\n"
            "  • If using MT5_PATH, verify it points to terminal64.exe.",
            file=sys.stderr,
        )
        return False

    return True


def reconnect_mt5(mt5: Any, debug: bool = False) -> bool:
    """Shut down and re-initialize the MT5 terminal IPC connection."""
    try:
        mt5.shutdown()
    except Exception:
        pass
    return init_mt5_terminal(mt5, debug=debug)


def build_account_payload(mt5: Any, info: Any = None) -> dict[str, Any]:
    if info is None:
        info = mt5.account_info()
    if info is None:
        raise MT5IPCError(f"mt5.account_info() returned None: {mt5.last_error()}")

    return {
        "login": str(getattr(info, "login", "")),
        "name": str(getattr(info, "name", "") or ""),
        "company": str(getattr(info, "company", "") or ""),
        "server": str(getattr(info, "server", "") or ""),
        "currency": str(getattr(info, "currency", "USD") or "USD"),
        "leverage": int(getattr(info, "leverage", 0) or 0),
        "balance": _safe_float(getattr(info, "balance", 0.0), 2),
        "equity": _safe_float(getattr(info, "equity", 0.0), 2),
        "margin": _safe_float(getattr(info, "margin", 0.0), 2),
        "freeMargin": _safe_float(getattr(info, "margin_free", 0.0), 2),
        "tradeMode": _map_trade_mode(mt5, getattr(info, "trade_mode", None)),
    }


def _compute_entry_costs_by_pos(deals: list[dict[str, Any]]) -> dict[str, tuple[float, float]]:
    """Sum entry deal commission and fee keyed by positionId."""
    totals: dict[str, list[float]] = {}
    for d in deals:
        pos_id = d.get("positionId", "")
        if not pos_id:
            continue
        if d.get("direction") == "in":
            acc = totals.setdefault(pos_id, [0.0, 0.0])
            acc[0] += _safe_float(d.get("commission", 0.0))
            acc[1] += _safe_float(d.get("fee", 0.0))
    return {pid: (round(vals[0], 2), round(vals[1], 2)) for pid, vals in totals.items()}


def _fetch_entry_costs_for_position(mt5: Any, pos_id: int) -> tuple[float, float]:
    """Fetch entry deal commission/fee for a single open position via IPC."""
    raw = mt5.history_deals_get(position=pos_id)
    if raw is None:
        raise MT5IPCError(
            f"mt5.history_deals_get(position={pos_id}) failed: {mt5.last_error()}"
        )
    entry_in = getattr(mt5, "DEAL_ENTRY_IN", 0)
    comm = 0.0
    fee = 0.0
    for d in raw:
        if getattr(d, "entry", None) == entry_in:
            comm += _safe_float(getattr(d, "commission", 0.0))
            fee += _safe_float(getattr(d, "fee", 0.0))
    return (round(comm, 2), round(fee, 2))


def build_positions_payload(
    mt5: Any,
    entry_costs_by_pos: dict[str, tuple[float, float]] | None = None,
    raw_positions: Any = None,
    fetch_missing_costs: bool = False,
) -> list[dict[str, Any]]:
    if raw_positions is None:
        raw_positions = mt5.positions_get()
    if raw_positions is None:
        raise MT5IPCError(f"mt5.positions_get() failed: {mt5.last_error()}")

    costs_map = entry_costs_by_pos if entry_costs_by_pos is not None else {}
    positions: list[dict[str, Any]] = []
    pos_type_sell = getattr(mt5, "POSITION_TYPE_SELL", 1)

    for p in raw_positions:
        ticket = getattr(p, "ticket", 0)
        raw_pos_id = getattr(p, "identifier", ticket)
        pos_id_str = _format_pos_id(raw_pos_id)

        commission = 0.0
        fee = 0.0
        if pos_id_str in costs_map:
            commission, fee = costs_map[pos_id_str]
        elif fetch_missing_costs and pos_id_str.isdigit() and int(pos_id_str) > 0:
            commission, fee = _fetch_entry_costs_for_position(mt5, int(pos_id_str))

        positions.append(
            {
                "ticket": str(ticket),
                "positionId": pos_id_str,
                "symbol": str(getattr(p, "symbol", "") or ""),
                "type": "sell" if getattr(p, "type", 0) == pos_type_sell else "buy",
                "volume": _safe_float(getattr(p, "volume", 0.0), 4),
                "openPrice": _safe_float(getattr(p, "price_open", 0.0), 8),
                "marketPrice": _safe_float(getattr(p, "price_current", 0.0), 8),
                "sl": _safe_float(getattr(p, "sl", 0.0), 8),
                "tp": _safe_float(getattr(p, "tp", 0.0), 8),
                "profit": _safe_float(getattr(p, "profit", 0.0), 2),
                "swap": _safe_float(getattr(p, "swap", 0.0), 2),
                "commission": _safe_float(commission, 2),
                "fee": _safe_float(fee, 2),
                "openTime": _format_timestamp(getattr(p, "time", 0)),
                "comment": str(getattr(p, "comment", "") or ""),
                "magic": int(getattr(p, "magic", 0) or 0),
            }
        )

    return positions


def _record_order_sltp(order_sltp: dict[str, tuple[float, float]], raw_orders: Any) -> None:
    if not raw_orders:
        return
    for o in raw_orders:
        oticket = str(getattr(o, "ticket", ""))
        sl = _safe_float(getattr(o, "sl", 0.0), 8)
        tp = _safe_float(getattr(o, "tp", 0.0), 8)
        if oticket and (sl > 0.0 or tp > 0.0):
            order_sltp[oticket] = (sl, tp)


def build_deals_payload(
    mt5: Any,
    lookback_days: int,
    open_position_ids: set[int] | None = None,
    fetch_full_positions: bool | None = None,
) -> list[dict[str, Any]]:
    now_utc = dt.datetime.now(dt.timezone.utc)
    if lookback_days <= 0:
        from_dt = dt.datetime(2000, 1, 1, tzinfo=dt.timezone.utc)
    else:
        from_dt = now_utc - dt.timedelta(days=lookback_days)
    # +1 day buffer avoids broker timezone shifts dropping recent deals
    to_dt = now_utc + dt.timedelta(days=1)

    if fetch_full_positions is None:
        fetch_full_positions = lookback_days > 0

    # Fetch historical orders for SL/TP fallback lookup
    order_sltp: dict[str, tuple[float, float]] = {}
    raw_orders = mt5.history_orders_get(from_dt, to_dt)
    if raw_orders is None:
        print(
            f"[mt5-bridge] WARNING: mt5.history_orders_get() returned None: {mt5.last_error()}",
            file=sys.stderr,
            flush=True,
        )
    else:
        _record_order_sltp(order_sltp, raw_orders)

    raw_deals = mt5.history_deals_get(from_dt, to_dt)
    if raw_deals is None:
        raise MT5IPCError(f"mt5.history_deals_get() failed: {mt5.last_error()}")

    raw_deals_by_ticket: dict[str, Any] = {}
    pos_ids_to_expand: set[int] = set()
    if open_position_ids:
        for pid in open_position_ids:
            if pid > 0:
                pos_ids_to_expand.add(pid)

    for d in raw_deals:
        ticket_str = str(getattr(d, "ticket", ""))
        if ticket_str:
            raw_deals_by_ticket[ticket_str] = d
        if fetch_full_positions:
            raw_pid = getattr(d, "position_id", 0)
            try:
                pid_int = int(raw_pid or 0)
            except (TypeError, ValueError):
                pid_int = 0
            if pid_int > 0:
                pos_ids_to_expand.add(pid_int)

    # Expand touched positions (and open positions) so entry deals older than the window are included
    if fetch_full_positions and pos_ids_to_expand:
        for pid_int in sorted(pos_ids_to_expand):
            pos_deals = mt5.history_deals_get(position=pid_int)
            if pos_deals is None:
                raise MT5IPCError(
                    f"mt5.history_deals_get(position={pid_int}) failed: {mt5.last_error()}"
                )
            for d in pos_deals:
                ticket_str = str(getattr(d, "ticket", ""))
                if ticket_str and ticket_str not in raw_deals_by_ticket:
                    raw_deals_by_ticket[ticket_str] = d

            pos_orders = mt5.history_orders_get(position=pid_int)
            if pos_orders is None:
                print(
                    f"[mt5-bridge] WARNING: mt5.history_orders_get(position={pid_int}) "
                    f"returned None: {mt5.last_error()}",
                    file=sys.stderr,
                    flush=True,
                )
            else:
                _record_order_sltp(order_sltp, pos_orders)

    def _deal_sort_key(item: Any) -> tuple[float, int]:
        ts = float(getattr(item, "time", 0) or 0)
        try:
            tk = int(getattr(item, "ticket", 0) or 0)
        except (TypeError, ValueError):
            tk = 0
        return (ts, tk)

    sorted_raw_deals = sorted(raw_deals_by_ticket.values(), key=_deal_sort_key)

    deals: list[dict[str, Any]] = []
    for d in sorted_raw_deals:
        ticket = str(getattr(d, "ticket", ""))
        order = str(getattr(d, "order", ""))
        sl, tp = order_sltp.get(order, (0.0, 0.0))

        deals.append(
            {
                "deal": ticket,
                "ticket": ticket,
                "order": order,
                "positionId": _format_pos_id(getattr(d, "position_id", 0)),
                "symbol": str(getattr(d, "symbol", "") or ""),
                "type": _map_deal_type(mt5, getattr(d, "type", None)),
                "direction": _map_deal_entry(mt5, getattr(d, "entry", None)),
                "volume": _safe_float(getattr(d, "volume", 0.0), 4),
                "price": _safe_float(getattr(d, "price", 0.0), 8),
                "sl": sl,
                "tp": tp,
                "profit": _safe_float(getattr(d, "profit", 0.0), 2),
                "commission": _safe_float(getattr(d, "commission", 0.0), 2),
                "fee": _safe_float(getattr(d, "fee", 0.0), 2),
                "swap": _safe_float(getattr(d, "swap", 0.0), 2),
                "time": _format_timestamp(getattr(d, "time", 0)),
                "comment": str(getattr(d, "comment", "") or ""),
                "magic": int(getattr(d, "magic", 0) or 0),
            }
        )

    return deals


def chunk_deals_by_position(
    deals: list[dict[str, Any]], max_batch_size: int
) -> list[list[dict[str, Any]]]:
    """Group deals by positionId before chunking so no position is split across HTTP batches."""
    limit = max(1, min(1000, max_batch_size))
    groups: dict[str, list[dict[str, Any]]] = {}
    group_order: list[str] = []

    for idx, deal in enumerate(deals):
        pos_id = str(deal.get("positionId") or "").strip()
        if pos_id:
            group_key = f"pos:{pos_id}"
        else:
            deal_id = str(deal.get("deal") or deal.get("ticket") or idx)
            group_key = f"deal:{deal_id}:{idx}"
        if group_key not in groups:
            groups[group_key] = []
            group_order.append(group_key)
        groups[group_key].append(deal)

    batches: list[list[dict[str, Any]]] = []
    current: list[dict[str, Any]] = []
    for key in group_order:
        grp = groups[key]
        if current and (len(current) + len(grp) > limit):
            batches.append(current)
            current = []
        current.extend(grp)
        # If a single position group itself meets/exceeds limit, flush it intact
        if len(current) >= limit:
            batches.append(current)
            current = []

    if current:
        batches.append(current)

    return batches


def post_payload(
    url: str,
    api_key: str,
    payload: dict[str, Any],
    timeout_sec: int = 15,
    debug: bool = False,
) -> dict[str, Any]:
    body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    req = urllib.request.Request(
        url=url,
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-MT5-Key": api_key,
            "User-Agent": "TradeZella-MT5-PythonBridge/1.0",
        },
    )

    if debug:
        print(
            f"[mt5-bridge] POST {url} bytes={len(body)} deals={len(payload.get('deals', []))} "
            f"positions={len(payload.get('positions', []))} final={payload.get('isFinalBatch')}",
            flush=True,
        )

    try:
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            status = getattr(resp, "status", 200)
            raw = resp.read().decode("utf-8", errors="replace")
            if not raw.strip():
                return {"ok": True}
            try:
                parsed = json.loads(raw)
            except json.JSONDecodeError as exc:
                snippet = raw[:300]
                raise RuntimeError(
                    f"Server returned non-JSON response (HTTP {status}): {snippet}"
                ) from exc
            if not isinstance(parsed, dict):
                raise RuntimeError(
                    f"Server returned unexpected JSON type {type(parsed).__name__} (HTTP {status})"
                )
            return parsed
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")[:300]
        if exc.code in (401, 403):
            raise AuthError(
                f"Authentication failed (HTTP {exc.code}). Verify --key matches your TradeZella MT5 Sync Key."
            ) from exc
        raise RuntimeError(f"Server returned HTTP {exc.code}: {err_body}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Cannot reach {url}: {exc.reason}") from exc


def run_sync_cycle(
    mt5: Any,
    url: str,
    api_key: str,
    lookback_days: int,
    batch_size: int,
    include_deals: bool = True,
    debug: bool = False,
) -> bool:
    """Run one sync cycle. Returns True on success, False if skipped (disconnected/unauthenticated MT5)."""
    term = mt5.terminal_info()
    if term is None:
        raise MT5IPCError(f"mt5.terminal_info() returned None: {mt5.last_error()}")
    if not getattr(term, "connected", False):
        print(
            "[mt5-bridge] MT5 terminal is disconnected from broker server; skipping sync.",
            flush=True,
        )
        return False

    info = mt5.account_info()
    if info is None:
        raise MT5IPCError(f"mt5.account_info() returned None: {mt5.last_error()}")
    login_val = getattr(info, "login", 0)
    try:
        login_int = int(login_val or 0)
    except (TypeError, ValueError):
        login_int = 0
    if login_int <= 0:
        print(
            "[mt5-bridge] MT5 account login is 0 (not logged in); skipping sync.",
            flush=True,
        )
        return False

    account = build_account_payload(mt5, info=info)

    raw_positions = mt5.positions_get()
    if raw_positions is None:
        raise MT5IPCError(f"mt5.positions_get() failed: {mt5.last_error()}")

    open_pos_ids: set[int] = set()
    for p in raw_positions:
        raw_pid = getattr(p, "identifier", getattr(p, "ticket", 0))
        try:
            pid_int = int(raw_pid or 0)
        except (TypeError, ValueError):
            pid_int = 0
        if pid_int > 0:
            open_pos_ids.add(pid_int)

    deals = (
        build_deals_payload(
            mt5,
            lookback_days=lookback_days,
            open_position_ids=open_pos_ids,
            fetch_full_positions=(lookback_days > 0),
        )
        if include_deals
        else []
    )
    entry_costs_by_pos = _compute_entry_costs_by_pos(deals)
    positions = build_positions_payload(
        mt5,
        entry_costs_by_pos=entry_costs_by_pos,
        raw_positions=raw_positions,
        fetch_missing_costs=True,
    )

    if not deals:
        payload = {
            "source": "python",
            "isFinalBatch": True,
            "account": account,
            "positions": positions,
            "deals": [],
        }
        res = post_payload(url, api_key, payload, debug=debug)
        print(
            f"[mt5-bridge] Heartbeat OK | login={account['login']} bal={account['balance']} "
            f"eq={account['equity']} openPos={len(positions)} imported={res.get('imported', 0)} "
            f"updated={res.get('updated', 0)}",
            flush=True,
        )
        return True

    batches = chunk_deals_by_position(deals, batch_size)
    total_imported = 0
    total_updated = 0
    total_skipped = 0

    for idx, chunk in enumerate(batches):
        is_final = idx == len(batches) - 1
        payload = {
            "source": "python",
            "isFinalBatch": is_final,
            "account": account,
            "positions": positions if is_final else [],
            "deals": chunk,
        }
        res = post_payload(url, api_key, payload, debug=debug)
        total_imported += int(res.get("imported", 0) or 0)
        total_updated += int(res.get("updated", 0) or 0)
        total_skipped += int(res.get("skipped", 0) or 0)

    print(
        f"[mt5-bridge] Sync OK | login={account['login']} deals={len(deals)} batches={len(batches)} "
        f"openPos={len(positions)} imported={total_imported} updated={total_updated} "
        f"skipped={total_skipped} bal={account['balance']} {account['currency']}",
        flush=True,
    )
    return True


def _sleep_interruptible(seconds: float) -> None:
    """Sleep in short slices so Ctrl+C / SIGTERM exits promptly."""
    remaining = max(0.0, seconds)
    while _RUNNING and remaining > 0:
        chunk = min(0.5, remaining)
        time.sleep(chunk)
        remaining -= chunk


def _compute_backoff_seconds(consecutive_errors: int, base_sec: int = 5, max_sec: int = 60) -> float:
    exp = min(max(0, consecutive_errors - 1), 6)
    return float(min(max_sec, base_sec * (2 ** exp)))


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Sync MetaTrader 5 Desktop account & trade history to TradeZella Pro."
    )
    parser.add_argument(
        "--url",
        default=os.environ.get("MT5_SYNC_URL", "http://127.0.0.1:8080/api/mt5/sync"),
        help="TradeZella MT5 sync endpoint URL (default: http://127.0.0.1:8080/api/mt5/sync)",
    )
    parser.add_argument(
        "--key",
        default=os.environ.get("MT5_SYNC_KEY", ""),
        help="TradeZella MT5 Sync API key (or set MT5_SYNC_KEY env var)",
    )
    parser.add_argument(
        "--lookback-days",
        type=int,
        default=365,
        help="Initial history lookback window in days; 0 = all history (default: 365)",
    )
    parser.add_argument(
        "--interval",
        type=int,
        default=15,
        help="Polling interval in seconds (default: 15)",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Perform a single sync pass and exit",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=200,
        help="Number of deals per HTTP request batch (default: 200)",
    )
    parser.add_argument(
        "--debug",
        action="store_true",
        help="Enable verbose debug logging",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    url = args.url.strip()
    api_key = args.key.strip()

    if not api_key:
        print(
            "[mt5-bridge] ERROR: Missing API key. Pass --key tz_mt5_... or set MT5_SYNC_KEY env var.\n"
            "  Never enter your MT5 master password into TradeZella — only use the Sync API Key.",
            file=sys.stderr,
        )
        return 2

    if not url.startswith(("http://", "https://")):
        print(
            f"[mt5-bridge] ERROR: Invalid --url '{args.url}'. Must start with http:// or https://",
            file=sys.stderr,
        )
        return 2

    mt5 = _import_mt5()
    if mt5 is None:
        return 1

    signal.signal(signal.SIGINT, _handle_signal)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_signal)

    if not init_mt5_terminal(mt5, debug=args.debug):
        return 1

    try:
        term = mt5.terminal_info()
        print(
            f"[mt5-bridge] Connected to MT5 terminal "
            f"(build={getattr(term, 'build', '?')}, connected={getattr(term, 'connected', '?')})",
            flush=True,
        )

        interval = max(2, args.interval)
        max_auth_errors = 3
        max_once_attempts = 3
        initial_done = False
        consecutive_errors = 0
        consecutive_auth_errors = 0
        once_attempts = 0
        polling_announced = False

        while _RUNNING:
            lookback = args.lookback_days if not initial_done else 7
            try:
                synced = run_sync_cycle(
                    mt5=mt5,
                    url=url,
                    api_key=api_key,
                    lookback_days=lookback,
                    batch_size=args.batch_size,
                    include_deals=True,
                    debug=args.debug,
                )
                if synced:
                    initial_done = True
                    consecutive_errors = 0
                    consecutive_auth_errors = 0
                    if args.once:
                        return 0
                    if not polling_announced:
                        polling_announced = True
                        print(
                            f"[mt5-bridge] Polling every {interval}s (Ctrl+C to stop). "
                            "Recent deals window: 7 days (+ full position history).",
                            flush=True,
                        )
                    _sleep_interruptible(interval)
                else:
                    # Terminal disconnected or login == 0; wait before checking again
                    if args.once:
                        once_attempts += 1
                        if once_attempts >= max_once_attempts:
                            print(
                                "[mt5-bridge] ERROR: MT5 terminal remained disconnected/logged out.",
                                file=sys.stderr,
                            )
                            return 1
                    consecutive_errors += 1
                    wait_sec = _compute_backoff_seconds(consecutive_errors)
                    _sleep_interruptible(wait_sec)
            except AuthError as exc:
                consecutive_auth_errors += 1
                consecutive_errors += 1
                print(
                    f"[mt5-bridge] AUTH ERROR ({consecutive_auth_errors}/{max_auth_errors}): {exc}",
                    file=sys.stderr,
                    flush=True,
                )
                if args.once or consecutive_auth_errors >= max_auth_errors:
                    print(
                        "[mt5-bridge] Stopping cleanly due to persistent HTTP 401/403 authentication error.",
                        file=sys.stderr,
                        flush=True,
                    )
                    return 1
                wait_sec = _compute_backoff_seconds(consecutive_errors)
                _sleep_interruptible(wait_sec)
            except MT5IPCError as exc:
                consecutive_auth_errors = 0
                consecutive_errors += 1
                print(
                    f"[mt5-bridge] MT5 IPC error ({exc}); attempting terminal reconnect...",
                    file=sys.stderr,
                    flush=True,
                )
                reconnected = reconnect_mt5(mt5, debug=args.debug)
                if reconnected:
                    print("[mt5-bridge] Reconnected to MT5 terminal.", flush=True)
                if args.once:
                    once_attempts += 1
                    if once_attempts >= max_once_attempts:
                        print(f"[mt5-bridge] FATAL: {exc}", file=sys.stderr)
                        return 1
                wait_sec = _compute_backoff_seconds(consecutive_errors)
                _sleep_interruptible(wait_sec)
            except Exception as exc:
                consecutive_auth_errors = 0
                consecutive_errors += 1
                label = "Initial sync" if not initial_done else "Sync"
                wait_sec = _compute_backoff_seconds(consecutive_errors)
                print(
                    f"[mt5-bridge] {label} error (retry in {wait_sec:.0f}s): {exc}",
                    file=sys.stderr,
                    flush=True,
                )
                if args.once:
                    once_attempts += 1
                    if once_attempts >= max_once_attempts:
                        print(f"[mt5-bridge] FATAL: {exc}", file=sys.stderr)
                        return 1
                _sleep_interruptible(wait_sec)

        return 0
    except Exception as exc:
        print(f"[mt5-bridge] FATAL: {exc}", file=sys.stderr)
        return 1
    finally:
        mt5.shutdown()
        print("[mt5-bridge] MT5 terminal connection closed.", flush=True)


if __name__ == "__main__":
    sys.exit(main())
