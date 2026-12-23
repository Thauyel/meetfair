import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "meetfair",
    short_name: "meetfair",
    description: "A fair place to meet, for everyone",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#eeeeee",
    theme_color: "#eeeeee",
    categories: ["travel", "social", "navigation"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // "Share" in a map app sends the place straight here, as somebody's starting point.
    share_target: { action: "/", method: "GET", params: { title: "title", text: "text", url: "url" } },
  };
}
