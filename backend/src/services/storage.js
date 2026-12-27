import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { env } from "../config/env.js";
import { VARIANT } from "../config/variant.js";

let _client = null;

function getClient() {
  if (!_client) {
    _client = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return _client;
}

export function sanitizeFilename(name) {
  return String(name || "file")
    .replace(/[^\w.\-() ]+/g, "_")
    .replace(/\s+/g, "_")
    .slice(0, 120);
}

export function buildStorageKey(tenantId, fileId, versionNumber, filename) {
  const safeName = sanitizeFilename(filename);
  const nonce = crypto.randomBytes(6).toString("hex");
  return `${tenantId}/${fileId}/v${versionNumber}-${nonce}-${safeName}`;
}

export async function createSignedUploadUrl(storageKey) {
  const supabase = getClient();
  const { data, error } = await supabase.storage
    .from(env.SUPABASE_BUCKET)
    .createSignedUploadUrl(storageKey);
  if (error) throw new Error(`Storage signed upload failed: ${error.message}`);
  return data;
}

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
  if (error) throw new Error(`Storage signed download failed: ${error.message}`);
  return data.signedUrl;
}

export async function verifyObjectIntegrity(storageKey, expectedSha256, expectedSize) {
  const supabase = getClient();
  const { data, error } = await supabase.storage
    .from(env.SUPABASE_BUCKET)
    .download(storageKey);
  if (error) throw new Error(`Storage integrity download failed: ${error.message}`);
  if (!data) throw new Error("Storage integrity check returned no object data.");

  const buffer = Buffer.from(await data.arrayBuffer());
  const actualSize = buffer.length;
  const actualSha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  if (actualSize !== Number(expectedSize)) {
    throw new Error("Uploaded object size does not match the reserved file size.");
  }
  if (actualSha256.toLowerCase() !== String(expectedSha256).toLowerCase()) {
    throw new Error("Uploaded object SHA-256 checksum does not match the browser-provided checksum.");
  }
  return { size: actualSize, sha256: actualSha256 };
}

export async function getObjectMetadata(storageKey) {
  const supabase = getClient();
  const lastSlash = storageKey.lastIndexOf("/");
  const folder = lastSlash >= 0 ? storageKey.slice(0, lastSlash) : "";
  const fileName = lastSlash >= 0 ? storageKey.slice(lastSlash + 1) : storageKey;

  const { data, error } = await supabase.storage
    .from(env.SUPABASE_BUCKET)
    .list(folder, { search: fileName, limit: 10 });
  if (error) throw new Error(`Storage inspection failed: ${error.message}`);

  const match = (data || []).find((entry) => entry.name === fileName);
  if (!match) return null;

  return {
    name: match.name,
    size: Number(match.metadata?.size ?? 0),
    mimeType: match.metadata?.mimetype || null,
    updatedAt: match.updated_at || null,
  };
}

export async function removeObjects(storageKeys) {
  const keys = (storageKeys || []).filter(Boolean);
  if (keys.length === 0) return;
  const supabase = getClient();
  const { error } = await supabase.storage.from(env.SUPABASE_BUCKET).remove(keys);
  if (error) console.warn("[Storage] Failed to remove orphan objects:", error.message);
}

export async function uploadBuffer(storageKey, buffer, contentType) {
  const supabase = getClient();
  const { error } = await supabase.storage
    .from(env.SUPABASE_BUCKET)
    .upload(storageKey, buffer, { contentType, upsert: true });
  if (error) throw new Error(`Storage buffer upload failed: ${error.message}`);
}

export async function pingStorage() {
  const start = Date.now();
  const supabase = getClient();
  const { error } = await supabase.storage.from(env.SUPABASE_BUCKET).list("", { limit: 1 });
  if (error) throw new Error(error.message);
  return Date.now() - start;
}