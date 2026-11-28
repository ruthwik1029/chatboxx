# 04 — Real-Time Messaging & Storage Architecture

## 1. Message Lifecycle & Delivery State Machine

A database `INSERT` only confirms **persistence (`sent`)** — never that the recipient received the message.

| State | Meaning | Trigger / Proof | Visual Indicator |
| :--- | :--- | :--- | :--- |
| **`sending`** | Optimistic local message created with `client_message_id` | User clicks Send | Subtle clock / spinner |
| **`sent`** | Row committed to PostgreSQL `messages` table | `INSERT` returns `201` with server `id` & `created_at` | Single grey check (`✓`) |
| **`delivered`** | Recipient's device actually received the message | Recipient client receives Realtime event (or syncs) and calls `ack_messages_delivered()` → sets `message_receipts.delivered_at` | Double grey check (`✓✓`) |
| **`read`** | Recipient viewed the message in an active, focused chat | Chat is open, tab focused (`document.visibilityState === 'visible'`), and message enters viewport → calls `ack_conversation_read()` → sets `message_receipts.read_at` | Double accent check (`✓✓`) |
| **`failed`** | Network/validation error before DB commit | `INSERT` fails or times out | Red retry button |

---

## 2. Real-Time Messaging Flow Diagram

```mermaid
sequenceDiagram
    autonumber
    actor A as Sender (Client A)
    participant PG as PostgreSQL (messages / receipts)
    participant RT as Supabase Realtime
    actor B as Recipient (Client B)

    A->>A: Create optimistic msg (client_message_id = uuid)
    A->>PG: INSERT messages (conversation_id, sender_id, client_message_id, body)
    PG-->>A: 201 Created (id, created_at) -> State: SENT
    PG->>RT: Postgres Changes (INSERT on messages)
    RT-->>B: Deliver message payload over WSS
    B->>B: Deduplicate by id / client_message_id & render

    Note over B,PG: Delivery Acknowledgement
    B->>PG: RPC ack_messages_delivered(conv_id, [msg_id])
    PG->>RT: Postgres Changes (INSERT/UPDATE on message_receipts)
    RT-->>A: Receipt update (delivered_at) -> State: DELIVERED

    Note over B,PG: Read Receipt (when tab focused & msg visible)
    B->>PG: RPC ack_conversation_read(conv_id, msg_created_at)
    PG->>RT: Postgres Changes (UPDATE on message_receipts)
    RT-->>A: Receipt update (read_at) -> State: READ
```

---

## 3. Realtime Channels, Typing, Presence & Reconnection

### 3.1 Channel Topology
1. **User Inbox Channel (Postgres Changes):**
   - Subscribes to `messages` (`INSERT`, `UPDATE`) and `message_receipts` (`INSERT`, `UPDATE`) for conversations the user belongs to (enforced by Supabase Realtime RLS).
2. **Per-Conversation Ephemeral Channel (`chat:<conversation_id>`, Private):**
   - **Typing Indicators:** Uses Realtime **Broadcast** (`event: 'typing'`, payload `{ user_id, is_typing: boolean }`).
   - Sender throttles `is_typing: true` to once every 2 seconds while typing, and emits `is_typing: false` on send or after 2.5 seconds of inactivity.
   - Receiver auto-clears the typing indicator after 3.5 seconds if no refresh arrives (handles abrupt disconnects).
3. **Online Presence (Hybrid Model):**
   - **Realtime Presence (`presence:online`):** Instantaneous `Online` / `Offline` UI indicator when users connect/disconnect from WebSockets.
   - **`user_presence` Table:** Updated on login, tab focus/blur (`active_conversation_id`), and every 25s heartbeat while active; updated to `offline` on `visibilitychange` / `beforeunload` (`navigator.sendBeacon` or keepalive fetch). Used by `send-push-notification` to know whether to suppress OS push notifications and to show `Last seen` when offline.

### 3.2 Reconnection & Duplicate Prevention
- **Duplicate Prevention:**
  - Every outgoing message carries a client-generated UUID `client_message_id`.
  - PostgreSQL enforces `UNIQUE (sender_id, client_message_id)`.
  - Client state merges incoming Realtime rows with optimistic rows by matching `client_message_id` or `id`.
- **Reconnection Recovery:**
  - Whenever Realtime transitions to `SUBSCRIBED` after a disconnect, or `window` fires `online` / `focus`:
    1. Fetch missed messages per active/recent conversation using `created_at > last_synced_at`.
    2. Immediately call `ack_messages_delivered()` for any newly synced incoming messages.

---

## 4. Supabase Storage Design (Images & Attachments)

### 4.1 Private Bucket & Path Convention
- **Bucket:** `chat-attachments` (**Private** — `public = false`).
- **Path Structure:**
  ```text
  chat-attachments/<conversation_id>/<sender_id>/<message_id>/<attachment_id>_<sanitized_filename>
  ```
- **Storage RLS Policies:**
  - `SELECT`: Allowed only if `bucket_id = 'chat-attachments'` AND `public.is_conversation_participant((storage.foldername(name))[1]::uuid)` is `true`.
  - `INSERT`: Allowed only if `bucket_id = 'chat-attachments'`, `(storage.foldername(name))[2]::uuid = auth.uid()`, and `public.is_conversation_participant((storage.foldername(name))[1]::uuid)` is `true`.
  - `DELETE`: Allowed only for uploader (`(storage.foldername(name))[2]::uuid = auth.uid()`).

### 4.2 File Restrictions (Client + Bucket Enforcement)
- **Images:** `image/jpeg`, `image/png`, `image/webp`, `image/gif` — Max **10 MB**.
- **Documents:** `application/pdf`, `text/plain`, `application/zip`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document` — Max **25 MB**.
- **Blocked:** `image/svg+xml`, `text/html`, `application/javascript`, executables (`.exe`, `.sh`, `.bat`) to prevent stored XSS and malware distribution.

### 4.3 Upload Flow, Progress, Failure Handling & Signed URLs
1. **Pre-generate IDs:** Client generates `message_id` and `attachment_id` UUIDs.
2. **Signed Upload / XHR Progress:** Client requests a signed upload URL (`createSignedUploadUrl`) or uploads via `XMLHttpRequest` with Bearer JWT to `/storage/v1/object/chat-attachments/...` so `xhr.upload.onprogress` drives a real-time percentage progress bar.
3. **Commit Message:** Once all attachments finish uploading, client inserts the `messages` row and `message_attachments` rows.
4. **Failure Handling:**
   - If upload fails mid-flight, UI shows an inline retry button; no broken `messages` row is committed.
   - If `messages` insert fails after upload, client attempts to delete the uploaded storage object (and a scheduled cleanup job removes unreferenced storage objects older than 24 hours).
5. **Viewing & Previews:**
   - Local preview uses `URL.createObjectURL(file)` during upload.
   - Received attachments use `supabase.storage.from('chat-attachments').createSignedUrl(path, 300)` (5-minute TTL), cached in memory on the client and refreshed automatically if expired.

