import { useEffect, useState } from "react";
import { FormError } from "@/components/shared/admin/auth-shell";
import { EditorSheet } from "@/components/shared/admin/editor-sheet";
import { TextAreaField, TextField } from "@/components/shared/admin/form-fields";
import { Button } from "@/components/shared/ui/button";
import { Input } from "@/components/shared/ui/input";
import { Label } from "@/components/shared/ui/label";
import { useFormSubmit } from "@/hooks/shared/use-form-submit";
import { type AccessRow, saveAccess } from "@/lib/marketing/accesses/accesses.functions";
import { saveAccessSchema } from "@/lib/marketing/accesses/schemas";

export function AccessEditor({
  brandId,
  access,
  onClose,
  onDirtyChange,
  onSaved,
  restoreFocus,
}: {
  brandId: string;
  access?: AccessRow | undefined;
  onClose: () => void;
  onDirtyChange: (state: { dirty: boolean; busy: boolean }) => void;
  onSaved: () => void;
  restoreFocus: (event: Event) => void;
}) {
  const { formRef, errors, error, busy, submit } = useFormSubmit();
  const [service, setService] = useState(access?.service ?? "");
  const [login, setLogin] = useState(access?.login ?? "");
  const [url, setUrl] = useState(access?.url ?? "");
  const [notes, setNotes] = useState(access?.notes ?? "");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [removePassword, setRemovePassword] = useState(false);

  const dirty =
    service !== (access?.service ?? "") ||
    login !== (access?.login ?? "") ||
    url !== (access?.url ?? "") ||
    notes !== (access?.notes ?? "") ||
    password !== "" ||
    removePassword;

  useEffect(() => {
    onDirtyChange({ dirty, busy });
  }, [dirty, busy, onDirtyChange]);

  return (
    <EditorSheet
      open
      onClose={onClose}
      restoreFocus={restoreFocus}
      title={access ? "Editar acesso" : "Novo acesso"}
      description="A senha é guardada criptografada. Cada visualização fica registrada."
      formId="access-form"
      busy={busy}
    >
      <form
        id="access-form"
        ref={formRef}
        noValidate
        autoComplete="off"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            saveAccessSchema,
            {
              ...(access ? { id: access.id, expectedVersion: access.version } : {}),
              brandId,
              service,
              login,
              url,
              notes,
              password,
              removePassword,
            },
            (data) => saveAccess({ data }),
            onSaved,
          );
        }}
      >
        <TextField
          id="access-service"
          label="Serviço"
          required
          value={service}
          onValueChange={setService}
          maxLength={80}
          placeholder="Instagram, Gmail…"
          autoComplete="off"
          error={errors["service"]}
        />
        <TextField
          id="access-login"
          label="Login ou e-mail"
          value={login}
          onValueChange={setLogin}
          maxLength={200}
          autoComplete="off"
          error={errors["login"]}
        />
        <div className="space-y-1.5">
          <Label htmlFor="access-password">{access?.hasPassword ? "Nova senha" : "Senha"}</Label>
          <div className="flex gap-2">
            <Input
              id="access-password"
              name="access-password"
              type={visible ? "text" : "password"}
              className="h-11 md:h-10"
              autoComplete="new-password"
              value={password}
              maxLength={500}
              disabled={removePassword}
              aria-invalid={errors["password"] ? true : undefined}
              onChange={(event) => setPassword(event.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              className="h-11 md:h-10"
              aria-pressed={visible}
              onClick={() => setVisible((current) => !current)}
            >
              {visible ? "Ocultar" : "Mostrar"}
            </Button>
          </div>
          {errors["password"] ? (
            <p className="text-xs text-destructive">{errors["password"]}</p>
          ) : null}
          {access?.hasPassword ? (
            <>
              <p className="text-xs text-muted-foreground">
                Deixe em branco para manter a senha atual.
              </p>
              <label className="flex min-h-11 items-center gap-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={removePassword}
                  onChange={(event) => {
                    setRemovePassword(event.target.checked);
                    setPassword("");
                  }}
                />
                Remover senha
              </label>
            </>
          ) : null}
        </div>
        <TextField
          id="access-url"
          label="Link de acesso"
          value={url}
          onValueChange={setUrl}
          placeholder="https://"
          error={errors["url"]}
        />
        <TextAreaField
          id="access-notes"
          label="Observações"
          value={notes}
          onValueChange={setNotes}
          maxLength={2000}
          rows={3}
        />
        <FormError message={error} />
      </form>
    </EditorSheet>
  );
}
