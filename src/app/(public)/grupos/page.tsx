import { Metadata } from "next";
import GruposClient from "./GruposClient";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
    title: "Grupos de Oração em Mato Grosso | Sinop e Região",
    description: "Encontre um Grupo de Oração da RCC no Mato Grosso. Localização, horários e dias de encontro em Sinop, Cuiabá e todo o estado.",
    path: "/grupos",
});

export default function GruposPage() {
    return <GruposClient />;
}
