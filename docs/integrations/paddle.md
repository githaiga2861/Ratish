# Payments with Paddle

Payments are built but switched off. Until these settings are filled in, **Plan and billing** asks people to contact you.

## Set up a test account first

1. Create a [Paddle sandbox account](https://sandbox-vendors.paddle.com/signup). It is free and takes test cards only.
2. In **Catalog**, create two products, each with two prices in US dollars. Let customers buy more than one, because the quantity is the number of facilities.

   | Product | Monthly price | Yearly price | Settings |
   |---|---|---|---|
   | Essentials | $49 | $490 | `PADDLE_PRICE_ESSENTIALS_MONTHLY`, `…_YEARLY` |
   | Professional | $99 | $990 | `PADDLE_PRICE_PROFESSIONAL_MONTHLY`, `…_YEARLY` |

   Then add the same four prices again with a **30-day free trial** and **Require payment method** switched on. These go in `PADDLE_TRIAL_ESSENTIALS_MONTHLY`, `PADDLE_TRIAL_ESSENTIALS_YEARLY`, `PADDLE_TRIAL_PROFESSIONAL_MONTHLY` and `PADDLE_TRIAL_PROFESSIONAL_YEARLY`. A new organization gets the trial price once. Anyone who comes back later gets the plain price, so nobody gets a second trial.

   In **Checkout settings**, switch on cards, Apple Pay, Google Pay and PayPal, because the website lists them. If you leave one off, remove it from `payMethods` in `src/content/plans.ts`.
3. In **Developer tools > Authentication**, create an API key that can create customer portal sessions (`PADDLE_API_KEY`) and a client-side token (`PADDLE_CLIENT_TOKEN`).
4. In **Developer tools > Notifications**, add the address `https://your-site/api/webhooks/paddle` and choose every `subscription` event, `transaction.completed` and `transaction.payment_failed`. Copy its secret key to `PADDLE_WEBHOOK_SECRET`.
5. Add these settings and `PADDLE_ENV=sandbox` to the web host, along with `SUPABASE_SECRET_KEY`.
6. Pay with a [test card](https://developer.paddle.com/concepts/payment-methods/credit-debit-card), then check that the plan becomes active. Also test a declined renewal, a plan change and a cancellation.

## Go live

1. Apply for a live Paddle account early. Paddle reviews your business and website before you can take payments. Ask them to confirm in writing that they accept software for care homes.
2. Repeat the steps above in the live account, with `PADDLE_ENV=production`.
3. If you change a price, change it in Paddle and in `src/content/plans.ts`. Paddle decides what is charged.

## How it behaves

- A new administrator is sent to **Plan and billing** to add a payment method before setup. Until Paddle is switched on, that step is skipped, although the website already says it is required.
- Paddle emails the customer at least 7 days before a free trial ends.
- Paddle receives the organization's reference, plan and the payer's email. It never receives resident or staff records.
- Each notice must carry a valid Paddle signature. Repeated and out-of-order notices are safe.
- After a failed payment there are 7 days of full access, then the workspace is read-only. Nothing is deleted, and records can always be downloaded.
- To see what arrived, run `select * from app.billing_events order by received_at desc` in the Supabase SQL editor. The outcome `unmatched` needs a person to look at it.
