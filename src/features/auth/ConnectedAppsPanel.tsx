import { useCallback, useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { grantedOn } from "@/features/auth/oauth-consent";

// O nome e o site da aplicação escolhe-os quem a regista: mostra-se o nome e a data, sem o
// site, para não parecer verificado.
type ConnectedApp = { clientId: string; name: string; since: string | null };

/**
 * Aplicações a que a pessoa deu acesso à conta por OAuth (agentes de IA), com «Revogar»
 * (análise 23, P1-2). Revogar apaga as sessões da aplicação e invalida os tokens de
 * renovação: deixa de entrar em nome da pessoa.
 */
export function ConnectedAppsPanel() {
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.auth.oauth.listGrants();
    if (error) {
      setFailed(true);
      setApps([]);
      return;
    }
    setFailed(false);
    setApps(
      (data ?? []).map((grant) => ({
        clientId: grant.client.id,
        name: grant.client.name?.trim() || "Aplicação sem nome",
        since: grantedOn(grant.granted_at),
      })),
    );
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (app: ConnectedApp) => {
    setRevoking(app.clientId);
    try {
      const { error } = await supabase.auth.oauth.revokeGrant({ clientId: app.clientId });
      if (error) throw error;
      toast.success(`${app.name} já não tem acesso à sua conta.`);
      await load();
    } catch {
      toast.error("Não foi possível revogar o acesso. Tente de novo.");
    } finally {
      setRevoking(null);
    }
  };

  if (apps === null) return <p className="text-xs text-muted-foreground">A verificar…</p>;
  if (failed) {
    return (
      <p className="text-xs text-muted-foreground">
        Não foi possível ver as aplicações ligadas agora.
      </p>
    );
  }
  if (!apps.length) {
    return (
      <p className="text-xs text-muted-foreground">Nenhuma aplicação tem acesso à sua conta.</p>
    );
  }
  return (
    <ul className="divide-y divide-border rounded-md border border-border bg-background">
      {apps.map((app) => (
        <li key={app.clientId} className="flex items-center justify-between gap-3 px-3 py-2">
          <div className="flex min-w-0 items-start gap-2">
            <Bot className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{app.name}</p>
              {app.since ? (
                <p className="text-xs text-muted-foreground">Ligada desde {app.since}</p>
              ) : null}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={`Revogar o acesso de ${app.name}`}
            disabled={revoking !== null}
            onClick={() => void revoke(app)}
          >
            {revoking === app.clientId ? "A revogar…" : "Revogar"}
          </Button>
        </li>
      ))}
    </ul>
  );
}
