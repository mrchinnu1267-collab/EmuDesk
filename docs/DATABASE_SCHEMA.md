# EmuDesk — Database Schema & RLS Policies

> **Schema:** `public` (PostgreSQL on Supabase project `cnqptpobvpjzmzarlfxu`)

---

## 1. Tables

### `public.profiles`
- `id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE`
- `display_name TEXT`
- `email TEXT` (display/contact only, never an identity authority)
- `avatar_url TEXT`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `public.subscriptions`
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE UNIQUE`
- `plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pro'))`
- `status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled', 'pending'))`
- `started_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `expires_at TIMESTAMPTZ NULL`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`

### `public.daily_usage`
- `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`
- `user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
- `usage_date DATE NOT NULL`
- `active_seconds INTEGER NOT NULL DEFAULT 0 CHECK (active_seconds >= 0)`
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`
- `UNIQUE (user_id, usage_date)`

---

## 2. Triggers & Functions

- `public.set_updated_at()` (`SET search_path = public`): updates `updated_at` on `BEFORE UPDATE` for `profiles`, `subscriptions`, and `daily_usage`.
- `public.handle_new_user()` (`SECURITY DEFINER SET search_path = public`, trigger `on_auth_user_created` on `auth.users`): auto-creates `1` `profiles` row and `1` `subscriptions` row (`plan = 'free'`, `status = 'active'`) on user signup.
- `public.get_my_entitlement()` (`SECURITY DEFINER SET search_path = public`, `GRANT EXECUTE` to `authenticated` only): validates `plan = 'pro' AND status = 'active' AND (expires_at IS NULL OR expires_at > now())` server-side and returns `daily_limit_seconds` (`7200` Free / `21600` Pro) and `ads_enabled`.

---

## 3. Row Level Security (RLS)

| Table | RLS Enabled | `SELECT` | `UPDATE` | `INSERT` / `DELETE` |
|---|---|---|---|---|
| `public.profiles` | Yes | `auth.uid() = id` (`authenticated`) | `auth.uid() = id` (`display_name, email, avatar_url` only) | Denied for clients (trigger-only) |
| `public.subscriptions` | Yes | `auth.uid() = user_id` (`authenticated`) | Denied for clients | Denied for clients |
| `public.daily_usage` | Yes | `auth.uid() = user_id` (`authenticated`) | Denied for clients | Denied for clients |
