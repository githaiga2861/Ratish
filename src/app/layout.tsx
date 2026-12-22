import "./globals.css";
import type { Metadata } from "next";
import { appUrl } from "@/lib/app-url";
import { inter, manrope } from "./fonts";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: { default: "CareSync", template: "%s · CareSync" },
  description: "Every Team. Every Task. In Sync.",
  robots: { index: false },
};
export const dynamic = "force-dynamic"; // each page carries its own script nonce

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en-US" className={`${inter.variable} ${manrope.variable}`}><body>{children}</body></html>;
}
