import { Status, Table } from "@/components/ui";
import type { Preview } from "@/content/types";

/** Real product components, filled with invented people. */
export function PreviewTable({ preview }: { preview: Preview }) {
  return (
    <figure className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><p className="font-display text-lg font-semibold text-navy-900">{preview.title}</p><Status tone="info">Demo data</Status></div>
      <Table label={preview.title} head={preview.head}>
        {preview.rows.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j}>{typeof c === "string" ? c : <Status tone={c[0]}>{c[1]}</Status>}</td>)}</tr>)}
      </Table>
    </figure>
  );
}
