import { useCallback, useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { HardDrive, Download, Lock, Clock, AlertCircle, Loader2, ShieldCheck } from "lucide-react";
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
    setLoading(true); setError("");
    try { setMeta(await apiRequest(`/api/public/share/${token}`, { auth: false })); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }, [token]);

  useEffect(() => { loadMeta(); }, [loadMeta]);
  useEffect(() => { const t = setInterval(() => setNowMs(Date.now()), 1000); return () => clearInterval(t); }, []);

  async function handleDownload(e) {
    e.preventDefault(); setDownloading(true); setAccessError("");
    try {
      const d = await apiRequest(`/api/public/share/${token}/access`, { method: "POST", body: { password: password || undefined }, auth: false });
      window.open(d.downloadUrl, "_blank", "noopener,noreferrer");
      await loadMeta();
    } catch (err) { setAccessError(err.message); if (err.status === 410) await loadMeta(); }
    finally { setDownloading(false); }
  }

  const effectiveStatus = meta ? (meta.status === "ACTIVE" && new Date(meta.expiresAt).getTime() <= nowMs ? "EXPIRED" : meta.status) : null;

  return (
    <div className="share-shell">
      <div style={{ marginBottom: 20 }}><Link to="/" className="brand-mark" style={{ textDecoration: "none" }}><div className="brand-icon"><HardDrive size={17} /></div><span>CampusDrive</span></Link></div>
      <div className="share-card">
        {loading ? <div className="skeleton" style={{ height: 150 }} />
          : error ? <div className="empty-state" style={{ padding: "24px 8px" }}><div className="empty-icon"><AlertCircle size={22} /></div><h3>Share link unavailable</h3><p>{error}</p></div>
          : meta ? (
            <>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18 }}>
                <FileTypeBadgeIcon mimeType={meta.mimeType} size={22} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <h1 style={{ fontSize: 17, fontWeight: 700, wordBreak: "break-word" }}>{meta.fileName}</h1>
                  <p className="field-hint">Shared by {meta.tenantName} · <span className="mono">v{meta.versionNumber}</span> · <span className="mono">{formatBytes(meta.sizeBytes)}</span></p>
                </div>
              </div>
              {effectiveStatus !== "ACTIVE" ? (
                <div className="alert alert-error"><AlertCircle size={17} /><span>{effectiveStatus === "REVOKED" ? "This link was revoked." : effectiveStatus === "EXPIRED" ? "This link has expired." : "Download limit reached."}</span></div>
              ) : (
                <form onSubmit={handleDownload} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div className="kv-list" style={{ borderTop: "1px solid var(--border-hairline)", borderBottom: "1px solid var(--border-hairline)" }}>
                    <div className="kv-row"><span className="kv-key" style={{ display: "flex", alignItems: "center", gap: 5 }}><Clock size={13} /> Expires in</span><span className="kv-val mono">{formatCountdown(meta.expiresAt, nowMs)}</span></div>
                    <div className="kv-row"><span className="kv-key">Valid until</span><span className="kv-val">{formatExactTime(meta.expiresAt)}</span></div>
                    <div className="kv-row"><span className="kv-key">Remaining downloads</span><span className="kv-val mono">{meta.remainingDownloads === null ? "Unlimited" : `${meta.remainingDownloads} left`}</span></div>
                  </div>
                  {meta.requiresPassword && (
                    <div className="field"><label htmlFor="public-share-pass" style={{ display: "flex", alignItems: "center", gap: 5 }}><Lock size={13} /> Passcode required</label><input id="public-share-pass" type="password" className="input" required placeholder="Enter link passcode" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
                  )}
                  {accessError && <div className="alert alert-error"><AlertCircle size={16} /><span>{accessError}</span></div>}
                  <button type="submit" className="btn btn-primary" style={{ width: "100%", height: 40 }} disabled={downloading}>{downloading ? <Loader2 size={16} className="spin" /> : <Download size={16} />} Download file securely</button>
                </form>
              )}
              <p className="field-hint" style={{ marginTop: 18, display: "flex", alignItems: "center", gap: 6 }}><ShieldCheck size={14} color="var(--ok)" /> Private cloud storage — downloads issue a 60s signed URL.</p>
            </>
          ) : null}
      </div>
    </div>
  );
}