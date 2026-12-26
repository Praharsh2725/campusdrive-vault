import { useCallback, useEffect, useState } from "react";
import {
  X,
  History,
  Download,
  RotateCcw,
  Upload,
  Copy,
  Link2,
  Loader2,
  AlertCircle,
} from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatBytes, formatExactTime, shortHash } from "../lib/format.js";
import { useToast } from "./Toast.jsx";

export function VersionDrawer({
  file,
  canEdit,
  onClose,
  onUploadNewVersion,
  onShareVersion,
  onVersionChanged,
}) {
  const { showToast } = useToast();
  const [versions, setVersions] = useState([]);
  const [currentVersionId, setCurrentVersionId] = useState(file.currentVersionId);
  const [loading, setLoading] = useState(true);
  const [restoringId, setRestoringId] = useState(null);
  const [error, setError] = useState("");

  const loadVersions = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await apiRequest(`/api/files/${file.id}/versions`);
      setVersions(data.versions);
      setCurrentVersionId(data.file.currentVersionId);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [file.id]);

  useEffect(() => {
    loadVersions();
  }, [loadVersions]);

  async function handleDownload(versionId) {
    try {
      const data = await apiRequest(`/api/files/${file.id}/download?versionId=${versionId}`);
      window.open(data.downloadUrl, "_blank", "noopener,noreferrer");
      showToast(`Opened signed link for v${data.versionNumber} (valid ${data.expiresInSeconds}s)`, "info");
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function handleRestore(version) {
    setRestoringId(version.id);
    try {
      const data = await apiRequest(`/api/files/${file.id}/versions/${version.id}/restore`, {
        method: "POST",
      });
      showToast(`Restored v${version.versionNumber} as new head v${data.version.versionNumber}`, "ok");
      await loadVersions();
      onVersionChanged();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setRestoringId(null);
    }
  }

  async function copyDigest(hash) {
    try {
      await navigator.clipboard.writeText(hash);
      showToast("SHA-256 checksum copied", "ok");
    } catch {
      showToast("Could not copy checksum", "error");
    }
  }

  return (
    <div
      className="overlay overlay-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="File version history"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer">
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <History size={16} color="var(--brand)" />
              <h2 className="modal-title truncate">Version History</h2>
            </div>
            <p className="field-hint truncate" style={{ marginTop: 2 }}>
              {file.name}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close drawer">
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body">
          {canEdit && (
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: "100%", marginBottom: 18 }}
              onClick={() => onUploadNewVersion(file)}
            >
              <Upload size={15} />
              Upload new version
            </button>
          )}

          {error && (
            <div className="alert alert-error" style={{ marginBottom: 14 }}>
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {[1, 2, 3].map((i) => (
                <div key={i} className="skeleton" style={{ height: 96, borderRadius: 10 }} />
              ))}
            </div>
          ) : versions.length === 0 ? (
            <div className="empty-state">
              <p>No committed versions found.</p>
            </div>
          ) : (
            <div className="version-list">
              {versions.map((v) => {
                const isCurrent = v.id === currentVersionId;
                return (
                  <div key={v.id} className={`version-item ${isCurrent ? "current" : ""}`}>
                    <div className="version-top">
                      <div className="version-title">
                        <span className="mono" style={{ fontWeight: 700 }}>
                          v{v.versionNumber}
                        </span>
                        {isCurrent && <span className="badge badge-brand">Current</span>}
                        {v.restoredFromVersion && (
                          <span className="badge badge-neutral">
                            from v{v.restoredFromVersion}
                          </span>
                        )}
                      </div>
                      <span className="mono muted">{formatBytes(v.sizeBytes)}</span>
                    </div>

                    {v.note && (
                      <p style={{ marginTop: 5, fontSize: 12.5, color: "var(--ink-secondary)" }}>
                        {v.note}
                      </p>
                    )}

                    <div className="version-meta">
                      <span>{v.uploadedByName}</span>
                      <span>{formatExactTime(v.createdAt)}</span>
                      <button
                        type="button"
                        className="hash-chip"
                        onClick={() => copyDigest(v.sha256)}
                        title="Click to copy full SHA-256 digest"
                      >
                        <Copy size={10} />
                        {shortHash(v.sha256)}
                      </button>
                    </div>

                    <div className="version-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleDownload(v.id)}
                      >
                        <Download size={13} />
                        Download
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => onShareVersion(file, v)}
                        >
                          <Link2 size={13} />
                          Share v{v.versionNumber}
                        </button>
                      )}
                      {canEdit && !isCurrent && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={restoringId === v.id}
                          onClick={() => handleRestore(v)}
                        >
                          {restoringId === v.id ? (
                            <Loader2 size={13} className="spin" />
                          ) : (
                            <RotateCcw size={13} />
                          )}
                          Restore as latest
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <p className="field-hint" style={{ marginTop: 18, lineHeight: 1.5 }}>
            Restoring an older version is non-destructive: CampusDrive creates a new head
            version reusing the existing encrypted object key so zero extra storage quota is billed.
          </p>
        </div>
      </div>
    </div>
  );
}
