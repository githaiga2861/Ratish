"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { runOp } from "@/app/app/run-op";
import { Alert, Button, Field } from "@/components/ui";
/** Start or finish a visit. The location is read once, at that moment. If it can't be read the visit is still saved, marked for review. */
export function VisitCheck({ id, started }: { id: string; started: boolean }) {
  const [busy, go] = useTransition(), [error, setError] = useState<string>(), router = useRouter();
  const check = (notes: string) => go(async () => {
    const at = await new Promise<GeolocationPosition | null>((ok) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(ok, () => ok(null), { enableHighAccuracy: true, timeout: 12000 }) : ok(null));
    const data = new FormData(); data.set("id", id); data.set("notes", notes);
    if (at) { data.set("lat", at.coords.latitude.toFixed(5)); data.set("lng", at.coords.longitude.toFixed(5)); }
    try { const r = await runOp("visit.check", data); if (r.error) setError(r.error); else router.refresh(); } catch { setError("No connection. Nothing was saved. Try again."); }
  });
  return <form className="w-full space-y-3 sm:w-72" onSubmit={(e) => { e.preventDefault(); check(String(new FormData(e.currentTarget).get("notes") ?? "")); }}>{started && <Field label="What you did" name="notes" rows={3} />}{error && <Alert tone="critical">{error}</Alert>}<Button type="submit" disabled={busy}>{busy ? "Checking location" : started ? "Finish visit" : "Start visit"}</Button><p className="text-sm text-slate-600">Your location is saved once, when you tap.</p></form>;
}
