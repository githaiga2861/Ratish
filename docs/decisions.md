# Decisions and corrections to the spec

## Needs the founder's decision

1. **Insulin supervision.** The spec's workflow 7 sets one visit at 90 days. [WAC 246-840-930](https://apps.leg.wa.gov/WAC/default.aspx?cite=246-840-930) requires supervision of delegated insulin injections at least every two weeks for the first four weeks, and at least every 90 days overall. Some DSHS forms still say weekly. An RN should confirm this before Phase 4.

## Decided by the founder, December 22, 2026

- **Main button:** Start free trial, everywhere. Request a demo is second.
- **Progress notes:** one expected per resident per shift by default, never a maximum. Staff can add as many as they need. Each organization can change the expectation to one per resident per day. Phase 3 stores this as `note_expectation` (`per_shift` or `per_day`), used for reminders only and never to block a note.

- **Prices:** Essentials $49 and Professional $99 a month per facility.
- **The founding home is not named** anywhere on the website.
- **Paddle:** the account comes last. Payments stay switched off until its settings are filled in.

## Choices made

| Topic | Choice |
|---|---|
| Expired trial | Read-only, like a canceled plan. The spec didn't say. |
| Suspended organization | Read-only, so records are never out of reach |
| Lapsed organization | Can still deactivate staff, because that is a security control |
| Authenticator | Also required for facility managers and billing administrators |
| Spelling | Interface in US English. Table names keep the spec's `organisations`. |
| Warning color | `#B7791F` is too faint for small text on white, so text uses `#8A5A12` |

## Rule change since the spec was written

Partial evacuation drills are due at least every two months, no longer every 60 days, since September 20, 2026 ([WAC 388-76-10895](https://apps.leg.wa.gov/WAC/default.aspx?cite=388-76-10895)). Phase 8 should count calendar months.

## Before the website launches

- Have an attorney finish the drafts in `src/content/legal.ts`.
- Set up [email](integrations/email.md) and [Paddle](integrations/paddle.md).
- Add a CAPTCHA. The forms have a bot trap and limits per address and email.
- Set `SITE_LIVE=true` so that search engines can list the site.
- Ask people to accept the terms at sign-up, once the terms are final.
- Articles are stored as data in `src/content/articles.ts`, not MDX.

## For the RN reviewer (phase 3, part one)

Nothing here should be used for real care until a qualified RN has checked it.

1. **Starting vital limits.** Alerts begin at: blood pressure outside 90 to 160 over 50 to 100, pulse outside 50 to 110, breathing outside 10 to 24, temperature outside 96 to 100.4 °F, oxygen below 90%, glucose outside 70 to 250, pain above 6. They are in the `vital_types` table.
2. **Weight.** A change of 5% or more within 30 days raises an alert, as in the spec.
3. **Who must be told after an incident.** The list is in `incident_requirements`, based on [WAC 388-76-10225](https://apps.leg.wa.gov/WAC/default.aspx?cite=388-76-10225) and [RCW 74.34.035](https://app.leg.wa.gov/RCW/default.aspx?cite=74.34.035). DSHS can't be skipped for abuse, neglect, exploitation, assault, a missing resident, an evacuation or an outbreak. Law enforcement can't be skipped for sexual assault. Physical assault between residents has a narrow legal exception, so a written reason is accepted there.
4. **Seriousness.** Which incidents raise a critical alert is set in `alert_for_incident`.

## Phase 3, part one: not finished

- **Part two:** assessments, care plans that create tasks, documents, photos and e-signatures from families.
- **ICD-10 search:** codes are typed in and checked for format only.
- **Wounds and behavior tracking:** part two.
- **Alert escalation when nobody responds:** phase 9. Email goes out once, without resident details.
- **Offline use:** phase 6.
- **Payers and authorizations:** phase 7.

## Phase 2 choices

| Topic | Choice |
|---|---|
| Practice mode | Every new workspace shows "invented residents only" until a Super Admin records its signed BAA |
| Trial size | Room for the facilities given at sign-up, from 3 to 10, with up to 8 residents in each |
| Plan limits | Stop new facilities and admissions only. Current residents are never affected. |
| Confirmation links | Open a page with a button, because mail scanners follow links by themselves |
| Plan changes, cards, invoices | Handled on Paddle's own customer portal |
| Data download | Spreadsheets in a ZIP, for administrators, even when the plan has lapsed. PDFs come with the clinical phases. |

## Phase 2 items not finished

- **Text message invitations:** need a Twilio account. Links can be copied instead.
- **Logo upload:** arrives with document storage in Phase 3.
- **Alert limits for vitals:** arrive with vitals in Phase 3.
- **Pharmacy, policy and website steps in setup:** arrive with those parts.
- **Guided tour:** the setup steps and checklist cover this for now.
- **Google and magic-link sign-in:** need your accounts with those providers.
- **Booking calendar for demos:** the form asks for good times instead.

## Phase 0 items not finished

- **Storybook:** `/design-system` shows the components instead.
- **shadcn/ui and Radix:** a small hand-built set covers Phase 0. Add Radix for comboboxes and date pickers in Phase 3.
- **Supabase projects:** these need your account.
- **Google, magic link, SSO, and caregiver PIN sign-in:** Phase 2, Enterprise and Phase 6.
- **Sign-in rate limits:** sign-in runs through the app server, so Supabase sees one address for everyone. Add per-visitor limits at the web host before launch.
