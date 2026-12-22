"use client";
import { useEffect, useRef, useState } from "react";

export interface Series { name: string; color: string; points: { t: number; label: string; v: number }[] }
/** Readings over time. The table on the same page holds every value, so the chart is never the only way to read them. */
export function VitalChart({ title, unit, series, low, high }: { title: string; unit: string; series: Series[]; low: number | null; high: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setW(Math.max(260, e!.contentRect.width)));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  const H = 220, L = 40, R = series.length > 1 ? 74 : 16, T = 12, B = 28;
  const all = series.flatMap((s) => s.points), times = [...new Set(all.map((p) => p.t))].sort((a, b) => a - b);
  const values = [...all.map((p) => p.v), ...[low, high].filter((x) => x !== null)];
  const pad = (Math.max(...values) - Math.min(...values)) * 0.12 || 5, min = Math.min(...values) - pad, max = Math.max(...values) + pad;
  const t0 = times[0]!, t1 = times.at(-1)!;
  const x = (t: number) => L + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * (w - L - R), y = (v: number) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 5000].find((s) => (max - min) / s <= 5) ?? 10000;
  const ticks = Array.from({ length: 7 }, (_, i) => Math.ceil(min / step) * step + i * step).filter((v) => v <= max);
  const at = hover === null ? null : times[hover]!;
  const shown = at === null ? [] : series.flatMap((s) => { const p = s.points.find((q) => q.t === at); return p ? [{ ...p, name: s.name, color: s.color }] : []; });
  return (
    <figure ref={box} className="relative">
      <figcaption className="mb-2 font-medium text-navy-900">{title} <span className="font-normal text-slate-600">({unit})</span></figcaption>
      <svg width={w} height={H} role="img" aria-label={`${title} over time. The values are in the table below.`} className="block max-w-full touch-pan-y"
        onPointerLeave={() => setHover(null)} onPointerMove={(e) => { const px = e.clientX - e.currentTarget.getBoundingClientRect().left; let best = 0; times.forEach((t, i) => { if (Math.abs(x(t) - px) < Math.abs(x(times[best]!) - px)) best = i; }); setHover(best); }}>
        {(low !== null || high !== null) && <rect x={L} width={w - L - R} y={y(high ?? max)} height={y(low ?? min) - y(high ?? max)} fill="#F1F5F9" />}
        {ticks.map((v) => <g key={v}><line x1={L} x2={w - R} y1={y(v)} y2={y(v)} stroke="#E2E8F0" /><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill="#475569">{Number(v.toFixed(1))}</text></g>)}
        <text x={L} y={H - 8} fontSize="12" fill="#475569">{all.find((p) => p.t === t0)!.label.split(",")[0]}</text>
        {t1 !== t0 && <text x={w - R} y={H - 8} textAnchor="end" fontSize="12" fill="#475569">{all.find((p) => p.t === t1)!.label.split(",")[0]}</text>}
        {at !== null && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="#94A3B8" />}
        {series.map((s) => <g key={s.name}><path d={s.points.map((p, i) => `${i ? "L" : "M"}${x(p.t)} ${y(p.v)}`).join("")} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" />
          {s.points.map((p) => <circle key={p.t} cx={x(p.t)} cy={y(p.v)} r="4.5" fill={s.color} stroke="#fff" strokeWidth="2" />)}
          {series.length > 1 && s.points.length > 0 && <text x={x(s.points.at(-1)!.t) + 9} y={y(s.points.at(-1)!.v) + 4} fontSize="12" fill="#334155">{s.name}</text>}</g>)}
      </svg>
      {shown.length > 0 && <div className="pointer-events-none absolute top-8 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm shadow-lg" style={x(at!) > w / 2 ? { right: w - x(at!) + 10 } : { left: x(at!) + 10 }}><p className="text-slate-600">{shown[0]!.label}</p>{shown.map((p) => <p key={p.name} className="flex items-center gap-2 font-medium text-navy-900"><span className="size-2 rounded-full" style={{ background: p.color }} />{p.name} {p.v}</p>)}</div>}
      {(low !== null || high !== null) && <p className="mt-1 text-sm text-slate-600">The shaded band is within the limits: {low !== null && high !== null ? `${low} to ${high}` : low !== null ? `${low} or more` : `${high} or less`}.</p>}
    </figure>
  );
}
