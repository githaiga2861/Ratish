"use client";
import { X } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";
import { Button } from ".";

/** Modal built on the browser's own dialog, which traps focus and closes on Escape. */
export function Modal({ trigger, title, variant = "secondary", children }: { trigger: string; title: string; variant?: "primary" | "secondary" | "quiet"; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [used, setUsed] = useState(false); // build the contents on first opening, then keep them so nothing typed is lost
  return (
    <>
      <Button variant={variant} onClick={() => { setUsed(true); ref.current?.showModal(); }}>{trigger}</Button>
      <dialog ref={ref} aria-labelledby={id} className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl p-6 text-left font-normal text-slate-700 shadow-xl backdrop:bg-navy-900/50">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={id} className="text-lg">{title}</h2>
          <button type="button" aria-label="Close" className="-m-2 rounded p-2 text-slate-500 hover:bg-slate-100" onClick={() => ref.current?.close()}><X size={18} /></button>
        </div>
        {used && children}
      </dialog>
    </>
  );
}
