import { Status } from "@/components/ui";
import type { Preview } from "@/content/types";
/** A sample of the screen, one card for each record, filled with invented people. */
export function PreviewCards({ preview }: { preview: Preview }) {
  return (
    <figure className="rounded-3xl border border-slate-200 bg-slate-50 p-5 sm:p-8">
      <figcaption className="mb-6 flex flex-col items-center gap-2 text-center"><span className="font-display text-2xl font-bold text-navy-900">{preview.title}</span><Status tone="info">Demo data</Status></figcaption>
      <ul className="flex flex-wrap justify-center gap-4 *:w-full sm:*:w-[calc(50%-0.5rem)] lg:*:w-[calc(33.333%-0.7rem)]">
        {preview.rows.map((row, i) => <li key={i} data-tilt="" className="card3d rounded-2xl border border-slate-200 bg-white p-5 text-center">{row.map((c, j) => { const v = typeof c === "string" ? c : <Status tone={c[0]}>{c[1]}</Status>; return j === 0 ? <p key={j} className="mb-3 font-display text-lg font-bold text-navy-900">{v}</p> : <p key={j} className="py-1"><span className="block text-sm text-slate-600">{preview.head[j]}</span><span className="font-medium text-navy-900">{v}</span></p>; })}</li>)}
      </ul>
    </figure>
  );
}
