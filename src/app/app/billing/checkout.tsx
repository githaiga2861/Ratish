"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert, Button, Field } from "@/components/ui";
import { ActionForm } from "@/components/ui/action-form";
import { payMethods, plans } from "@/content/plans";
import { openPortal, prepareCheckout } from "../actions";

interface Paddle { Environment: { set(e: string): void }; Initialize(o: { token: string }): void; Checkout: { open(o: object): void } }
declare global { interface Window { Paddle?: Paddle } }
let loading: Promise<Paddle> | undefined;
/** Paddle requires its script to come from its own address, so it is loaded only when someone presses Pay. */
function loadPaddle(environment: string, token: string): Promise<Paddle> {
  return (loading ??= new Promise<Paddle>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    s.onload = () => {
      const p = window.Paddle;
      if (!p) return reject(new Error("Paddle did not load"));
      if (environment === "sandbox") p.Environment.set("sandbox");
      p.Initialize({ token });
      resolve(p);
    };
    s.onerror = () => reject(new Error("Paddle did not load"));
    document.head.append(s);
  }).catch((e) => { loading = undefined; throw e; }));
}

export function Checkout({ facilities, trial }: { facilities: number; trial: boolean }) {
  const [plan, setPlan] = useState<"essentials" | "professional">("professional");
  const [yearly, setYearly] = useState(false);
  const [count, setCount] = useState(String(facilities));
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const n = /^\d+$/.test(count) ? Number(count) : 0;
  const total = plans[plan].monthly * n * (yearly ? 10 : 1);
  return (
    <div className="max-w-xl space-y-5">
      {error && <Alert tone="critical">{error}</Alert>}
      <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="sr-only">Plan</legend>{(["essentials", "professional"] as const).map((k) => <label key={k} className={`flex cursor-pointer gap-3 rounded-md border p-4 ${plan === k ? "border-blue-500 bg-blue-50" : "border-slate-300"}`}><input type="radio" name="plan" className="mt-1" checked={plan === k} onChange={() => setPlan(k)} /><span><span className="block font-semibold text-navy-900">{plans[k].name}</span>${plans[k].monthly} a month per facility, up to {plans[k].maxResidents} residents</span></label>)}</fieldset>
      <fieldset className="flex flex-wrap gap-x-6"><legend className="text-sm font-medium text-navy-900">Pay</legend>{[["Monthly", false], ["Yearly, with 2 months free", true]].map(([l, v]) => <label key={String(l)} className="flex min-h-10 items-center gap-2"><input type="radio" name="period" checked={yearly === v} onChange={() => setYearly(v as boolean)} />{l}</label>)}</fieldset>
      <div className="max-w-40"><Field label="Facilities" name="facilities" inputMode="numeric" required value={count} onChange={(e) => setCount(e.target.value)} /></div>
      {trial && <p className="font-display text-2xl font-bold text-navy-900">$0 due today</p>}
      <p className="font-display text-xl font-semibold text-navy-900">{trial && "After 30 days: "}${total.toLocaleString("en-US")} a {yearly ? "year" : "month"}, before tax</p>
      {trial ? <label className="flex items-start gap-3"><input type="checkbox" className="mt-1 size-5 shrink-0" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />I agree that my plan renews automatically at this price, plus any tax, each {yearly ? "year" : "month"} after the 30-day free trial until I cancel. I can cancel anytime on this page.</label> : <p>Billing starts today and renews automatically until you cancel.</p>}
      <p className="text-slate-600">We accept {payMethods.map(([m]) => m).join(", ")}. Payments are handled securely by Paddle.</p>
      <Button disabled={busy || n < 1 || (trial && !agreed)} onClick={async () => {
        setBusy(true); setError(undefined);
        try {
          const r = await prepareCheckout({ plan, period: yearly ? "yearly" : "monthly", facilities: n });
          if ("error" in r) setError(r.error);
          else (await loadPaddle(r.environment, r.token)).Checkout.open({ items: r.items, customData: r.customData, customer: { email: r.email }, settings: { successUrl: r.successUrl } });
        } catch { setError("The payment window didn’t open. Check your connection and try again. You haven’t been charged."); }
        setBusy(false);
      }}>{busy ? "Opening…" : trial ? "Add payment method" : "Continue to payment"}</Button>
    </div>
  );
}
export const PortalButton = () => <ActionForm action={openPortal} submit="Manage plan" pendingLabel="Opening…" guard={false}>{() => null}</ActionForm>;

/** Paddle tells us about a payment within moments. Look again every few seconds until it arrives. */
export function AwaitPayment() {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (tries >= 20) return;
    const t = setTimeout(() => { router.refresh(); setTries(tries + 1); }, 3000);
    return () => clearTimeout(t);
  }, [tries, router]);
  return <div className="mb-6"><Alert>{tries < 20 ? "Checkout complete. Waiting for confirmation, which usually takes a few seconds." : "Confirmation is taking longer than usual. You don’t need to pay again. Come back to this page shortly."}</Alert></div>;
}
