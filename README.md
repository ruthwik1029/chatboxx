# LOOP CHAT

> Private, minimal, real-time 1:1 messaging platform built with React, TypeScript, Tailwind CSS, and Supabase.

## Overview

LOOP CHAT is designed around a strictly monochromatic **Dark Minimalistic** interface (with Light mode support), username-based authentication without personal email exposure, real-time 1:1 conversations, private attachments, Web Push notifications, and a protected Admin Dashboard for dynamic branding and platform management.

## Tech Stack

- **Frontend:** React 19, Vite, TypeScript, Tailwind CSS, Lucide Icons
- **Backend:** Supabase (Auth, PostgreSQL + RLS, Realtime, Storage, Edge Functions)
- **Testing:** Vitest, React Testing Library
- **Deployment:** Vercel (Frontend) + Supabase Cloud (Backend)

## Project Structure

```text
├── docs/                  # Phase 01 architecture & technical blueprints
├── supabase/
│   ├── migrations/        # PostgreSQL schema, triggers, and RLS policies
│   └── functions/         # Deno Edge Functions (auth-register, auth-login, etc.)
└── src/
    ├── app/               # Router, App root, Auth/Theme/Branding providers
    ├── features/          # Feature-sliced modules (auth, chat, admin, ...)
    ├── shared/            # Reusable UI components, Supabase client, validators
    └── styles/            # Monochromatic CSS tokens and animations
```

## Local Setup

1. Copy `.env.example` to `.env.local` and fill in your Supabase project URL and publishable key.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run development server:
   ```bash
   npm run dev
   ```
4. Run checks:
   ```bash
   npm run lint
   npm run build
   npm test
   ```

## Security Notes

- Never commit `.env.local` or `SUPABASE_SERVICE_ROLE_KEY`.
- All tables enforce PostgreSQL Row Level Security (RLS).
- Admin privileges are enforced server-side via `profiles.role` triggers and `is_admin()` RLS helpers.

