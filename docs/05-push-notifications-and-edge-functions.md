# 05 — Browser Push Notifications & Edge Function Specifications

## 1. Web Push Notification Architecture

### 1.1 Components
1. **Service Worker (`public/sw.js`):**
   - Listens to `push` events, parses JSON payload (including dynamic `appName` from `app_settings`), and calls `self.registration.showNotification(title, options)`.
   - Listens to `notificationclick`: closes the notification, focuses an existing window via `clients.matchAll({ type: 'window', includeUncontrolled: true })` and navigates to `/chat/<conversation_id>`, or opens a new window via `clients.openWindow('/chat/' + conversationId)`.
2. **Permission UX:**
   - Never prompt `Notification.requestPermission()` on initial page load.
   - Show a subtle, dismissible banner inside the chat shell triggered by an explicit user click.
3. **VAPID Configuration:**
   - `VITE_VAPID_PUBLIC_KEY` in frontend env; `VAPID_PRIVATE_KEY` stored **only** in Supabase Edge Function Secrets.

### 1.2 Behavior Matrix Across Browser States

| Application State | WebSocket Status | Notification Behavior |
| :--- | :--- | :--- |
| **App Open & Focused on Same Conversation** | Connected | **Suppressed.** `user_presence.active_conversation_id == msg.conversation_id` and `last_seen_at` < 20s. |
| **App Open & Focused on Different Conversation** | Connected | **In-app Toast + Badge**. |
| **App Open in Background Tab / Minimized** | Connected / Throttled | **OS Web Push Shown.** Clicking focuses tab and opens conversation. |
| **Browser Closed (Desktop OS / Mobile PWA)** | Disconnected | **OS Web Push Shown** via FCM / Mozilla / APNs Web Push waking `sw.js`. |

---

## 2. Browser Notification Flow Diagram

```mermaid
sequenceDiagram
    autonumber
    actor Sender as Sender
    participant PG as PostgreSQL (messages)
    participant EF as Edge Function (send-push-notification)
    participant PushSvc as FCM / Mozilla / Apple Push
    participant SW as Recipient Service Worker (sw.js)
    actor Recip as Recipient OS / Browser

    Sender->>PG: INSERT into messages
    PG->>EF: Database Webhook (x-webhook-secret)
    EF->>PG: Fetch recipient_id, sender user_id, recipient user_presence
    alt Recipient actively viewing this conversation
        EF-->>PG: Skip push
    else Recipient offline or in another view
        EF->>PG: Fetch active push_subscriptions for recipient_id
        loop For each subscription
            EF->>PushSvc: POST VAPID-signed encrypted payload
            alt PushSvc returns 404 or 410 Gone
                EF->>PG: DELETE / deactivate expired push_subscription
            else 201 Created
                PushSvc-->>SW: Deliver push event
                SW->>Recip: showNotification(sender, preview, tag: conversation_id)
            end
        end
    end
    Recip->>SW: User clicks notification
    SW->>Recip: Focus existing window or openWindow('/chat/' + conversation_id)
```

---

## 3. Deduplication, Self-Suppression & Expiry Handling
- **Self-Notification Prevention:** `send-push-notification` targets only `conversation_participants WHERE user_id != msg.sender_id`.
- **Duplicate Prevention:** `tag: "conv-" + conversation_id` coalesces rapid bursts; `user_presence` suppresses pushes when actively viewing the chat.
- **Expired Subscriptions:** `404`/`410` from the push service deletes/deactivates the stale `push_subscriptions` row.

---

## 4. API & Edge Function Specifications

### 4.1 Edge Functions (Supabase Deno)

| Function | Auth | Method & Input | Output & Behavior |
| :--- | :--- | :--- | :--- |
| **`auth-register`** | Public (Rate-limited) | `POST { username, password }` | Validates format & password; creates opaque GoTrue user + `profiles` (`role = 'user'`); returns `{ session, profile }`. |
| **`auth-login`** | Public (Rate-limited) | `POST { username, password }` | Resolves `user_id_lower` → opaque email; verifies not soft-deleted; signs in via GoTrue; returns `{ session, profile }` or generic `401`. |
| **`admin-bootstrap`** | Bearer JWT | `POST { token }` | One-time initial admin promotion: succeeds only if `0` admins exist and `token == ADMIN_BOOTSTRAP_TOKEN`. |
| **`admin-manage-user`** | Bearer JWT (`role = 'admin'`) | `POST { target_user_id, action: 'suspend' \| 'restore' }` | Verifies caller is `admin` and `target_user_id != caller`; updates `deleted_at` and revokes sessions if suspended. |
| **`send-push-notification`** | `DB_WEBHOOK_SECRET` | `POST` (DB Webhook on `messages` INSERT) | Checks presence, fans out VAPID-encrypted Web Push, prunes `404`/`410` endpoints. |

### 4.2 PostgreSQL RPCs (`SECURITY DEFINER`)

| RPC | Auth | Parameters | Behavior |
| :--- | :--- | :--- | :--- |
| **`search_user_by_id`** | Authenticated | `(p_query text)` | Rate-limited exact match on `user_id_lower = lower(trim(p_query))` excluding `auth.uid()` and soft-deleted profiles. |
| **`get_or_create_direct_conversation`** | Authenticated | `(p_target_user_id uuid)` | Atomically inserts into `conversations` (`ON CONFLICT DO NOTHING`) + `conversation_participants` (2 rows) and returns `conversation_id`. |
| **`ack_messages_delivered`** | Authenticated | `(p_conversation_id uuid, p_message_ids uuid[])` | Upserts `message_receipts` setting `delivered_at = COALESCE(delivered_at, now())`. |
| **`ack_conversation_read`** | Authenticated | `(p_conversation_id uuid, p_up_to_created_at timestamptz)` | Updates `last_read_at` and sets `read_at = now()`, `delivered_at = COALESCE(delivered_at, now())`. |
| **`get_admin_stats`** | Authenticated (`is_admin()`) | `()` | Returns `{ total_users, active_users_24h, total_conversations, total_messages, total_attachments_bytes }`. Raises `403` for non-admins. |
