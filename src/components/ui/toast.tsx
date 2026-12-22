"use client";
import { useEffect, useState } from "react";
/** Says what was just saved after a dialog closes. */
export function Toast() {
  const [text, setText] = useState("");
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const show = (e: Event) => { clearTimeout(t); setText((e as CustomEvent<string>).detail); t = setTimeout(() => setText(""), 6000); };
    window.addEventListener("caresync-saved", show);
    return () => { clearTimeout(t); window.removeEventListener("caresync-saved", show); };
  }, []);
  return <div role="status" className="pointer-events-none fixed inset-x-4 bottom-4 z-30 flex justify-center print:hidden">{text && <p className="rounded-lg bg-navy-900 px-5 py-3 font-medium text-white shadow-xl">{text}</p>}</div>;
}
