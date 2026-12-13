import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { DEFAULT_OG_IMAGE_URL, SITE_URL, toAbsoluteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

interface RssPostRow {
    id: number;
    title: string;
    slug: string | null;
    excerpt: string | null;
    content: string | null;
    image_url: string | null;
    category: string | null;
    author: string | null;
    date: string | null;
    created_at: string | null;
}

function escapeXmlAttr(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

function wrapCdata(value: string): string {
    const safe = value.replace(/\]\]>/g, "]]]]><![CDATA[>");
    return `<![CDATA[${safe}]]>`;
}

function stripHtml(html: string): string {
    return html
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

function parsePostDate(dateStr?: string | null, createdAt?: string | null): Date {
    const createdDate = createdAt ? new Date(createdAt.trim()) : null;
    const isCreatedValid = Boolean(createdDate && !Number.isNaN(createdDate.getTime()));

    if (dateStr) {
        const trimmed = dateStr.trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
            // Preserve exact original publication time when created_at falls on the same date
            if (isCreatedValid && createdDate!.toISOString().startsWith(trimmed)) {
                return createdDate!;
            }
            // Fallback: 16:00 UTC = 12:00 Horário de Mato Grosso (UTC-4)
            const d = new Date(`${trimmed}T16:00:00.000Z`);
            if (!Number.isNaN(d.getTime())) return d;
        }
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) {
            const [day, month, year] = trimmed.split("/");
            const isoDay = `${year}-${month}-${day}`;
            if (isCreatedValid && createdDate!.toISOString().startsWith(isoDay)) {
                return createdDate!;
            }
            const d = new Date(`${isoDay}T16:00:00.000Z`);
            if (!Number.isNaN(d.getTime())) return d;
        }
        const parsed = new Date(trimmed);
        if (!Number.isNaN(parsed.getTime())) return parsed;
    }

    if (isCreatedValid) {
        return createdDate!;
    }

    return new Date();
}

function detectImageMimeType(url: string): string {
    const cleanUrl = url.split("?")[0].split("#")[0].toLowerCase();
    const fullLower = url.toLowerCase();
    if (cleanUrl.endsWith(".png") || /\.png(?:[&#?]|$)/.test(fullLower)) return "image/png";
    if (cleanUrl.endsWith(".webp") || /\.webp(?:[&#?]|$)/.test(fullLower)) return "image/webp";
    if (cleanUrl.endsWith(".gif") || /\.gif(?:[&#?]|$)/.test(fullLower)) return "image/gif";
    if (cleanUrl.endsWith(".avif") || /\.avif(?:[&#?]|$)/.test(fullLower)) return "image/avif";
    return "image/jpeg";
}

function buildDescription(post: RssPostRow): string {
    const excerpt = (post.excerpt || "").trim();
    if (excerpt) {
        return stripHtml(excerpt);
    }
    const plain = stripHtml(post.content || "");
    if (!plain) return post.title;
    return plain.length > 200 ? `${plain.slice(0, 197).trimEnd()}...` : plain;
}

export async function GET() {
    let posts: RssPostRow[] = [];

    try {
        const { data, error } = await supabase
            .from("posts")
            .select("id, title, slug, excerpt, content, image_url, category, author, date, created_at")
            .order("date", { ascending: false })
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(30);

        if (error) {
            console.error("[RSS] Error fetching posts:", error.message);
        } else if (Array.isArray(data)) {
            posts = data as RssPostRow[];
        }
    } catch (err) {
        console.error("[RSS] Unexpected error fetching posts:", err);
    }

    const lastBuildDate =
        posts.length > 0
            ? parsePostDate(posts[0].date, posts[0].created_at).toUTCString()
            : new Date().toUTCString();

    const itemsXml = posts
        .map((post) => {
            const slugSegment = encodeURIComponent((post.slug || String(post.id)).trim());
            const postUrl = `${SITE_URL}/blog/${slugSegment}`;
            const pubDate = parsePostDate(post.date, post.created_at).toUTCString();
            const author = (post.author || "RCC Diocese de Sinop").trim();
            const category = (post.category || "Notícias").trim();
            const description = buildDescription(post);
            const fullContent = (post.content || description || "").trim();
            const imageUrl = toAbsoluteUrl(post.image_url || DEFAULT_OG_IMAGE_URL);
            const imageMime = detectImageMimeType(imageUrl);
            const safeImageUrlAttr = escapeXmlAttr(imageUrl);

            return [
                "    <item>",
                `      <title>${wrapCdata(post.title || "Sem título")}</title>`,
                `      <link>${escapeXmlAttr(postUrl)}</link>`,
                `      <guid isPermaLink="true">${escapeXmlAttr(postUrl)}</guid>`,
                `      <pubDate>${pubDate}</pubDate>`,
                `      <dc:creator>${wrapCdata(author)}</dc:creator>`,
                `      <category>${wrapCdata(category)}</category>`,
                `      <description>${wrapCdata(description)}</description>`,
                `      <content:encoded>${wrapCdata(fullContent)}</content:encoded>`,
                `      <enclosure url="${safeImageUrlAttr}" length="0" type="${imageMime}" />`,
                `      <media:content url="${safeImageUrlAttr}" medium="image" type="${imageMime}">`,
                `        <media:title>${wrapCdata(post.title || "Sem título")}</media:title>`,
                "      </media:content>",
                "    </item>",
            ].join("\n");
        })
        .join("\n");

    const xml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0"',
        '     xmlns:content="http://purl.org/rss/1.0/modules/content/"',
        '     xmlns:dc="http://purl.org/dc/elements/1.1/"',
        '     xmlns:atom="http://www.w3.org/2005/Atom"',
        '     xmlns:media="http://search.yahoo.com/mrss/">',
        "  <channel>",
        "    <title>RCC Diocese de Sinop – Notícias</title>",
        `    <link>${SITE_URL}/</link>`,
        "    <description>Portal oficial de notícias, formação e eventos da Renovação Carismática Católica na Diocese de Sinop – MT.</description>",
        "    <language>pt-BR</language>",
        `    <lastBuildDate>${lastBuildDate}</lastBuildDate>`,
        `    <atom:link href="${SITE_URL}/rss.xml" rel="self" type="application/rss+xml" />`,
        "    <image>",
        `      <url>${DEFAULT_OG_IMAGE_URL}</url>`,
        "      <title>RCC Diocese de Sinop</title>",
        `      <link>${SITE_URL}/</link>`,
        "    </image>",
        itemsXml,
        "  </channel>",
        "</rss>",
    ]
        .filter(Boolean)
        .join("\n");

    return new NextResponse(xml, {
        status: 200,
        headers: {
            "Content-Type": "application/rss+xml; charset=utf-8",
            "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600",
        },
    });
}
