# Email

There are two kinds of email, each set up in its own place.

**Account emails** (confirm your email, reset your password) are sent by Supabase. Its built-in sender is for testing only, so add your own mail server under **Authentication > Emails > SMTP settings**. Then copy the two files in `supabase/templates` into the matching templates there, and add `https://your-site/auth/confirm**` to the allowed redirect addresses.

**CareSync emails** (invitations, trial reminders, new website requests) go through [Resend](https://resend.com) or a service that accepts the same requests.

1. Verify your domain with the service and create a sending key.
2. Set `EMAIL_API_KEY`, `EMAIL_FROM` and `SALES_NOTIFY_EMAIL` on the web host.
3. Set `CRON_SECRET` to a long random value. The host then runs trial reminders once a day, as listed in `vercel.json`.

Without a key, administrators get a link to pass on for each invitation, and trial reminders wait.

No email contains resident information. Keep it that way unless the email service has signed a BAA.
