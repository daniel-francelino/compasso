import { Copy, Eye, EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/shared/ui/button";
import { useServerAction } from "@/hooks/shared/use-server-action";
import { type AccessRow, revealAccessPassword } from "@/lib/marketing/accesses/accesses.functions";

const HIDE_AFTER_MS = 30_000;

export function AccessPassword({ access }: { access: AccessRow }) {
  const { run, busy } = useServerAction();
  const [password, setPassword] = useState<string | null>(null);

  useEffect(() => {
    if (password === null) return;
    const timer = setTimeout(() => setPassword(null), HIDE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [password]);

  useEffect(() => setPassword(null), [access.version]);

  const reveal = async (): Promise<string | null> => {
    const result = await run(() => revealAccessPassword({ data: { id: access.id } }));
    return result.ok ? result.password : null;
  };

  const show = async () => {
    if (password !== null) {
      setPassword(null);
      return;
    }
    setPassword(await reveal());
  };

  const copy = async () => {
    const value = password ?? (await reveal());
    if (value === null) return;
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Senha copiada.");
    } catch {
      setPassword(value);
      toast.error("Não foi possível copiar. A senha está visível para copiar à mão.");
    }
  };

  return (
    <div className="flex items-center gap-1">
      <span
        className="min-w-0 flex-1 truncate font-mono text-sm text-foreground"
        aria-live="polite"
      >
        {password ?? "••••••••"}
      </span>
      <Button
        variant="ghost"
        size="icon"
        className="size-11 md:size-9"
        disabled={busy}
        aria-label={`${password === null ? "Mostrar" : "Ocultar"} a senha de ${access.service}`}
        onClick={() => void show()}
      >
        {password === null ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="size-11 md:size-9"
        disabled={busy}
        aria-label={`Copiar a senha de ${access.service}`}
        onClick={() => void copy()}
      >
        <Copy aria-hidden="true" />
      </Button>
    </div>
  );
}
