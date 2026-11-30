import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ESAAD PAY — إسعاد باي",
    short_name: "ESAAD PAY",
    description: "محفظة رقمية وبطاقات للعراق — بيئة تجريبية. Iraqi digital wallet and cards (sandbox).",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#090B10",
    theme_color: "#090B10",
    lang: "ar",
    dir: "rtl",
    categories: ["finance"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
