"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { addNote } from "@/app/app/clinical-actions";
import { Alert, Button } from "@/components/ui";
import { sent, waiting } from "@/lib/offline";
/** Says when the connection is gone, and sends waiting notes when it is back. */
export function OfflineNotes({ user }: { user: string }) {
  const [count, setCount] = useState(0), [off, setOff] = useState(false), [problem, setProblem] = useState<string>(), busy = useRef(false), router = useRouter();
  const send = useCallback(async () => {
    if (busy.current) return; busy.current = true;
    try {
      const list = await waiting(user); setCount(list.length); setOff(!navigator.onLine);
      if (!navigator.onLine || !list.length) return;
      let done = 0;
      for (const note of list) { const data = new FormData(); for (const [k, v] of Object.entries(note)) data.set(k, v); const r = await addNote(data); if (!r.ok) { setProblem(r.error ?? Object.values(r.fields ?? {})[0] ?? "It was refused."); break; } await sent(note.client_key!); done++; setProblem(undefined); }
      setCount(list.length - done); if (done) router.refresh();
    } catch { setOff(!navigator.onLine); } finally { busy.current = false; }
  }, [user, router]);
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") void navigator.serviceWorker.register("/sw.js").catch(() => {});
    const again = () => void send(), first = setTimeout(again, 0), t = setInterval(() => { if (navigator.onLine) void send(); }, 60000);
    for (const e of ["online", "offline", "caresync-notes"]) window.addEventListener(e, again);
    return () => { clearTimeout(first); clearInterval(t); for (const e of ["online", "offline", "caresync-notes"]) window.removeEventListener(e, again); };
  }, [send]);
  if (!count && !off) return null;
  return <div className="mb-6 print:hidden"><Alert tone={problem ? "critical" : "warning"}>{off && "No connection. "}{count > 0 ? `${count} ${count === 1 ? "note is" : "notes are"} waiting on this device${problem ? `. ${problem}` : off ? " and will be sent when you’re back online. Keep this device." : "."}` : "You can still write a progress note on a page that is already open. Everything else needs a connection."}{count > 0 && !off && <span className="mt-2 block"><Button variant="secondary" onClick={() => void send()}>Send now</Button></span>}</Alert></div>;
}
