# Stockfolio

Stock charts and technical analysis for members. Visitors must create an account before they can open the charts. The site owner manages members and switches features on and off from an admin area that only the owner can see.

- **Next.js 16** (App Router) for the site, deployable to **Vercel**
- **Supabase** for sign-up, login, email confirmation, password reset and the member database
- **lightweight-charts 5** for the chart workstation (candles, volume, SMA/EMA, Bollinger, RSI, MACD, stochastics, compare, price levels, CSV import)

Price data is a saved daily snapshot from Yahoo Finance in `data/prices/` (five years, 11 tickers). It is served only to signed-in users through `/api/prices/[symbol]`. Live data comes later.

## What's in the app

| Page | Who | What |
| --- | --- | --- |
| `/` | everyone | Landing page with sign-up and log-in buttons |
| `/signup`, `/login`, `/forgot-password` | signed out | Account creation and sign-in |
| `/charts` | members | The chart workstation |
| `/account`, `/account/password` | members | Change name or password |
| `/admin` | the owner only | Member list, invite by email, suspend/restore, delete, and feature switches |

**The first account created becomes the owner**, and is the only account that can open `/admin`. Everyone after that is a member. The database allows exactly one owner, so nobody can be promoted.

Feature switches in `/admin`: new sign-ups (off = invite-only), compare tickers, CSV import, price levels, signals panel. The sign-up switch is also enforced inside the database, so it can't be bypassed by calling Supabase directly; invited emails still get in.

Access rules live in three places, so a mistake in one doesn't open the door:

1. `src/proxy.ts` redirects signed-out visitors away from `/charts`, `/account`, `/admin` and `/api/prices`.
2. Each page and server action checks again with `requireUser()` / `requireAdmin()` from `src/lib/auth.ts`.
3. Row level security in Postgres: members can read only their own profile, can't change roles and can't change feature switches. The admin area uses the secret key on the server only.

## Set up (one time, about 15 minutes)

### 1. Create the Supabase project

1. Sign up at [supabase.com](https://supabase.com) and create a project (the free tier is fine).
2. Open **SQL Editor** and run each file in `supabase/migrations/`, oldest first: `20261219000000_profiles.sql`, then `20261220000000_owner_and_features.sql`.
3. Open **Project Settings → API Keys** and copy the **Project URL**, the **publishable key** and a **secret key**.

### 2. Put it on Vercel

1. At [vercel.com](https://vercel.com) choose **Add New → Project** and import this GitHub repository.
2. Under **Environment Variables** add:

   | Name | Value |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key (`sb_publishable_…`) |
   | `SUPABASE_SECRET_KEY` | secret key (`sb_secret_…`). Keep it secret. |
   | `NEXT_PUBLIC_SITE_URL` | your site's address, such as `https://stockfolio.vercel.app` or your own domain |

3. Deploy. To use your own domain, add it under **Project → Settings → Domains** and update `NEXT_PUBLIC_SITE_URL`.

### 3. Point Supabase emails at your site

In Supabase **Authentication → URL Configuration**:

- **Site URL**: your site's address (same as `NEXT_PUBLIC_SITE_URL`)
- **Redirect URLs**: add `https://YOUR-DOMAIN/**` (and `http://localhost:3000/**` for local work)

Then create your account at `/signup`. Being first, you are the owner.

### 4. Recommended before you invite real users

- **Email sender**: Supabase's built-in email is rate limited and meant for testing. Add your own SMTP (Resend, Postmark, SendGrid…) under **Authentication → Emails → SMTP Settings**.
- **Email templates** (optional, makes links work even when opened on another device or browser): under **Authentication → Emails → Templates**, change the link in each template to

  | Template | Link |
  | --- | --- |
  | Confirm signup | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/charts` |
  | Invite user | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/account/password` |
  | Reset password | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/password` |

  The default templates also work; this just removes the same-browser requirement.
- **Invite-only**: turn off **New sign-ups** in `/admin`. Your invites still work.

## Run it on your computer

Needs Node 20+ and Docker (for a local Supabase).

```bash
npm install
npm run db:start            # starts Postgres, Auth and a test mailbox; applies the migration
cp .env.example .env.local  # then paste the URL, publishable and secret keys db:start printed
npm run dev                 # http://localhost:3000
```

Emails sent locally (confirmations, invites, resets) appear in the test mailbox at http://127.0.0.1:54324.

Other commands: `npm run lint`, `npm run typecheck`, `npm run build`, `npm run db:reset` (wipes local data and re-applies migrations).

## Project layout

```
data/prices/                 Price snapshot (rows: [date, open, high, low, close, volume]) and index.json
src/proxy.ts                 Session refresh and route protection
src/lib/auth.ts              getCurrentUser / requireUser / requireAdmin
src/lib/supabase/            Server, browser and admin (secret key) clients
src/app/(auth)/              Sign-up, login, password reset pages and their server actions
src/app/auth/confirm/        Handles links in Supabase emails
src/app/auth/accept/         Handles admin invite links (default template)
src/app/charts/              Members-only chart page
src/components/charts/       Chart workstation (ported from the original prototype)
src/app/admin/               Admin area
src/app/api/prices/[symbol]/ Price data for signed-in users
supabase/migrations/         Database schema: profiles, roles, row level security
```

Not investment advice.
