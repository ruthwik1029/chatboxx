# 07 — External Secrets, VAPID & Supabase Deployment Guide

> Follow this guide when deploying **LOOP CHAT** to Supabase Cloud and Vercel. Never commit private keys or `service_role` tokens to Git.

---

## 1. Generate VAPID Keys (One-Time)

Run locally:
```bash
npx web-push generate-vapid-keys
```
This outputs a **Public Key** and a **Private Key**.

- Put the **Public Key** in:
  - `.env.local` (local dev) and Vercel Environment Variables as `VITE_VAPID_PUBLIC_KEY`.
  - Supabase Edge Function Secrets as `VAPID_PUBLIC_KEY`.
- Put the **Private Key** **ONLY** in Supabase Edge Function Secrets as `VAPID_PRIVATE_KEY`.

---

## 2. Configure Supabase Edge Function Secrets

Authenticate the Supabase CLI (`supabase login`) and link your project:
```bash
supabase link --project-ref thdxincpfftcigonvexf
```

Set required secrets:
```bash
supabase secrets set \
  VAPID_PUBLIC_KEY="<your_vapid_public_key>" \
  VAPID_PRIVATE_KEY="<your_vapid_private_key>" \
  VAPID_SUBJECT="mailto:admin@yourdomain.com" \
  DB_WEBHOOK_SECRET="<strong_random_hex_secret>" \
  AUTH_SYNTHETIC_DOMAIN="internal.loopchat.local"
```
*(Note: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are automatically injected into Edge Functions by Supabase.)*

---

## 3. Apply Database Migrations

Run in order (`0001` through `0005`):
```bash
supabase db push
```
Or paste each file from `supabase/migrations/` into the Supabase Dashboard **SQL Editor** in chronological order.

---

## 4. Deploy Edge Functions

```bash
supabase functions deploy auth-register --no-verify-jwt
supabase functions deploy auth-login --no-verify-jwt
supabase functions deploy send-push-notification --no-verify-jwt
```
*(Note: `send-push-notification` enforces its own constant-time `x-webhook-secret` header check against `DB_WEBHOOK_SECRET`.)*

---

## 5. Configure Database Webhook for Push Notifications

In Supabase Dashboard → **Database → Webhooks → Create a new hook**:
- **Name:** `notify-on-new-message`
- **Table:** `public.messages`
- **Events:** `INSERT`
- **Type:** `Supabase Edge Functions` → `send-push-notification`
- **HTTP Headers:** `x-webhook-secret: <same DB_WEBHOOK_SECRET set above>`

