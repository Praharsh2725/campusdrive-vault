import { useCallback, useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import {
  HardDrive,
  Download,
  Lock,
  Clock,
  AlertCircle,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatBytes, formatCountdown, formatExactTime } from "../lib/format.js";
import { FileTypeBadgeIcon } from "../components/Icons.jsx";

export function PublicSharePage() {
  const { token } = useParams();
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [accessError, setAccessError] = useState("");
  const [nowMs, setNowMs] = useState(Date.now());

  const loadMeta = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest(`/api/public/share/${token}`, { auth: false });
      setMeta(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function handleDownload(e) {
    e.preventDefault();
    setDownloading(true);
    setAccessError("");
    try {
      const data = await apiRequest(`/api/public/share/${token}/access`, {
        method: "POST",
        body: { password: password || undefined },
        auth: false,
      });
      window.open(data.downloadUrl, "_blank", "noopener,noreferrer");
      await loadMeta();
    } catch (err) {
      setAccessError(err.message);
      if (err.status === 410) await loadMeta();
    } finally {
      setDownloading(false);
    }
  }

  const isExpired = meta && new Date(meta.expiresAt).getTime() <= nowMs;
  const effectiveStatus = meta ? (meta.status === "ACTIVE" && isExpired ? "EXPIRED" : meta.status) : null;

  return (
    <div className="share-shell">
      <div style={{ marginBottom: 20 }}>
        <Link to="/" className="brand-mark" style={{ textDecoration: "none" }}>
          <div className="brand-icon">
            <HardDrive size={17} />
          </div>
          <span>CampusDrive</span>
        </Link>
      </div>

      <div className="share-card">
        {loading ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="skeleton" style={{ height: 28, width: "60%" }} />
            <div className="skeleton" style={{ height: 64 }} />
            <div className="skeleton" style={{ height: 40 }} />
          </div>
        ) : error ? (
          <div className="empty-state" style={{ padding: "24px 8px" }}>
            <div className="empty-icon">
              <AlertCircle size={22} />
            </div>
            <h3>Share link unavailable</h3>
            <p>{error}</p>
          </div>
        ) : meta ? (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
              <FileTypeBadgeIcon mimeType={meta.mimeType} size={22} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <h1 style={{ fontSize: 17, fontWeight: 700, wordBreak: "break-word" }}>
                  {meta.fileName}
                </h1>
                <p className="field-hint">
                  Shared by {meta.tenantName} · <span className="mono">v{meta.versionNumber}</span> ·{" "}
                  <span className="mono">{formatBytes(meta.sizeBytes)}</span>
                </p>
              </div>
            </div>

            {effectiveStatus !== "ACTIVE" ? (
              <div className="alert alert-error" style={{ marginBottom: 16 }}>
                <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  {effectiveStatus === "REVOKED" && "This share link was revoked by the workspace owner."}
                  {effectiveStatus === "EXPIRED" && "This share link has expired and can no longer be accessed."}
                  {effectiveStatus === "EXHAUSTED" && "The maximum download limit for this share link has been reached."}
                </span>
              </div>
            ) : (
              <form onSubmit={handleDownload} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div className="kv-list" style={{ borderTop: "1px solid var(--border-hairline)", borderBottom: "1px solid var(--border-hairline)" }}>
                  <div className="kv-row">
                    <span className="kv-key" style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      <Clock size={13} /> Expires in
                    </span>
                    <span className="kv-val mono">{formatCountdown(meta.expiresAt, nowMs)}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Valid until</span>
                    <span className="kv-val">{formatExactTime(meta.expiresAt)}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Remaining downloads</span>
                    <span className="kv-val mono">
                      {meta.remainingDownloads === null ? "Unlimited" : `${meta.remainingDownloads} left`}
                    </span>
                  </div>
                </div>

                {meta.requiresPassword && (
                  <div className="field">
                    <label htmlFor="public-share-pass" style={{ display: "flex", alignItems: "center", gap: 5 }}>
                      <Lock size={13} /> Passcode required
                    </label>
                    <input
                      id="public-share-pass"
                      type="password"
                      className="input"
                      required
                      placeholder="Enter link passcode"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                )}

                {accessError && (
                  <div className="alert alert-error" role="alert">
                    <AlertCircle size={16} />
                    <span>{accessError}</span>
                  </div>
                )}

                <button type="submit" className="btn btn-primary" style={{ width: "100%", height: 40 }} disabled={downloading}>
                  {downloading ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
                  Download file securely
                </button>
              </form>
            )}

            <p className="field-hint" style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 6 }}>
              <ShieldCheck size={14} color="var(--ok)" style={{ flexShrink: 0 }} />
              Private cloud storage — downloads issue a single-use 60s signed URL.
            </p>
          </>
        ) : null}
      </div>
    </div>
  );
}
