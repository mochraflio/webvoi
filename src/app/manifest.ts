import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "VoiLabs AI Chat",
    short_name: "VoiLabs Chat",
    description:
      "Web Chat Box AI Cloud berbasis VoiLabs API dengan dukungan memori konteks panjang.",
    start_url: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#09090b",
  };
}
