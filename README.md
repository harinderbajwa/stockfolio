# Stockfolio

Stock charts and technical analysis for members. Visitors must create an account before they can open the charts, and admins manage members from an admin area.

- **Next.js 16** (App Router) for the site, deployable to **Vercel**
- **Supabase** for sign-up, login, email confirmation, password reset and the member database
- **lightweight-charts 5** for the chart workstation (candles, volume, SMA/EMA, Bollinger, RSI, MACD, stochastics, compare, price levels, CSV import)

Price data is a saved daily snapshot from Yahoo Finance in `data/prices/` (five years, 11 tickers). Members can type any other US stock or ETF ticker, or search by company name; those prices are fetched from Yahoo Finance on demand and cached on the server. All price data is served only to signed-in users. Each member can keep their own watchlists (table `public.watchlists`). Licensed live data comes later.

## What's in the app

| Page | Who | What |
| --- | --- | --- |
| `/` | everyone | Landing page with sign-up and log-in buttons |
| `/signup`, `/login`, `/forgot-password` | signed out | Account creation and sign-in |
| `/charts` | members | The chart workstation |
| `/account`, `/account/password` | members | Change name or password |
| `/admin` | admins | Member list, invite by email, make/remove admin, suspend/restore, delete |

**The first account created becomes the admin.** Everyone after that is a member. An admin can promote others from `/admin`.

Access rules live in three places, so a mistake in one doesn't open the door:

1. `src/proxy.ts` redirects signed-out visitors away from `/charts`, `/account`, `/admin` and `/api/prices`.
2. Each page and server action checks again with `requireUser()` / `requireAdmin()` from `src/lib/auth.ts`.
3. Row level security in Postgres: members can read only their own profile and can't change roles. Role changes go through the admin area, which uses the secret key on the server only.

## Set up (one time, about 15 minutes)

### 1. Create the Supabase project

1. Sign up at [supabase.com](https://supabase.com) and create a project (the free tier is fine).
2. Open **SQL Editor**, paste the contents of `supabase/migrations/20261219000000_profiles.sql` and run it. Then do the same with every later file in `supabase/migrations/`, oldest first (for example `20261221000000_watchlists.sql`).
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

Then create your account at `/signup`. Being first, you are the admin.

### 4. Recommended before you invite real users

- **Email sender**: Supabase's built-in email is rate limited and meant for testing. Add your own SMTP (Resend, Postmark, SendGrid…) under **Authentication → Emails → SMTP Settings**.
- **Email templates** (optional, makes links work even when opened on another device or browser): under **Authentication → Emails → Templates**, change the link in each template to

  | Template | Link |
  | --- | --- |
  | Confirm signup | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email&next=/charts` |
  | Invite user | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite&next=/account/password` |
  | Reset password | `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/password` |

  The default templates also work; this just removes the same-browser requirement.
- **Close sign-ups** if you want invite-only: **Authentication → Sign In / Providers → Allow new users to sign up** off. Admin invites still work.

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
src/app/api/prices/[symbol]/ Daily prices for signed-in users (snapshot, else Yahoo)
src/app/api/bars/[symbol]/   Intraday candles from Yahoo
src/app/api/search/          Ticker and company-name search (US stocks and ETFs)
src/app/api/quotes/          Latest prices for watchlists
src/lib/yahoo.ts             Yahoo Finance fetch helpers and caches
supabase/migrations/         Database schema: profiles, roles, watchlists, row level security
```

Not investment advice.
