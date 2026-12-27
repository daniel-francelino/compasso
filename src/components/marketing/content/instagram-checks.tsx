import { Info, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/shared/ui/button";
import type { InstagramReadiness } from "@/hooks/marketing/use-instagram-readiness";
import { contentFormatLabels } from "@/lib/shared/labels";
import { publishabilityMessages } from "@/lib/shared/social/publishability";

function Notice({ readiness }: { readiness: InstagramReadiness }) {
  if (readiness.checking) return "Verificando os arquivos para o Instagram…";
  if (readiness.failed) return "Não foi possível verificar os arquivos para o Instagram.";
  if (readiness.preparing) return "Preparando as imagens para o Instagram…";
  if (readiness.preparationFailed) return "Não foi possível preparar uma imagem.";
  if (readiness.needsPreparation && !readiness.canPrepare) {
    return "Peça a quem pode enviar arquivos para abrir este conteúdo e preparar as imagens.";
  }
  return null;
}

const hasNotice = (readiness: InstagramReadiness): boolean =>
  readiness.checking ||
  readiness.failed ||
  readiness.preparing ||
  readiness.preparationFailed ||
  (readiness.needsPreparation && !readiness.canPrepare);

export function InstagramChecks({ readiness }: { readiness: InstagramReadiness }) {
  const { problems, hasStory } = readiness;
  const notice = hasNotice(readiness);
  const retryable = readiness.failed || (readiness.preparationFailed && !readiness.preparing);
  if (!hasStory && !notice && problems.length === 0) return null;
  return (
    <div className="space-y-2 rounded-xl border border-border p-3 text-sm">
      {hasStory ? (
        <p className="flex items-start gap-2">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          Stories são publicados sem legenda.
        </p>
      ) : null}
      {notice ? (
        <p className="flex items-start gap-2" role="status">
          {readiness.preparing || readiness.checking ? (
            <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          )}
          <Notice readiness={readiness} />
        </p>
      ) : null}
      {retryable ? (
        <Button type="button" variant="outline" size="sm" onClick={readiness.retry}>
          Tentar novamente
        </Button>
      ) : null}
      {problems.length === 0 ? null : (
        <>
          <p className="font-medium text-foreground">
            O Instagram não vai aceitar a publicação automática destes itens:
          </p>
          <ul className="space-y-2" aria-label="O que o Instagram vai recusar">
            {problems.map((problem) => (
              <li key={problem.key} className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  <span className="font-medium">
                    {contentFormatLabels[problem.format]} · {problem.label}:
                  </span>{" "}
                  {problem.reasons.map((reason) => publishabilityMessages[reason]).join(" ")}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
