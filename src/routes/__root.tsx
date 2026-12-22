import { SigaOpening } from "@/components/brand/SigaOpening";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { applyPendingUpdate, registerServiceWorker, SW_UPDATE_READY_EVENT } from "@/lib/pwa";
import { measureVitals } from "@/lib/vitals";

import { toast } from "@/lib/toast";
import { Toaster } from "@/components/ui/sonner";
import { AppearanceProvider } from "@/lib/appearance";
import { AuthGate } from "@/components/auth/AuthGate";
import { SchoolYearProvider } from "@/features/auth/use-school-settings";
import { SchoolBrandAppearanceSync } from "@/components/layout/SchoolBrandAppearanceSync";
import { EntityFocusProvider } from "@/features/intelligence/entity-focus-context";
import { isPublicAppPath } from "@/lib/public-paths";
import { RouteErrorScreen } from "@/components/error/RouteErrorScreen";
import { TenantProvider } from "@/features/saas/tenant-context";
import { TenantAccessBarrier } from "@/features/saas/TenantAccessBarrier";
import { PageLoading } from "@/components/ui/page-loading";
import { readSessionHint } from "@/features/auth/session-hint";
import { getAppUrl } from "@/lib/app-config";
import { ZOD_WITHOUT_EVAL } from "@/lib/csp";

// A autorização continua a proteger o Outlet autenticado; não descarregar
// o código do perfil e do onboarding no ecrã público de entrada.
// A fila de envio só precisa de sincronização com a sessão autenticada.
// Quando o chunk monta, a rotina já verifica as operações pendentes.
// Não alterar ou descartar dados da fila durante o carregamento.
const OfflineOutboxSync = lazy(() =>
  import("@/components/layout/OfflineOutboxSync").then((module) => ({
    default: module.OfflineOutboxSync,
  })),
);

const RouteAccessGate = lazy(() =>
  import("@/components/auth/RouteAccessGate").then((module) => ({
    default: module.RouteAccessGate,
  })),
);

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A página que procura não existe ou foi movida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Ir para o início
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error: rawError, reset }: { error: unknown; reset: () => void }) {
  const error = rawError as Error;
  return <RouteErrorScreen error={error} reset={reset} fullPage />;
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "SIGA Plus — Gestão escolar" },
      {
        name: "description",
        content:
          "Plataforma integrada de gestão escolar: estudantes, turmas, secretaria académica, contabilidade e relatórios.",
      },
      { property: "og:title", content: "SIGA Plus — Gestão escolar" },
      {
        property: "og:description",
        content:
          "Plataforma integrada de gestão escolar: estudantes, turmas, secretaria académica, contabilidade e relatórios.",
      },
      { property: "og:type", content: "website" },
      // Imagem das pré-visualizações (WhatsApp, redes sociais). Endereço absoluto da
      // plataforma, como o Open Graph exige; o mesmo ficheiro no WEB e no DOC.
      { property: "og:image", content: `${getAppUrl()}/og-image.png` },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "SIGA Plus — Gestão escolar para Angola" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: `${getAppUrl()}/og-image.png` },
      { name: "theme-color", media: "(prefers-color-scheme: light)", content: "#F8F8FA" },
      { name: "theme-color", media: "(prefers-color-scheme: dark)", content: "#0F172A" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "SIGA Plus" },
      { name: "format-detection", content: "telephone=no" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      // Inter servida pelo próprio SIGA (ver @font-face em styles.css).
      {
        rel: "preload",
        href: "/fonts/inter/inter-latin.woff2",
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon.png", sizes: "180x180" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
    // Num motor antigo (ex.: Mac com o Safari por actualizar, também na app desktop)
    // explica como actualizar em vez de deixar um ecrã que não responde. `defer`: corre
    // antes dos módulos da app, mas não trava o primeiro desenho da página (síncrono,
    // ficava na fila atrás dos pré-carregamentos e atrasava-o ~0,5 s).
    scripts: [{ children: ZOD_WITHOUT_EVAL }, { src: "/browser-check.js", defer: true }],
  }),
  // Pista de sessão para o SSR desenhar logo o ecrã de entrada (ver session-hint.ts).
  loader: async () => ({ sessionHint: await readSessionHint() }),
  shellComponent: RootShell,
  component: RootComponent,
  pendingComponent: () => <PageLoading />,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

import { DesktopIntegration } from "@/components/layout/DesktopIntegration";
import { DesktopVaultGate } from "@/components/layout/DesktopVaultGate";

import { areaToneForPath } from "@/lib/area-tone";

function ClientOnlyToaster() {
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  // Computador: canto superior direito. Telemóvel (< 600px): o sonner ocupa a
  // largura toda; o topo fica abaixo do entalhe e longe da barra inferior.
  return hydrated ? (
    <Toaster
      position="top-right"
      richColors
      closeButton
      visibleToasts={4}
      mobileOffset={{ top: "calc(env(safe-area-inset-top, 0px) + 8px)", left: 8, right: 8 }}
    />
  ) : null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const { sessionHint } = Route.useLoaderData();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const isPublic = isPublicAppPath(pathname);

  useEffect(() => {
    let slowNotified = false;
    measureVitals((inpMs) => {
      if (slowNotified || inpMs < 200) return;
      slowNotified = true;
      if (import.meta.env.DEV) {
        toast.message("Toque lento detectado", {
          description: `${inpMs} ms — abra Definições → Desempenho para detalhes.`,
        });
      }
    });
    registerServiceWorker();

    const onUpdateReady = () => {
      toast.message("Há uma versão nova do SIGA Plus", {
        description: "As suas alterações em curso não se perdem — actualize quando quiser.",
        duration: Infinity,
        action: {
          label: "Actualizar",
          onClick: applyPendingUpdate,
        },
      });
    };
    window.addEventListener(SW_UPDATE_READY_EVENT, onUpdateReady);
    return () => window.removeEventListener(SW_UPDATE_READY_EVENT, onUpdateReady);
  }, []);

  // Tom visual da área (Pedagógica, Financeiro…) em <html data-tone>: o brilho
  // dos cabeçalhos e o texto em gradiente leem-no em CSS. Depois de montar,
  // para não haver diferença entre o HTML do servidor e o do navegador.
  useEffect(() => {
    document.documentElement.dataset.tone = areaToneForPath(pathname);
  }, [pathname]);

  return (
    <QueryClientProvider client={queryClient}>
      <TenantProvider>
        <AppearanceProvider>
          {/* Abertura de marca só na app escolar; as páginas públicas não a mostram. */}
          {isPublic ? null : <SigaOpening />}
          <DesktopIntegration />
          <DesktopVaultGate />
          <div className="relative pt-[env(safe-area-inset-top,0)] flex min-h-screen flex-col">
            {isPublic ? (
              // Escola bloqueada fecha a matrícula online. Entrar, definir senha
              // e verificar documentos continuam: sem /auth o administrador nem
              // chegava à assinatura para a regularizar.
              pathname.startsWith("/matricula") ? (
                <TenantAccessBarrier>
                  <Outlet />
                </TenantAccessBarrier>
              ) : (
                <Outlet />
              )
            ) : (
              <AuthGate sessionHint={sessionHint}>
                <Suspense fallback={null}>
                  <OfflineOutboxSync />
                </Suspense>
                <TenantAccessBarrier allowSchoolAdmin>
                  <SchoolYearProvider>
                    <SchoolBrandAppearanceSync />
                    <EntityFocusProvider>
                      <Suspense fallback={<PageLoading message="A confirmar acesso…" />}>
                        <RouteAccessGate>
                          {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
                          <Outlet />
                        </RouteAccessGate>
                      </Suspense>
                    </EntityFocusProvider>
                  </SchoolYearProvider>
                </TenantAccessBarrier>
              </AuthGate>
            )}
          </div>
          <ClientOnlyToaster />
        </AppearanceProvider>
      </TenantProvider>
    </QueryClientProvider>
  );
}
