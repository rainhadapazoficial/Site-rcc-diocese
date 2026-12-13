import dotenv from "dotenv";
import { syncLatestRccNews } from "../src/lib/rcc-sync";

dotenv.config();

async function main() {
    console.log("🔄 Iniciando sincronização com RCC Brasil...");
    try {
        const result = await syncLatestRccNews();
        console.log(
            `✨ Sincronização finalizada! Checadas: ${result.checked} | Importadas: ${result.imported} | Já existentes: ${result.skipped}`
        );
        if (result.newestImported) {
            console.log(
                `📰 Mais recente importada: "${result.newestImported.title}" (${result.newestImported.date})`
            );
        }
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("💥 Erro crítico na sincronização:", message);
        process.exit(1);
    }
}

main();
