/**
 * SINGLE SOURCE OF TRUTH — Personal Variant Configuration
 * ============================================================================
 * Update these values using the last two digits of your roll number
 * from the official CampusDrive (Problem 3) PDF before submitting!
 *
 * Keeping all rules isolated here also makes any "small live change"
 * during the viva instant and clean.
 */

const MB = 1024 * 1024;

export const VARIANT = Object.freeze({
  APP_NAME: "CampusDrive",
  PROBLEM_CODE: "Problem 3 — Multi-Tenant SaaS File Vault",

  // Replace "00" with the last 2 digits of your roll number
  ROLL_SUFFIX: "00",

  // Default storage quota assigned to each newly seeded ABES club/department
  DEFAULT_CLUB_QUOTA_BYTES: 50 * MB,       // e.g. 50 MB
  DEFAULT_DEPT_QUOTA_BYTES: 150 * MB,      // e.g. 150 MB

  // Max allowed size for a single uploaded file version (Supabase free default max: 50 MB)
  MAX_FILE_SIZE_BYTES: 20 * MB,            // e.g. 20 MB

  // Maximum committed versions retained per logical file
  // (Set to 0 for unlimited, or e.g. 5 to match your PDF variant)
  MAX_VERSIONS_PER_FILE: 10,

  // Expiring share link policies
  DEFAULT_SHARE_TTL_SECONDS: 60 * 60,      // 1 hour default
  MAX_SHARE_TTL_SECONDS: 7 * 24 * 60 * 60, // 7 days max
  SIGNED_DOWNLOAD_TTL_SECONDS: 60,         // Short-lived redirect/download URL (60 sec)
  UPLOAD_RESERVATION_TTL_MINUTES: 15,      // Stale PENDING reservations auto-cleaned after 15 min

  // Allowed MIME types (strict allowlist prevents malicious script/executable uploads)
  ALLOWED_MIME_TYPES: Object.freeze([
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/gif",
    "text/plain",
    "text/markdown",
    "text/csv",
    "application/json",
    "application/zip",
    "application/x-zip-compressed",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ]),
});

/** Safe public subset exposed via /health and /api/tenant/variant */
export function getPublicVariantInfo() {
  return {
    appName: VARIANT.APP_NAME,
    problemCode: VARIANT.PROBLEM_CODE,
    rollSuffix: VARIANT.ROLL_SUFFIX,
    defaultClubQuotaMB: Math.round(VARIANT.DEFAULT_CLUB_QUOTA_BYTES / MB),
    defaultDeptQuotaMB: Math.round(VARIANT.DEFAULT_DEPT_QUOTA_BYTES / MB),
    maxFileSizeMB: Math.round(VARIANT.MAX_FILE_SIZE_BYTES / MB),
    maxVersionsPerFile: VARIANT.MAX_VERSIONS_PER_FILE,
    defaultShareTtlMinutes: Math.round(VARIANT.DEFAULT_SHARE_TTL_SECONDS / 60),
    maxShareTtlDays: Math.round(VARIANT.MAX_SHARE_TTL_SECONDS / (24 * 60 * 60)),
    signedDownloadTtlSeconds: VARIANT.SIGNED_DOWNLOAD_TTL_SECONDS,
    allowedMimeCount: VARIANT.ALLOWED_MIME_TYPES.length,
    allowedMimeTypes: VARIANT.ALLOWED_MIME_TYPES,
  };
}
