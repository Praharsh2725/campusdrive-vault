import { useState } from "react";
import { X, Link2, Copy, Check, ShieldCheck, AlertCircle, Loader2 } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatExactTime } from "../lib/format.js";
import { useToast } from "./Toast.jsx";

const EXPIRY_OPTIONS = [
  { label: "5 minutes (demo)", seconds: 300 },
  { label: "1 hour", seconds: 3600 },
  { label: "24 hours", seconds: 86400 },
  { label: "7 days", seconds: 604800 },
];

export function ShareModal({ file, pinnedVersion = null, onClose, onCreated }) {
  const { showToast } = useToast();
  const [expiresInSeconds, setExpiresInSeconds] = useState(3600);
  const [maxDownloads, setMaxDownloads] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [createdShare, setCreatedShare] = useState(null);
  const [copied, setCopied] = useState(false);

  const shareUrl = createdShare
    ? `${window.location.origin}/s/${createdShare.token}`
    : "";

  async function handleCreate(e) {
    e.preventDefault();
    setBusy(true);
    setError("");

    try {
      const parsedMax = maxDownloads.trim() ? Number.parseInt(maxDownloads, 10) : null;
      if (parsedMax !== null && (Number.isNaN(parsedMax) || parsedMax < 1)) {
        setError("Max downloads must be a positive number (or leave blank for unlimited).");
        setBusy(false);
        return;
      }
      if (password && password.length < 4) {
        setError("Password must be at least 4 characters (or leave blank).");
        setBusy(false);
        return;
      }

      const data = await apiRequest(`/api/shares/file/${file.id}`, {
        method: "POST",
        body: {
          expiresInSeconds,
          maxDownloads: parsedMax,
          password: password || null,
          versionId: pinnedVersion ? pinnedVersion.id : null,
        },
      });

      setCreatedShare(data.share);
      if (onCreated) onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      showToast("Share link copied to clipboard", "ok");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast("Copy failed — select and copy manually.", "error");
    }
  }

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="share-modal-title">
      <div className="modal">
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 id="share-modal-title" className="modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Link2 size={17} color="var(--brand)" />
              Create expiring share link
            </h2>
            <p className="field-hint truncate" style={{ marginTop: 2 }}>
              {file.name} {pinnedVersion ? `· pinned to v${pinnedVersion.versionNumber}` : "· always latest version"}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close share dialog">
            <X size={18} />
          </button>
        </div>

        {createdShare ? (
          <>
            <div className="modal-body">
              <div className="alert alert-ok">
                <ShieldCheck size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  Share link ready. Only its <strong>SHA-256 hash</strong> is stored in the database, so
                  this raw link will not be shown again.
                </span>
              </div>

              <div className="field">
                <label>Copy link now</label>
                <div className="copy-box">
                  <code>{shareUrl}</code>
                  <button type="button" className="btn btn-primary btn-sm" onClick={copyUrl}>
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>

              <div className="kv-list">
                <div className="kv-row">
                  <span className="kv-key">Expires at</span>
                  <span className="kv-val mono">{formatExactTime(createdShare.expiresAt)}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Download limit</span>
                  <span className="kv-val">
                    {createdShare.maxDownloads ? `${createdShare.maxDownloads} downloads` : "Unlimited"}
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Password protection</span>
                  <span className="kv-val">
                    {createdShare.isPasswordProtected ? "Enabled" : "Off"}
                  </span>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <a href={shareUrl} target="_blank" rel="noreferrer" className="btn btn-secondary">
                Preview link
              </a>
              <button type="button" className="btn btn-primary" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={handleCreate}>
            <div className="modal-body">
              {error && (
                <div className="alert alert-error" role="alert">
                  <AlertCircle size={16} />
                  <span>{error}</span>
                </div>
              )}

              <div className="field">
                <label htmlFor="share-expiry">Link expiration</label>
                <select
                  id="share-expiry"
                  className="select"
                  value={expiresInSeconds}
                  onChange={(e) => setExpiresInSeconds(Number(e.target.value))}
                >
                  {EXPIRY_OPTIONS.map((opt) => (
                    <option key={opt.seconds} value={opt.seconds}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="share-max-hits">Max download count (optional)</label>
                <input
                  id="share-max-hits"
                  className="input"
                  type="number"
                  min={1}
                  max={1000}
                  placeholder="Unlimited — e.g. enter 1 for one-time link"
                  value={maxDownloads}
                  onChange={(e) => setMaxDownloads(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="share-password">Optional passcode</label>
                <input
                  id="share-password"
                  className="input"
                  type="password"
                  placeholder="Leave blank for link-only access"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <span className="field-hint">
                  Passcodes are bcrypt-hashed before storage. You can revoke this link instantly at any time.
                </span>
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />}
                Generate link
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
