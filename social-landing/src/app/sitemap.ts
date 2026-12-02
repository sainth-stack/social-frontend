import type { MetadataRoute } from "next";
import { legalMeta } from "@/content/legal";
import { SITE_URL } from "@/content/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE_URL, changeFrequency: "monthly", priority: 1 },
    ...["features", "pricing", "contact"].map(path => ({ url: `${SITE_URL}/${path}`, changeFrequency: "monthly" as const, priority: 0.8 })),
    { url: `${SITE_URL}/features`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/pricing`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_URL}/contact`, changeFrequency: "yearly", priority: 0.5 },
    { url: `${SITE_URL}${legalMeta.privacyPath}`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}${legalMeta.termsPath}`, changeFrequency: "yearly", priority: 0.3 },
  ];
}