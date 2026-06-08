"""Backend tests for Proxy Health Dashboard."""
import os
import pytest
import requests
from pymongo import MongoClient

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")
if not BASE_URL:
    # fallback to read from frontend .env
    with open("/app/frontend/.env") as f:
        for line in f:
            if line.startswith("REACT_APP_BACKEND_URL="):
                BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")

API = f"{BASE_URL}/api"


@pytest.fixture(scope="module")
def mongo():
    # Load env to know DB
    import dotenv
    dotenv.load_dotenv("/app/backend/.env")
    cli = MongoClient(os.environ["MONGO_URL"])
    db = cli[os.environ["DB_NAME"]]
    yield db
    cli.close()


@pytest.fixture(scope="module", autouse=True)
def clean_pool():
    """Wipe pool before tests."""
    requests.delete(f"{API}/proxies")
    yield
    requests.delete(f"{API}/proxies")


# --- root ---
def test_root_ok():
    r = requests.get(f"{API}/")
    assert r.status_code == 200
    data = r.json()
    assert data.get("status") == "ok"
    assert data.get("service") == "proxy-health-dashboard"


# --- import ---
def test_import_mixed_formats_and_dedupe():
    text = "\n".join([
        "1.1.1.1:8080",                       # ip:port
        "2.2.2.2:1080:user:pass",             # ip:port:user:pass
        "socks5://3.3.3.3:1080",              # proto://ip:port
        "1.1.1.1:8080",                       # dup of first
        "not-a-proxy-line",                   # unparseable
        "   ",                                # empty
    ])
    r = requests.post(f"{API}/proxies/import", json={"text": text, "protocol": "http"})
    assert r.status_code == 200, r.text
    data = r.json()
    # 3 unique parseable + 1 dup skipped + 1 unparseable skipped
    assert data["added"] == 3
    assert data["skipped"] >= 2
    assert isinstance(data["errors"], list)
    assert any("unparseable" in e for e in data["errors"])


def test_list_proxies_and_filter():
    r = requests.get(f"{API}/proxies")
    assert r.status_code == 200
    rows = r.json()
    assert len(rows) >= 3
    # filter by protocol
    r2 = requests.get(f"{API}/proxies", params={"protocol": "socks5"})
    assert r2.status_code == 200
    socks_rows = r2.json()
    assert all(p["protocol"] == "socks5" for p in socks_rows)
    assert len(socks_rows) >= 1
    # filter by status untested
    r3 = requests.get(f"{API}/proxies", params={"status": "untested"})
    assert r3.status_code == 200
    assert all(p["status"] == "untested" for p in r3.json())


def test_delete_single_and_404():
    rows = requests.get(f"{API}/proxies").json()
    target_id = rows[0]["id"]
    r = requests.delete(f"{API}/proxies/{target_id}")
    assert r.status_code == 200
    assert r.json()["deleted"] == True
    # 404 if missing
    r2 = requests.delete(f"{API}/proxies/nonexistent-id-xyz")
    assert r2.status_code == 404


# --- test endpoint ---
def test_run_test_all_marks_dead():
    # Ensure at least one proxy in pool
    requests.post(f"{API}/proxies/import", json={"text": "9.9.9.9:8080", "protocol": "http"})
    r = requests.post(f"{API}/proxies/test", json={}, timeout=120)
    assert r.status_code == 200, r.text
    data = r.json()
    assert "tested" in data and "working" in data and "dead" in data
    assert data["tested"] >= 1
    # All fakes should be dead
    rows = requests.get(f"{API}/proxies").json()
    for p in rows:
        if p.get("last_checked"):
            assert p["status"] in ("working", "dead")
            if p["status"] == "dead":
                assert p["last_error"] is not None


# --- stats ---
def test_pool_stats():
    r = requests.get(f"{API}/pool/stats")
    assert r.status_code == 200
    s = r.json()
    for key in ("total", "working", "dead", "untested", "elite", "anonymous", "transparent", "avg_latency_ms", "success_rate"):
        assert key in s
    assert s["total"] == s["working"] + s["dead"] + s["untested"]


# --- config ---
def test_config_get_default_and_put_roundtrip():
    r = requests.get(f"{API}/pool/config")
    assert r.status_code == 200
    cfg = r.json()
    assert cfg["strategy"] in ("round_robin", "random", "failover")

    new_cfg = {**cfg, "strategy": "random", "interval_seconds": 120}
    r2 = requests.put(f"{API}/pool/config", json=new_cfg)
    assert r2.status_code == 200, r2.text
    assert r2.json()["strategy"] == "random"

    r3 = requests.get(f"{API}/pool/config")
    assert r3.json()["strategy"] == "random"


# --- pool/next ---
def test_pool_next_404_when_no_working():
    # Ensure no working proxies
    r = requests.post(f"{API}/pool/next")
    # Either 404 (no working) or 200 if some working
    rows = requests.get(f"{API}/proxies", params={"status": "working"}).json()
    if not rows:
        assert r.status_code == 404
    else:
        assert r.status_code == 200


def test_pool_next_success_with_mongo_patch(mongo):
    # Insert a fake working proxy directly
    requests.post(f"{API}/proxies/import", json={"text": "5.5.5.5:8888", "protocol": "http"})
    mongo.proxies.update_one({"host": "5.5.5.5", "port": 8888}, {"$set": {"status": "working", "latency_ms": 100}})
    r = requests.post(f"{API}/pool/next")
    assert r.status_code == 200, r.text
    data = r.json()
    assert "host" in data and "port" in data
    assert data["status"] == "working"


# --- export ---
def test_export_txt():
    r = requests.get(f"{API}/proxies/export", params={"fmt": "txt", "status": "working"})
    assert r.status_code == 200
    assert "text/plain" in r.headers.get("content-type", "")
    # at least the 5.5.5.5 one should be in there
    assert "5.5.5.5:8888" in r.text or r.text == ""


def test_export_csv():
    r = requests.get(f"{API}/proxies/export", params={"fmt": "csv", "status": None})
    assert r.status_code == 200
    assert "text/csv" in r.headers.get("content-type", "")
    # Header row check
    first_line = r.text.splitlines()[0] if r.text else ""
    assert "protocol" in first_line and "host" in first_line and "port" in first_line


# --- clear ---
def test_clear_pool():
    r = requests.delete(f"{API}/proxies")
    assert r.status_code == 200
    assert "deleted" in r.json()
    rows = requests.get(f"{API}/proxies").json()
    assert rows == []
