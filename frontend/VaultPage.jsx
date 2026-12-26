import { useCallback, useEffect, useState } from "react";
import {
  HardDrive,
  FolderOpen,
  Trash2,
  Link2,
  ShieldAlert,
  Building2,
  Activity,
  LogOut,
  Upload,
  Search,
  Download,
  History,
  Pencil,
  RotateCcw,
  LayoutList,
  LayoutGrid,
  Menu,
  X,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { useAuth } from "../context/AuthContext.jsx";
import { apiRequest } from "../lib/api.js";
import {
  formatBytes,
  formatRelativeTime,
  getInitials,
  getMimeShortLabel,
  getRoleLabel,
  shortHash,
} from "../lib/format.js";
import { useToast } from "../components/Toast.jsx";
import { QuotaMeter } from "../components/QuotaMeter.jsx";
import { FileTypeBadgeIcon } from "../components/Icons.jsx";
import { UploadModal } from "../components/UploadModal.jsx";
import { VersionDrawer } from "../components/VersionDrawer.jsx";
import { ShareModal } from "../components/ShareModal.jsx";
import { ShareLinksPage } from "./ShareLinksPage.jsx";
import { AuditLogPage } from "./AuditLogPage.jsx";
import { AdminQuotasPage } from "./AdminQuotasPage.jsx";
import { SystemInfoPage } from "./SystemInfoPage.jsx";

export function VaultPage() {
  const { user, logout } = useAuth();
  const { showToast } = useToast();

  const canEdit = ["SUPER_ADMIN", "TENANT_ADMIN", "MEMBER"].includes(user.role);
  const isSuperAdmin = user.role === "SUPER_ADMIN";

  const [tab, setTab] = useState("files"); // files | trash | shares | audit | admin | system
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Usage & quota
  const [usage, setUsage] = useState(null);

  // File list state
  const [files, setFiles] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState("updated_desc");
  const [viewMode, setViewMode] = useState("table"); // table | grid
  const [page, setPage] = useState(1);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [filesError, setFilesError] = useState("");

  // Active modals & drawers
  const [uploadState, setUploadState] = useState(null); // { targetFile: null | file }
  const [versionFile, setVersionFile] = useState(null);
  const [shareState, setShareState] = useState(null); // { file, version }
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 260);
    return () => clearTimeout(t);
  }, [search]);

  const loadUsage = useCallback(async () => {
    try {
      const data = await apiRequest("/api/tenant/usage");
      setUsage(data);
    } catch {
      // Non-fatal
    }
  }, []);

  const loadFiles = useCallback(async () => {
    if (tab !== "files" && tab !== "trash") return;
    setLoadingFiles(true);
    setFilesError("");
    try {
      const params = new URLSearchParams({
        trash: String(tab === "trash"),
        category,
        sort,
        page: String(page),
        limit: "12",
      });
      if (debouncedSearch) params.set("q", debouncedSearch);

      const data = await apiRequest(`/api/files?${params.toString()}`);
      setFiles(data.files || []);
      setPagination(data.pagination || { page: 1, totalPages: 1, total: 0 });
    } catch (err) {
      setFilesError(err.message);
    } finally {
      setLoadingFiles(false);
    }
  }, [tab, category, sort, page, debouncedSearch]);

  useEffect(() => {
    loadUsage();
  }, [loadUsage]);

  useEffect(() => {
    loadFiles();
  }, [loadFiles]);

  function switchTab(next) {
    setTab(next);
    setPage(1);
    setSidebarOpen(false);
  }

  async function handleDownload(file) {
    try {
      const data = await apiRequest(`/api/files/${file.id}/download`);
      window.open(data.downloadUrl, "_blank", "noopener,noreferrer");
      showToast(`Signed download ready (expires in ${data.expiresInSeconds}s)`, "info");
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function handleMoveToTrash(file) {
    try {
      await apiRequest(`/api/files/${file.id}`, { method: "DELETE" });
      showToast(`Moved "${file.name}" to Trash`, "ok");
      loadFiles();
      loadUsage();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function handleRestoreFromTrash(file) {
    try {
      await apiRequest(`/api/files/${file.id}`, {
        method: "PATCH",
        body: { isDeleted: false },
      });
      showToast(`Restored "${file.name}"`, "ok");
      loadFiles();
      loadUsage();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  async function handleRenameSubmit(e) {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    setActionBusy(true);
    try {
      await apiRequest(`/api/files/${renameTarget.id}`, {
        method: "PATCH",
        body: { name: renameValue.trim() },
      });
      showToast("File renamed", "ok");
      setRenameTarget(null);
      loadFiles();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePermanentDelete() {
    if (!deleteTarget) return;
    setActionBusy(true);
    try {
      await apiRequest(`/api/files/${deleteTarget.id}?permanent=true`, { method: "DELETE" });
      showToast(`Permanently deleted "${deleteTarget.name}" & reclaimed quota`, "ok");
      setDeleteTarget(null);
      loadFiles();
      loadUsage();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      setActionBusy(false);
    }
  }

  const navItems = [
    { id: "files", label: "My Vault", icon: FolderOpen, count: usage?.stats?.activeFiles },
    { id: "shares", label: "Share Links", icon: Link2, count: usage?.stats?.activeShares },
    { id: "trash", label: "Trash", icon: Trash2, count: usage?.stats?.trashedFiles },
  ];

  const systemNavItems = [
    { id: "audit", label: "Audit Log", icon: ShieldAlert },
    ...(isSuperAdmin ? [{ id: "admin", label: "Tenant Quotas", icon: Building2 }] : []),
    { id: "system", label: "System & Variant", icon: Activity },
  ];

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop ${sidebarOpen ? "open" : ""}`}
        onClick={() => setSidebarOpen(false)}
      />

      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="sidebar-brand" style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div className="brand-mark">
            <div className="brand-icon">
              <HardDrive size={16} />
            </div>
            <span>CampusDrive</span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            style={{ display: sidebarOpen ? "inline-flex" : "none" }}
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <X size={17} />
          </button>
        </div>

        <div className="tenant-switcher">
          <div className="tenant-name truncate">{user.tenantName}</div>
          <div className="tenant-meta">
            <span>{user.tenantType === "DEPARTMENT" ? "Department" : "Club"}</span>
            <span className="badge badge-neutral" style={{ padding: "1px 6px", fontSize: 10.5 }}>
              {getRoleLabel(user.role)}
            </span>
          </div>
        </div>

        <div className="nav-group-label">Workspace</div>
        <nav className="nav-list" aria-label="Workspace navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${tab === item.id ? "active" : ""}`}
                onClick={() => switchTab(item.id)}
              >
                <Icon size={16} />
                <span>{item.label}</span>
                {item.count !== undefined && <span className="nav-count">{item.count}</span>}
              </button>
            );
          })}
        </nav>

        <div className="nav-group-label" style={{ marginTop: 10 }}>
          Governance
        </div>
        <nav className="nav-list" aria-label="Governance navigation">
          {systemNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${tab === item.id ? "active" : ""}`}
                onClick={() => switchTab(item.id)}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-spacer" />

        <div className="sidebar-quota">
          <QuotaMeter quota={usage?.quota} compact />
        </div>

        <div className="sidebar-user">
          <div className="user-avatar">{getInitials(user.name)}</div>
          <div className="user-info">
            <div className="user-name truncate">{user.name}</div>
            <div className="user-email truncate">{user.email}</div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="mobile-topbar">
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation"
          >
            <Menu size={20} />
          </button>
          <div className="brand-mark">
            <div className="brand-icon" style={{ width: 26, height: 26 }}>
              <HardDrive size={14} />
            </div>
            <span>CampusDrive</span>
          </div>
          {canEdit ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setUploadState({ targetFile: null })}
            >
              <Upload size={14} />
            </button>
          ) : (
            <span style={{ width: 32 }} />
          )}
        </header>

        <main className="workspace-content">
          {(tab === "files" || tab === "trash") && (
            <>
              <div className="page-header">
                <div>
                  <h1 className="page-title">{tab === "trash" ? "Trash" : "My Vault"}</h1>
                  <p className="page-subtitle">
                    {tab === "trash"
                      ? "Soft-deleted files stay here until restored or permanently removed to reclaim quota."
                      : `Isolated cloud storage for ${user.tenantName}. Private bucket with signed URLs.`}
                  </p>
                </div>
                <div className="page-actions">
                  {canEdit && tab === "files" && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setUploadState({ targetFile: null })}
                    >
                      <Upload size={15} />
                      Upload file
                    </button>
                  )}
                </div>
              </div>

              {tab === "files" && usage && (
                <div className="stats-strip">
                  <div className="stat-cell">
                    <div className="stat-label">Storage Used</div>
                    <div className="stat-value">{formatBytes(usage.quota.usedBytes)}</div>
                    <div className="stat-detail">of {formatBytes(usage.quota.quotaBytes)} quota</div>
                  </div>
                  <div className="stat-cell">
                    <div className="stat-label">Active Files</div>
                    <div className="stat-value">{usage.stats.activeFiles}</div>
                    <div className="stat-detail">{usage.stats.totalVersions} committed versions</div>
                  </div>
                  <div className="stat-cell">
                    <div className="stat-label">Active Share Links</div>
                    <div className="stat-value">{usage.stats.activeShares}</div>
                    <div className="stat-detail">Hashed &amp; time-limited</div>
                  </div>
                  <div className="stat-cell">
                    <div className="stat-label">Access Role</div>
                    <div className="stat-value" style={{ fontSize: 17, marginTop: 7 }}>
                      {getRoleLabel(user.role)}
                    </div>
                    <div className="stat-detail">{canEdit ? "Read, write & share" : "Read-only access"}</div>
                  </div>
                </div>
              )}

              <div className="toolbar">
                <div className="search-wrap">
                  <Search size={15} className="search-icon" />
                  <input
                    className="input"
                    type="search"
                    placeholder="Search files by name…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    aria-label="Search files"
                  />
                </div>

                <div className="toolbar-right">
                  <div className="segmented" role="group" aria-label="Filter by category">
                    {[
                      { id: "all", label: "All" },
                      { id: "documents", label: "Docs" },
                      { id: "images", label: "Images" },
                      { id: "archives", label: "ZIP" },
                    ].map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`seg-btn ${category === c.id ? "active" : ""}`}
                        onClick={() => {
                          setCategory(c.id);
                          setPage(1);
                        }}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>

                  <select
                    className="select"
                    style={{ width: "auto", height: 34, fontSize: 12.5 }}
                    value={sort}
                    onChange={(e) => setSort(e.target.value)}
                    aria-label="Sort files"
                  >
                    <option value="updated_desc">Newest first</option>
                    <option value="updated_asc">Oldest first</option>
                    <option value="name_asc">Name (A–Z)</option>
                    <option value="size_desc">Largest first</option>
                  </select>

                  <div className="segmented" role="group" aria-label="Switch layout">
                    <button
                      type="button"
                      className={`seg-btn ${viewMode === "table" ? "active" : ""}`}
                      onClick={() => setViewMode("table")}
                      title="List view"
                      aria-label="List view"
                    >
                      <LayoutList size={14} />
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${viewMode === "grid" ? "active" : ""}`}
                      onClick={() => setViewMode("grid")}
                      title="Grid view"
                      aria-label="Grid view"
                    >
                      <LayoutGrid size={14} />
                    </button>
                  </div>
                </div>
              </div>

              {filesError && (
                <div className="alert alert-error" style={{ marginBottom: 14 }}>
                  <AlertCircle size={16} />
                  <span>{filesError}</span>
                </div>
              )}

              {loadingFiles ? (
                <div className="panel" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="skeleton" style={{ height: 48 }} />
                  ))}
                </div>
              ) : files.length === 0 ? (
                <div className="panel">
                  <div className="empty-state">
                    <div className="empty-icon">
                      {tab === "trash" ? <Trash2 size={22} /> : <FolderOpen size={22} />}
                    </div>
                    <h3>{tab === "trash" ? "Trash is empty" : "No files found"}</h3>
                    <p>
                      {tab === "trash"
                        ? "Deleted files will appear here before permanent removal."
                        : debouncedSearch || category !== "all"
                          ? "Try clearing your search or category filter."
                          : "Upload your first file directly to private cloud storage."}
                    </p>
                    {canEdit && tab === "files" && !debouncedSearch && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ marginTop: 6 }}
                        onClick={() => setUploadState({ targetFile: null })}
                      >
                        <Upload size={15} />
                        Upload file
                      </button>
                    )}
                  </div>
                </div>
              ) : viewMode === "grid" ? (
                <div className="file-grid">
                  {files.map((f) => (
                    <article key={f.id} className="file-card">
                      <div className="file-card-top">
                        <FileTypeBadgeIcon mimeType={f.mimeType} size={18} />
                        <span className="badge badge-neutral mono">v{f.versionNumber}</span>
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <h3 className="file-name truncate" title={f.name}>
                          {f.name}
                        </h3>
                        <div className="file-sub" style={{ marginTop: 4 }}>
                          <span className="mono">{formatBytes(f.sizeBytes)}</span>
                          <span>·</span>
                          <span>{formatRelativeTime(f.updatedAt)}</span>
                        </div>
                      </div>
                      <div className="file-card-footer">
                        <span className="mono muted" style={{ fontSize: 11 }}>
                          {shortHash(f.sha256)}
                        </span>
                        <div className="row-actions">
                          {tab === "files" ? (
                            <>
                              <button type="button" className="btn btn-ghost btn-icon" title="Download" onClick={() => handleDownload(f)}>
                                <Download size={15} />
                              </button>
                              <button type="button" className="btn btn-ghost btn-icon" title="Versions" onClick={() => setVersionFile(f)}>
                                <History size={15} />
                              </button>
                              {canEdit && (
                                <button type="button" className="btn btn-ghost btn-icon" title="Share" onClick={() => setShareState({ file: f, version: null })}>
                                  <Link2 size={15} />
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              <button type="button" className="btn btn-ghost btn-icon" title="Restore" onClick={() => handleRestoreFromTrash(f)}>
                                <RotateCcw size={15} />
                              </button>
                              <button type="button" className="btn btn-danger-ghost btn-icon" title="Delete permanently" onClick={() => setDeleteTarget(f)}>
                                <Trash2 size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="panel">
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Name</th>
                          <th>Version</th>
                          <th>Size</th>
                          <th>Updated</th>
                          <th style={{ textAlign: "right" }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {files.map((f) => (
                          <tr key={f.id}>
                            <td>
                              <div className="file-cell">
                                <FileTypeBadgeIcon mimeType={f.mimeType} />
                                <div style={{ minWidth: 0 }}>
                                  <span className="file-name truncate" title={f.name}>
                                    {f.name}
                                  </span>
                                  <div className="file-sub">
                                    <span>{getMimeShortLabel(f.mimeType)}</span>
                                    <span>·</span>
                                    <span className="mono">{shortHash(f.sha256)}</span>
                                    {f.activeShareCount > 0 && (
                                      <>
                                        <span>·</span>
                                        <span style={{ color: "var(--ok)", fontWeight: 500 }}>
                                          {f.activeShareCount} shared
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="badge badge-brand mono"
                                style={{ border: "none", cursor: "pointer" }}
                                onClick={() => setVersionFile(f)}
                                title="Open version history"
                              >
                                v{f.versionNumber} ({f.versionCount})
                              </button>
                            </td>
                            <td className="mono">{formatBytes(f.sizeBytes)}</td>
                            <td className="muted">
                              <div>{formatRelativeTime(f.updatedAt)}</div>
                              <div style={{ fontSize: 11.5 }}>{f.ownerName}</div>
                            </td>
                            <td>
                              <div className="row-actions">
                                {tab === "files" ? (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon"
                                      title="Download (signed URL)"
                                      aria-label={`Download ${f.name}`}
                                      onClick={() => handleDownload(f)}
                                    >
                                      <Download size={15} />
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon"
                                      title="Version history"
                                      aria-label={`Versions of ${f.name}`}
                                      onClick={() => setVersionFile(f)}
                                    >
                                      <History size={15} />
                                    </button>
                                    {canEdit && (
                                      <>
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-icon"
                                          title="Share expiring link"
                                          aria-label={`Share ${f.name}`}
                                          onClick={() => setShareState({ file: f, version: null })}
                                        >
                                          <Link2 size={15} />
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-ghost btn-icon"
                                          title="Rename"
                                          aria-label={`Rename ${f.name}`}
                                          onClick={() => {
                                            setRenameTarget(f);
                                            setRenameValue(f.name);
                                          }}
                                        >
                                          <Pencil size={15} />
                                        </button>
                                        <button
                                          type="button"
                                          className="btn btn-danger-ghost btn-icon"
                                          title="Move to Trash"
                                          aria-label={`Trash ${f.name}`}
                                          onClick={() => handleMoveToTrash(f)}
                                        >
                                          <Trash2 size={15} />
                                        </button>
                                      </>
                                    )}
                                  </>
                                ) : (
                                  canEdit && (
                                    <>
                                      <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        onClick={() => handleRestoreFromTrash(f)}
                                      >
                                        <RotateCcw size={13} />
                                        Restore
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-danger-ghost btn-sm"
                                        onClick={() => setDeleteTarget(f)}
                                      >
                                        <Trash2 size={13} />
                                        Delete forever
                                      </button>
                                    </>
                                  )
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {pagination.totalPages > 1 && (
                    <div className="pagination">
                      <span>
                        Page {pagination.page} of {pagination.totalPages} ({pagination.total} files)
                      </span>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={page <= 1}
                          onClick={() => setPage((p) => Math.max(1, p - 1))}
                        >
                          Previous
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={page >= pagination.totalPages}
                          onClick={() => setPage((p) => p + 1)}
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === "shares" && (
            <ShareLinksPage canEdit={canEdit} onStatsChange={loadUsage} />
          )}

          {tab === "audit" && <AuditLogPage />}

          {tab === "admin" && isSuperAdmin && <AdminQuotasPage onQuotaChanged={loadUsage} />}

          {tab === "system" && <SystemInfoPage />}
        </main>
      </div>

      {/* Upload Modal (New file or New version) */}
      {uploadState && (
        <UploadModal
          targetFile={uploadState.targetFile}
          onClose={() => setUploadState(null)}
          onComplete={(_res, msg) => {
            showToast(msg, "ok");
            setUploadState(null);
            loadFiles();
            loadUsage();
            if (versionFile) setVersionFile(null);
          }}
        />
      )}

      {/* Version History Drawer */}
      {versionFile && (
        <VersionDrawer
          file={versionFile}
          canEdit={canEdit}
          onClose={() => setVersionFile(null)}
          onUploadNewVersion={(f) => setUploadState({ targetFile: f })}
          onShareVersion={(f, v) => setShareState({ file: f, version: v })}
          onVersionChanged={() => {
            loadFiles();
            loadUsage();
          }}
        />
      )}

      {/* Share Link Generator Modal */}
      {shareState && (
        <ShareModal
          file={shareState.file}
          pinnedVersion={shareState.version}
          onClose={() => setShareState(null)}
          onCreated={() => {
            loadFiles();
            loadUsage();
          }}
        />
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Rename file">
          <div className="modal" style={{ maxWidth: 420 }}>
            <div className="modal-header">
              <h2 className="modal-title">Rename file</h2>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setRenameTarget(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleRenameSubmit}>
              <div className="modal-body">
                <div className="field">
                  <label htmlFor="rename-input">New filename</label>
                  <input
                    id="rename-input"
                    className="input"
                    autoFocus
                    required
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-secondary" onClick={() => setRenameTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={actionBusy}>
                  {actionBusy ? <Loader2 size={14} className="spin" /> : null}
                  Save name
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Permanent Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Confirm permanent delete">
          <div className="modal" style={{ maxWidth: 430 }}>
            <div className="modal-header">
              <h2 className="modal-title">Delete permanently?</h2>
              <button type="button" className="btn btn-ghost btn-icon" onClick={() => setDeleteTarget(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="alert alert-error">
                <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  This removes <strong>{deleteTarget.name}</strong>, all its versions, and all share
                  links permanently. Unreferenced cloud objects are deleted and storage quota is reclaimed.
                </span>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-danger" disabled={actionBusy} onClick={handlePermanentDelete}>
                {actionBusy ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />}
                Delete forever
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
