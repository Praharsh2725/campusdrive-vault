/** Formats byte counts into crisp human-readable units */
export function formatBytes(bytes, decimals = 2) {
  const num = Number(bytes || 0);
  if (num <= 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(num) / Math.log(k)));
  const val = num / Math.pow(k, i);
  return `${val >= 10 || i === 0 ? val.toFixed(0) : val.toFixed(decimals)} ${sizes[i]}`;
}

/** Computes SHA-256 hex digest right in the browser using native Web Crypto API */
export async function computeSha256(file) {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Shortens a 64-char SHA-256 digest for clean table display */
export function shortHash(hash) {
  if (!hash || hash.length < 14) return hash || "—";
  return `${hash.slice(0, 8)}…${hash.slice(-6)}`;
}

/** Relative time formatter (e.g., "2m ago", "3d ago") */
export function formatRelativeTime(iso) {
  if (!iso) return "—";
  const diffSec = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 45) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatExactTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Countdown formatter for expiring share links */
export function formatCountdown(expiresIso, nowMs = Date.now()) {
  const diffMs = new Date(expiresIso).getTime() - nowMs;
  if (diffMs <= 0) return "Expired";
  const totalSec = Math.floor(diffMs / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  if (m > 0) return `${m}m ${s}s left`;
  return `${s}s left`;
}

export function getMimeCategory(mime) {
  const m = String(mime || "").toLowerCase();
  if (m === "application/pdf") return "pdf";
  if (m.startsWith("image/")) return "image";
  if (m.includes("zip")) return "archive";
  return "doc";
}

export function getMimeShortLabel(mime) {
  const m = String(mime || "").toLowerCase();
  if (m === "application/pdf") return "PDF";
  if (m.startsWith("image/")) return m.split("/")[1]?.toUpperCase() || "IMG";
  if (m.includes("wordprocessingml")) return "DOCX";
  if (m.includes("presentationml")) return "PPTX";
  if (m.includes("spreadsheetml")) return "XLSX";
  if (m.includes("zip")) return "ZIP";
  if (m === "text/markdown") return "MD";
  if (m === "text/csv") return "CSV";
  if (m === "application/json") return "JSON";
  if (m === "text/plain") return "TXT";
  return "FILE";
}

export function getRoleLabel(role) {
  switch (role) {
    case "SUPER_ADMIN":
      return "Super Admin";
    case "TENANT_ADMIN":
      return "Dept Admin";
    case "MEMBER":
      return "Member";
    case "VIEWER":
      return "Viewer";
    default:
      return role || "Member";
  }
}

export function getInitials(name) {
  return String(name || "U")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}
