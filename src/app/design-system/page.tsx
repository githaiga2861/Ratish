import { notFound } from "next/navigation";
import { Logo, LogoMark } from "@/components/logo";
import { Alert, Button, EmptyState, Field, PageHeader, Status, Table, type Tone } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";

const swatches = { "Navy 900": "#0B1F3A", "Navy 700": "#16335C", "Blue 500": "#2F6FED", "Blue 50": "#EEF4FF", "Teal 500": "#0FA3A3", Success: "#12805C", "Warning (text)": "#8A5A12", Critical: "#C53030" };
const tones: Tone[] = ["neutral", "info", "success", "warning", "critical"];
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="mt-10"><h2 className="mb-4 text-lg">{title}</h2>{children}</section>;

export default function DesignSystem() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <PageHeader title="Design system" description="Every shared component in its main states. Available in development only." />
      <Section title="Logo"><div className="grid sm:grid-cols-3"><div className="p-8"><Logo /></div><div className="bg-navy-900 p-8"><Logo reversed /></div><div className="p-6"><LogoMark size={72} /></div></div></Section>
      <Section title="Color"><div className="grid grid-cols-2 gap-4 sm:grid-cols-4">{Object.entries(swatches).map(([n, c]) => <div key={n}><div className="h-14 rounded-md border border-slate-200" style={{ background: c }} /><p className="mt-1 text-sm">{n}<br /><code>{c}</code></p></div>)}</div></Section>
      <Section title="Buttons"><div className="flex flex-wrap gap-3">{(["primary", "secondary", "danger", "quiet"] as const).map((v) => <Button key={v} variant={v}>{v}</Button>)}<Button disabled>disabled</Button><Modal trigger="Open modal" title="Modal title">Modal content</Modal></div></Section>
      <Section title="Fields"><div className="grid gap-5 sm:grid-cols-3"><Field label="Required" name="a" required hint="A short hint." /><Field label="With an error" name="b" required defaultValue="12a" error="Use a whole number" /><Field label="Choice" name="c" options={{ x: "First", y: "Second" }} /></div></Section>
      <Section title="Status"><div className="flex flex-wrap gap-3">{tones.map((t) => <Status key={t} tone={t}>{t}</Status>)}</div><div className="mt-4 space-y-3">{tones.map((t) => <Alert key={t} tone={t}>This is a {t} message.</Alert>)}</div></Section>
      <Section title="Table and empty state"><Table label="Example" head={["Name", "Beds"]}><tr><td>Example House</td><td>6</td></tr></Table><div className="mt-4"><EmptyState title="Nothing here yet">Say what to do next.</EmptyState></div></Section>
    </main>
  );
}
