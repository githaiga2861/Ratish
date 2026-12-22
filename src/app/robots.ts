import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/app-url";
export const dynamic = "force-dynamic"; // reads settings at run time

export default function robots(): MetadataRoute.Robots {
  if (process.env.SITE_LIVE !== "true") return { rules: { userAgent: "*", disallow: "/" } };
  return { rules: { userAgent: "*", allow: "/", disallow: ["/app", "/platform", "/login", "/mfa"] }, sitemap: `${appUrl()}/sitemap.xml` };
}
