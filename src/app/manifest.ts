import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest { return { name: "CareSync", short_name: "CareSync", description: "Every Team. Every Task. In Sync.", start_url: "/app", display: "standalone", background_color: "#ffffff", theme_color: "#0B1F3A", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }] }; }
