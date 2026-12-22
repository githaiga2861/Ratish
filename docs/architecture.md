# Architecture

- **Next.js** renders every page on the server. The browser never talks to Supabase, and session cookies are hidden from scripts.
- **Postgres decides access.** Every table has row-level security. The app also hides what you can't use, but that is convenience, not protection.
- **Live membership checks.** Policies read the `memberships` table on each query rather than trusting the token, so deactivation is immediate.

```mermaid
erDiagram
  organisations ||--o{ facilities : has
  organisations ||--|| subscriptions : has
  organisations ||--o{ memberships : has
  organisations ||--o{ invitations : sends
  roles ||--o{ memberships : grants
  roles ||--o{ role_permissions : holds
  permissions ||--o{ role_permissions : in
  facilities ||--o{ residents : houses
  residents ||--o{ resident_assignments : "cared for by"
  memberships ||--o{ resident_assignments : covers
  organisations ||--o{ audit_log : records
```

## Rules for every new table

`tests/db/access.test.ts` fails if a table breaks the first four.

1. `organisation_id uuid not null`.
2. Row-level security on, with policies that call `app.can(...)`.
3. The `audit` trigger attached.
4. No delete grant. Records are archived or ended.
5. Links to other tenant tables use the pair `(organisation_id, other_id)`, so a row can't point into another organization.
6. Grants name the columns people may write.
7. Writes also check `app.org_writable(...)`.

## Where things are

| Path | What |
|---|---|
| `supabase/migrations` | Tables, policies, audit log, functions |
| `src/lib/session.ts` | Who is signed in and which workspace they're in |
| `src/proxy.ts` | Session refresh and content security policy |
| `src/components/ui` | Design system. See it at `/design-system` in development. |
| `tests/db` | Isolation and permission tests on real Postgres |
| `tests/support` | Test-only imitation of Supabase |
