// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/tanstack/vite";
import type { NitroConfig } from "nitro/types";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const schoolWebsitePlugin: Plugin = {
  name: "siga-school-website-assets",
  configResolved() {
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL("./scripts/siga/build-school-website.mjs", import.meta.url))],
      { stdio: "inherit" },
    );
  },
};

// O adaptador Lovable encaminha estas opções, mas expõe um tipo mais estreito.
// Valida-se com o contrato Nitro antes de as passar ao adaptador.
const publicAssetCache = {
  routeRules: {
    "/_school-website/**": {
      headers: { "cache-control": "public, max-age=3600, must-revalidate" },
    },
    "/auth-classroom.mp4": {
      headers: { "cache-control": "public, max-age=604800, stale-while-revalidate=2592000" },
    },
    "/fonts/**": {
      headers: { "cache-control": "public, max-age=604800, stale-while-revalidate=2592000" },
    },
    "/icons/**": {
      headers: { "cache-control": "public, max-age=604800, stale-while-revalidate=2592000" },
    },
    "/brands/**": {
      headers: { "cache-control": "public, max-age=604800, stale-while-revalidate=2592000" },
    },
  },
} satisfies NitroConfig;

export default defineConfig({
  vite: {
    // O servidor de desenvolvimento só no próprio computador (análise 23, P2-5): o adaptador
    // Lovable abre-o a toda a rede ("::") por omissão, e uma falha do servidor de
    // desenvolvimento (como a GHSA-p4f5-76q4-ffq7 do vite < 8.2.5) ficava ao alcance de
    // qualquer máquina no mesmo Wi-Fi. Para testar num telemóvel: `npm run dev:lan`. Na
    // sandbox da Lovable o adaptador continua a impor "::" e a porta 8080.
    server: { host: "localhost" },
    // Sem confiar em X-Forwarded-Host/-Proto (análise 22, P2-1): o próprio plugin avisa que
    // só é seguro no alojamento da Lovable, cujos proxies reescrevem esses cabeçalhos. A
    // produção corre na Cloudflare, que os deixa passar tal como o cliente os envia; o
    // endereço do recurso OAuth vem então do `request.url`. O plugin regenera as rotas
    // `/mcp` e `/.well-known/oauth-protected-resource` com estas opções.
    plugins: [
      schoolWebsitePlugin,
      mcpPlugin({ trustForwardedHost: false, trustForwardedProto: false }),
    ],
    environments: {
      client: {
        build: {
          // Mínimo: Safari 15.4 (o primeiro com `@layer`, de que o Tailwind 4 precisa). A app
          // SIGA Desktop usa o motor do sistema, e há Mac que ficam no 15.4–16.3 mesmo com o
          // Safari actualizado: sem isto, os blocos `static {}` das classes partiam páginas
          // com «Unexpected token '{'». O public/browser-check.js avisa abaixo deste mínimo.
          target: ["chrome99", "edge99", "firefox97", "safari15.4"],
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: [
                  // Cada ícone do lucide virava um ficheiro (~190 com menos de 2 KB);
                  // em HTTP/1.1 dezenas de pedidos atrasam o primeiro conteúdo.
                  { name: "icons", test: /node_modules[\\/]lucide-react/ },
                  // O núcleo que todas as páginas carregam, num só ficheiro em vez de dezenas.
                  {
                    name: "framework",
                    test: /node_modules[\\/](react|react-dom|scheduler|@tanstack[\\/](react-router|router-core|history|react-query|query-core|store|react-store)|clsx|tailwind-merge|tslib)[\\/]/,
                  },
                ],
              },
            },
          },
        },
      },
    },
  },
  react: {
    jsxRuntime: "automatic",
  },
  nitro: {
    /**
     * O alvo de publicação é sempre o `cloudflare-module`. A variável existe só
     * para medir o build de produção localmente: o `wrangler` exige macOS 13.5+ e
     * `vite preview` procura o build em `dist/server/`, que este projecto não usa.
     * Com `SIGA_NITRO_PRESET=node-server` sai uma saída servível por Node, para
     * Lighthouse e ensaios de navegador. Nome próprio de propósito — não é o
     * `NITRO_PRESET` que o Nitro ou um CI possam definir sem ser de propósito.
     * Nunca definir isto num workflow de publicação.
     */
    preset: process.env["SIGA_NITRO_PRESET"] ?? "cloudflare-module",
    /**
     * Ensaio local com a compressão da produção: a Cloudflare serve os assets
     * comprimidos (br/gzip), o servidor Node não comprime nada. Sem isto o
     * Lighthouse do CI media o CSS e o JS em bruto (CSS de 232 KB a bloquear o
     * primeiro desenho) e falhava por uma condição que a produção não tem. Só no
     * `node-server`: o build de publicação não muda nem ganha ficheiros .br/.gz.
     */
    ...(process.env["SIGA_NITRO_PRESET"] === "node-server"
      ? { compressPublicAssets: { gzip: true, brotli: true } }
      : {}),
    // Nomes sem hash: prazo finito, para uma substituição chegar aos visitantes.
    // Nitro gera também o _headers dos assets Cloudflare a partir destas regras.
    ...publicAssetCache,
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
    // E o cliente para src/client.tsx — a entrada por omissão do pacote vive
    // num subcaminho fora do `exports` e o Vite 8 não a consegue resolver.
    client: { entry: "client" },
  },
});
