# 06 — Theme System, Admin UX, Testing, Risks & Revised 8-Phase Roadmap

## 1. Theme & Dynamic Branding System

**Default Theme:** **DARK MINIMALISTIC** (`dark`).  
**Application Name:** Dynamically read from `app_settings.app_name` (initial default: `LOOP CHAT`), applied to document `<title>`, header/sidebar brand mark, auth screens, and notifications.

### 1.1 Theme Resolution Priority
1. **User Preference (`localStorage` + `profiles.preferred_theme`):** Persisted whenever the user toggles the Light/Dark switcher.
2. **Admin Default (`app_settings.default_theme`):** Used when the user has not explicitly chosen a theme (defaults to `'dark'`).

### 1.2 Dynamic CSS Token Architecture
`BrandingProvider` + `ThemeProvider` apply CSS custom properties on `:root` (`data-theme="dark" | "light"`):
- **Dark Minimalistic Defaults:** Canvas `#09090B`, Surface `#111113`, Border `#27272A`, Text Primary `#F4F4F5`, Text Muted `#A1A1AA`, Accent `#6366F1`.
- **Light Mode Defaults:** Canvas `#FAFAFA`, Surface `#FFFFFF`, Border `#E5E7EB`, Text Primary `#111827`, Text Muted `#6B7280`, Accent `#4F46E5`.
- **Admin Overrides:** `primary_color`, `accent_color`, `bg_color`, `surface_color` from `app_settings` override base tokens dynamically and update live via Supabase Realtime.

### 1.3 Design Principles
- Two-pane desktop layout (Sidebar + Active Chat), single-pane stack on mobile (`< 768px`).
- `Inter` for UI/messages; `JetBrains Mono` for Usernames.
- Protected `/admin` route accessible only when `profile.role === 'admin'`, featuring live preview for branding/colors/welcome text, user list with suspend/restore actions, and platform stats cards.

---

## 2. Testing Strategy

| Layer | Tooling | Focus & Coverage |
| :--- | :--- | :--- |
| **Unit Tests** | Vitest | Validators (username regex, hex color validation, MIME/size checks), message deduplication & cursor merge logic, theme resolution. |
| **Component Tests** | Vitest + React Testing Library | Auth forms, optimistic messages, receipt ticks, ThemeToggle persistence, Admin branding form. |
| **Database & RLS Tests** | Supabase Local + SQL tests | Verify non-admins cannot update `app_settings` or `profiles.role`; verify users cannot read other users' messages/attachments. |
| **Edge Function Tests** | Deno Test | `auth-register`, `auth-login` rate limiting & generic `401`, `admin-bootstrap` one-time lock, `send-push-notification` `410` cleanup. |
| **End-to-End (E2E)** | Playwright | Register → Search Username → 1:1 Real-time Chat & Image → Receipts → Theme Switch → Admin Branding Update. |

---

## 3. Potential Technical Risks & Solutions

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **Privilege escalation to `admin`** | Unauthorized branding/user control | `BEFORE UPDATE` trigger on `profiles` + RLS blocks client `role` changes; `is_admin()` verified server-side on all admin RPCs/Edge Functions. |
| **Race condition creating 1:1 chat** | Duplicate conversations | `participant_low_id < participant_high_id` `UNIQUE` constraint + atomic `get_or_create_direct_conversation` RPC. |
| **WebSocket drop / silent disconnect** | Missed messages | Reconnect listener (`SUBSCRIBED`) + `window.online` triggers cursor-based delta sync. |
| **Duplicate messages on retry** | Duplicate bubbles | Client `client_message_id` UUID + DB `UNIQUE (sender_id, client_message_id)`. |
| **Orphaned Storage files** | Wasted storage | Delete uploaded object if DB insert fails + scheduled cleanup for unreferenced files. |
| **Username enumeration** | User discovery abuse | Exact-match-only `search_user_by_id` + rate limits + generic `401` login errors. |

---

## 4. Revised Eight-Phase Implementation Roadmap

| Phase | Title | Key Deliverables |
| :--- | :--- | :--- |
| **Phase 01 (Current)** | **Architecture and System Planning** | Complete architecture, DB schema, auth/admin provisioning, Supabase config, and 8-phase roadmap in `docs/`. **Awaiting Owner Approval.** |
| **Phase 02** | **Project Setup, UI Design System & Authentication** | Initialize Vite + React + TypeScript + Tailwind + Lucide; configure Supabase client (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`); implement Dark Minimalistic theme + Light/Dark switcher; implement `auth-register` / `auth-login` & Auth UI. |
| **Phase 03** | **User Discovery, Conversations & Chat Interface** | Implement `search_user_by_id`, `get_or_create_direct_conversation`, conversation sidebar, chat viewport with cursor pagination, and responsive mobile/desktop layout. |
| **Phase 04** | **Real-Time Messaging, Images, Attachments & Emojis** | Implement Realtime message delivery, optimistic sending with `client_message_id` deduplication, emoji picker, private `chat-attachments` bucket, upload progress, image previews, and signed URLs. |
| **Phase 05** | **Online Presence, Typing Indicators & Message Receipts** | Implement Realtime Presence + `user_presence` table, ephemeral Broadcast typing indicators, and `sent` / `delivered` / `read` receipt ticks + reconnect sync. |
| **Phase 06** | **Browser Push Notifications, Security & RLS Audit** | Implement `public/sw.js`, `manifest.webmanifest`, VAPID subscription management, `send-push-notification` Edge Function, and full RLS + security audit. |
| **Phase 07** | **Admin Dashboard, Branding Management & Theme Customization** | Implement `app_settings` table, `BrandingProvider` live CSS variable injection, protected `/admin` Dashboard (app name, colors, welcome text, default theme, user management, platform stats), and `admin-bootstrap`. |
| **Phase 08** | **Testing, Production Deployment & Final Release** | Full unit, RLS, Edge Function, and Playwright E2E test suite; GitHub Actions CI/CD; Vercel + Supabase production deployment and final release verification. |
