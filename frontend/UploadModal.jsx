import { useRef, useState } from "react";
import { UploadCloud, X, CheckCircle2, Loader2, AlertCircle, FileUp } from "lucide-react";
import { apiRequest, uploadFileToSignedUrl } from "../lib/api.js";
import { computeSha256, formatBytes } from "../lib/format.js";

const STEPS = [
  { id: "hash", label: "Computing SHA-256 checksum in browser" },
  { id: "reserve", label: "Reserving storage quota atomically (DB lock)" },
  { id: "upload", label: "Uploading directly to private cloud storage" },
  { id: "confirm", label: "Verifying blob integrity & committing version" },
];

export function UploadModal({ onClose, onComplete, targetFile = null }) {
  const inputRef = useRef(null);
  const activeUploadRef = useRef(null);
  const pendingRef = useRef(null);

  const [file, setFile] = useState(null);
  const [note, setNote] = useState("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState(null); // hash | reserve | upload | confirm | done
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");

  function pickFile(selected) {
    if (!selected) return;
    setError("");
    setFile(selected);
  }

  async function abortPendingIfAny() {
    if (activeUploadRef.current) {
      activeUploadRef.current.abort();
      activeUploadRef.current = null;
    }
    if (pendingRef.current) {
      const { fileId, versionId } = pendingRef.current;
      pendingRef.current = null;
      try {
        await apiRequest(`/api/files/${fileId}/versions/${versionId}/abort`, { method: "POST" });
      } catch {
        // Server sweeper also cleans expired reservations automatically
      }
    }
  }

  async function handleClose() {
    if (busy) {
      await abortPendingIfAny();
    }
    onClose();
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!file) {
      setError("Please select a file to upload.");
      return;
    }

    setBusy(true);
    setError("");
    setProgress(0);

    try {
      // Step 1: Client-side SHA-256 digest
      setStage("hash");
      const sha256 = await computeSha256(file);

      // Step 2: Atomic quota reservation + signed upload URL
      setStage("reserve");
      const init = await apiRequest("/api/files/init-upload", {
        method: "POST",
        body: {
          fileName: targetFile ? targetFile.name : file.name,
          mimeType: file.type || "application/octet-stream",
          sizeBytes: file.size,
          sha256,
          fileId: targetFile ? targetFile.id : undefined,
          note: note.trim() || undefined,
        },
      });
      pendingRef.current = { fileId: init.fileId, versionId: init.versionId };

      // Step 3: Direct browser -> Supabase private bucket upload
      setStage("upload");
      const uploader = uploadFileToSignedUrl(init.uploadUrl, file, setProgress);
      activeUploadRef.current = uploader;
      await uploader.promise;
      activeUploadRef.current = null;

      // Step 4: Verify blob & commit metadata transactionally
      setStage("confirm");
      const confirmed = await apiRequest(
        `/api/files/${init.fileId}/versions/${init.versionId}/confirm`,
        { method: "POST" }
      );
      pendingRef.current = null;

      setStage("done");
      setTimeout(() => {
        onComplete(confirmed, targetFile ? `Uploaded v${confirmed.versionNumber}` : `Uploaded ${file.name}`);
      }, 420);
    } catch (err) {
      if (err?.name === "AbortError") {
        setError("Upload cancelled. Reserved quota was released.");
      } else {
        await abortPendingIfAny();
        setError(err?.message || "Upload failed. Please try again.");
      }
      setStage(null);
      setBusy(false);
    }
  }

  function stepStatus(id) {
    if (!stage) return "idle";
    if (stage === "done") return "done";
    const order = STEPS.map((s) => s.id);
    const currentIdx = order.indexOf(stage);
    const idx = order.indexOf(id);
    if (idx < currentIdx) return "done";
    if (idx === currentIdx) return "active";
    return "idle";
  }

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="upload-modal-title">
      <div className="modal">
        <div className="modal-header">
          <div>
            <h2 id="upload-modal-title" className="modal-title">
              {targetFile ? `Upload new version — ${targetFile.name}` : "Upload to vault"}
            </h2>
            <p className="field-hint" style={{ marginTop: 2 }}>
              Direct-to-cloud signed upload with atomic quota reservation
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={handleClose}
            aria-label="Close upload dialog"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            {error && (
              <div className="alert alert-error" role="alert">
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{error}</span>
              </div>
            )}

            <div
              className={`dropzone ${dragging ? "dragging" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                if (!busy) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (!busy && e.dataTransfer.files?.[0]) pickFile(e.dataTransfer.files[0]);
              }}
              onClick={() => !busy && inputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && !busy) {
                  e.preventDefault();
                  inputRef.current?.click();
                }
              }}
            >
              <input
                ref={inputRef}
                type="file"
                hidden
                disabled={busy}
                onChange={(e) => pickFile(e.target.files?.[0])}
              />
              {file ? (
                <>
                  <FileUp size={26} color="var(--brand)" style={{ margin: "0 auto" }} />
                  <div className="dropzone-title truncate">{file.name}</div>
                  <div className="dropzone-sub mono">
                    {formatBytes(file.size)} · {file.type || "application/octet-stream"}
                  </div>
                </>
              ) : (
                <>
                  <UploadCloud size={28} color="var(--ink-muted)" style={{ margin: "0 auto" }} />
                  <div className="dropzone-title">Drop a file here, or click to browse</div>
                  <div className="dropzone-sub">
                    PDF, images, DOCX, PPTX, XLSX, TXT, MD, CSV, JSON, or ZIP
                  </div>
                </>
              )}
            </div>

            <div className="field">
              <label htmlFor="upload-note">Version note (optional)</label>
              <input
                id="upload-note"
                className="input"
                type="text"
                maxLength={240}
                disabled={busy}
                placeholder={targetFile ? "e.g., Fixed syllabus dates & added citations" : "e.g., Final club charter"}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>

            {stage && (
              <div className="pipeline">
                {STEPS.map((s) => {
                  const st = stepStatus(s.id);
                  return (
                    <div key={s.id} className={`pipeline-step ${st}`}>
                      {st === "done" && <CheckCircle2 size={14} />}
                      {st === "active" && <Loader2 size={14} className="spin" />}
                      {st === "idle" && (
                        <span
                          style={{
                            width: 14,
                            height: 14,
                            borderRadius: "50%",
                            border: "1.5px solid var(--border-strong)",
                            display: "inline-block",
                          }}
                        />
                      )}
                      <span>{s.label}</span>
                      {s.id === "upload" && st === "active" && (
                        <span className="mono" style={{ marginLeft: "auto" }}>
                          {progress}%
                        </span>
                      )}
                    </div>
                  );
                })}
                {stage === "upload" && (
                  <div className="progress-bar">
                    <div className="progress-fill" style={{ width: `${progress}%` }} />
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={handleClose}>
              {busy ? "Cancel upload" : "Close"}
            </button>
            <button type="submit" className="btn btn-primary" disabled={!file || busy}>
              {busy ? (
                <>
                  <Loader2 size={15} className="spin" />
                  Uploading…
                </>
              ) : targetFile ? (
                "Upload new version"
              ) : (
                "Upload securely"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
