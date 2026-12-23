"use client";
import { useState } from "react";
import { LinkButton } from "@/components/ui/link-button";
import { plans, quote } from "@/content/plans";

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function Calculator() {
  const [facilities, setFacilities] = useState(1);
  const [residents, setResidents] = useState(6);
  const [pro, setPro] = useState(true);
  const [yearly, setYearly] = useState(false);
  const q = quote(facilities, residents, pro);
  const slider = (id: string, label: string, value: number, max: number, set: (n: number) => void) => (
    <div><div className="mb-2 flex justify-between"><label htmlFor={id} className="font-medium text-navy-900">{label}</label><output htmlFor={id} className="font-display text-lg font-semibold tabular-nums text-navy-900">{value}{value === max && "+"}</output></div><input id={id} type="range" min={1} max={max} value={value} onChange={(e) => set(Number(e.target.value))} className="h-11 w-full accent-blue-500" /></div>
  );
  return (
    <div className="card3d mx-auto grid max-w-4xl overflow-hidden rounded-3xl border border-slate-200 bg-white text-center lg:grid-cols-[3fr_2fr]">
      <div className="space-y-6 p-6 sm:p-8">
        {slider("facilities", "Facilities", facilities, 20, setFacilities)}
        {slider("residents", "Residents in each", residents, 20, setResidents)}
        <label className="flex min-h-11 items-center justify-center gap-3"><input type="checkbox" className="size-5 accent-blue-500" checked={pro} onChange={(e) => setPro(e.target.checked)} />We need billing, nurse delegation or the family portal</label>
        <fieldset className="flex flex-wrap justify-center gap-x-6"><legend className="mx-auto mb-1 font-medium text-navy-900">Pay</legend>{[["Monthly", false], ["Yearly, with 2 months free", true]].map(([l, v]) => <label key={String(l)} className="flex min-h-11 items-center gap-2"><input type="radio" name="period" className="size-4 accent-blue-500" checked={yearly === v} onChange={() => setYearly(v as boolean)} />{l}</label>)}</fieldset>
      </div>
      <div className="flex flex-col items-center justify-center bg-blue-50 p-6 sm:p-8" aria-live="polite">
        <p className="font-semibold text-navy-900">{plans[q.plan].name}</p>
        {q.monthly === null ? <><p className="my-2 font-display text-3xl font-semibold text-navy-900">Let’s talk</p><p className="mb-6">More than {plans.professional.maxResidents} residents in a facility needs a custom price.</p><LinkButton href="/contact?topic=sales">Contact sales</LinkButton></>
          : <><p className="my-2 font-display text-4xl font-semibold tabular-nums text-navy-900">{usd(yearly ? q.yearly! : q.monthly)}<span className="text-lg font-medium text-slate-600"> a {yearly ? "year" : "month"}</span></p><p className="mb-6">{facilities === 1 ? "For one facility" : `For ${facilities} facilities`}, before tax.</p><LinkButton href="/start-trial">Start free trial</LinkButton><p className="mt-3 text-sm">$0 for the first 30 days</p></>}
      </div>
    </div>
  );
}
