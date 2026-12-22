import clsx from "clsx";
import Link from "next/link";
import type { ComponentProps } from "react";
const styles = {
  primary: "bg-blue-500 text-white hover:bg-blue-600",
  secondary: "border border-slate-300 bg-white text-navy-900 hover:bg-slate-50",
  onDark: "border border-slate-400 text-white hover:bg-navy-700",
};
export function LinkButton({ variant = "primary", className, ...props }: ComponentProps<typeof Link> & { variant?: keyof typeof styles }) {
  return <Link className={clsx("inline-flex min-h-11 items-center justify-center rounded-md px-5 text-[0.9375rem] font-semibold transition-colors", styles[variant], className)} {...props} />;
}
