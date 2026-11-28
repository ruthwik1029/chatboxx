# 01 — System, Frontend, Backend & Deployment Architecture

## 1. Complete System Architecture

**LOOP CHAT** follows a **serverless, event-driven client–BaaS architecture** with a strict security boundary between the browser client (untrusted) and Supabase (trusted backend).

```mermaid
flowchart TB
    subgraph Client["Client Tier (Browser / PWA)"]
        UI["React 18 + Vite + TypeScript\nTailwind CSS + Lucide Icons\n(Dynamic Branding & Dark/Light Theme)"]
        SW["Service Worker (sw.js)\nWeb Push & Notification Click"]
        SBClient["Supabase JS Client\n(Publishable Key + User JWT)"]
    end

    subgraph Edge["Deployment & Edge Tier"]
        Vercel["Vercel CDN\nStatic SPA + Security Headers"]
        EF["Supabase Edge Functions (Deno)\n- auth-register / auth-login\n- admin-bootstrap / admin-manage-user\n- send-push-notification"]
    end

    subgraph Supabase["Supabase Cloud Infrastructure"]
        Auth["Supabase Auth (GoTrue)\nJWT Issuance & Session Refresh"]
        PG["PostgreSQL + RLS\n8 Core Tables + app_settings + RPCs"]
        RT["Supabase Realtime\nPostgres Changes, Broadcast, Presence"]
        Storage["Supabase Storage\nPrivate Bucket: chat-attachments"]
    end

    subgraph Push["Browser Push Services"]
        FCM["FCM / Mozilla / Apple Web Push\n(VAPID Authenticated)"]
    end

    UI --> SBClient
    UI <--> SW
    Vercel --> UI
    SBClient <-->|"HTTPS + JWT"| Auth
    SBClient <-->|"HTTPS + RLS"| PG
    SBClient <-->|"WSS (WebSocket)"| RT
    SBClient <-->|"Signed URLs / TUS"| Storage
    SBClient -->|"HTTPS + Rate Limit"| EF
    EF -->|"Service Role Key"| Auth
    EF -->|"Service Role Key"| PG
    PG -->|"DB Webhook on messages INSERT"| EF
    EF -->|"VAPID Signed Push"| FCM
    FCM -->|"Push Event"| SW
```

### Architectural Principles
1. **Zero Trust Frontend:** The React app never holds `service_role` keys or VAPID private keys. Every database read/write is enforced by PostgreSQL Row Level Security (RLS) or validated inside Edge Functions.
2. **Dynamic Branding & Theme:** Application name, welcome text, colors, and default theme (`dark` by default) are loaded from `app_settings` in Supabase and applied dynamically via CSS variables and React context—never hardcoded across components.
3. **Real-Time + Durable Persistence:** Messages are always persisted in PostgreSQL first (`sent`), then fanned out via Supabase Realtime (`delivered` / `read` via client acknowledgements).

---

## 2. Frontend Folder Structure

Feature-sliced, modular TypeScript structure:

```text
src/
├── app/
│   ├── App.tsx                     # Root providers, router, auth & admin gates
│   ├── router.tsx                  # /login, /register, /chat, /chat/:id, /admin
│   └── providers/
│       ├── AuthProvider.tsx        # Session lifecycle, token refresh, profile + role
│       ├── BrandingProvider.tsx    # Fetches & subscribes to app_settings, injects CSS vars
│       ├── ThemeProvider.tsx       # Dark Minimalistic default, Light/Dark switcher, localStorage
│       ├── RealtimeProvider.tsx    # Global WebSocket connection, presence & reconnect sync
│       └── NotificationProvider.tsx# Push permission state & Service Worker registration
├── features/
│   ├── auth/
│   │   ├── components/             # LoginForm, RegisterForm
│   │   ├── hooks/useAuth.ts
│   │   └── api/authApi.ts          # Calls auth-register, auth-login Edge Functions
│   ├── admin/
│   │   ├── components/             # AdminDashboard, BrandingSettingsForm, ThemeDefaultsForm,
│   │   │                           # UserManagementTable, PlatformStatsCards
│   │   ├── hooks/                  # useAdminSettings, useAdminUsers, useAdminStats
│   │   └── api/adminApi.ts
│   ├── conversations/
│   │   ├── components/             # ConversationList, ConversationItem, NewChatSearchModal
│   │   ├── hooks/                  # useConversations, useUserSearch, useCreateDirectChat
│   │   └── api/conversationsApi.ts
│   ├── chat/
│   │   ├── components/             # ChatHeader, MessageList, MessageBubble, MessageInput,
│   │   │                           # TypingIndicator, EmojiPickerPopover, ReceiptTicks
│   │   ├── hooks/                  # useMessages, useSendMessage, useTyping, useReceipts
│   │   └── api/messagesApi.ts
│   ├── attachments/
│   │   ├── components/             # AttachmentDropzone, ImageLightbox, FileCard, UploadProgressBar
│   │   ├── hooks/useAttachmentUpload.ts
│   │   └── api/storageApi.ts
│   ├── presence/
│   │   ├── hooks/usePresence.ts
│   │   └── components/PresenceDot.tsx
│   └── notifications/
│       ├── hooks/usePushSubscription.ts
│       └── api/pushApi.ts
├── shared/
│   ├── components/                 # Button, Input, Modal, Avatar, Toast, ThemeToggle, AppLogo
│   ├── hooks/                      # useDebounce, useWindowFocus, useIntersectionObserver
│   ├── lib/
│   │   ├── supabase.ts             # Typed Supabase client (VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY)
│   │   ├── validators.ts           # Username regex, password rules, file MIME/size checks
│   │   └── formatters.ts
│   └── types/
│       ├── database.types.ts
│       └── domain.ts
├── styles/
│   └── index.css                   # Tailwind + CSS custom properties for dynamic branding & theme
└── main.tsx

public/
├── sw.js                           # Service Worker for Web Push & notificationclick
├── manifest.webmanifest            # PWA metadata
└── icons/
```

---

## 3. Backend Architecture

1. **PostgreSQL + RLS + RPCs:**
   - Stores all 8 messaging tables, `app_settings` (singleton branding/theme config), and `auth_rate_limits`.
   - Atomic `SECURITY DEFINER` RPCs:
     - `search_user_by_id(p_query text)`
     - `get_or_create_direct_conversation(p_target_user_id uuid)`
     - `ack_messages_delivered(p_conversation_id uuid, p_message_ids uuid[])`
     - `ack_conversation_read(p_conversation_id uuid, p_up_to_created_at timestamptz)`
     - `get_admin_stats()` (verifies `role = 'admin'`)
2. **Supabase Auth (GoTrue):**
   - Issues short-lived JWTs and rotating refresh tokens.
   - Managed via `auth-register` and `auth-login` Edge Functions.
3. **Supabase Realtime:**
   - Postgres Changes on `messages`, `message_receipts`, and `app_settings` (live branding updates).
   - Broadcast for ephemeral `typing` indicators.
   - Presence for online/offline status.
4. **Supabase Edge Functions (Deno):**
   - `auth-register`, `auth-login`
   - `admin-bootstrap`, `admin-manage-user`
   - `send-push-notification`

---

## 4. Supabase Configuration & Environment Variables

### Supabase Client Configuration Strategy
- `.env.local` is pre-configured with the project's public URL and publishable key and excluded from Git via `.gitignore`.
- `.env.example` provides placeholder keys with zero real credentials.
- `src/shared/lib/supabase.ts` initializes `createClient<Database>(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)`.
- `service_role` keys are **never** stored in `.env.local` or frontend code; they live exclusively in Supabase Edge Function Secrets.

### Frontend (Vercel / `.env.local`)
| Variable | Purpose | Secret? |
| :--- | :--- | :--- |
| `VITE_SUPABASE_URL` | `https://thdxincpfftcigonvexf.supabase.co` | No |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key (`sb_publishable_...`) | No |
| `VITE_VAPID_PUBLIC_KEY` | Web Push VAPID public key | No |

### Backend (Supabase Edge Functions Secrets — Never in Frontend)
| Variable | Purpose | Secret? |
| :--- | :--- | :--- |
| `SUPABASE_URL` | Internal Supabase URL (auto-injected) | No |
| `SUPABASE_SERVICE_ROLE_KEY` | Bypasses RLS for auth admin, user management & push fan-out | **YES** |
| `ADMIN_BOOTSTRAP_TOKEN` | One-time token for initial admin provisioning (optional if using SQL bootstrap) | **YES** |
| `VAPID_PUBLIC_KEY` | VAPID public key | No |
| `VAPID_PRIVATE_KEY` | Signs Web Push payloads | **YES** |
| `VAPID_SUBJECT` | Contact URI (e.g. `mailto:admin@loopchat.app`) | No |
| `DB_WEBHOOK_SECRET` | Verifies DB webhook calls to `send-push-notification` | **YES** |
| `AUTH_SYNTHETIC_DOMAIN` | Internal domain for synthetic auth emails (e.g. `internal.loopchat.local`) | No |

---

## 5. Deployment Architecture

- **GitHub:** `main` → Production (Vercel auto-deploy + GitHub Actions for Supabase migrations/functions). Feature branches → Vercel Preview Deployments.
- **Vercel:** Static Vite SPA (`/* -> /index.html`), strict security headers in `vercel.json`, `Cache-Control: no-cache` on `/sw.js`.
- **Supabase Cloud:** Managed PostgreSQL, Auth, Realtime, Storage, Edge Functions, and Database Webhooks.
