const CONFIGURED_BASE = String(import.meta.env.VITE_API_URL || "").trim();
const RAW_BASE = CONFIGURED_BASE || (import.meta.env.DEV ? "http://localhost:4000" : "");
export const API_BASE = RAW_BASE.replace(/\/+$/, "");
const TOKEN_KEY = "campusdrive_jwt";

export function getStoredToken() { return localStorage.getItem(TOKEN_KEY); }
export function setStoredToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status; this.code = code; this.details = details;
  }
}

export async function apiRequest(path, { method = "GET", body, auth = true, signal } = {}) {
  if (!API_BASE) {
    throw new ApiError(0, "API_URL_NOT_CONFIGURED", "The API server address is not configured for this deployment.");
  }
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth) {
    const token = getStoredToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach API server. Check if backend is running.");
  }
  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await res.json() : null;
  if (!res.ok) {
    throw new ApiError(res.status, data?.error?.code || "REQUEST_FAILED", data?.error?.message || `Request failed (${res.status})`, data?.error?.details);
  }
  return data;
}

export function uploadFileToSignedUrl(signedUrl, file, onProgress) {
  let xhr;
  const promise = new Promise((resolve, reject) => {
    xhr = new XMLHttpRequest();
    xhr.open("PUT", signedUrl, true);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && typeof onProgress === "function") onProgress(Math.round((evt.loaded / evt.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) { if (typeof onProgress === "function") onProgress(100); resolve(); }
      else reject(new Error(`Cloud storage upload failed (HTTP ${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("Network error while uploading to cloud storage."));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    xhr.send(file);
  });
  return { promise, abort: () => { if (xhr) xhr.abort(); } };
}