"use client";
import { useEffect, useRef, useState } from "react";
import { endSession } from "@/app/(auth)/actions";
import { hardNavigate } from "@/lib/navigate";
import { Button } from "./ui";

const KEY = "cs_last_activity"; // shared between tabs, so working in one keeps the others open
const read = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };

/** Automatic log-off after inactivity, with a one-minute warning. */
export function IdleGuard({ minutes }: { minutes: number }) {
  const last = useRef(0);
  const [warning, setWarning] = useState(false);

  useEffect(() => {
    let leaving = false;
    const touch = () => {
      const now = Date.now();
      if (now - last.current < 5000) return;
      last.current = now;
      try { localStorage.setItem(KEY, String(now)); } catch { /* storage unavailable: this tab only */ }
    };
    const check = () => {
      const idle = Date.now() - Math.max(last.current, read());
      setWarning(idle > (minutes - 1) * 60_000);
      if (idle > minutes * 60_000 && !leaving) {
        leaving = true;
        document.body.style.visibility = "hidden"; // clear the screen even if the network is down
        endSession().catch(() => undefined).then(() => hardNavigate("/login?reason=idle"));
      }
    };
    touch();
    // Activity is ignored once time is up, so waking a sleeping device cannot extend the session.
    const onActivity = () => { check(); if (!leaving) touch(); };
    const events = ["pointerdown", "keydown", "scroll"] as const;
    for (const e of events) window.addEventListener(e, onActivity, { passive: true, capture: true });
    document.addEventListener("visibilitychange", check);
    const timer = setInterval(check, 5000);
    return () => {
      for (const e of events) window.removeEventListener(e, onActivity, { capture: true });
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, [minutes]);

  if (!warning) return null;
  return (
    <div role="alertdialog" aria-label="Signing out soon" className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-md items-center justify-between gap-4 rounded-lg bg-navy-900 p-4 text-sm text-white shadow-xl">
      <span>You’ll be signed out in under a minute.</span>
      <Button variant="secondary" onClick={() => setWarning(false)}>Stay signed in</Button>
    </div>
  );
}
