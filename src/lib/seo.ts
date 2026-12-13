import type { Metadata } from "next";

export const SITE_URL = "https://rccdesinop.com.br";
export const SITE_NAME = "RCC Diocese de Sinop";
export const DEFAULT_DESCRIPTION =
    "Portal oficial da Renovação Carismática Católica na Diocese de Sinop/MT. Encontre Grupos de Oração, missas, formações e eventos religiosos em Mato Grosso.";

export const DEFAULT_OG_IMAGE_PATH = "/og-rcc-diocese.jpg";
export const DEFAULT_OG_IMAGE_URL = `${SITE_URL}${DEFAULT_OG_IMAGE_PATH}`;
export const DEFAULT_OG_IMAGE_WIDTH = 1200;
export const DEFAULT_OG_IMAGE_HEIGHT = 630;
export const DEFAULT_OG_IMAGE_ALT = "RCC Diocese de Sinop — Renovação Carismática Católica";

export const DEFAULT_OG_IMAGE = {
    url: DEFAULT_OG_IMAGE_URL,
    width: DEFAULT_OG_IMAGE_WIDTH,
    height: DEFAULT_OG_IMAGE_HEIGHT,
    alt: DEFAULT_OG_IMAGE_ALT,
};

export function toAbsoluteUrl(rawUrl?: string | null): string {
    const trimmed = (rawUrl || "").trim();
    if (!trimmed) return DEFAULT_OG_IMAGE_URL;
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.startsWith("//")) return `https:${trimmed}`;
    const normalizedPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    return `${SITE_URL}${normalizedPath}`;
}

export function buildPageMetadata({
    title,
    description,
    path = "/",
    image,
}: {
    title: string;
    description: string;
    path?: string;
    image?: {
        url: string;
        width?: number;
        height?: number;
        alt?: string;
    };
}): Metadata {
    const normalizedPath = path === "/" ? "" : path.startsWith("/") ? path : `/${path}`;
    const canonicalUrl = `${SITE_URL}${normalizedPath}`;
    const ogImage = image
        ? {
              url: toAbsoluteUrl(image.url),
              ...(image.width ? { width: image.width } : {}),
              ...(image.height ? { height: image.height } : {}),
              alt: image.alt || title,
          }
        : {
              ...DEFAULT_OG_IMAGE,
              alt: title,
          };

    return {
        title,
        description,
        alternates: {
            canonical: canonicalUrl,
            types: {
                "application/rss+xml": `${SITE_URL}/rss.xml`,
            },
        },
        openGraph: {
            title,
            description,
            url: canonicalUrl,
            siteName: SITE_NAME,
            locale: "pt_BR",
            type: "website",
            images: [ogImage],
        },
        twitter: {
            card: "summary_large_image",
            title,
            description,
            images: [ogImage.url],
        },
    };
}
