# CareSync

*Every Team. Every Task. In Sync.*

Phases 0 to 2 (foundation, website, sign-up and billing) and the first part of phase 3 (resident records, notes, vitals, alerts and incidents) of the CareSync build. **Do not store real resident information yet.** See "Before real data" below.

## Run it on your computer

You need Node.js 22 or later, and Postgres running with a `postgres` user.

```bash
npm install
npm run local
```

Open http://localhost:3000 for the website, and choose **Log in** for the app. If your Postgres password isn't `postgres`, set `TEST_POSTGRES_URL` first. This command recreates its own `caresync_local` database each time and touches no other.

Demo accounts, all with password `CareSync-Demo-2026`:

| Email | What to look at |
|---|---|
| admin@demo.caresync.test | Everything in one organization. Asks you to set up an authenticator app. |
| manager@demo.caresync.test | One facility only |
| nurse@demo.caresync.test | Works for two organizations, switches between them |
| caregiver@demo.caresync.test | One assigned resident, no authenticator needed |
| billing@demo.caresync.test | Cannot see resident records |
| platform@demo.caresync.test | Super Admin console, with no resident access |

To try sign-up, choose **Start free trial**. The confirmation link appears in the terminal, because no email is sent.

`npm run local` imitates Supabase sign-in so that it works without Docker.

## Put it online

The code already points to the Supabase project in `.env.production`.

**1. Create the database.** In Supabase, open the SQL editor, paste all of [`supabase/setup.sql`](supabase/setup.sql) and press **Run**. It ends with "CareSync is set up". It adds no demo data, and it refuses to run twice.

**2. Host the app.** In [Vercel](https://vercel.com/new), import this repository and press **Deploy**. No settings are needed for a first test. GitHub Pages can't run this app, because it needs a server.

**3. Tell Supabase the address.** Under **Authentication > URL Configuration**, set the Site URL to your new address, and add `https://your-address/auth/confirm**` to the redirect URLs. Without this, the links in confirmation emails lead nowhere.

**4. Check sign-in settings.** Under **Authentication**:
   - Keep **Confirm email** and the authenticator app (TOTP) turned on, and set the shortest password to 12 characters.
   - Under **Hooks**, add a **Password Verification Attempt** hook that uses the function `app.hook_password_verification`. It locks an account after 5 wrong passwords. Check whether your Supabase plan includes it, because without it there is no lockout.

**5. Try it.** Choose **Start free trial** on the site and use invented residents only. Open the confirmation email in the same browser that you signed up with. To remove that limit, set up [email](docs/integrations/email.md).

**6. Make yourself a Super Admin.** After you sign up, run this in the SQL editor with your own email:

```sql
insert into app.platform_admins (user_id) select id from auth.users where email = 'you@example.com';
```

Then open `/platform`.

## Update a project that is already set up

When a new version needs database changes, the app shows "A database update is waiting". Run the new files in [`supabase/updates`](supabase/updates) in the SQL editor, oldest first. Each one refuses to run twice. New projects use `setup.sql` alone.

After adding a file to `supabase/migrations`, run `npm run setup-sql`. Never run `supabase/seed.sql` here: it adds demo accounts with a public password.

To read demo and contact requests, sign in as a Super Admin and open **Website requests**.

## Checks

```bash
npm run lint && npm run typecheck && npm test && npm run build && npm run test:e2e
npm run lighthouse
```

## Change the website

| To change | Edit |
|---|---|
| Prices and plan features | `src/content/plans.ts` |
| Product and industry pages | `src/content/modules.ts`, `src/content/industries.ts` |
| Guides | `src/content/articles.ts` |
| Legal drafts | `src/content/legal.ts` |
| Integrations and vendors | `src/content/site.ts` |

Search engines are kept away until `SITE_LIVE=true`. The launch list is in [docs/decisions.md](docs/decisions.md).

## Before real data

- Signed BAAs with every vendor that can touch resident information, including Supabase and the web host.
- Run the browser tests against real Supabase Auth. So far they have only run against the imitation in `tests/support`.
- Phase 11 of the build order: security review, penetration test and a practiced backup restore.

Set up services: [email](docs/integrations/email.md), [payments](docs/integrations/paddle.md).

More: [architecture](docs/architecture.md), [who can do what](docs/access.md), [decisions and corrections to the spec](docs/decisions.md).
