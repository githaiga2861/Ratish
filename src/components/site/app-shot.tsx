import Image from "next/image";
const shots = { dashboard: ["The CareSync dashboard with doses due, tasks left and compliance items", 1280, 800], schedule: ["The weekly schedule in CareSync", 1280, 800], compliance: ["The compliance list in CareSync, with what is missing and due", 1280, 800], medications: ["A resident’s medication page in CareSync", 1280, 800], phone: ["The med pass on a phone", 390, 760] } as const;
export type Shot = keyof typeof shots;
/** Real screens from the product, filled with invented people. */
export function AppShot({ name, sizes = "(min-width: 1024px) 50vw, 100vw" }: { name: Shot; sizes?: string }) {
  const [alt, w, h] = shots[name], phone = name === "phone";
  return <span className={phone ? "mx-auto block w-full max-w-64 rounded-[2rem] border-8 border-navy-900 bg-navy-900 shadow-2xl shadow-navy-900/30" : "block overflow-hidden rounded-xl border border-slate-300 bg-navy-900 pt-6 shadow-xl shadow-navy-900/15"}><Image src={`/images/${name}.webp`} alt={alt} width={w} height={h} sizes={phone ? "256px" : sizes} className={phone ? "rounded-[1.5rem]" : "w-full"} /></span>;
}
