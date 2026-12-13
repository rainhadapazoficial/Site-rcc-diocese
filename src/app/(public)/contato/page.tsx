import { Metadata } from "next";
import ContatoClient from "./ContatoClient";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
    title: "Contato e Localização | RCC Diocese de Sinop",
    description: "Entre em contato com a coordenação diocesana da RCC em Sinop MT. WhatsApp, e-mail e informações de atendimento local.",
    path: "/contato",
});

export default function ContatoPage() {
    return <ContatoClient />;
}
