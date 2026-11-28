# LOOP CHAT — Phase 01: Architecture & Technical Blueprint

> **Document Status:** Updated for Owner Approval (Phase 01)  
> **Product:** LOOP CHAT (Temporary Name — Dynamically Configurable via Admin Dashboard)  
> **Stack:** React + Vite + TypeScript + Tailwind CSS + Lucide Icons | Supabase (Auth, PostgreSQL, Realtime, Storage, Edge Functions) | GitHub + Vercel

---

## 1. Executive Summary

**LOOP CHAT** is a private, high-reliability, one-to-one real-time messaging application designed around minimalism, speed, and strict data privacy. It defaults to a **Dark Minimalistic** theme with support for Light/Dark switching, persisted user theme preferences, and a protected **Admin Dashboard** for dynamic branding (application name, colors, welcome text, default theme), user management, and platform statistics.

Any registered user can sign up with a unique **Username** and password, search for another user by their Username, and immediately open a private 1:1 conversation with real-time text, emojis, image/file attachments, typing indicators, online presence, delivery/read receipts, and background Web Push notifications.

---

## 2. Documentation Index

| Document | Scope |
| :--- | :--- |
| [01-system-architecture.md](./01-system-architecture.md) | High-level system architecture, frontend folder structure (including Admin & Theme modules), Supabase configuration strategy, environment variables, and Vercel/Supabase deployment architecture. |
| [02-authentication-security.md](./02-authentication-security.md) | Simplified Username + Password authentication (no email/password recovery), Admin role & secure initial provisioning design, rate limiting, enumeration protection, and RLS policy plan. |
| [03-database-architecture.md](./03-database-architecture.md) | PostgreSQL schema for all 8 messaging tables + `app_settings` (dynamic branding/theme) + `auth_rate_limits`, role/admin protections, 1:1 uniqueness, cursor pagination, and ER diagram. |
| [04-realtime-messaging-and-storage.md](./04-realtime-messaging-and-storage.md) | Supabase Realtime architecture (including live `app_settings` branding sync), `sent`/`delivered`/`read` state machine, offline sync & deduplication, typing & presence, and private Supabase Storage design. |
| [05-push-notifications-and-edge-functions.md](./05-push-notifications-and-edge-functions.md) | Web Push + Service Worker + VAPID architecture, notification behavior matrix, flow diagram, and full Edge Function / RPC specifications (including admin & bootstrap functions). |
| [06-ui-ux-testing-and-roadmap.md](./06-ui-ux-testing-and-roadmap.md) | Dark Minimalistic default theme system, dynamic CSS branding tokens, Admin Dashboard UX, testing strategy, technical risks & mitigations, and the revised 8-phase roadmap. |

---

## 3. Core Product Boundaries

- **Included:** Unique Username + password auth, Username search, immediate 1:1 conversations, real-time text, emojis, image/file attachments, typing indicators, online/offline status, delivery & read receipts, Web Push notifications, Dark/Light theme switcher, and protected Admin Dashboard for dynamic branding, user management, and platform stats.
- **Explicitly Excluded:** Group chats, friend requests/approvals, social feeds, stories, public user browsing/discovery, email-based recovery, and password recovery (intentionally omitted for this temporary version).

---

## 4. Decisions Requiring Owner Approval

Before proceeding to **Phase 02**, please review and confirm:

1. **Initial Admin Provisioning:**
   - **Proposal:** Promote the first registered admin via Supabase SQL Editor / CLI (`service_role`), or optionally via a one-time `admin-bootstrap` Edge Function gated by an `ADMIN_BOOTSTRAP_TOKEN` Edge Function secret that permanently locks once 1 admin exists.
2. **User Search Visibility:**
   - **Proposal:** Rate-limited exact Username match (case-insensitive) via `search_user_by_id` RPC to prevent directory scraping.
3. **Attachment Limits & Allowed Types:**
   - **Proposal:** Max **10 MB** per image (`jpg`, `png`, `webp`, `gif`) and **25 MB** per document (`pdf`, `txt`, `zip`, `docx`), blocking `svg`/`html`/executables.
4. **Notification Suppression:**
   - **Proposal:** Suppress OS Web Push only when the recipient has the app focused **and** is actively viewing that specific conversation.
