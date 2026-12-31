import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://mirachess.online";
  const now = new Date();
  return [
    { url: `${base}/`, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${base}/play`, lastModified: now, changeFrequency: "daily", priority: 0.95 },
    { url: `${base}/analyze`, lastModified: now, changeFrequency: "daily", priority: 0.95 },
    { url: `${base}/coach`, lastModified: now, changeFrequency: "daily", priority: 0.95 },
    { url: `${base}/import`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/games`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    { url: `${base}/pricing`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
  ];
}
