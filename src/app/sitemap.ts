import type { MetadataRoute } from "next";
import { supabase } from "@/lib/supabase";
import { SITE_URL } from "@/lib/seo";

export const dynamic = "force-dynamic";

const STATIC_PAGES: Array<{
    path: string;
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
    priority: number;
}> = [
    { path: "", changeFrequency: "daily", priority: 1 },
    { path: "/quem-somos", changeFrequency: "monthly", priority: 0.8 },
    { path: "/quem-somos/historia-diocese", changeFrequency: "monthly", priority: 0.7 },
    { path: "/quem-somos/conselho", changeFrequency: "monthly", priority: 0.7 },
    { path: "/a-rcc", changeFrequency: "monthly", priority: 0.9 },
    { path: "/historia-da-rcc", changeFrequency: "monthly", priority: 0.9 },
    { path: "/ministerios", changeFrequency: "weekly", priority: 0.8 },
    { path: "/grupos", changeFrequency: "weekly", priority: 0.9 },
    { path: "/formacao", changeFrequency: "monthly", priority: 0.8 },
    { path: "/formacao/seminario-de-vida", changeFrequency: "monthly", priority: 0.8 },
    { path: "/festa-rei-jesus", changeFrequency: "monthly", priority: 0.8 },
    { path: "/eventos", changeFrequency: "daily", priority: 0.9 },
    { path: "/calendario", changeFrequency: "weekly", priority: 0.8 },
    { path: "/blog", changeFrequency: "daily", priority: 0.9 },
    { path: "/contato", changeFrequency: "monthly", priority: 0.7 },
];

function parseLastModified(dateStr?: string | null, fallback?: string | null): Date {
    for (const candidate of [dateStr, fallback]) {
        if (!candidate) continue;
        const trimmed = candidate.trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
            const d = new Date(`${trimmed}T12:00:00.000Z`);
            if (!Number.isNaN(d.getTime())) return d;
        }
        const parsed = new Date(trimmed);
        if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
}

async function fetchAllPosts(): Promise<
    Array<{ id: number; slug: string | null; date: string | null; created_at: string | null }>
> {
    const allPosts: Array<{ id: number; slug: string | null; date: string | null; created_at: string | null }> = [];
    const pageSize = 1000;
    let from = 0;

    while (true) {
        const { data, error } = await supabase
            .from("posts")
            .select("id, slug, date, created_at")
            .order("date", { ascending: false })
            .order("id", { ascending: false })
            .range(from, from + pageSize - 1);

        if (error || !data || data.length === 0) {
            if (error) console.error("[Sitemap] Error fetching posts:", error.message);
            break;
        }

        allPosts.push(...(data as Array<{ id: number; slug: string | null; date: string | null; created_at: string | null }>));

        if (data.length < pageSize) break;
        from += pageSize;
    }

    return allPosts;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const now = new Date();

    const staticEntries: MetadataRoute.Sitemap = STATIC_PAGES.map((page) => ({
        url: `${SITE_URL}${page.path}`,
        lastModified: now,
        changeFrequency: page.changeFrequency,
        priority: page.priority,
    }));

    let postEntries: MetadataRoute.Sitemap = [];
    let customPageEntries: MetadataRoute.Sitemap = [];
    let eventEntries: MetadataRoute.Sitemap = [];

    try {
        const [posts, customPagesRes, eventsRes] = await Promise.all([
            fetchAllPosts(),
            supabase
                .from("custom_pages")
                .select("slug, updated_at, created_at")
                .eq("is_published", true),
            supabase
                .from("events")
                .select("id, date, created_at")
                .order("date", { ascending: false }),
        ]);

        postEntries = posts.map((post) => {
            const slugSegment = encodeURIComponent((post.slug || String(post.id)).trim());
            return {
                url: `${SITE_URL}/blog/${slugSegment}`,
                lastModified: parseLastModified(post.date, post.created_at),
                changeFrequency: "weekly" as const,
                priority: 0.7,
            };
        });

        if (!customPagesRes.error && Array.isArray(customPagesRes.data)) {
            customPageEntries = (
                customPagesRes.data as Array<{ slug: string; updated_at?: string | null; created_at?: string | null }>
            )
                .filter((p) => Boolean(p.slug))
                .map((page) => ({
                    url: `${SITE_URL}/p/${encodeURIComponent(page.slug.trim())}`,
                    lastModified: parseLastModified(page.updated_at, page.created_at),
                    changeFrequency: "monthly" as const,
                    priority: 0.6,
                }));
        }

        if (!eventsRes.error && Array.isArray(eventsRes.data)) {
            eventEntries = (
                eventsRes.data as Array<{ id: number; date?: string | null; created_at?: string | null }>
            ).map((event) => ({
                url: `${SITE_URL}/eventos/${event.id}`,
                lastModified: parseLastModified(event.created_at, event.date),
                changeFrequency: "weekly" as const,
                priority: 0.6,
            }));
        }
    } catch (err) {
        console.error("[Sitemap] Error generating dynamic entries:", err);
    }

    return [...staticEntries, ...customPageEntries, ...eventEntries, ...postEntries];
}
