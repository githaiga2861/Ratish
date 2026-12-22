import type { MetadataRoute } from "next";
import { articles } from "@/content/articles";
import { industries } from "@/content/industries";
import { modules } from "@/content/modules";
import { appUrl } from "@/lib/app-url";
export const dynamic = "force-dynamic"; // reads settings at run time

export default function sitemap(): MetadataRoute.Sitemap {
  const base = appUrl();
  return ["", "/product", ...modules.map((m) => `/product/${m.slug}`), ...industries.map((i) => `/industries/${i.slug}`), "/pricing", "/security", "/integrations", "/resources", ...articles.map((a) => `/resources/${a.slug}`), "/about", "/contact", "/demo", "/start-trial"].map((p) => ({ url: base + p }));
}
