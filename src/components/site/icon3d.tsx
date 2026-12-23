import type { LucideIcon } from "lucide-react";
export type IconTone = "blue" | "teal" | "navy" | "gold";
const tones: Record<IconTone, [light: string, face: string, side: string, deep: string]> = {
  blue: ["#7ba7ff", "#2f6fed", "#1c49b0", "#12317a"], teal: ["#3fd0cb", "#0d9293", "#086a6d", "#054547"],
  navy: ["#5b83bb", "#1f4274", "#0f2747", "#07152a"], gold: ["#ffd070", "#cf8a1d", "#94600f", "#5f3d08"],
};
/** The colors every icon shares. Drawn once per page. */
export const IconPaint = () => <svg width="0" height="0" className="absolute" aria-hidden="true"><defs>{Object.entries(tones).map(([k, c]) => <linearGradient key={k} id={`i3-${k}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={c[0]} /><stop offset=".75" stopColor={c[1]} /></linearGradient>)}<radialGradient id="i3-floor"><stop offset="0" stopColor="#0b1f3a" stopOpacity=".34" /><stop offset="1" stopColor="#0b1f3a" stopOpacity="0" /></radialGradient></defs></svg>;
const turn = "matrix(.95 -.17 0 1 0 0)";
/** A thick, turned tile with a raised symbol. When its card is touched, focused or pointed at, the tile lifts and the symbol comes forward. */
export function Icon3D({ icon: Icon, tone = "blue", size = 104 }: { icon: LucideIcon; tone?: IconTone; size?: number }) {
  const c = tones[tone];
  const tile = (x: number, fill: string) => <rect key={x} x={-33 + x} y={-33 + x * 0.42} width="66" height="66" rx="18" fill={fill} />;
  const glyph = (x: number, color: string) => <Icon key={x} x={-20 + x} y={-20 + x * 0.42} width={40} height={40} color={color} strokeWidth={2.4} />;
  return (
    <svg className="icon3d mx-auto block" width={size} height={size} viewBox="6 2 108 108" aria-hidden="true">
      <ellipse className="i3-shadow" cx="64" cy="98" rx="42" ry="9" fill="url(#i3-floor)" />
      <g className="i3-tile"><g transform={`translate(56 50) ${turn}`}>
        {Array.from({ length: 13 }, (_, i) => tile(13 - i, i < 1 ? c[3] : c[2]))}{tile(0, `url(#i3-${tone})`)}
        <rect x="-32" y="-32" width="64" height="64" rx="17" fill="none" stroke="#fff" strokeOpacity=".45" strokeWidth="1.5" />
        <g opacity=".55">{glyph(3, c[3])}</g>
      </g></g>
      <g className="i3-glyph"><g transform={`translate(56 50) ${turn}`}>{glyph(1.2, c[3])}{glyph(0, "#fff")}</g></g>
    </svg>
  );
}
