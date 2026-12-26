import { useCallback, useEffect, useState } from "react";
import { Building2, Save, RefreshCw, AlertCircle } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatBytes } from "../lib/format.js";
import { useToast } from "../components/Toast.jsx";

export function AdminQuotasPage({ onQuotaChanged }) {
  const { showToast } = useToast();
  const [tenants, setTenants] = useState([]);
  const [draftMB, setDraftMB] = useState({});
  const [savingId, setSavingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadTenants = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest("/api/tenant/admin/tenants");
      setTenants(data.tenants || []);
      const map = {};
      for (const t of data.tenants || []) {
        map[t.id] = String(Math.round(t.quotaBytes / (1024 * 1024)));
      }
      setDraftMB(map);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTenants();
  }, [loadTenants]);

  async function saveQuota(tenant) {
    const mb = Number(draftMB[tenant.id]);
    if (!Number.isFinite(mb) || mb < 1 || mb > 500) {
      showToast("Enter a quota between 1 MB and 500 MB", "error");
      return;
    }

    setSavingId(tenant.id);
    try {
      await apiRequest(`/api/tenant/admin/tenants/${tenant.id}/quota`, {
        method: "PATCH",
        body: { quotaBytes: Math.round(mb * 1024 * 1024) },
      });
      showToast(`Updated ${tenant.name} quota to ${mb} MB`, "ok");
      await loadTenants();
      if (onQuotaChanged) onQuotaChanged();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Tenant Quotas</h1>
          <p className="page-subtitle">
            Super Admin console to allocate and monitor storage quotas across ABES clubs and departments.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={loadTenants}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: 14 }}>
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      <div className="panel">
        <div className="table-scroll">
          {loading ? (
            <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
              {[1, 2, 3].map((i) => (
                <div key={i} className="skeleton" style={{ height: 50 }} />
              ))}
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Workspace</th>
                  <th>Members</th>
                  <th>Files</th>
                  <th>Usage</th>
                  <th>Quota (MB)</th>
                  <th style={{ textAlign: "right" }}>Save</th>
                </tr>
              </thead>
              <tbody>
                {tenants.map((t) => {
                  const pct = t.quotaBytes > 0 ? Math.min(100, ((t.usedBytes + t.reservedBytes) / t.quotaBytes) * 100) : 0;
                  return (
                    <tr key={t.id}>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <div className="file-type-icon doc">
                            <Building2 size={16} />
                          </div>
                          <div>
                            <div style={{ fontWeight: 600 }}>{t.name}</div>
                            <div className="file-sub mono">{t.type} · {t.slug}</div>
                          </div>
                        </div>
                      </td>
                      <td className="mono">{t.memberCount}</td>
                      <td className="mono">{t.fileCount}</td>
                      <td style={{ minWidth: 180 }}>
                        <div className="quota-track" style={{ marginBottom: 5 }}>
                          <div
                            className={`quota-fill-used ${pct >= 90 ? "danger" : pct >= 75 ? "warn" : ""}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="file-sub mono">
                          {formatBytes(t.usedBytes)} / {formatBytes(t.quotaBytes)} ({pct.toFixed(1)}%)
                        </div>
                      </td>
                      <td style={{ width: 120 }}>
                        <input
                          type="number"
                          min={1}
                          max={500}
                          className="input mono"
                          style={{ height: 34 }}
                          value={draftMB[t.id] ?? ""}
                          onChange={(e) => setDraftMB((prev) => ({ ...prev, [t.id]: e.target.value }))}
                          aria-label={`Quota in MB for ${t.name}`}
                        />
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={savingId === t.id}
                          onClick={() => saveQuota(t)}
                        >
                          <Save size={13} />
                          Apply
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
