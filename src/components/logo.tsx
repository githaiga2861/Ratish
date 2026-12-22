/** Two arcs curling into each other: a C and its counter-curve, forming one continuous loop. */
export function LogoMark({ size = 32, reversed = false }: { size?: number; reversed?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" strokeWidth="5" strokeLinecap="round" aria-hidden="true">
      <path stroke={reversed ? "#fff" : "#0B1F3A"} d="M13.43 11.64A14 14 0 1 0 28.03 35.47" />
      <path stroke="#0FA3A3" d="M34.57 36.36A14 14 0 1 0 19.97 12.53" />
    </svg>
  );
}

export function Logo({ reversed = false, size = 30 }: { reversed?: boolean; size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark size={size} reversed={reversed} />
      <span className={`font-display text-lg font-bold tracking-tight ${reversed ? "text-white" : "text-navy-900"}`}>CareSync</span>
    </span>
  );
}
