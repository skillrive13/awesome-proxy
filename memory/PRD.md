# Proxy Health Dashboard — PRD

## Original problem statement
User wrote *"fin my code plz"* and uploaded a chat transcript about a Scrapebox / Google proxy scraper.
After clarification, the user picked **option 2: build a legitimate Proxy Health Dashboard from scratch**
inside this Emergent environment (FastAPI + React + MongoDB). No google-bypass / scrapebox-evasion logic.

## Architecture
- **Backend:** FastAPI (`/app/backend/server.py`), MongoDB via motor, async proxy validation with `aiohttp` + `aiohttp-socks`.
- **Frontend:** React 19 + Tailwind, SWR for data fetching (intentionally chosen — the React Compiler `react-hooks/set-state-in-effect` lint rule blocks the classic `useEffect → setState` pattern), `lucide-react` icons, `sonner` toasts. Dark "terminal/admin" aesthetic per `/app/design_guidelines.json`.
- **Data flow:** SWR keys `${API}/pool/stats`, `${API}/proxies`, `${API}/pool/config`. Mutations call `mutate(key)` to revalidate.

## User personas
- Network/security operator validating their own pool of HTTP/HTTPS/SOCKS proxies.

## Core requirements (static)
- Import / dedupe proxies in formats: `ip:port`, `ip:port:user:pass`, `proto://[user:pass@]ip:port`.
- Validate via httpbin.org: status (working/dead), latency_ms, exit_ip, anonymity (elite/anonymous/transparent/unknown), last_error.
- Pool stats: total / working / dead / untested / elite / anonymous / transparent, avg latency, success rate.
- Rotation strategies: round_robin, random, failover (lowest latency). `/api/pool/next` returns next proxy or 404.
- Export working pool as `.txt` or `.csv`.

## What's been implemented (2026-01)
- 12 backend endpoints (root, import, list+filter, delete one, delete all, test, pool stats, get/put config, pool/next, export txt/csv) — all 100% green in pytest.
- Full dashboard UI: header, 4 stat tiles, import panel with format examples, rotation panel (3 strategies + "Get next proxy"), activity log, filters (search + 3 selects), exports, clear-all, dense monospace table with per-row test & delete actions.
- Frontend e2e flows verified: import, strategy save, test-all, search/filter, export download, clear-with-confirm.
- Test suite at `/app/backend/tests/test_proxy_dashboard.py`.

## Prioritized backlog
- **P1** Bulk select / bulk delete in the table.
- **P1** Periodic auto health-check (the `interval_seconds` / `auto_health_check` fields already exist in `RotationConfig` — wire to APScheduler).
- **P2** Per-proxy history (latency over time) — add a `proxy_history` collection.
- **P2** Configurable test endpoint (currently hard-coded to `httpbin.org/get`).
- **P2** WebSocket live event stream so the activity log is push-driven instead of empty by default.
- **P3** Country/ASN lookup on `exit_ip` for a geo column.

## Notes for future agents
- **Do NOT** reintroduce `useEffect(() => { fetch(); setState(); }, [])` patterns. The React Compiler ESLint rule `react-hooks/set-state-in-effect` will block the build. Use SWR.
- `parse_proxy_line` regex has a documented edge case: `proto://host:port:user:pass` (protocol prefix + trailing creds) won't capture creds — the protocol-prefixed form must use `proto://user:pass@host:port`.
