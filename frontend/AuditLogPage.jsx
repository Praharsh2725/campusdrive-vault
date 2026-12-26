import { useCallback, useEffect, useState } from "react";
import { ShieldAlert, RefreshCw, ChevronDown, ChevronUp } from "lucide-react";
import { apiRequest } from "../lib/api.js";
import { formatExactTime } from "../lib/format.js";

const ACTION_FILTERS = [
  { value: "", label: "All events" },
  { value: "UPLOAD_COMMIT", label: "Uploads" },
  { value: "NEW_VERSION_COMMIT", label: "New versions" },
  { value: "VERSION_RESTORE", label: "Restores" },
  { value: "SHARE_CREATED", label: "Shares created" },
  { value: "SHARE_ACCESSED", label: "Share downloads" },
  { value: "SHARE_REVOKED", label: "Shares revoked" },
  { value: "QUOTA_REJECTED", label: "Quota blocks" },
  { value: "FILE_PERMANENTLY_DELETED", label: "Hard deletes" },
];

function badgeClass(action) {
  if (action.includes("REJECTED") || action.includes("DELETED") || action.includes("REVOKED")) {
    return "badge-danger";
  }
  if (action.includes("EXPIRED")) return "badge-warn";
  if (action.includes("COMMIT") || action.includes("RESTORE") || action.includes("UPDATED")) {
    return "badge-ok";
  }
  return "badge-neutral";
}

export function AuditLogPage() {
  const [logs, setLogs] = useState([]);
  const [actionFilter, setActionFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const qs = actionFilter ? `?action=${encodeURIComponent(actionFilter)}` : "";
      const data = await apiRequest(`/api/tenant/audit-logs${qs}`);
      setLogs(data.logs || []);
    } finally {
      setLoading(false);
    }
  }, [actionFilter]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Audit Log</h1>
          <p className="page-subtitle">
            Immutable chronological record of uploads, restores, share access, and quota rejections.
          </p>
        </div>
        <div className="page-actions">
          <select
            className="select"
            style={{ width: "auto", minWidth: 165, height: 36 }}
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            aria-label="Filter audit events"
          >
            {ACTION_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-secondary" onClick={loadLogs}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </div>

      <div className="panel">
        <div className="table-scroll">
          {loading ? (
            <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 10 }}>
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="skeleton" style={{ height: 42 }} />
              ))}
            </div>
          ) : logs.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">
                <ShieldAlert size={22} />
              </div>
              <h3>No audit events found</h3>
              <p>Actions performed in this workspace will be logged immutably here.</p>
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Actor</th>
                  <th>Timestamp</th>
                  <th style={{ textAlign: "right" }}>Metadata</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => {
                  const open = expandedId === log.id;
                  return (
                    <tr key={log.id}>
                      <td colSpan={1}>
                        <span className={`badge mono ${badgeClass(log.action)}`}>
                          {log.action}
                        </span>
                        {open && (
                          <pre className="json-box">
                            {JSON.stringify(log.metadata || {}, null, 2)}
                          </pre>
                        )}
                      </td>
                      <td className="mono muted">{log.actorLabel}</td>
                      <td className="muted">{formatExactTime(log.createdAt)}</td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setExpandedId(open ? null : log.id)}
                        >
                          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          {open ? "Hide" : "Inspect"}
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
