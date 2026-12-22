import { Logo } from "@/components/logo";
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <aside className="hidden flex-col justify-between bg-navy-900 p-12 lg:flex">
        <Logo reversed />
        <p className="max-w-sm font-display text-4xl font-semibold leading-tight tracking-tight text-white">Every Team. Every Task. In Sync.</p>
        <p className="max-w-sm text-sm text-slate-300">Opening and changing records is logged. Sign out when you leave a shared device.</p>
      </aside>
      <main className="flex flex-col px-6 py-10 sm:items-center sm:justify-center">
        <div className="w-full max-w-sm"><div className="mb-10 lg:hidden"><Logo /></div>{children}</div>
      </main>
    </div>
  );
}
