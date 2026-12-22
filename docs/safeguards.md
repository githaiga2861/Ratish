# HIPAA safeguards: what the software does and what it doesn't

This is a working list for your privacy officer, not a certification. CareSync is not "HIPAA certified". No such certificate exists.

| Safeguard (45 CFR 164) | In the software | Still needed |
|---|---|---|
| Access control, 312(a) | Own sign-in for each person, role and home limits enforced in the database, automatic sign-out | A written access policy, and a review of accounts each quarter |
| Emergency access, 312(a)(2)(ii) | Printable face sheet and MAR | A rule about who prints them, and where they are kept |
| Audit controls, 312(b) | Permanent log of views, changes and downloads | Someone who reads it every month |
| Integrity, 312(c) | Signed records can't be changed | |
| Authentication, 312(d) | Second step required for administrators, managers, nurses and billing | |
| Transmission, 312(e) | HTTPS only | |
| Encryption at rest | Done by Supabase. Offline notes are encrypted on the device | Confirm in your Supabase contract |
| Business associates, 308(b) | A workspace stays in practice mode until its agreement is recorded | Signed BAAs with Supabase and Vercel (paid plans), and with each customer |
| Risk analysis, 308(a)(1) | | Must be done and written down before real data |
| Training, 308(a)(5) | Policies with signatures | Your training content |
| Contingency plan, 308(a)(7) | [Runbooks](runbooks.md) | Backups turned on, and a practiced restore |
