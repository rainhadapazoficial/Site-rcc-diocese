import dotenv from "dotenv";
import { syncRccHistorySince } from "../src/lib/rcc-sync";

dotenv.config();

async function main() {
    const args = process.argv.slice(2);
    const afterArg = args.find((a) => a.startsWith("--after="));
    const pagesArg = args.find((a) => a.startsWith("--pages="));

    const afterIso = afterArg ? afterArg.split("=")[1] : undefined;
    let maxPages = 3;
    if (args.includes("--all")) {
        maxPages = 28;
    } else if (pagesArg) {
        maxPages = parseInt(pagesArg.split("=")[1], 10) || 3;
    } else if (afterIso) {
        maxPages = 20;
    }

    console.log(
        `🔄 Iniciando importação histórica da RCC Brasil${afterIso ? ` desde ${afterIso}` : ""} (até ${maxPages} páginas)...`
    );

    try {
        const result = await syncRccHistorySince({ afterIso, maxPages, perPage: 100 });
        console.log(
            `✨ Histórico finalizado! Checadas: ${result.checked} | Importadas: ${result.imported} | Já existentes: ${result.skipped}`
        );
        if (result.newestImported) {
            console.log(
                `📰 Mais recente importada: "${result.newestImported.title}" (${result.newestImported.created_at})`
            );
        }
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("💥 Erro crítico na sincronização histórica:", message);
        process.exit(1);
    }
}

main();
