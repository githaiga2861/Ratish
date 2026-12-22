import type { Tone } from "@/components/ui";
export type Cell = string | [Tone, string];
export interface Preview { title: string; head: string[]; rows: Cell[][] }
export interface Rule { text: string; cite: string; href: string }
export type Faq = [question: string, answer: string][];
export interface Module {
  slug: string; name: string; group: "Care" | "Team" | "Business" | "Oversight"; summary: string;
  problem: string; solution: string; features: string[]; planned: string[]; preview: Preview;
  connects: [slug: string, how: string][]; rules?: Rule[]; faq: Faq;
}
export interface Industry { slug: string; name: string; headline: string; intro: string; workflows: string[]; rules: Rule[]; modules: string[]; onboarding: string[] }
export interface Article { slug: string; title: string; summary: string; checked: string; sections: { heading: string; body?: string; items?: string[] }[]; sources: { title: string; href: string }[] }
export interface LegalPage { slug: string; name: string; summary: string; sections: [heading: string, body: string][] }
