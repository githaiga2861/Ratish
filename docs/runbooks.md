# When something goes wrong

## CareSync is down during a shift
1. Staff use the printed face sheets and the last printed MAR. Print both at least weekly.
2. Check `/status`, then Supabase and Vercel status pages.
3. Chart on paper. When it is back, enter each dose with its real time and "Entered from paper" as the reason.

## A bad release
In Vercel, open Deployments and promote the last good one. Database updates only add things, so the older app keeps working with the newer database.

## A lost phone or a person who left
Staff access, Deactivate. It works on the next click on every device. Notes waiting offline on that phone are encrypted, and are lost with it.

## A suspected privacy incident
1. Deactivate the account, or suspend the organization from Super Admin.
2. Download the records and audit log before changing anything else.
3. Write down what happened, when, and whose records.
4. Tell the privacy officer the same day. HIPAA has deadlines for telling people and HHS, so involve a lawyer early.

## Restoring from a backup
Restore in Supabase to a **new** project first, check it, then switch `SUPABASE_URL` and the keys in Vercel. Practice this once before real data. It has not been practiced.

## Speed
`node scripts/load-test.mjs` builds 1,000 residents, 5,000 medications and 100,000 notes in a throwaway database and times the main screens.
