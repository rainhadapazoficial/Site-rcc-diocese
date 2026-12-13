import Parser from "rss-parser";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { escapeHtml, sanitizeHtml } from "./sanitize";

export const RCC_FEED_URL = "https://rccbrasil.org.br/feed/";
export const RCC_WP_API_URL = "https://rccbrasil.org.br/wp-json/wp/v2/posts";
export const RCC_DEFAULT_IMAGE_URL =
    "https://rccbrasil.org.br/wp-content/uploads/2021/04/logo-rcc-brasil.png";
export const RCC_AUTHOR = "Portal RCC Brasil";
export const RCC_CATEGORY = "RCC Brasil";

export interface NormalizedRccPost {
    title: string;
    slug: string;
    sourceUrl: string;
    content: string;
    excerpt: string;
    image_url: string;
    category: string;
    author: string;
    date: string; // YYYY-MM-DD (original RCC Brasil publication date)
    created_at: string; // ISO UTC string (original RCC Brasil publication timestamp)
}

export interface SyncRccResult {
    checked: number;
    imported: number;
    skipped: number;
    importedSlugs: string[];
    newestImported?: {
        title: string;
        slug: string;
        date: string;
        created_at: string;
    };
}

interface WpEmbeddedMedia {
    source_url?: string;
}

interface WpPostItem {
    id: number;
    slug?: string;
    link?: string;
    date?: string;
    date_gmt?: string;
    title?: { rendered?: string };
    content?: { rendered?: string };
    excerpt?: { rendered?: string };
    _embedded?: {
        "wp:featuredmedia"?: WpEmbeddedMedia[];
    };
}

const rssParser = new Parser({
    headers: {
        "User-Agent": "Mozilla/5.0 (compatible; RCC-Diocese-Sync/2.0; +https://rccdesinop.com.br)",
    },
    customFields: {
        item: [
            ["content:encoded", "contentEncoded"],
            ["media:content", "mediaContent"],
        ],
    },
});

function getSupabaseAdminClient(): SupabaseClient {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !supabaseServiceKey) {
        throw new Error(
            "Credenciais do Supabase ausentes (NEXT_PUBLIC_SUPABASE_URL/SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY)."
        );
    }

    return createClient(supabaseUrl, supabaseServiceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
    });
}

export function stripHtml(str: string): string {
    return str
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<[^>]*>?/gm, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
}

export function decodeHtmlEntities(str: string): string {
    return str
        .replace(/&#8211;/g, "–")
        .replace(/&#8212;/g, "—")
        .replace(/&#8216;/g, "‘")
        .replace(/&#8217;/g, "’")
        .replace(/&#8220;/g, "“")
        .replace(/&#8221;/g, "”")
        .replace(/&#8230;/g, "…")
        .replace(/&#038;/g, "&")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#(\d+);/g, (_, num) => {
            const code = Number(num);
            return Number.isFinite(code) ? String.fromCodePoint(code) : _;
        });
}

function normalizeSourceUrl(url: string): string {
    return (url || "").trim().replace(/\/+$/, "");
}

function extractSlugFromUrl(url: string): string {
    const cleaned = normalizeSourceUrl(url);
    const segment = cleaned.split("/").pop() || "";
    return segment.replace(/[^a-zA-Z0-9-_]/g, "").slice(0, 200);
}

function extractFirstImageFromHtml(html: string): string | null {
    const match = html.match(
        /<img[^>]*src=["'](https?:\/\/[^"'>]+(?:\.(?:jpg|jpeg|png|webp|gif))?(?:\?[^"'>]*)?)["']/i
    );
    return match?.[1] ? match[1].trim() : null;
}

function buildExcerpt(rawExcerpt: string, rawContent: string, title: string): string {
    // Strip trailing "The post ... first appeared on RCCBRASIL." from excerpts
    const cleanSource = decodeHtmlEntities(stripHtml(rawExcerpt || rawContent))
        .replace(/\s*The post\s+.+?\s+first appeared on\s+RCCBRASIL\.?\s*$/i, "")
        .replace(/\s*\[\u2026\]\s*$/u, "")
        .replace(/\s*\[\.\.\.\]\s*$/, "")
        .trim();

    if (!cleanSource) return title;
    if (cleanSource.length <= 200) return cleanSource;
    return `${cleanSource.slice(0, 197).trimEnd()}...`;
}

function ensureSourceAttribution(contentHtml: string, title: string, sourceUrl: string): string {
    const trimmed = contentHtml.trim();
    if (!sourceUrl) return trimmed;
    const normalized = normalizeSourceUrl(sourceUrl);
    if (trimmed.includes(normalized) && /first appeared on/i.test(trimmed)) {
        return trimmed;
    }
    const safeUrl = escapeHtml(sourceUrl);
    const safeTitle = escapeHtml(title);
    const attribution = `<p>The post <a href="${safeUrl}">${safeTitle}</a> first appeared on <a href="https://rccbrasil.org.br">RCCBRASIL</a>.</p>`;
    return trimmed ? `${trimmed}\n${attribution}` : attribution;
}

function parseOriginalDate(dateGmt?: string | null, fallbackDate?: string | null): Date {
    if (dateGmt) {
        const trimmed = dateGmt.trim();
        const isoGmt = trimmed.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(trimmed) ? trimmed : `${trimmed}Z`;
        const parsed = new Date(isoGmt);
        if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    if (fallbackDate) {
        const parsed = new Date(fallbackDate.trim());
        if (!Number.isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
}

function normalizeWpPost(item: WpPostItem): NormalizedRccPost | null {
    const sourceUrl = (item.link || "").trim();
    const slug = (item.slug || extractSlugFromUrl(sourceUrl)).trim();
    const title = decodeHtmlEntities(stripHtml(item.title?.rendered || "")).trim();

    if (!slug || !title) return null;

    const rawContent = item.content?.rendered || "";
    const contentWithSource = ensureSourceAttribution(rawContent, title, sourceUrl);
    const content = sanitizeHtml(contentWithSource);
    const excerpt = buildExcerpt(item.excerpt?.rendered || "", rawContent, title);

    const featuredMediaUrl = item._embedded?.["wp:featuredmedia"]?.[0]?.source_url?.trim();
    const image_url =
        (featuredMediaUrl && /^https?:\/\//i.test(featuredMediaUrl) ? featuredMediaUrl : null) ||
        extractFirstImageFromHtml(rawContent) ||
        RCC_DEFAULT_IMAGE_URL;

    const pubDate = parseOriginalDate(item.date_gmt, item.date);

    return {
        title,
        slug,
        sourceUrl,
        content,
        excerpt,
        image_url,
        category: RCC_CATEGORY,
        author: RCC_AUTHOR,
        date: pubDate.toISOString().split("T")[0],
        created_at: pubDate.toISOString(),
    };
}

async function fetchWpFeaturedImageMap(slugs: string[]): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (slugs.length === 0) return map;

    try {
        const params = new URLSearchParams({
            per_page: String(Math.min(slugs.length, 50)),
            slug: slugs.join(","),
            _embed: "wp:featuredmedia",
        });
        const res = await fetch(`${RCC_WP_API_URL}?${params.toString()}`, {
            headers: {
                "User-Agent": "Mozilla/5.0 (compatible; RCC-Diocese-Sync/2.0; +https://rccdesinop.com.br)",
            },
            cache: "no-store",
        });
        if (!res.ok) return map;
        const posts = (await res.json()) as WpPostItem[];
        for (const p of posts) {
            const mediaUrl = p._embedded?.["wp:featuredmedia"]?.[0]?.source_url?.trim();
            if (p.slug && mediaUrl && /^https?:\/\//i.test(mediaUrl)) {
                map.set(p.slug, mediaUrl);
            }
        }
    } catch {
        // Optional enrichment; fallback to RSS image extraction
    }
    return map;
}

async function deduplicateAndInsert(
    supabase: SupabaseClient,
    candidates: NormalizedRccPost[]
): Promise<{ importedPosts: NormalizedRccPost[]; skipped: number }> {
    if (candidates.length === 0) {
        return { importedPosts: [], skipped: 0 };
    }

    // Deduplicate candidates in-memory first by slug and sourceUrl
    const seenSlugs = new Set<string>();
    const seenUrls = new Set<string>();
    const uniqueCandidates: NormalizedRccPost[] = [];
    for (const c of candidates) {
        const normUrl = normalizeSourceUrl(c.sourceUrl);
        if (seenSlugs.has(c.slug) || (normUrl && seenUrls.has(normUrl))) continue;
        seenSlugs.add(c.slug);
        if (normUrl) seenUrls.add(normUrl);
        uniqueCandidates.push(c);
    }

    // 1. Check existing posts in DB by slug
    const slugs = uniqueCandidates.map((p) => p.slug);
    const { data: existingBySlug, error: slugErr } = await supabase
        .from("posts")
        .select("slug")
        .in("slug", slugs);

    if (slugErr) {
        throw new Error(`Erro ao consultar slugs existentes no Supabase: ${slugErr.message}`);
    }

    const existingSlugSet = new Set(
        (existingBySlug || []).map((row: { slug: string | null }) => (row.slug || "").trim())
    );

    const remainingAfterSlug = uniqueCandidates.filter((c) => !existingSlugSet.has(c.slug));

    // 2. Also check by original source URL in content (for RCC Brasil posts) so nothing ever duplicates even if slug differed
    const postsToInsert: NormalizedRccPost[] = [];
    if (remainingAfterSlug.length > 0) {
        const { data: existingRccPosts, error: urlErr } = await supabase
            .from("posts")
            .select("slug, content")
            .eq("author", RCC_AUTHOR);

        if (urlErr) {
            throw new Error(`Erro ao consultar links de origem existentes no Supabase: ${urlErr.message}`);
        }

        const existingContentList = (existingRccPosts || []).map(
            (r: { content: string | null }) => r.content || ""
        );

        for (const candidate of remainingAfterSlug) {
            const normUrl = normalizeSourceUrl(candidate.sourceUrl);
            const alreadyBySourceUrl =
                Boolean(normUrl) && existingContentList.some((c) => c.includes(normUrl));
            if (!alreadyBySourceUrl) {
                postsToInsert.push(candidate);
            }
        }
    }

    const skipped = candidates.length - postsToInsert.length;

    if (postsToInsert.length === 0) {
        return { importedPosts: [], skipped };
    }

    // Insert oldest-first so auto-increment IDs follow chronological order
    const orderedToInsert = [...postsToInsert].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );

    const rows = orderedToInsert.map((p) => ({
        title: p.title,
        content: p.content,
        excerpt: p.excerpt,
        slug: p.slug,
        category: p.category,
        author: p.author,
        date: p.date,
        image_url: p.image_url,
        created_at: p.created_at,
    }));

    const { error: insertError } = await supabase.from("posts").insert(rows);
    if (insertError) {
        throw new Error(`Erro ao inserir posts no Supabase: ${insertError.message}`);
    }

    return { importedPosts: orderedToInsert, skipped };
}

async function writeSyncLog(
    supabase: SupabaseClient,
    status: "success" | "error",
    entriesSynced: number,
    message: string
): Promise<void> {
    try {
        await supabase.from("sync_logs").insert([
            {
                status,
                entries_synced: entriesSynced,
                message,
            },
        ]);
    } catch {
        // Non-fatal if sync_logs table is unavailable
    }
}

/**
 * Syncs the latest articles from RCC Brasil's RSS feed (enriched with WP featured images).
 * Used by the hourly Vercel Cron (/api/cron/sync-rcc) and scripts/sync-rcc.ts.
 */
export async function syncLatestRccNews(): Promise<SyncRccResult> {
    const supabase = getSupabaseAdminClient();

    try {
        const feed = await rssParser.parseURL(RCC_FEED_URL);
        const rawItems = feed.items || [];

        const rssSlugs = rawItems
            .map((item) => extractSlugFromUrl(item.link || ""))
            .filter(Boolean);
        const featuredImageMap = await fetchWpFeaturedImageMap(rssSlugs);

        const candidates: NormalizedRccPost[] = [];

        for (const item of rawItems) {
            const sourceUrl = (item.link || "").trim();
            const slug = extractSlugFromUrl(sourceUrl);
            const title = decodeHtmlEntities(stripHtml(item.title || "")).trim();
            if (!slug || !title) continue;

            const rawContent =
                ((item as unknown as { contentEncoded?: string }).contentEncoded || item.content || "").trim();
            const contentWithSource = ensureSourceAttribution(rawContent, title, sourceUrl);
            const content = sanitizeHtml(contentWithSource);
            const excerpt = buildExcerpt(item.contentSnippet || item.summary || "", rawContent, title);

            const mediaUrl = (
                item as unknown as { mediaContent?: { $?: { url?: string } } }
            ).mediaContent?.$?.url?.trim();
            const enclosureUrl = item.enclosure?.url?.trim();

            const image_url =
                featuredImageMap.get(slug) ||
                (mediaUrl && /^https?:\/\//i.test(mediaUrl) ? mediaUrl : null) ||
                (enclosureUrl && /^https?:\/\//i.test(enclosureUrl) ? enclosureUrl : null) ||
                extractFirstImageFromHtml(rawContent) ||
                RCC_DEFAULT_IMAGE_URL;

            const pubDate = parseOriginalDate(null, item.pubDate || item.isoDate);

            candidates.push({
                title,
                slug,
                sourceUrl,
                content,
                excerpt,
                image_url,
                category: RCC_CATEGORY,
                author: RCC_AUTHOR,
                date: pubDate.toISOString().split("T")[0],
                created_at: pubDate.toISOString(),
            });
        }

        const { importedPosts, skipped } = await deduplicateAndInsert(supabase, candidates);
        const newestImported =
            importedPosts.length > 0 ? importedPosts[importedPosts.length - 1] : undefined;

        await writeSyncLog(
            supabase,
            "success",
            importedPosts.length,
            `Sincronização concluída. ${importedPosts.length} novas notícias importadas.`
        );

        return {
            checked: candidates.length,
            imported: importedPosts.length,
            skipped,
            importedSlugs: importedPosts.map((p) => p.slug),
            newestImported: newestImported
                ? {
                      title: newestImported.title,
                      slug: newestImported.slug,
                      date: newestImported.date,
                      created_at: newestImported.created_at,
                  }
                : undefined,
        };
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        await writeSyncLog(supabase, "error", 0, `Erro na sincronização: ${message}`);
        throw err;
    }
}

/**
 * Backfills all RCC Brasil articles published after `afterIso` (e.g. "2026-08-06T00:00:00")
 * using WordPress REST API with `_embed=wp:featuredmedia`, preserving original publication dates.
 */
export async function syncRccHistorySince(options?: {
    afterIso?: string;
    maxPages?: number;
    perPage?: number;
}): Promise<SyncRccResult> {
    const supabase = getSupabaseAdminClient();
    const afterIso = options?.afterIso;
    const maxPages = options?.maxPages ?? 20;
    const perPage = Math.min(options?.perPage ?? 100, 100);

    const allCandidates: NormalizedRccPost[] = [];

    try {
        for (let page = 1; page <= maxPages; page++) {
            const params = new URLSearchParams({
                page: String(page),
                per_page: String(perPage),
                _embed: "wp:featuredmedia",
                orderby: "date",
                order: "desc",
            });
            if (afterIso) {
                params.set("after", afterIso);
            }

            const res = await fetch(`${RCC_WP_API_URL}?${params.toString()}`, {
                headers: {
                    "User-Agent": "Mozilla/5.0 (compatible; RCC-Diocese-Sync/2.0; +https://rccdesinop.com.br)",
                },
                cache: "no-store",
            });

            if (res.status === 400) {
                // WordPress returns 400 when page exceeds total pages
                break;
            }
            if (!res.ok) {
                throw new Error(`Erro ao consultar API da RCC Brasil (página ${page}): HTTP ${res.status}`);
            }

            const totalPagesHeader = Number(res.headers.get("x-wp-totalpages") || "0");
            const items = (await res.json()) as WpPostItem[];
            if (!Array.isArray(items) || items.length === 0) break;

            for (const item of items) {
                const normalized = normalizeWpPost(item);
                if (normalized) {
                    allCandidates.push(normalized);
                }
            }

            if (items.length < perPage || (totalPagesHeader > 0 && page >= totalPagesHeader)) {
                break;
            }
        }

        const { importedPosts, skipped } = await deduplicateAndInsert(supabase, allCandidates);
        const newestImported =
            importedPosts.length > 0 ? importedPosts[importedPosts.length - 1] : undefined;

        await writeSyncLog(
            supabase,
            "success",
            importedPosts.length,
            `Sincronização histórica${afterIso ? ` (desde ${afterIso})` : ""}: ${importedPosts.length} novas notícias importadas (de ${allCandidates.length} checadas).`
        );

        return {
            checked: allCandidates.length,
            imported: importedPosts.length,
            skipped,
            importedSlugs: importedPosts.map((p) => p.slug),
            newestImported: newestImported
                ? {
                      title: newestImported.title,
                      slug: newestImported.slug,
                      date: newestImported.date,
                      created_at: newestImported.created_at,
                  }
                : undefined,
        };
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        await writeSyncLog(supabase, "error", 0, `Erro na sincronização histórica: ${message}`);
        throw err;
    }
}
