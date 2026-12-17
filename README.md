# Klapi

[![ci](https://github.com/pitvaeltajat/klapi/actions/workflows/main.yml/badge.svg)](https://github.com/pitvaeltajat/klapi/actions/workflows/main.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A web-based equipment loan management system for organizations. Browse inventory, request loans, and manage returns with automated email notifications.

Klapi runs the equipment storeroom of [Pitkäjärven Vaeltajat](https://pitkajarvenvaeltajat.fi),
a Finnish scout troop. It has been in daily use since 2022 and handles around
200 loans a year. Live at
[klapi.pitkajarvenvaeltajat.fi](https://klapi.pitkajarvenvaeltajat.fi).

## Features

- Browse equipment catalog with search and filtering
- Request loans with flexible date ranges
- Automated email notifications for loan reminders and updates
- Admin dashboard for managing inventory, locations, and loans
- Multi-user support with role-based permissions (Admin, User, Kiosk)
- Support for normal and temporary items
- Organized inventory with categories, locations, and boxes

## Workflows

### For Users

1. Browse available equipment in the catalog
2. Request a loan by selecting dates and items
3. Receive an email confirmation right away — requests are accepted
   automatically, there is no approval queue to wait for
4. Get automated reminders before pickup, and when a loan runs late
5. Return items and view loan history

### For Admins

1. Manage equipment catalog (add, edit, remove items)
2. Organize items by categories, locations, and boxes
3. Track all active and past loans; reject or cancel ones that shouldn't run
   (rejecting is after the fact — see the note on automatic acceptance above)
4. Handle returns, including items dropped into a return box
5. Manage user accounts and permissions

### For Kiosk Mode

- Self-service stations for quick item checkout and returns
- Simplified interface for public access points

## Tech Stack

- [Next.js 16](https://nextjs.org) (App Router) — React framework
- [React 19](https://react.dev) with TypeScript (strict)
- [Prisma 7](https://www.prisma.io) — Database ORM
- [PostgreSQL](https://www.postgresql.org) — Database
- [Auth.js / next-auth v5](https://authjs.dev/) — Authentication
- [Tailwind CSS 4](https://tailwindcss.com) — Utility-first styling (CSS-first config)
- [shadcn/ui](https://ui.shadcn.com) — Component primitives (owned in `components/ui/`)
- [Radix UI](https://www.radix-ui.com) — Unstyled accessible primitives (Dialog, Switch, Tooltip, Label)
- [next-themes](https://github.com/pacocoursey/next-themes) — Dark mode (class-based)
- [sonner](https://sonner.emilkowal.ski/) — Toast notifications
- [react-select](https://react-select.com/) — Creatable/multi selects (shadcn-styled wrapper)
- [lucide-react](https://lucide.dev/) — Icons
- [SWR](https://swr.vercel.app/) — Client-side data fetching
- [AWS SES](https://aws.amazon.com/ses/) — Email notifications

## UI & theming

- All UI primitives live in `components/ui/` — they're source files you own and edit freely (shadcn pattern, not an installed library).
- Design tokens are CSS variables in `styles/globals.css`. Colors map to HSL vars (`--primary`, `--background`, `--card`, `--destructive`, `--success`, `--warning`, etc.) with `.dark` overrides.
- There is no `tailwind.config.ts` — Tailwind 4 is configured CSS-first. `styles/globals.css` does `@import 'tailwindcss'` and exposes the tokens through an `@theme` block, which is what makes `bg-primary`, `text-muted-foreground` etc. work. PostCSS wires it up via `@tailwindcss/postcss` in `postcss.config.js`. Dark mode is class-based — toggled by `next-themes` via the `class` attribute on `<html>`.
- Toasts use `sonner`. Import `toast` from `sonner` and call `toast.success(...)`, `toast.error(...)`, `toast.warning(...)`.
- Creatable selects use the `CreatableSelect` wrapper in `components/ui/creatable-select.tsx` — it styles `react-select`'s creatable via the `classNames` API so it respects dark mode and tokens without runtime theme juggling.

## Development

Needs Node.js 26, Docker and pnpm (`npm install -g pnpm`; it switches to the
version pinned in `package.json` by itself).

1. Install dependencies:

```bash
pnpm install
```

2. Set up environment variables:

```bash
cp .env.example .env
```

The defaults in `.env.example` work as they are: the database URL matches
`docker-compose.yml` and the password-free dev login is on. The AWS and Google values are only needed for real email,
photo uploads, and Google sign-in.

3. Start local database:

```bash
docker compose up -d --wait
```

4. Run migrations and seed data:

```bash
pnpm prisma migrate dev
pnpm prisma db seed
```

5. Start development server (also boots the local SES mock automatically):

```bash
pnpm dev
```

Visit [http://localhost:3000](http://localhost:3000) and sign in with one of the
seeded accounts (admin, kiosk or member) under "Kehityskirjautuminen" on
`/login`.

### Useful scripts

- `pnpm dev` — Next dev server + local SES mock
- `pnpm build` — `prisma migrate deploy` + `next build`
- `pnpm start` — Production server
- `pnpm type-check` — `tsc --noEmit`
- `pnpm lint` — ESLint (Next config)
- `pnpm test` — Vitest against a disposable Postgres (docker-compose)
- `pnpm test:ci` — Vitest without docker (expects `DATABASE_URL` already set)

## Local Email Testing

The dev script starts [aws-ses-v2-local](https://github.com/domdomegg/aws-ses-v2-local) in parallel. All emails are captured instead of being sent.

Open the email viewer at [http://localhost:8005](http://localhost:8005) to see sent emails.

To review the templates without triggering the flows that send them:

```bash
pnpm tsx scripts/preview-emails.ts
```

It renders every template with sample data — no app or database needed — to
`/tmp/klapi-emails/`, with an `index.html` linking them all.

## Database

Schema is defined in [prisma/schema.prisma](prisma/schema.prisma). After schema changes:

```bash
pnpm prisma migrate dev --name description_of_change
```

Generate test data:

```bash
pnpm prisma db seed
```

### Entity-relationship diagram

The full diagram, generated from the schema with `pnpm erd`, is in
[docs/DATABASE.md](docs/DATABASE.md).

## Authentication

Supports Google OAuth and username/password authentication via Auth.js (next-auth v5). `lib/auth.ts` holds the whole config and exports `auth()`, `handlers`, `signIn` and `signOut`; `app/api/auth/[...nextauth]/route.ts` is three lines re-exporting the handlers.

**"Jatka Googlella" skips the account chooser.** Two parameters do that, and
only together:

- `hd` (from `GOOGLE_WORKSPACE_DOMAIN`) tells Google which domain the visitor
  belongs to, so its chooser is filtered to the troop account and a personal
  Gmail is out of the way. It is a hint, not a fence — Google still returns a
  Gmail account to anyone who picks "use another account", which is what keeps
  the pre-Workspace logins working (see
  [Merging duplicate accounts](docs/OPERATIONS.md#merging-duplicate-accounts)). Blank turns it off.
- `prompt=none` is what actually removes the tap. **`hd` alone does not:** Google
  shows the chooser even when exactly one account matches, so filtering the list
  to one entry still leaves the member tapping it. `prompt=none` asks Google to
  finish silently and to answer with an error rather than render anything.

So the button tries silently first, and `/login` turns a bounce straight back
into an ordinary sign-in — the member still only clicked once. That fallback is
load-bearing: a silent attempt fails for everyone who is signed out, has never
consented, or has two accounts in the domain, and all of them must still get in.
`utils/loginHelpers.ts` holds the policy and the one-shot guard that keeps the
retry from looping; `pages.signIn`/`pages.error` in `lib/auth.ts` are what route
the bounce to `/login` in the first place.

**User Roles:**

- **Admin**: Full access to manage catalog, users, and loans
- **User**: Browse catalog, request loans, view own history
- **Kiosk**: Simplified interface for self-service stations

Admins can elevate a kiosk session to ADMIN temporarily via a 4-digit PIN (set in `/admin`). The elevated session auto-expires after 30 minutes.

Elevating adds admin powers to the kiosk; it does not turn the wall screen into
a personal browser. The loan flow stays kiosk-style throughout — the Lainaaja is
asked for up front and may be any account *or* a free-typed name, the loan
starts in use immediately, and the basket is emptied for the next person the
moment it is sent. An elevated admin additionally gets "Tee varaus toiselle
päivälle", the one thing the kiosk flow can't do on its own.

### Google Workspace user sync

A nightly cron mirrors the troop's Google Workspace roster into Klapi: new
members get an account before they ever log in, renamed members are updated,
and people who leave are soft-deleted with their loan history kept. Guards stop
a bad run from deactivating many accounts at once.

### Loans on the shared calendar

Every loan is mirrored as one event on a shared Google Calendar, so the troop
can see what is out of the storeroom and until when.

Setup for both, and the duplicate-account merge script, is in
[docs/OPERATIONS.md](docs/OPERATIONS.md).

## Hosting

### Production Deployment

Klapi is deployed automatically when a new commit lands on `main`.

### Environment Variables

See [.env.example](.env.example) for the full list with comments. The ones a
deployment cannot run without:

- `DATABASE_URL`: PostgreSQL connection string
- `NEXTAUTH_SECRET`: Random secret for Auth.js (generate with `openssl rand -base64 32`). v5 prefers `AUTH_SECRET` and falls back to this name, so the deployed variable did not have to be renamed.
- `NEXTAUTH_URL`: Public URL of your deployment
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: Google OAuth credentials
- `KLAPI_AWS_REGION`, `KLAPI_AWS_ACCESS_KEY_ID`, `KLAPI_AWS_SECRET_ACCESS_KEY`: AWS credentials for SES and S3 (prefixed because Vercel reserves `AWS_*`)
- `AWS_SES_FROM_EMAIL`: Sender address for all notification email
- `AWS_BUCKET_NAME`, `NEXT_PUBLIC_AWS_ITEM_PHOTOS_URL`: S3 bucket for item photos, and its public URL
- `CRON_SECRET`: Shared secret the `/api/cron/*` routes require as `Authorization: Bearer …`. Without it the nightly reminder/overdue/auto-start jobs return 401 and silently stop working.

## Project layout

```
app/                App Router — pages (server components by default) and
app/api/            route handlers (`route.ts`), including the cron jobs
components/         App-specific React components
components/ui/      shadcn/ui primitives (owned source, edit freely)
contexts/           React contexts (cart, dates)
hooks/              Custom hooks
lib/                `cn()` className merger and the Auth.js config
styles/globals.css  Tailwind import + `@theme` design tokens (light/dark)
types/              Shared types and the Auth.js session augmentation
utils/              Server and shared helpers (Prisma client, loan helpers, etc.)
prisma/             Schema, migrations, seed
scripts/            Operator scripts run with `tsx` (kiosk user, email previews)
__tests__/          Vitest suites — mostly API integration tests
```
