const MB = 1024 * 1024;

export const VARIANT = Object.freeze({
  APP_NAME: "CampusDrive",
  PROBLEM_CODE: "Problem 3 — Multi-Tenant SaaS File Vault",
  ROLL_SUFFIX: "00",
  DEFAULT_CLUB_QUOTA_BYTES: 50 * MB,
  DEFAULT_DEPT_QUOTA_BYTES: 150 * MB,
  MAX_FILE_SIZE_BYTES: 20 * MB,
  MAX_VERSIONS_PER_FILE: 10,
  DEFAULT_SHARE_TTL_SECONDS: 60 * 60,
  MAX_SHARE_TTL_SECONDS: 7 * 24 * 60 * 60,
  SIGNED_DOWNLOAD_TTL_SECONDS: 60,
  UPLOAD_RESERVATION_TTL_MINUTES: 15,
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