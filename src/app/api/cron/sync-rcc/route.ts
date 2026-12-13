import { NextResponse } from "next/server";
import { verifyAdminRequest } from "@/lib/admin-auth";
import { syncLatestRccNews } from "@/lib/rcc-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function isAuthorizedCronRequest(request: Request): Promise<boolean> {
    const cronSecret = process.env.CRON_SECRET?.trim();
    const authHeader = request.headers.get("authorization") || "";

    if (cronSecret) {
        if (authHeader === `Bearer ${cronSecret}`) {
            return true;
        }
    } else if (request.headers.get("x-vercel-cron")) {
        // Fallback when CRON_SECRET is not configured yet on Vercel
        return true;
    }

    // Also allow authenticated admins to trigger manually
    const adminAuth = await verifyAdminRequest(request);
    return adminAuth.authorized;
}

export async function GET(request: Request) {
    const authorized = await isAuthorizedCronRequest(request);
    if (!authorized) {
        return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    try {
        const result = await syncLatestRccNews();
        return NextResponse.json({
            ok: true,
            source: "rccbrasil.org.br",
            ...result,
            executedAt: new Date().toISOString(),
        });
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Erro ao sincronizar notícias da RCC Brasil.";
        console.error("[CRON /api/cron/sync-rcc] Error:", message);
        return NextResponse.json(
            {
                ok: false,
                error: message,
            },
            { status: 500 }
        );
    }
}
