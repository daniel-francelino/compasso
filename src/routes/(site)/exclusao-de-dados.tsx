import { createFileRoute } from "@tanstack/react-router";
import { LegalPageKey, legalPages } from "@/components/site/legal/legal-content";
import { LegalPage } from "@/components/site/legal/legal-page";

export const Route = createFileRoute("/(site)/exclusao-de-dados")({
  head: () => ({ meta: [{ title: legalPages[LegalPageKey.DataDeletion].pt.title }] }),
  component: () => <LegalPage page={LegalPageKey.DataDeletion} />,
});
