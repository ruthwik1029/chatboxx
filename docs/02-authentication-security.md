# 02 — Authentication, Admin Provisioning & Security Architecture

## 1. Simplified Username-Based Authentication

For this version of **LOOP CHAT**, authentication is intentionally simple:
- **Unique Username + Password** for Registration and Login.
- **No email-based recovery** and **no password recovery system**.

### Username-to-Auth-Identity Mapping
Supabase Auth (`GoTrue`) requires an `email` or `phone` identifier internally. To support arbitrary usernames cleanly without exposing personal emails:
- **`auth-register` Edge Function:**
  1. Validates `username` (`^[a-zA-Z0-9_]{3,24}$`, reserved names blocked) and `password` (minimum 8–10 chars).
  2. Checks `profiles.user_id_lower` uniqueness and IP rate limits.
  3. Generates an opaque synthetic email `u_<random_uuid>@internal.loopchat.local` and creates the GoTrue user via `supabase.auth.admin.createUser({ email, password, email_confirm: true })`.
  4. Inserts the `profiles` row (`id = auth_user.id`, `user_id = username`, `role = 'user'`).
  5. Signs the user in and returns `{ session, profile }`.
- **`auth-login` Edge Function:**
  1. Checks IP + `user_id_lower` rate limits (`auth_rate_limits`).
  2. Resolves `user_id_lower` → `profiles.id` → GoTrue `auth.users.email` via `service_role`.
  3. Calls `signInWithPassword(synthetic_email, password)`.
  4. Rejects suspended/soft-deleted accounts (`deleted_at IS NOT NULL`) with generic `401`.
  5. Returns `{ session, profile }` or identical `401 "Invalid username or password"` on any failure (preventing user enumeration).

---

## 2. Authentication Flow Diagram

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant FE as React App
    participant EF as Edge Function (auth-register / auth-login)
    participant RL as Postgres (auth_rate_limits)
    participant Auth as Supabase Auth (GoTrue)
    participant DB as Postgres (profiles)

    Note over U,DB: Registration Flow
    U->>FE: Enter Username + Password
    FE->>EF: POST /auth-register { username, password }
    EF->>RL: Check & increment IP rate limit
    EF->>DB: Check user_id_lower uniqueness
    EF->>Auth: admin.createUser(u_<uuid>@internal.loopchat.local, password, email_confirm: true)
    Auth-->>EF: Created user (id = uuid)
    EF->>DB: Insert profiles (id, user_id, role='user')
    EF->>Auth: signInWithPassword(synthetic_email, password)
    EF-->>FE: 201 { session, profile }
    FE->>FE: supabase.auth.setSession(session)

    Note over U,DB: Login Flow
    U->>FE: Enter Username + Password
    FE->>EF: POST /auth-login { username, password }
    EF->>RL: Check IP + user_id_lower rate limit
    EF->>DB: Lookup id & deleted_at by user_id_lower
    EF->>Auth: admin.getUserById(id) -> synthetic_email
    EF->>Auth: signInWithPassword(synthetic_email, password)
    alt Invalid credentials or suspended
        EF->>RL: Record failure
        EF-->>FE: 401 "Invalid username or password"
    else Valid Credentials
        EF-->>FE: 200 { session, profile }
        FE->>FE: supabase.auth.setSession(session)
    end
```

---

## 3. Admin Role & Initial Provisioning Design

### Role Enforcement
- `profiles.role` (`text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin'))`).
- **Privilege Escalation Prevention:**
  - A `BEFORE UPDATE` trigger on `profiles` blocks any change to `role` unless executed by `service_role` (`current_setting('request.jwt.claim.role', true) = 'service_role'`).
  - RLS `UPDATE` policy on `profiles` also explicitly checks `role = (SELECT role FROM profiles WHERE id = auth.uid())` as defense-in-depth.
  - Normal users can **never** grant themselves admin privileges.

### Secure Initial Administrator Provisioning (Zero Hardcoded Passwords)
1. **Primary Method — Supabase SQL / CLI Promotion:**
   - The owner registers a normal account in the app with their chosen username & strong password.
   - Using the Supabase SQL Editor (or authenticated Supabase CLI), the owner runs:
     ```sql
     UPDATE public.profiles SET role = 'admin' WHERE user_id_lower = '<owner_username>';
     ```
2. **Optional Automated Method — One-Time `admin-bootstrap` Edge Function:**
   - The owner sets a high-entropy `ADMIN_BOOTSTRAP_TOKEN` in Supabase Edge Function Secrets.
   - An authenticated user calls `POST /admin-bootstrap` with `{ token }`.
   - The function checks `SELECT count(*) FROM public.profiles WHERE role = 'admin'`. If `count > 0`, it **permanently returns `403 Forbidden`**. If `count = 0` and `token` matches `ADMIN_BOOTSTRAP_TOKEN` (constant-time comparison), it promotes `auth.uid()` to `'admin'`.

---

## 4. Security Architecture & RLS Policy Plan

Every table in `public` has **RLS enabled** with default-deny.

### Helper Functions
```sql
CREATE OR REPLACE FUNCTION public.is_conversation_participant(p_conversation_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversation_participants
    WHERE conversation_id = p_conversation_id AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin' AND deleted_at IS NULL
  );
$$;
```

### Table-by-Table RLS Policy Plan

| Table | SELECT | INSERT | UPDATE | DELETE |
| :--- | :--- | :--- | :--- | :--- |
| **`app_settings`** | Public / Authenticated (`true`) so login & chat pages load dynamic branding. | Denied. | `public.is_admin()` only. | Denied. |
| **`profiles`** | Own profile (`id = auth.uid()`) OR shared-conversation user OR `public.is_admin()`. | Denied to client (`auth-register` only). | Own profile (`id = auth.uid()`) for `display_name`, `avatar_url`, `preferred_theme` (role/user_id locked by trigger). | Denied (soft delete via Admin Edge Function). |
| **`conversations`** | `is_conversation_participant(id)` | Denied directly (`get_or_create_direct_conversation` RPC). | Denied. | Denied. |
| **`conversation_participants`** | `is_conversation_participant(conversation_id)` | Denied directly (RPC). | Own row (`user_id = auth.uid()`) for `last_read_at`, `is_muted`. | Denied. |
| **`messages`** | `is_conversation_participant(conversation_id)` AND `deleted_at IS NULL` | `sender_id = auth.uid()` AND `is_conversation_participant(conversation_id)`. | `sender_id = auth.uid()` (soft delete). | Denied. |
| **`message_attachments`** | `is_conversation_participant(conversation_id)` | `uploader_id = auth.uid()` AND `is_conversation_participant(conversation_id)`. | Denied. | Denied. |
| **`message_receipts`** | `is_conversation_participant(conversation_id)` | `recipient_id = auth.uid()` AND `is_conversation_participant(conversation_id)`. | `recipient_id = auth.uid()`. | Denied. |
| **`user_presence`** | Own row OR shared-conversation user. | `user_id = auth.uid()`. | `user_id = auth.uid()`. | Denied. |
| **`push_subscriptions`** | `user_id = auth.uid()`. | `user_id = auth.uid()`. | `user_id = auth.uid()`. | `user_id = auth.uid()`. |
| **`auth_rate_limits`** | **No client access** (`service_role` only). | None | None | None |
