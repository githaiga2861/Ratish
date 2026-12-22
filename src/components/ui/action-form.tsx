"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { hardNavigate } from "@/lib/navigate";
import type { FormState } from "@/lib/util";
import { Alert, Button } from ".";

const FAILED: FormState = { error: "Not saved. Check your connection and try again. Your entries are still here." };

/**
 * Every form in CareSync uses this. It never clears what was typed when a save fails, ignores a second
 * submit while the first is running, and warns before leaving with unsaved changes.
 */
export function ActionForm({ action, submit, pendingLabel = "Saving…", variant, resetOnSuccess = false, guard = true, closes = false, offline, children }: {
  action: (data: FormData) => Promise<FormState>;
  submit: string;
  pendingLabel?: string;
  variant?: "primary" | "secondary" | "danger";
  resetOnSuccess?: boolean;
  guard?: boolean;
  /** Inside a dialog: close it when saved, and say so in a short message on the page. */
  closes?: boolean;
  /** What to do instead when there is no connection. */
  offline?: (data: FormData) => Promise<FormState>;
  children: (errors: Record<string, string>) => ReactNode;
}) {
  const [state, setState] = useState<FormState>({});
  const [pending, start] = useTransition();
  const dirty = useRef(false);
  const busy = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!guard) return;
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [guard]);
  useEffect(() => {
    const first = state.fields && Object.keys(state.fields)[0];
    if (first) form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }, [state]);

  return (
    <form ref={form} noValidate className="space-y-5" onChange={() => { dirty.current = true; }}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy.current) return;
        busy.current = true;
        const data = new FormData(e.currentTarget);
        start(async () => {
          let result: FormState;
          try {
            result = await action(data);
          } catch {
            result = offline && !navigator.onLine ? await offline(data).catch(() => FAILED) : FAILED;
          }
          busy.current = false;
          if (result.redirectTo) {
            dirty.current = false;
            hardNavigate(result.redirectTo);
            return;
          }
          if (result.ok) {
            dirty.current = false;
            if (resetOnSuccess) form.current?.reset();
            if (navigator.onLine) router.refresh();
            const dialog = closes && !result.links && result.ok.length <= 60 ? form.current?.closest("dialog") : null; // longer messages stay until read
            if (dialog) { dialog.close(); window.dispatchEvent(new CustomEvent("caresync-saved", { detail: result.ok })); setState({}); return; }
          }
          setState(result);
        });
      }}>
      {state.error && <Alert tone="critical">{state.error}</Alert>}
      {state.ok && <Alert tone="success">{state.ok}</Alert>}
      {state.links && <ul className="max-h-56 space-y-3 overflow-y-auto rounded-md border border-slate-200 p-3">{state.links.map((l) => <li key={l.url}><p className="text-sm font-medium text-navy-900">{l.label}</p><div className="mt-1 flex gap-2"><input readOnly aria-label={`Link for ${l.label}`} value={l.url} onFocus={(e) => e.target.select()} className="min-h-10 w-full min-w-0 rounded-md border border-slate-300 px-2 text-sm" /><CopyButton text={l.url} /></div></li>)}</ul>}
      {children(state.fields ?? {})}
      <Button type="submit" variant={variant} disabled={pending}>{pending ? pendingLabel : submit}</Button>
    </form>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <Button variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true), () => setDone(false))}>{done ? "Copied" : "Copy"}</Button>;
}
