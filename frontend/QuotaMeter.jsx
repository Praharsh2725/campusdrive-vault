import { formatBytes } from "../lib/format.js";

export function QuotaMeter({ quota, compact = false }) {
  if (!quota) return null;

  const { quotaBytes, usedBytes, reservedBytes, percentUsed } = quota;
  const usedPct = quotaBytes > 0 ? Math.min(100, (usedBytes / quotaBytes) * 100) : 0;
  const reservedPct = quotaBytes > 0 ? Math.min(100 - usedPct, (reservedBytes / quotaBytes) * 100) : 0;

  const level = percentUsed >= 90 ? "danger" : percentUsed >= 75 ? "warn" : "";

  return (
    <div>
      <div className="quota-header">
        <span className="quota-label">{compact ? "Storage Quota" : "Workspace Quota"}</span>
        <span className="quota-percent">{percentUsed.toFixed(1)}%</span>
      </div>
      <div
        className="quota-track"
        role="progressbar"
        aria-valuenow={percentUsed}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Storage quota used"
      >
        <div className={`quota-fill-used ${level}`} style={{ width: `${usedPct}%` }} />
        {reservedPct > 0 && <div className="quota-fill-reserved" style={{ width: `${reservedPct}%` }} />}
      </div>
      <div className="quota-meta">
        <span>
          {formatBytes(usedBytes)} / {formatBytes(quotaBytes)}
        </span>
        {reservedBytes > 0 ? (
          <span style={{ color: "var(--warn)", fontWeight: 600 }}>
            +{formatBytes(reservedBytes)} pending
          </span>
        ) : (
          <span>{formatBytes(Math.max(0, quotaBytes - usedBytes - reservedBytes))} free</span>
        )}
      </div>
    </div>
  );
}
