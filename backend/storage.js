import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { env } from "../config/env.js";
import { VARIANT } from "../config/variant.js";

// Single stateless admin client (service_role key lives strictly on the backend!)
let _client = null;

function getClient() {
  if (!_client) {
    _client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return _client;
}

/** Sanitizes a filename for safe storage paths and download headers */
export function sanitizeFilename(name) {
  return String(name || "file")
    .replace(/[^\w.\-() ]+/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 120);
}

/** Builds a collision-free private object storage key scoped by tenant + file */
export function buildStorageKey(tenantId, fileId, versionNumber, filename) {
  const safeName = sanitizeFilename(filename);
  const nonce = crypto.randomBytes(6).toString("hex");
  return `${tenantId}/${fileId}/v${versionNumber}-${nonce}-${safeName}`;
}

/** Issues a short-lived signed upload URL so browser uploads directly to Supabase */
export async function createSignedUploadUrl(storageKey) {
  const supabase = getClient();
  const { data, error } = await supabase.storage
    .from(env.SUPABASE_BUCKET)
    .createSignedUploadUrl(storageKey);

  if (error) {
    throw new Error(`Storage signed upload failed: ${error.message}`);
  }
  return data; // { signedUrl, token, path }
}

/** Issues a short-lived signed download URL (default 60s) from the private bucket */
export async function createSignedDownloadUrl(
  storageKey,
  downloadFilename,
  expiresInSeconds = VARIANT.SIGNED_DOWNLOAD_TTL_SECONDS
) {
  const supabase = getClient();
  const options = downloadFilename ? { download: sanitizeFilename(downloadFilename) } : undefined;
  const { data, error } = await supabase.storage
    .from(env.SUPABASE_BUCKET)
    .createSignedUrl(storageKey, expiresInSeconds, options);

  if (error) {
    throw new Error(`Storage signed download failed: ${error.message}`);
  }
  return data.signedUrl;
}

/** Verifies an object exists in the bucket and returns its metadata (size, mimetype) */
export async function getObjectMetadata(storageKey) {
  const supabase = getClient();
  const lastSlash = storageKey.lastIndexOf("/");
  const folder = lastSlash >= 0 ? storageKey.slice(0, lastSlash) : "";
  const fileName = lastSlash >= 0 ? storageKey.slice(lastSlash + 1) : storageKey;

  const { data, error } = await supabase.storage
    .from(env.SUPABASE_BUCKET)
    .list(folder, { search: fileName, limit: 10 });

  if (error) {
    throw new Error(`Storage inspection failed: ${error.message}`);
  }

  const match = (data || []).find((entry) => entry.name === fileName);
  if (!match) return null;

  return {
    name: match.name,
    size: Number(match.metadata?.size ?? 0),
    mimeType: match.metadata?.mimetype || null,
    updatedAt: match.updated_at || null,
  };
}

/** Removes one or more objects from the private bucket safely */
export async function removeObjects(storageKeys) {
  const keys = (storageKeys || []).filter(Boolean);
  if (keys.length === 0) return;

  const supabase = getClient();
  const { error } = await supabase.storage.from(env.SUPABASE_BUCKET).remove(keys);
  if (error) {
    console.warn("[Storage] Failed to remove orphan objects:", error.message);
  }
}

/** Uploads a small Buffer directly (used by seed script for sample vault files) */
export async function uploadBuffer(storageKey, buffer, contentType) {
  const supabase = getClient();
  const { error } = await supabase.storage
    .from(env.SUPABASE_BUCKET)
    .upload(storageKey, buffer, { contentType, upsert: true });

  if (error) {
    throw new Error(`Storage buffer upload failed: ${error.message}`);
  }
}

/** Lightweight bucket reachability check for GET /health */
export async function pingStorage() {
  const start = Date.now();
  const supabase = getClient();
  const { error } = await supabase.storage.from(env.SUPABASE_BUCKET).list("", { limit: 1 });
  if (error) {
    throw new Error(error.message);
  }
  return Date.now() - start;
}
