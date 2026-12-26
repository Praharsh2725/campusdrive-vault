# CampusDrive Architecture & Sequence Diagrams

Use these Mermaid diagrams (or export them as PNG via mermaid.live / VS Code preview) for your hackathon submission form.

## 1. Direct-to-Cloud Atomic Upload Sequence

```mermaid
sequenceDiagram
    actor User as Student Browser (Vercel)
    participant API as Express API (Render)
    participant DB as PostgreSQL (Supabase)
    participant OBJ as Private Bucket (Supabase Storage)

    User->>User: Compute SHA-256 checksum (Web Crypto)
    User->>API: POST /api/files/init-upload (name, size, mime, sha256)
    API->>DB: BEGIN + SELECT tenants FOR UPDATE
    API->>DB: Sweep expired PENDING reservations
    API->>DB: Check used + reserved + size <= quota
    API->>DB: Insert PENDING version + increment reserved_bytes
    API->>OBJ: createSignedUploadUrl(storageKey)
    OBJ-->>API: Signed upload URL
    API-->>User: 201 { fileId, versionId, uploadUrl }
    User->>OBJ: PUT binary directly to uploadUrl (progress bar)
    OBJ-->>User: 200 OK
    User->>API: POST /api/files/:fileId/versions/:versionId/confirm
    API->>OBJ: Verify object exists & inspect actual size
    API->>DB: Mark COMMITTED, update current_version_id, recompute used_bytes, log audit
    API-->>User: 200 { status: "committed", usedBytes }
```

## 2. Expiring Share Link Access Sequence

```mermaid
sequenceDiagram
    actor Guest as External Recipient
    participant Web as Public Share Page (/s/:token)
    participant API as Express API (Render)
    participant DB as PostgreSQL (Supabase)
    participant OBJ as Private Bucket (Supabase Storage)

    Guest->>Web: Open /s/:rawToken
    Web->>API: GET /api/public/share/:rawToken
    API->>API: hash = SHA-256(rawToken)
    API->>DB: Lookup share_links WHERE token_hash = hash
    API-->>Web: Metadata (status, expiry, remaining hits, requiresPassword)
    Guest->>Web: Click "Download file securely" (+ passcode if set)
    Web->>API: POST /api/public/share/:rawToken/access
    API->>DB: BEGIN + SELECT share_links FOR UPDATE
    API->>DB: Verify not revoked, not expired, count < max, bcrypt password
    API->>DB: Increment download_count + append SHARE_ACCESSED audit log
    API->>OBJ: createSignedUrl(storageKey, 60s)
    OBJ-->>API: Short-lived signed URL
    API-->>Web: 200 { downloadUrl, expiresInSeconds: 60 }
    Web->>OBJ: Download file directly from private bucket
```

## 3. Scaling to 800 Concurrent Users

- **Static CDN:** Vercel serves React assets globally with zero origin API load.
- **Zero-Proxy File I/O:** File binaries move directly between Browser and Supabase Storage, so the API never buffers uploads/downloads in RAM.
- **Stateless Horizontal Scaling:** JWT authentication eliminates in-memory sessions; any number of API replicas can sit behind a load balancer.
- **Narrow DB Locking:** `SELECT ... FOR UPDATE` holds locks for milliseconds only during quota reservation / share hit increment—never during binary transfer.
- **Database Pooling & Indexing:** Supabase PgBouncer connection pooling + B-tree indexes on `tenant_id`, `token_hash`, `file_id`, and `created_at`.
- **Abuse Protection:** Rate limiting on auth and public share endpoints + pagination on every list query.
