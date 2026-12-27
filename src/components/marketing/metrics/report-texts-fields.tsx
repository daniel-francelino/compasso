import { ListPlus, RotateCcw } from "lucide-react";
import { useState } from "react";
import { TextAreaField } from "@/components/shared/admin/form-fields";
import { SectionCard } from "@/components/shared/admin/section-card";
import { Button } from "@/components/shared/ui/button";
import {
  MAX_NEXT_STEPS,
  type ReportSentences,
  linesOf,
  SUMMARY_MAX_LENGTH,
} from "@/lib/shared/metrics/report";

function LinesField({
  id,
  label,
  lines,
  onChange,
  error,
}: {
  id: string;
  label: string;
  lines: string[];
  onChange: (lines: string[]) => void;
  error?: string | undefined;
}) {
  const joined = lines.join("\n");
  const [text, setText] = useState(joined);
  const [seen, setSeen] = useState(joined);
  if (seen !== joined) {
    setSeen(joined);
    setText((current) => (linesOf(current).join("\n") === joined ? current : joined));
  }
  return (
    <TextAreaField
      id={id}
      label={label}
      value={text}
      onValueChange={(value) => {
        setText(value);
        onChange(linesOf(value));
      }}
      maxLength={1000}
      rows={3}
      error={error}
    />
  );
}

export function ReportTextsFields({
  sentences,
  edited,
  onSentences,
  nextSteps,
  onNextSteps,
  suggestions,
  errors,
  failed,
  onRetry,
}: {
  sentences: ReportSentences | null;
  edited: boolean;
  onSentences: (sentences: ReportSentences | null) => void;
  nextSteps: string[];
  onNextSteps: (steps: string[]) => void;
  suggestions: string[];
  errors: Record<string, string | undefined>;
  failed: boolean;
  onRetry: () => void;
}) {
  return (
    <SectionCard title="O que aconteceu e o que fazer">
      <p className="text-sm text-muted-foreground">
        O texto é gerado pelos números. Altere ou apague qualquer linha antes de publicar.
      </p>
      {sentences === null && failed ? (
        <div className="space-y-2">
          <p className="text-sm text-foreground" role="alert">
            Não foi possível preparar as frases.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Tentar novamente
          </Button>
        </div>
      ) : sentences === null ? (
        <p className="text-sm text-muted-foreground">Preparando as frases…</p>
      ) : (
        <>
          <TextAreaField
            id="report-summary"
            label="Resumo em uma frase"
            value={sentences.summary}
            onValueChange={(summary) => onSentences({ ...sentences, summary })}
            maxLength={SUMMARY_MAX_LENGTH}
            rows={3}
            error={errors["sentences"]}
          />
          <LinesField
            id="report-improved"
            label="O que melhorou (um por linha, até 3)"
            lines={sentences.improved}
            onChange={(improved) => onSentences({ ...sentences, improved })}
          />
          <LinesField
            id="report-dropped"
            label="O que caiu (um por linha, até 3)"
            lines={sentences.dropped}
            onChange={(dropped) => onSentences({ ...sentences, dropped })}
          />
          {edited ? (
            <p className="text-sm text-muted-foreground">
              Texto editado: confira se ele ainda vale para o período escolhido.
            </p>
          ) : null}
          {edited ? (
            <Button type="button" variant="outline" size="sm" onClick={() => onSentences(null)}>
              <RotateCcw aria-hidden="true" />
              Voltar ao texto automático
            </Button>
          ) : null}
        </>
      )}
      <LinesField
        id="report-steps"
        label={`Próximos passos (um por linha, até ${MAX_NEXT_STEPS})`}
        lines={nextSteps}
        onChange={onNextSteps}
        error={errors["nextSteps"]}
      />
      {suggestions.length > 0 && nextSteps.length === 0 ? (
        <Button type="button" variant="outline" size="sm" onClick={() => onNextSteps(suggestions)}>
          <ListPlus aria-hidden="true" />
          Usar sugestões
        </Button>
      ) : null}
    </SectionCard>
  );
}
