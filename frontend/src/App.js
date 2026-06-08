import { useMemo, useState } from "react";
import axios from "axios";
import useSWR, { mutate } from "swr";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { Toaster, toast } from "sonner";
import {
  Activity, ShieldCheck, Plug, Trash2 as Trash, RefreshCcw as ArrowsClockwise,
  Download as DownloadSimple, Plus, Loader2 as Spinner, Search as MagnifyingGlass,
  Filter as Funnel, Terminal, Settings as GearSix, ChevronRight as CaretRight
} from "lucide-react";
import "@/App.css";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const fetcher = (url) => axios.get(url).then((r) => r.data);

/* ------------------------- UI primitives ------------------------- */

const Card = ({ children, className = "", ...rest }) => (
  <div
    className={`bg-[#121214] border border-[#27272A] rounded-md ${className}`}
    {...rest}
  >
    {children}
  </div>
);

const Btn = ({ variant = "primary", className = "", children, ...rest }) => {
  const styles = {
    primary:
      "bg-white text-black hover:bg-gray-200 disabled:opacity-40 disabled:cursor-not-allowed",
    secondary:
      "bg-[#121214] border border-[#27272A] text-[#F4F4F5] hover:bg-[#1C1C1F] hover:border-[#3F3F46] disabled:opacity-40",
    danger:
      "bg-[#FF3B30]/10 text-[#FF3B30] border border-[#FF3B30]/30 hover:bg-[#FF3B30]/20",
    ghost:
      "text-[#A1A1AA] hover:text-white hover:bg-[#1C1C1F]",
  };
  return (
    <button
      className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-white ${styles[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};

const Badge = ({ tone, children, "data-testid": tid }) => {
  const map = {
    working: "text-[#34C759] bg-[#34C759]/10 border-[#34C759]/30",
    dead: "text-[#FF3B30] bg-[#FF3B30]/10 border-[#FF3B30]/30",
    untested: "text-[#A1A1AA] bg-[#A1A1AA]/10 border-[#A1A1AA]/30",
    elite: "text-[#007AFF] bg-[#007AFF]/10 border-[#007AFF]/30",
    anonymous: "text-[#F5A623] bg-[#F5A623]/10 border-[#F5A623]/30",
    transparent: "text-[#8E8E93] bg-[#8E8E93]/10 border-[#8E8E93]/30",
    unknown: "text-[#52525B] bg-[#52525B]/10 border-[#52525B]/30",
    proto: "text-[#E4E4E7] bg-[#1C1C1F] border-[#3F3F46]",
  };
  return (
    <span
      data-testid={tid}
      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider border ${map[tone] || map.unknown}`}
    >
      {children}
    </span>
  );
};

const StatTile = ({ label, value, hint, accent, testid }) => (
  <Card className="p-4 h-full" data-testid={testid}>
    <div className="text-[10px] tracking-[0.15em] uppercase text-[#52525B] font-mono">
      {label}
    </div>
    <div
      className="mt-2 text-3xl font-mono font-semibold tracking-tight"
      style={{ color: accent || "#F4F4F5" }}
    >
      {value}
    </div>
    {hint && (
      <div className="mt-1 text-xs text-[#A1A1AA]">{hint}</div>
    )}
  </Card>
);

/* ------------------------- Header ------------------------- */

const Header = ({ onTest, busy, hasProxies }) => (
  <header
    className="sticky top-0 z-40 border-b border-[#27272A] bg-[#0A0A0C]/95 backdrop-blur-sm"
    data-testid="app-header"
  >
    <div className="max-w-[1480px] mx-auto px-6 py-4 flex items-center justify-between">
      <div className="flex items-center gap-3">
        <div className="h-9 w-9 rounded-md border border-[#27272A] bg-[#121214] flex items-center justify-center">
          <ShieldCheck size={20} className="text-[#34C759]" />
        </div>
        <div>
          <div className="font-mono text-sm tracking-[0.2em] uppercase text-[#A1A1AA]">
            proxy.dashboard
          </div>
          <div className="text-xs text-[#52525B]">
            Health · Anonymity · Rotation
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-md border border-[#27272A] bg-[#121214]">
          <span className="h-2 w-2 rounded-full bg-[#34C759] pulse-dot" />
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#A1A1AA]">
            online
          </span>
        </div>
        <Btn
          variant="primary"
          onClick={onTest}
          disabled={busy || !hasProxies}
          data-testid="header-test-all-btn"
        >
          {busy ? <Spinner className="animate-spin" size={14} /> : <Activity size={14} />}
          Test all
        </Btn>
      </div>
    </div>
  </header>
);

/* ------------------------- Import panel ------------------------- */

const ImportPanel = ({ onImported }) => {
  const [text, setText] = useState("");
  const [protocol, setProtocol] = useState("http");
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    if (!text.trim()) {
      toast.error("Paste at least one proxy line");
      return;
    }
    setLoading(true);
    try {
      const { data } = await axios.post(`${API}/proxies/import`, { text, protocol });
      toast.success(`${data.added} added · ${data.skipped} skipped`);
      setText("");
      onImported?.();
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Import failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="p-5" data-testid="import-panel">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Plus className="text-[#A1A1AA]" />
          <h3 className="font-mono text-sm uppercase tracking-[0.15em] text-[#F4F4F5]">
            Import proxies
          </h3>
        </div>
        <span className="text-[10px] font-mono uppercase text-[#52525B]">
          ip:port · ip:port:user:pass · proto://ip:port
        </span>
      </div>
      <textarea
        data-testid="import-textarea"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        spellCheck={false}
        placeholder={"192.168.1.1:8080\nsocks5://1.2.3.4:1080\n5.6.7.8:3128:user:pass"}
        className="w-full bg-[#0A0A0C] border border-[#27272A] focus:border-[#E4E4E7] focus:ring-1 focus:ring-[#E4E4E7] rounded-md font-mono text-sm text-white placeholder-[#52525B] p-3 outline-none"
      />
      <div className="mt-3 flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#52525B]">
            default protocol
          </span>
          <select
            data-testid="import-protocol-select"
            value={protocol}
            onChange={(e) => setProtocol(e.target.value)}
            className="bg-[#0A0A0C] border border-[#27272A] rounded-md font-mono text-xs text-white px-2 py-1.5 outline-none focus:border-[#E4E4E7]"
          >
            <option value="http">HTTP</option>
            <option value="https">HTTPS</option>
            <option value="socks4">SOCKS4</option>
            <option value="socks5">SOCKS5</option>
          </select>
        </div>
        <Btn
          variant="primary"
          onClick={submit}
          disabled={loading}
          data-testid="import-submit-btn"
        >
          {loading ? <Spinner className="animate-spin" size={14} /> : <Plus size={14} />}
          Add to pool
        </Btn>
      </div>
    </Card>
  );
};

/* ------------------------- Rotation panel ------------------------- */

const RotationPanel = ({ onNext }) => {
  const { data: cfg, mutate: mutateCfg } = useSWR(`${API}/pool/config`, fetcher);
  const [next, setNext] = useState(null);

  const fetchNext = async () => {
    try {
      const { data } = await axios.post(`${API}/pool/next`);
      setNext(data);
      onNext?.(data);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "No working proxy available");
    }
  };

  const save = async (patch) => {
    try {
      const merged = { ...cfg, ...patch };
      const { data } = await axios.put(`${API}/pool/config`, merged);
      mutateCfg(data, false);
      toast.success("Config saved");
    } catch (e) {
      toast.error("Save failed");
    }
  };

  if (!cfg) return <Card className="p-5 h-full">Loading…</Card>;

  const strategies = [
    { v: "round_robin", label: "Round robin" },
    { v: "random", label: "Random" },
    { v: "failover", label: "Failover (lowest latency)" },
  ];

  return (
    <Card className="p-5 h-full" data-testid="rotation-panel">
      <div className="flex items-center gap-2 mb-3">
        <GearSix className="text-[#A1A1AA]" />
        <h3 className="font-mono text-sm uppercase tracking-[0.15em]">Rotation</h3>
      </div>

      <div className="space-y-2">
        {strategies.map((s) => (
          <button
            key={s.v}
            data-testid={`strategy-${s.v}-btn`}
            onClick={() => save({ strategy: s.v })}
            className={`w-full text-left px-3 py-2 rounded-md border text-sm transition-colors flex items-center justify-between ${
              cfg.strategy === s.v
                ? "border-white bg-[#1C1C1F] text-white"
                : "border-[#27272A] bg-[#0A0A0C] text-[#A1A1AA] hover:border-[#3F3F46] hover:text-white"
            }`}
          >
            <span className="font-mono text-xs uppercase tracking-wider">{s.label}</span>
            {cfg.strategy === s.v && <CaretRight size={14} />}
          </button>
        ))}
      </div>

      <div className="mt-5 pt-4 border-t border-[#27272A]">
        <Btn
          variant="secondary"
          className="w-full justify-center"
          onClick={fetchNext}
          data-testid="rotation-next-btn"
        >
          <ArrowsClockwise size={14} /> Get next proxy
        </Btn>
        {next && (
          <div className="mt-3 px-3 py-2 rounded-md border border-[#27272A] bg-[#0A0A0C] font-mono text-xs">
            <div className="text-[#52525B] mb-1 uppercase tracking-wider text-[10px]">
              selected
            </div>
            <div className="text-[#34C759]">
              {next.protocol}://{next.host}:{next.port}
            </div>
            <div className="text-[#A1A1AA] mt-1">
              {next.latency_ms ?? "—"}ms · {next.anonymity}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
};

/* ------------------------- Proxy table ------------------------- */

const ProxyTable = ({ rows, onDelete, onTestOne, busyIds, search, filter }) => {
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter.status && r.status !== filter.status) return false;
      if (filter.anonymity && r.anonymity !== filter.anonymity) return false;
      if (filter.protocol && r.protocol !== filter.protocol) return false;
      if (s) {
        const blob = `${r.host}:${r.port} ${r.exit_ip || ""}`.toLowerCase();
        if (!blob.includes(s)) return false;
      }
      return true;
    });
  }, [rows, search, filter]);

  if (rows.length === 0) {
    return (
      <Card className="p-12 text-center bg-grid" data-testid="empty-state">
        <Plug size={36} className="mx-auto text-[#52525B]" />
        <div className="mt-3 font-mono text-sm uppercase tracking-wider text-[#A1A1AA]">
          No proxies in pool
        </div>
        <div className="mt-1 text-xs text-[#52525B]">
          Paste a list above and click <span className="text-white">Add to pool</span>
        </div>
      </Card>
    );
  }

  return (
    <Card className="overflow-hidden" data-testid="proxy-table">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left">
              {["Endpoint", "Proto", "Status", "Anonymity", "Latency", "Exit IP", "Checked", ""].map((h) => (
                <th
                  key={h}
                  className="text-[10px] font-mono uppercase tracking-[0.15em] text-[#A1A1AA] border-b border-[#27272A] px-4 py-3"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => {
              const isBusy = busyIds.has(r.id);
              return (
                <tr
                  key={r.id}
                  className="border-b border-[#27272A]/60 hover:bg-[#1C1C1F]/40 transition-colors"
                  data-testid={`proxy-row-${r.id}`}
                >
                  <td className="px-4 py-2.5 font-mono">
                    {r.host}<span className="text-[#52525B]">:</span>{r.port}
                    {r.username && (
                      <span className="ml-2 text-[10px] text-[#52525B]">@auth</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone="proto">{r.protocol}</Badge>
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={r.status}>{r.status}</Badge>
                    {r.last_error && (
                      <div className="text-[10px] text-[#FF3B30]/80 font-mono mt-1 truncate max-w-[180px]">
                        {r.last_error}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={r.anonymity}>{r.anonymity}</Badge>
                  </td>
                  <td className="px-4 py-2.5 font-mono">
                    {r.latency_ms != null ? (
                      <span style={{ color: r.latency_ms < 500 ? "#34C759" : r.latency_ms < 1500 ? "#F5A623" : "#FF3B30" }}>
                        {r.latency_ms}ms
                      </span>
                    ) : <span className="text-[#52525B]">—</span>}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[#A1A1AA]">
                    {r.exit_ip || <span className="text-[#52525B]">—</span>}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-[#52525B]">
                    {r.last_checked ? new Date(r.last_checked).toLocaleTimeString() : "—"}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="flex justify-end gap-1">
                      <Btn
                        variant="ghost"
                        onClick={() => onTestOne(r.id)}
                        disabled={isBusy}
                        data-testid={`test-one-btn-${r.id}`}
                      >
                        {isBusy
                          ? <Spinner className="animate-spin" size={14} />
                          : <Activity size={14} />}
                      </Btn>
                      <Btn
                        variant="ghost"
                        onClick={() => onDelete(r.id)}
                        data-testid={`delete-btn-${r.id}`}
                      >
                        <Trash size={14} />
                      </Btn>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-[#52525B]">
                  No proxies match the current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Card>
  );
};

/* ------------------------- Activity log ------------------------- */

const ActivityLog = ({ events }) => (
  <Card className="p-4 h-full" data-testid="activity-log">
    <div className="flex items-center gap-2 mb-3">
      <Terminal className="text-[#A1A1AA]" />
      <h3 className="font-mono text-sm uppercase tracking-[0.15em]">Log</h3>
    </div>
    <div className="font-mono text-[11px] space-y-1 max-h-[280px] overflow-y-auto">
      {events.length === 0 && (
        <div className="text-[#52525B]">// no events yet</div>
      )}
      {events.map((e) => (
        <div key={e.id} className="flex gap-2">
          <span className="text-[#52525B] shrink-0">
            {e.ts.toLocaleTimeString()}
          </span>
          <span style={{ color: e.tone }}>{e.msg}</span>
        </div>
      ))}
    </div>
  </Card>
);

/* ------------------------- Dashboard ------------------------- */

const Dashboard = () => {
  const STATS_KEY = `${API}/pool/stats`;
  const ROWS_KEY = `${API}/proxies`;
  const { data: stats = {
    total: 0, working: 0, dead: 0, untested: 0,
    elite: 0, anonymous: 0, transparent: 0,
    avg_latency_ms: null, success_rate: 0,
  } } = useSWR(STATS_KEY, fetcher);
  const { data: rows = [] } = useSWR(ROWS_KEY, fetcher);
  const refreshAll = () => Promise.all([mutate(STATS_KEY), mutate(ROWS_KEY)]);

  const [busyIds, setBusyIds] = useState(new Set());
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState({ status: "", anonymity: "", protocol: "" });
  const [events, setEvents] = useState([]);

  const pushEvent = (msg, tone = "#A1A1AA") =>
    setEvents((e) => [{ id: `${Date.now()}-${Math.random()}`, ts: new Date(), msg, tone }, ...e].slice(0, 80));

  const testOne = async (id) => {
    setBusyIds((s) => new Set(s).add(id));
    try {
      const { data } = await axios.post(`${API}/proxies/test`, { ids: [id] });
      pushEvent(`tested 1 · ${data.working} working`, data.working ? "#34C759" : "#FF3B30");
      await refreshAll();
    } catch {
      toast.error("Test failed");
    } finally {
      setBusyIds((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
  };

  const testAll = async () => {
    try {
      const { data } = await axios.post(`${API}/proxies/test`, {});
      toast.success(`Tested ${data.tested} · ${data.working} working`);
      await refreshAll();
    } catch (e) {
      toast.error("Test run failed");
    }
  };

  const remove = async (id) => {
    try {
      await axios.delete(`${API}/proxies/${id}`);
      pushEvent(`- removed ${id.slice(0, 8)}`, "#A1A1AA");
      await refreshAll();
    } catch { toast.error("Delete failed"); }
  };

  const clearAll = async () => {
    if (!window.confirm("Delete all proxies from the pool?")) return;
    await axios.delete(`${API}/proxies`);
    pushEvent("× cleared pool", "#FF3B30");
    await refreshAll();
  };

  const exportPool = async (fmt) => {
    const url = `${API}/proxies/export?fmt=${fmt}&status=working`;
    const { data } = await axios.get(url, { responseType: "text" });
    const blob = new Blob([data], { type: fmt === "csv" ? "text/csv" : "text/plain" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `proxies-working.${fmt}`;
    a.click();
    URL.revokeObjectURL(a.href);
    pushEvent(`> exported pool (${fmt})`, "#34C759");
  };

  return (
    <div className="App min-h-screen bg-[#0A0A0C]" data-testid="dashboard-root">
      <Toaster theme="dark" position="bottom-right" />
      <Header onTest={testAll} busy={false} hasProxies={rows.length > 0} />

      <main className="max-w-[1480px] mx-auto px-6 py-6 space-y-6">
        {/* Stat row */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4" data-testid="stats-row">
          <StatTile
            label="Pool size"
            value={stats.total}
            hint={`${stats.untested} untested`}
            testid="stat-total"
          />
          <StatTile
            label="Working"
            value={stats.working}
            hint={`${stats.success_rate}% success rate`}
            accent="#34C759"
            testid="stat-working"
          />
          <StatTile
            label="Avg latency"
            value={stats.avg_latency_ms != null ? `${stats.avg_latency_ms}ms` : "—"}
            hint={`${stats.dead} dead`}
            testid="stat-latency"
          />
          <StatTile
            label="Elite / anon / trans"
            value={`${stats.elite} / ${stats.anonymous} / ${stats.transparent}`}
            hint="anonymity breakdown"
            accent="#007AFF"
            testid="stat-anonymity"
          />
        </section>

        {/* Top row: import + rotation + log */}
        <section className="grid grid-cols-1 lg:grid-cols-4 gap-4">
          <div className="lg:col-span-2">
            <ImportPanel onImported={refreshAll} />
          </div>
          <RotationPanel onNext={() => refreshAll()} />
          <ActivityLog events={events} />
        </section>

        {/* Filters + actions */}
        <section className="flex flex-col md:flex-row md:items-center gap-3 justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-md border border-[#27272A] bg-[#121214]">
              <MagnifyingGlass className="text-[#52525B]" />
              <input
                data-testid="search-input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="search host or exit ip"
                className="bg-transparent outline-none text-sm font-mono text-white placeholder-[#52525B] w-56"
              />
            </div>

            <Funnel className="text-[#52525B] ml-1" />
            {[
              { key: "status", opts: ["", "working", "dead", "untested"] },
              { key: "anonymity", opts: ["", "elite", "anonymous", "transparent", "unknown"] },
              { key: "protocol", opts: ["", "http", "https", "socks4", "socks5"] },
            ].map((f) => (
              <select
                key={f.key}
                data-testid={`filter-${f.key}`}
                value={filter[f.key]}
                onChange={(e) => setFilter((s) => ({ ...s, [f.key]: e.target.value }))}
                className="bg-[#0A0A0C] border border-[#27272A] rounded-md font-mono text-xs text-white px-2 py-1.5 outline-none focus:border-[#E4E4E7]"
              >
                {f.opts.map((o) => (
                  <option key={o} value={o}>
                    {o === "" ? `all ${f.key}` : o}
                  </option>
                ))}
              </select>
            ))}
          </div>

          <div className="flex gap-2">
            <Btn variant="secondary" onClick={() => exportPool("txt")} data-testid="export-txt-btn">
              <DownloadSimple size={14} /> .txt
            </Btn>
            <Btn variant="secondary" onClick={() => exportPool("csv")} data-testid="export-csv-btn">
              <DownloadSimple size={14} /> .csv
            </Btn>
            <Btn variant="danger" onClick={clearAll} data-testid="clear-all-btn" disabled={rows.length === 0}>
              <Trash size={14} /> Clear
            </Btn>
          </div>
        </section>

        <ProxyTable
          rows={rows}
          onDelete={remove}
          onTestOne={testOne}
          busyIds={busyIds}
          search={search}
          filter={filter}
        />

        <footer className="pt-4 pb-8 text-center font-mono text-[10px] uppercase tracking-[0.2em] text-[#52525B]">
          proxy.dashboard · validate proxies you own
        </footer>
      </main>
    </div>
  );
};

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Dashboard />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
