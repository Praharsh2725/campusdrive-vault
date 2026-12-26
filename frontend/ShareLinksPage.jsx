import { useCallback, useEffect, useState } from "react";
import { Link2, Lock, Ban, RefreshCw, AlertCircle } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatCountdown, formatExactTime } from "../lib/format.js";
import { useToast } from "../components/Toast.jsx";

const STATUS_BADGE = {
  ACTIVE: "badge-ok",
  EXPIRED: "badge-warn",
  EXHAUSTED: "badge-warn",
  REVOKED: "badge-danger",
};

export function ShareLinksPage({ canEdit, onStatsChange }) {
  const { showToast } = useToast();
  const [shares, setShares] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [nowMs, setNowMs] = useState(Date.now());
  const [revokingId, setRevokingId] = useState(null);

  const loadShares = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest("/api/shares");
      setShares(data.shares || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadShares();
  }, [loadShares]);

  // Live countdown ticker
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function handleRevoke(share) {
    setRevokingId(share.id);
    try {
      await apiRequest(`/api/shares/${share.id}`, { method: "DELETE" });
      showToast(`Revoked share link for ${share.fileName}`, "ok");
      await loadShares();
      if (onStatsChange) onStatsChange();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Share Links</h1>
          <p className="page-subtitle">
            Hashed, time-limited links with optional hit limits, passcodes, and instant revocation.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={loadShares}>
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
                <div key={i} className="skeleton" style={{ height: 44 }} />
              ))}
            </div>
          ) : shares.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">
                <Link2 size={22} />
              </div>
              <h3>No share links yet</h3>
              <p>Open any file in your vault and click Share to generate a secure expiring link.</p>
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>File</th>
                  <th>Status</th>
                  <th>Expires</th>
                  <th>Downloads</th>
                  <th>Created by</th>
                  <th style={{ textAlign: "right" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {shares.map((s) => {
                  const isLive = s.status === "ACTIVE" && new Date(s.expiresAt).getTime() > nowMs;
                  const liveStatus =
                    s.status === "ACTIVE" && !isLive ? "EXPIRED" : s.status;

                  return (
                    <tr key={s.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{s.fileName}</div>
                        <div className="file-sub">
                          <span className="mono">
                            {s.pinnedVersion ? `Pinned v${s.pinnedVersion}` : "Latest version"}
                          </span>
                          {s.isPasswordProtected && (
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                              <Lock size={11} /> Passcode
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${STATUS_BADGE[liveStatus] || "badge-neutral"}`}>
                          {liveStatus}
                        </span>
                      </td>
                      <td>
                        <div className="mono">{liveStatus === "ACTIVE" ? formatCountdown(s.expiresAt, nowMs) : "—"}</div>
                        <div className="file-sub">{formatExactTime(s.expiresAt)}</div>
                      </td>
                      <td className="mono">
                        {s.downloadCount}
                        {s.maxDownloads !== null ? ` / ${s.maxDownloads}` : " / ∞"}
                      </td>
                      <td className="muted">{s.createdByName}</td>
                      <td>
                        <div className="row-actions">
                          {canEdit && liveStatus === "ACTIVE" ? (
                            <button
                              type="button"
                              className="btn btn-danger-ghost btn-sm"
                              disabled={revokingId === s.id}
                              onClick={() => handleRevoke(s)}
                            >
                              <Ban size={13} />
                              Revoke
                            </button>
                          ) : (
                            <span className="muted" style={{ fontSize: 12 }}>
                              {s.revokedAt ? formatExactTime(s.revokedAt) : "—"}
                            </span>
                          )}
                        </div>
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
