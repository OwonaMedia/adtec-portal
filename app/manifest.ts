import type { MetadataRoute } from "next";
import { tenant } from "@/lib/tenant";

export default function manifest(): MetadataRoute.Manifest {
  const brand = tenant();
  const icons: MetadataRoute.Manifest["icons"] = [];
  if (brand.manifestSvgIcon) icons.push({ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" });
  icons.push(
    { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  );
  return {
    name: brand.name,
    short_name: brand.name,
    description: "Client dashboard",
    start_url: "/dashboard",
    display: "standalone",
    background_color: brand.colors.manifestBackground,
    theme_color: brand.colors.manifestTheme,
    icons,
    shortcuts: [
      { name: "Tasks", url: "/tasks" },
      { name: "Messages", url: "/messages" },
    ],
  };
}
