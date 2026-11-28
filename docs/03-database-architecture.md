# 03 — Database Architecture & ER Diagram

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    APP_SETTINGS {
        int id PK "Singleton = 1"
        text app_name "Default: LOOP CHAT"
        text welcome_title
        text welcome_subtitle
        text default_theme "dark | light"
        text primary_color
        text accent_color
        text bg_color
        text surface_color
        timestamptz updated_at
        uuid updated_by FK
    }

    PROFILES ||--o{ CONVERSATION_PARTICIPANTS : "participates in"
    CONVERSATIONS ||--|{ CONVERSATION_PARTICIPANTS : "has 2"
    CONVERSATIONS ||--o{ MESSAGES : "contains"
    PROFILES ||--o{ MESSAGES : "sends"
    MESSAGES ||--o{ MESSAGE_ATTACHMENTS : "has"
    MESSAGES ||--o{ MESSAGE_RECEIPTS : "tracks"
    PROFILES ||--o{ MESSAGE_RECEIPTS : "acknowledges"
    PROFILES ||--|| USER_PRESENCE : "has"
    PROFILES ||--o{ PUSH_SUBSCRIPTIONS : "registers"

    PROFILES {
        uuid id PK "FK -> auth.users.id"
        text user_id "Display Username"
        text user_id_lower UK "Lowercase unique index"
        text role "user | admin"
        text preferred_theme "dark | light | null"
        text display_name
        text avatar_url
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
    }

    CONVERSATIONS {
        uuid id PK
        uuid participant_low_id FK "LEAST(u1, u2)"
        uuid participant_high_id FK "GREATEST(u1, u2)"
        timestamptz last_message_at
        uuid last_message_id FK
        timestamptz created_at
        timestamptz updated_at
    }

    CONVERSATION_PARTICIPANTS {
        uuid id PK
        uuid conversation_id FK
        uuid user_id FK
        timestamptz last_read_at
        boolean is_muted
        timestamptz created_at
        timestamptz updated_at
    }

    MESSAGES {
        uuid id PK
        uuid conversation_id FK
        uuid sender_id FK
        uuid client_message_id "Idempotency key"
        text message_type "text | attachment | mixed"
        text body
        boolean has_attachments
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
    }

    MESSAGE_ATTACHMENTS {
        uuid id PK
        uuid message_id FK
        uuid conversation_id FK
        uuid uploader_id FK
        text storage_path
        text file_name
        text mime_type
        bigint file_size
        int width
        int height
        timestamptz created_at
        timestamptz updated_at
    }

    MESSAGE_RECEIPTS {
        uuid id PK
        uuid message_id FK
        uuid conversation_id FK
        uuid recipient_id FK
        timestamptz delivered_at
        timestamptz read_at
        timestamptz created_at
        timestamptz updated_at
    }

    USER_PRESENCE {
        uuid user_id PK "FK -> profiles.id"
        text status "online | offline"
        uuid active_conversation_id FK
        timestamptz last_seen_at
        timestamptz updated_at
    }

    PUSH_SUBSCRIPTIONS {
        uuid id PK
        uuid user_id FK
        text endpoint UK
        text p256dh
        text auth
        text user_agent
        boolean is_active
        timestamptz last_used_at
        timestamptz created_at
        timestamptz updated_at
    }
```

---

## 2. PostgreSQL Schema Design

All messaging tables use `uuid` primary keys (`gen_random_uuid()`), `timestamptz` (`now()`) timestamps, and a shared `set_updated_at()` trigger.

### 2.1 `profiles`
- `id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
- `user_id text NOT NULL CHECK (user_id ~ '^[a-zA-Z0-9_]{3,24}$')`
- `user_id_lower text GENERATED ALWAYS AS (lower(user_id)) STORED` (`UNIQUE`)
- `role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))`
- `preferred_theme text CHECK (preferred_theme IN ('dark', 'light'))` (nullable; falls back to `app_settings.default_theme`)
- `display_name text`
- `avatar_url text`
- `created_at`, `updated_at`, `deleted_at timestamptz`

### 2.2 `app_settings` (Dynamic Branding & Theme Configuration)
- **Purpose:** Singleton configuration row (`id = 1`) editable only by `admin` users, readable by all clients (including unauthenticated login/register screens).
- **Columns:**
  - `id int PRIMARY KEY DEFAULT 1 CHECK (id = 1)`
  - `app_name text NOT NULL DEFAULT 'LOOP CHAT' CHECK (char_length(app_name) BETWEEN 1 AND 40)`
  - `welcome_title text NOT NULL DEFAULT 'Welcome to LOOP CHAT'`
  - `welcome_subtitle text NOT NULL DEFAULT 'Private, minimal, real-time messaging.'`
  - `default_theme text NOT NULL DEFAULT 'dark' CHECK (default_theme IN ('dark', 'light'))`
  - `primary_color text NOT NULL DEFAULT '#FAFAFA'` (validated hex `#RRGGBB`)
  - `accent_color text NOT NULL DEFAULT '#6366F1'` (validated hex `#RRGGBB`)
  - `bg_color text NOT NULL DEFAULT '#09090B'` (validated hex `#RRGGBB`)
  - `surface_color text NOT NULL DEFAULT '#111113'` (validated hex `#RRGGBB`)
  - `updated_at timestamptz NOT NULL DEFAULT now()`
  - `updated_by uuid REFERENCES profiles(id) ON DELETE SET NULL`

### 2.3 `conversations`
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `participant_low_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
- `participant_high_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
- `last_message_id uuid`, `last_message_at timestamptz`
- `created_at`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Constraints:** `CHECK (participant_low_id < participant_high_id)`, `UNIQUE (participant_low_id, participant_high_id)`.
- **Index:** `idx_conversations_last_message ON conversations (last_message_at DESC NULLS LAST)`.

### 2.4 `conversation_participants`
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE`
- `user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
- `last_read_at timestamptz`, `is_muted boolean NOT NULL DEFAULT false`
- `created_at`, `updated_at timestamptz NOT NULL DEFAULT now()`
- **Constraints & Indexes:** `UNIQUE (conversation_id, user_id)`, `idx_conv_participants_user (user_id, conversation_id)`.

### 2.5 `messages`
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE`
- `sender_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
- `client_message_id uuid NOT NULL`
- `message_type text NOT NULL CHECK (message_type IN ('text', 'attachment', 'mixed'))`
- `body text CHECK (char_length(body) <= 4000)`
- `has_attachments boolean NOT NULL DEFAULT false`
- `created_at`, `updated_at`, `deleted_at timestamptz`
- **Constraints & Indexes:** `UNIQUE (sender_id, client_message_id)`, `idx_messages_conv_cursor ON messages (conversation_id, created_at DESC, id DESC) WHERE deleted_at IS NULL`.

### 2.6 `message_attachments`
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE`
- `conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE`
- `uploader_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
- `storage_path text NOT NULL UNIQUE`, `file_name text NOT NULL`, `mime_type text NOT NULL`
- `file_size bigint NOT NULL CHECK (file_size > 0 AND file_size <= 26214400)`
- `width int`, `height int`, `created_at`, `updated_at`
- **Index:** `idx_attachments_message (message_id)`.

### 2.7 `message_receipts`
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE`
- `conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE`
- `recipient_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
- `delivered_at timestamptz`, `read_at timestamptz`, `created_at`, `updated_at`
- **Constraints & Indexes:** `UNIQUE (message_id, recipient_id)`, `idx_receipts_conv_recipient (conversation_id, recipient_id, read_at)`.

### 2.8 `user_presence`
- `user_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE`
- `status text NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'offline'))`
- `active_conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL`
- `last_seen_at timestamptz NOT NULL DEFAULT now()`, `updated_at timestamptz NOT NULL DEFAULT now()`

### 2.9 `push_subscriptions`
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE`
- `endpoint text NOT NULL UNIQUE`, `p256dh text NOT NULL`, `auth text NOT NULL`, `user_agent text`
- `is_active boolean NOT NULL DEFAULT true`, `last_used_at timestamptz`, `created_at`, `updated_at`
- **Index:** `idx_push_subs_user_active (user_id) WHERE is_active = true`.

### 2.10 Supporting Private Security Table (No Client Access)
- **`auth_rate_limits`**: `(key text PK, attempts int, window_start timestamptz, blocked_until timestamptz)`

---

## 3. Message Ordering & Cursor Pagination

- **Ordering:** Deterministic `(created_at ASC, id ASC)` in the chat viewport.
- **Keyset Pagination:** `WHERE conversation_id = $1 AND deleted_at IS NULL AND (created_at, id) < ($cursor_ts, $cursor_id) ORDER BY created_at DESC, id DESC LIMIT 50`.
