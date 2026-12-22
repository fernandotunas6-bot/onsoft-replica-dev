// style-check: route-exempt - ecrã de consentimento OAuth para ligar um agente, sem shell administrativo.
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { RETURN_ADDRESS_HINT, describeReturnAddress } from "@/features/auth/oauth-consent";

type Decision = (
  id: string,
  options?: { skipBrowserRedirect?: boolean },
) => Promise<{ data: any; error: { message: string } | null }>;
type OAuthApi = {
  getAuthorizationDetails: (
    id: string,
  ) => Promise<{ data: any; error: { message: string } | null }>;
  approveAuthorization: Decision;
  denyAuthorization: Decision;
};
const oauth = () => (supabase.auth as unknown as { oauth: OAuthApi }).oauth;

export const Route = createFileRoute("/.lovable/oauth/consent")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Autorizar agente — SIGA Plus" },
      {
        name: "description",
        content: "Aprovar o acesso de um assistente de IA à sua conta SIGA Plus.",
      },
      { property: "og:title", content: "Autorizar agente — SIGA Plus" },
      {
        property: "og:description",
        content: "Aprovar o acesso de um assistente de IA à sua conta SIGA Plus.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>) => ({
    authorization_id: typeof s.authorization_id === "string" ? s.authorization_id : "",
  }),
  loader: async ({ location }) => {
    const id = new URLSearchParams(location.search).get("authorization_id");
    if (!id) throw new Error("Pedido de autorização em falta.");
    const { data } = await supabase.auth.getSession();
    if (!data.session) return null; // o ecrã de entrada aparece no lugar desta página
    const { data: details, error } = await oauth().getAuthorizationDetails(id);
    if (error) throw new Error(error.message);
    const immediate = details?.redirect_url ?? details?.redirect_to;
    if (immediate && !details?.client) throw redirect({ href: immediate });
    return details;
  },
  component: Consent,
  errorComponent: ({ error }) => (
    <main className="mx-auto max-w-md p-8 text-sm">
      Não foi possível carregar este pedido de autorização:{" "}
      {String((error as Error)?.message ?? error)}
    </main>
  ),
});

function Consent() {
  const details = Route.useLoaderData();
  const { authorization_id } = Route.useSearch();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const name = details?.client?.name ?? "um assistente";
  // O nome é escolhido por quem regista a aplicação; o endereço de regresso não engana
  // (análise 22, P2-1; análise 23, P1-2). Só se aprova o que se reconhece.
  const returnAddress = describeReturnAddress(details?.redirect_uri);

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    // O SDK redirecciona sozinho por omissão; aqui decide-se para onde, e se.
    const { data, error } = approve
      ? await oauth().approveAuthorization(authorization_id, { skipBrowserRedirect: true })
      : await oauth().denyAuthorization(authorization_id, { skipBrowserRedirect: true });
    if (error) {
      setBusy(false);
      setError(error.message);
      return;
    }
    if (!approve && returnAddress.kind === "invalid") {
      setRefused(true);
      return;
    }
    const target = data?.redirect_url ?? data?.redirect_to;
    if (!target) {
      setBusy(false);
      setError("O servidor não devolveu o endereço de regresso.");
      return;
    }
    window.location.href = target;
  }

  if (!details) {
    return (
      <main className="mx-auto max-w-md p-8 text-sm">
        A carregar… recarregue a página após iniciar sessão.
      </main>
    );
  }

  return (
    <main className="mx-auto mt-16 max-w-md space-y-4 rounded-2xl border bg-card p-8 text-card-foreground">
      <h1 className="text-xl font-semibold">Ligar {name} à sua conta</h1>
      <p className="text-sm text-muted-foreground">
        {name} vai poder agir em seu nome no SIGA Plus: ler e alterar o que a sua conta pode ler e
        alterar, mesmo quando não estiver a usar o SIGA. O acesso dura até o revogar em Perfil →
        Segurança.
      </p>
      <div
        className={
          returnAddress.kind === "invalid"
            ? "rounded-xl border border-destructive/40 bg-destructive/5 p-3"
            : "rounded-xl border bg-muted/30 p-3"
        }
      >
        <p className="text-xs text-muted-foreground">O acesso vai para</p>
        <p className="break-all font-mono text-base font-semibold">
          {returnAddress.label ?? "endereço não indicado"}
        </p>
        <p
          className={
            returnAddress.kind === "invalid"
              ? "mt-1 text-xs text-destructive-strong"
              : "mt-1 text-xs text-muted-foreground"
          }
        >
          {RETURN_ADDRESS_HINT[returnAddress.kind]}
        </p>
      </div>
      <p className="text-sm">
        Só aprove se foi você que começou esta ligação agora, nesse endereço. O nome «{name}» é
        escolhido por quem registou a aplicação e não prova quem ela é.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive-strong">
          {error}
        </p>
      )}
      {refused && (
        <p role="status" className="text-sm text-muted-foreground">
          Pedido recusado. Pode fechar esta página.
        </p>
      )}
      <div className="flex gap-2">
        <Button disabled={busy || returnAddress.kind === "invalid"} onClick={() => decide(true)}>
          Aprovar
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => decide(false)}>
          Recusar
        </Button>
      </div>
    </main>
  );
}
