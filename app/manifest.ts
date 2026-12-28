import type { MetadataRoute } from "next";
import { APP_NAME } from "@/lib/app";

/** Makes the app installable ("Add to Home Screen"). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: APP_NAME,
    description: "Quotations, bills and ledgers for small businesses",
    start_url: "/admin",
    scope: "/",
    display: "standalone",
    background_color: "#f4f5fa",
    theme_color: "#475E88",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
