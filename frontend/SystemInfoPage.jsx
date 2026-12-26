import { useCallback, useEffect, useState } from "react";
import { Activity, RefreshCw, Server, Database, HardDrive, Layers } from "lucide-react";
import { API_BASE, apiRequest } from "../lib/api.js";

export function SystemInfoPage() {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const probeHealth = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest("/health", { auth: false });
      setHealth(data);
    } catch (err) {
      setError(err.message);
      setHealth(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    probeHealth();
  }, [probeHealth]);

  const variant = health?.variant;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">System &amp; Variant</h1>
          <p className="page-subtitle">
            Live infrastructure probe, cloud service layer mapping, and active roll-number variant config.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={probeHealth} disabled={loading}>
            <RefreshCw size={14} className={loading ? "spin" : ""} />
            Re-run /health probe
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 16 }}>
          <span>Health probe failed: {error}</span>
        </div>
      )}

      <div className="two-col" style={{ marginBottom: 16 }}>
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Activity size={16} color="var(--brand)" />
              Live /health Probe
            </span>
            {health && (
              <span className={`badge ${health.status === "ok" ? "badge-ok" : "badge-danger"}`}>
                {health.status.toUpperCase()}
              </span>
            )}
          </div>
          <div className="panel-body">
            {loading && !health ? (
              <div className="skeleton" style={{ height: 140 }} />
            ) : health ? (
              <div className="kv-list">
                <div className="kv-row">
                  <span className="kv-key">Endpoint</span>
                  <span className="kv-val mono">{API_BASE}/health</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Database size={14} /> PostgreSQL DB
                  </span>
                  <span className={`badge ${health.checks?.database?.status === "connected" ? "badge-ok" : "badge-danger"}`}>
                    {health.checks?.database?.status} · {health.checks?.database?.latencyMs ?? "—"} ms
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <HardDrive size={14} /> Private Object Bucket
                  </span>
                  <span className={`badge ${health.checks?.storage?.status === "connected" ? "badge-ok" : "badge-danger"}`}>
                    {health.checks?.storage?.status} · {health.checks?.storage?.latencyMs ?? "—"} ms
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">API Uptime</span>
                  <span className="kv-val mono">{health.uptimeSeconds}s</span>
                </div>
              </div>
            ) : (
              <p className="muted">Unable to reach backend /health endpoint.</p>
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <span className="panel-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Layers size={16} color="var(--brand)" />
              Cloud Services by Layer
            </span>
          </div>
          <div className="panel-body">
            <div className="kv-list">
              <div className="kv-row">
                <span className="kv-key">Frontend / CDN</span>
                <span className="kv-val">Vercel (React + Vite)</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Stateless REST API</span>
                <span className="kv-val">Render (Node.js + Express)</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Relational Database</span>
                <span className="kv-val">Supabase PostgreSQL</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Object Storage</span>
                <span className="kv-val">Supabase Storage (Private)</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Source Control / CI</span>
                <span className="kv-val">GitHub (Public Repo)</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {variant && (
        <div className="panel">
          <div className="panel-header">
            <span className="panel-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Server size={16} color="var(--brand)" />
              Active Personal Variant Policy
            </span>
            <span className="badge badge-neutral mono">Roll Suffix: {variant.rollSuffix}</span>
          </div>
          <div className="panel-body">
            <div className="two-col">
              <div className="kv-list">
                <div className="kv-row">
                  <span className="kv-key">Default Club Quota</span>
                  <span className="kv-val mono">{variant.defaultClubQuotaMB} MB</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Default Department Quota</span>
                  <span className="kv-val mono">{variant.defaultDeptQuotaMB} MB</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Max Single File Size</span>
                  <span className="kv-val mono">{variant.maxFileSizeMB} MB</span>
                </div>
              </div>
              <div className="kv-list">
                <div className="kv-row">
                  <span className="kv-key">Max Versions Retained</span>
                  <span className="kv-val mono">
                    {variant.maxVersionsPerFile === 0 ? "Unlimited" : variant.maxVersionsPerFile}
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Max Share Link TTL</span>
                  <span className="kv-val mono">{variant.maxShareTtlDays} days</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Signed Download TTL</span>
                  <span className="kv-val mono">{variant.signedDownloadTtlSeconds} seconds</span>
                </div>
              </div>
            </div>
            <p className="field-hint" style={{ marginTop: 14 }}>
              All values above are loaded from <span className="mono">backend/src/config/variant.js</span> so
              any policy rule can be inspected or adjusted cleanly in seconds.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
