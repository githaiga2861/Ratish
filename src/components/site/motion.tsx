"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
/** Cards lean toward the pointer, and their icons open once as they scroll into view. Everything is readable without it. */
export function Motion() {
  const path = usePathname();
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let last: HTMLElement | null = null;
    const rest = (el: HTMLElement | null) => { el?.style.removeProperty("--rx"); el?.style.removeProperty("--ry"); };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const el = (e.target as Element).closest?.<HTMLElement>("[data-tilt]") ?? null;
      if (el !== last) { rest(last); last = el; }
      if (!el) return;
      const b = el.getBoundingClientRect();
      el.style.setProperty("--ry", `${(((e.clientX - b.left) / b.width) * 2 - 1) * 5}deg`);
      el.style.setProperty("--rx", `${(1 - ((e.clientY - b.top) / b.height) * 2) * 5}deg`);
    };
    document.addEventListener("pointermove", move, { passive: true });
    const seen = new IntersectionObserver((list) => { for (const x of list) if (x.isIntersecting) { x.target.classList.add("is-seen"); seen.unobserve(x.target); } }, { threshold: 0.45 });
    for (const el of document.querySelectorAll("[data-tilt], .sync-rule")) seen.observe(el);
    return () => { document.removeEventListener("pointermove", move); seen.disconnect(); };
  }, [path]);
  return null;
}
