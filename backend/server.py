"""Proxy Health Dashboard - FastAPI backend.

Provides endpoints for managing a pool of user-supplied proxies:
- Add / import / delete proxies
- Validate proxies (HTTP, HTTPS, SOCKS4, SOCKS5)
- Anonymity classification (transparent / anonymous / elite)
- Pool rotation (round-robin, random, failover)
- Export pool

This tool is for validating proxies the operator owns or is authorised
to test. It contains no logic for bypassing third-party rate limits or
anti-bot controls.
"""

from __future__ import annotations

import asyncio
import csv
import io
import logging
import os
import random
import re
import time
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Literal, Optional

import aiohttp
from aiohttp_socks import ProxyConnector, ProxyType
from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.responses import PlainTextResponse
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("proxy-dashboard")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

Protocol = Literal["http", "https", "socks4", "socks5"]
Anonymity = Literal["elite", "anonymous", "transparent", "unknown"]


# ---------- Models ----------

class Proxy(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    host: str
    port: int
    protocol: Protocol = "http"
    username: Optional[str] = None
    password: Optional[str] = None
    # Last-check results
    status: Literal["working", "dead", "untested"] = "untested"
    anonymity: Anonymity = "unknown"
    latency_ms: Optional[int] = None
    exit_ip: Optional[str] = None
    last_error: Optional[str] = None
    last_checked: Optional[str] = None  # ISO string
    created_at: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )


class AddProxiesRequest(BaseModel):
    text: str  # newline-separated list
    protocol: Protocol = "http"


class TestRequest(BaseModel):
    ids: Optional[List[str]] = None  # if None -> test all


class RotationConfig(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str = "default"
    strategy: Literal["round_robin", "random", "failover"] = "round_robin"
    interval_seconds: int = 300
    auto_health_check: bool = False
    cursor: int = 0  # internal for round-robin


class PoolStats(BaseModel):
    total: int
    working: int
    dead: int
    untested: int
    elite: int
    anonymous: int
    transparent: int
    avg_latency_ms: Optional[float] = None
    success_rate: float = 0.0


# ---------- Helpers ----------

PROXY_LINE = re.compile(
    r"^\s*(?:(?P<protocol>https?|socks[45])://)?"
    r"(?:(?P<user>[^:@\s]+):(?P<pwd>[^@\s]+)@)?"
    r"(?P<host>[A-Za-z0-9\.\-]+):(?P<port>\d{1,5})"
    r"(?::(?P<user2>[^:\s]+):(?P<pwd2>[^:\s]+))?\s*$"
)


def parse_proxy_line(line: str, default_protocol: Protocol) -> Optional[dict]:
    line = line.strip()
    if not line or line.startswith("#"):
        return None
    m = PROXY_LINE.match(line)
    if not m:
        return None
    proto = (m.group("protocol") or default_protocol).lower()
    if proto == "socks4":
        proto = "socks4"
    elif proto == "socks5":
        proto = "socks5"
    elif proto in {"http", "https"}:
        pass
    else:
        proto = default_protocol
    user = m.group("user") or m.group("user2")
    pwd = m.group("pwd") or m.group("pwd2")
    try:
        port = int(m.group("port"))
    except ValueError:
        return None
    if not (0 < port < 65536):
        return None
    return {
        "host": m.group("host"),
        "port": port,
        "protocol": proto,
        "username": user,
        "password": pwd,
    }


def _build_connector(p: Proxy):
    """Build an aiohttp connector for the given proxy."""
    if p.protocol in {"socks4", "socks5"}:
        ptype = ProxyType.SOCKS5 if p.protocol == "socks5" else ProxyType.SOCKS4
        return ProxyConnector(
            proxy_type=ptype,
            host=p.host,
            port=p.port,
            username=p.username,
            password=p.password,
            rdns=True,
        )
    return aiohttp.TCPConnector(ssl=False, limit=10)


def _http_proxy_url(p: Proxy) -> Optional[str]:
    if p.protocol in {"http", "https"}:
        auth = f"{p.username}:{p.password}@" if p.username and p.password else ""
        return f"http://{auth}{p.host}:{p.port}"
    return None


async def _fetch_local_ip(session: aiohttp.ClientSession) -> Optional[str]:
    try:
        async with session.get(
            "https://api.ipify.org?format=json", timeout=aiohttp.ClientTimeout(total=8)
        ) as r:
            data = await r.json()
            return data.get("ip")
    except Exception:
        return None


LOCAL_IP_CACHE: dict = {"ip": None, "ts": 0.0}


async def get_local_ip() -> Optional[str]:
    now = time.time()
    if LOCAL_IP_CACHE["ip"] and now - LOCAL_IP_CACHE["ts"] < 600:
        return LOCAL_IP_CACHE["ip"]
    async with aiohttp.ClientSession() as s:
        ip = await _fetch_local_ip(s)
    if ip:
        LOCAL_IP_CACHE["ip"] = ip
        LOCAL_IP_CACHE["ts"] = now
    return ip


def classify_anonymity(local_ip: Optional[str], headers: dict, exit_ip: Optional[str]) -> Anonymity:
    """Classify proxy anonymity by inspecting headers echoed back by the test endpoint."""
    if not exit_ip:
        return "unknown"
    h = {k.lower(): v for k, v in (headers or {}).items()}
    leak_headers = ("via", "x-forwarded-for", "forwarded", "x-real-ip", "client-ip")
    leaked = any(h.get(k) for k in leak_headers)
    if local_ip and any(local_ip in str(h.get(k, "")) for k in leak_headers):
        return "transparent"
    if leaked:
        return "anonymous"
    return "elite"


async def validate_proxy(p: Proxy, timeout_s: int = 10) -> Proxy:
    """Test a proxy via httpbin-style endpoint and classify anonymity."""
    local_ip = await get_local_ip()
    test_url = "https://httpbin.org/get"
    start = time.perf_counter()
    try:
        connector = _build_connector(p)
        timeout = aiohttp.ClientTimeout(total=timeout_s)
        proxy_arg = _http_proxy_url(p) if p.protocol in {"http", "https"} else None
        async with aiohttp.ClientSession(connector=connector, timeout=timeout) as session:
            async with session.get(test_url, proxy=proxy_arg) as resp:
                if resp.status != 200:
                    raise RuntimeError(f"HTTP {resp.status}")
                data = await resp.json()
        latency = int((time.perf_counter() - start) * 1000)
        exit_ip = (data or {}).get("origin")
        headers = (data or {}).get("headers", {})
        anonymity = classify_anonymity(local_ip, headers, exit_ip)
        p.status = "working"
        p.latency_ms = latency
        p.exit_ip = exit_ip
        p.anonymity = anonymity
        p.last_error = None
    except asyncio.TimeoutError:
        p.status = "dead"
        p.last_error = "timeout"
        p.latency_ms = None
        p.anonymity = "unknown"
    except Exception as e:  # connection / proxy errors
        p.status = "dead"
        p.last_error = str(e)[:200]
        p.latency_ms = None
        p.anonymity = "unknown"
    p.last_checked = datetime.now(timezone.utc).isoformat()
    return p


# ---------- App + Lifespan ----------

@asynccontextmanager
async def lifespan(app: FastAPI):
    await db.proxies.create_index("host")
    yield
    client.close()


app = FastAPI(lifespan=lifespan)
api_router = APIRouter(prefix="/api")


# ---------- Routes ----------

@api_router.get("/")
async def root():
    return {"service": "proxy-health-dashboard", "status": "ok"}


@api_router.post("/proxies/import", response_model=dict)
async def import_proxies(req: AddProxiesRequest):
    added = 0
    skipped = 0
    errors: List[str] = []
    docs: List[dict] = []
    seen_keys = set()
    # Load existing keys to dedupe
    existing = await db.proxies.find({}, {"_id": 0, "host": 1, "port": 1, "protocol": 1}).to_list(10000)
    for e in existing:
        seen_keys.add((e["host"], e["port"], e["protocol"]))
    for raw in req.text.splitlines():
        parsed = parse_proxy_line(raw, req.protocol)
        if not parsed:
            if raw.strip():
                skipped += 1
                errors.append(f"unparseable: {raw.strip()[:60]}")
            continue
        key = (parsed["host"], parsed["port"], parsed["protocol"])
        if key in seen_keys:
            skipped += 1
            continue
        seen_keys.add(key)
        proxy = Proxy(**parsed)
        docs.append(proxy.model_dump())
        added += 1
    if docs:
        await db.proxies.insert_many(docs)
    return {"added": added, "skipped": skipped, "errors": errors[:10]}


@api_router.get("/proxies", response_model=List[Proxy])
async def list_proxies(
    status: Optional[str] = None,
    anonymity: Optional[str] = None,
    protocol: Optional[str] = None,
):
    q: dict = {}
    if status:
        q["status"] = status
    if anonymity:
        q["anonymity"] = anonymity
    if protocol:
        q["protocol"] = protocol
    rows = await db.proxies.find(q, {"_id": 0}).sort("created_at", -1).to_list(5000)
    return rows


@api_router.delete("/proxies/{proxy_id}")
async def delete_proxy(proxy_id: str):
    res = await db.proxies.delete_one({"id": proxy_id})
    if not res.deleted_count:
        raise HTTPException(404, "Proxy not found")
    return {"deleted": True}


@api_router.delete("/proxies")
async def clear_proxies():
    res = await db.proxies.delete_many({})
    return {"deleted": res.deleted_count}


async def _run_validation(ids: Optional[List[str]]) -> dict:
    q = {"id": {"$in": ids}} if ids else {}
    rows = await db.proxies.find(q, {"_id": 0}).to_list(5000)
    if not rows:
        return {"tested": 0, "working": 0, "dead": 0}
    proxies = [Proxy(**r) for r in rows]

    sem = asyncio.Semaphore(30)

    async def _one(p: Proxy):
        async with sem:
            return await validate_proxy(p)

    results = await asyncio.gather(*[_one(p) for p in proxies], return_exceptions=False)

    # Bulk update
    working = dead = 0
    for r in results:
        if r.status == "working":
            working += 1
        else:
            dead += 1
        await db.proxies.update_one(
            {"id": r.id},
            {"$set": r.model_dump(exclude={"id", "created_at"})},
        )
    return {"tested": len(results), "working": working, "dead": dead}


@api_router.post("/proxies/test")
async def test_proxies(req: TestRequest):
    return await _run_validation(req.ids)


@api_router.get("/pool/stats", response_model=PoolStats)
async def pool_stats():
    rows = await db.proxies.find({}, {"_id": 0}).to_list(5000)
    total = len(rows)
    working = sum(1 for r in rows if r.get("status") == "working")
    dead = sum(1 for r in rows if r.get("status") == "dead")
    untested = total - working - dead
    elite = sum(1 for r in rows if r.get("anonymity") == "elite")
    anon = sum(1 for r in rows if r.get("anonymity") == "anonymous")
    transp = sum(1 for r in rows if r.get("anonymity") == "transparent")
    latencies = [r["latency_ms"] for r in rows if r.get("latency_ms")]
    avg = round(sum(latencies) / len(latencies), 1) if latencies else None
    rate = round((working / total) * 100, 1) if total else 0.0
    return PoolStats(
        total=total, working=working, dead=dead, untested=untested,
        elite=elite, anonymous=anon, transparent=transp,
        avg_latency_ms=avg, success_rate=rate,
    )


@api_router.get("/pool/config", response_model=RotationConfig)
async def get_config():
    doc = await db.config.find_one({"id": "default"}, {"_id": 0})
    if not doc:
        cfg = RotationConfig()
        await db.config.insert_one(cfg.model_dump())
        return cfg
    return RotationConfig(**doc)


@api_router.put("/pool/config", response_model=RotationConfig)
async def update_config(cfg: RotationConfig):
    cfg.id = "default"
    await db.config.update_one(
        {"id": "default"}, {"$set": cfg.model_dump()}, upsert=True
    )
    return cfg


@api_router.post("/pool/next", response_model=Proxy)
async def get_next_proxy():
    cfg_doc = await db.config.find_one({"id": "default"}, {"_id": 0})
    cfg = RotationConfig(**cfg_doc) if cfg_doc else RotationConfig()
    working = await db.proxies.find({"status": "working"}, {"_id": 0}).to_list(5000)
    if not working:
        raise HTTPException(404, "No working proxies in pool")
    if cfg.strategy == "random":
        chosen = random.choice(working)
    elif cfg.strategy == "failover":
        # lowest latency first
        chosen = sorted(working, key=lambda r: r.get("latency_ms") or 9_999_999)[0]
    else:  # round_robin
        idx = cfg.cursor % len(working)
        chosen = working[idx]
        await db.config.update_one(
            {"id": "default"}, {"$set": {"cursor": (idx + 1) % len(working)}}
        )
    return Proxy(**chosen)


@api_router.get("/proxies/export")
async def export_proxies(fmt: str = "txt", status: Optional[str] = "working"):
    q = {"status": status} if status else {}
    rows = await db.proxies.find(q, {"_id": 0}).to_list(5000)
    if fmt == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["protocol", "host", "port", "username", "password",
                    "status", "anonymity", "latency_ms", "exit_ip", "last_checked"])
        for r in rows:
            w.writerow([
                r.get("protocol"), r.get("host"), r.get("port"),
                r.get("username") or "", r.get("password") or "",
                r.get("status"), r.get("anonymity"),
                r.get("latency_ms") or "", r.get("exit_ip") or "",
                r.get("last_checked") or "",
            ])
        return PlainTextResponse(buf.getvalue(), media_type="text/csv")
    # plain text
    lines = []
    for r in rows:
        proto = r.get("protocol", "http")
        auth = ""
        if r.get("username") and r.get("password"):
            auth = f"{r['username']}:{r['password']}@"
        lines.append(f"{proto}://{auth}{r['host']}:{r['port']}")
    return PlainTextResponse("\n".join(lines), media_type="text/plain")


app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)
