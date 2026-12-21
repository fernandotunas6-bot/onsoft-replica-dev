# SIGA Desktop 2.x — app Electron (Windows e macOS)

> 20/12/2026. A app de computador passa de Tauri (1.x) para **Electron** (2.x): o mesmo
> motor de páginas (Chromium) no Windows, no macOS e no Linux, sem os remendos do WebKit.
> A 1.x continua nos postos já instalados até passarem para a 2.x; os comandos nativos têm
> os mesmos nomes e argumentos nas duas, por isso o SIGA web serve as duas sem saber qual
> está a correr. Documentação da 1.x: [TAURI_RUNTIME.md](TAURI_RUNTIME.md).

## O que é

A app abre o portal oficial (`https://portal-siga.com/`) numa janela segura e dá ao SIGA
web os comandos que um navegador não tem: catracas e impressoras térmicas na rede local,
o daemon de hardware em `127.0.0.1:8088`, definições do posto, o cofre com PIN (sessão e
fila de gravações sem rede), avisos do sistema, zoom, actualizações e o PayFlow numa janela
própria. Também traz a **base local cifrada** (SQLCipher), alicerce do modo offline
integral (fase 3, abaixo).

Não há chaves do servidor no instalador: a app fala com o Supabase só através da sessão
do utilizador, e as regras RLS da produção continuam a decidir o que cada um pode ver.

## Estrutura (`electron/`)

| Ficheiro                | Para quê                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| `src/main.ts`           | Arranque, janela, navegação permitida, permissões, IPC `siga:invoke`, fecho seguro.      |
| `src/preload.ts`        | Expõe `window.sigaDesktop` (congelado) **só** à origem do portal.                        |
| `src/commands.ts`       | Registo fechado dos comandos (`COMMANDS`); um comando desconhecido é recusado.           |
| `src/validation.ts`     | Validações iguais às da crate Rust (IP privado, tramas da catraca, ESC/POS, URL, nomes). |
| `src/store.ts`          | Definições do posto (`siga-portal.json`: 64 KiB, 256 chaves).                            |
| `src/vault.ts`          | Cofre com PIN (`siga-portal.vault`).                                                     |
| `src/local-db.ts`       | Base local SQLCipher (`siga-local.db` + `siga-local.key`).                               |
| `src/sync-store.ts`     | Fila de envio e cópias de trabalho na base local, seladas com subchave do cofre (PIN).   |
| `src/hardware.ts`       | TCP para catracas (4370) e impressoras (9100); pedidos ao daemon local.                  |
| `src/internal-pages.ts` | Esquema `sigapage://` (páginas internas com CSP) e janela do PayFlow.                    |
| `src/updates.ts`        | electron-updater (GitHub), bloqueado com gravações por enviar.                           |
| `src/menu.ts`           | Menu nativo do macOS (Editar, Janela, Ajuda); no Windows não há barra de menu.           |
| `static/`               | Página «sem ligação» (CSP `'self'`, tenta de novo sozinha).                              |
| `electron-builder.yml`  | Instaladores: NSIS x64, dmg+zip universal, AppImage/deb/rpm.                             |

Os ficheiros do posto ficam na pasta de dados da app (`app.getPath("userData")`: no
Windows `%APPDATA%\SIGA Plus`, no macOS `~/Library/Application Support/SIGA Plus`). A
desinstalação **não** os apaga (`deleteAppDataOnUninstall: false`), para não perder o cofre.

Desenvolvimento (Node 22+):

```sh
cd electron
npm ci
node node_modules/electron/install.js   # o Electron 45 não descarrega o binário no install
npm run check                            # tipos, 44 testes e build
npm start                                # abre o portal oficial
SIGA_PORTAL_URL=http://localhost:3006/ npm start   # só fora do pacote: outro portal
```

Como root (contentores) o Chromium exige `npm start -- --no-sandbox`; a app empacotada
ignora esse argumento e corre sempre com a sandbox.

## Segurança

- `contextIsolation`, `sandbox`, `app.enableSandbox()`, sem Node na página; o preload só
  expõe a ponte se `location.origin` for a do portal, e o processo principal volta a
  confirmar a origem e o frame principal em cada `siga:invoke`.
- Navegação e redireccionamentos (moldura principal, também na janela do Google): só o
  portal, as páginas da conta Google por onde o login passa (`accounts.google.com`,
  `accounts.youtube.com`, `myaccount.google.com`, `gds.google.com`) e `/auth/v1/` do projecto
  Supabase do SIGA (`xodgfmxiaunpamctfeea`; `SIGA_SUPABASE_HOST` muda-o só em desenvolvimento).
  Tudo o resto abre no navegador do sistema. Janelas novas só para o Google, e essas não
  abrem outras.
- Permissões do portal: avisos, câmara/microfone (QR e catracas), copiar, ecrã inteiro;
  as outras são recusadas.
- Catracas e impressoras: só IP privado (10/8, 172.16/12, 192.168/16, fc00::/7), tramas
  e tamanhos fechados, como na 1.x. O daemon recebe a origem `app://siga-desktop`
  (acrescentada a `ALLOWED_ORIGINS` em `python/hardware_bridge`).
- `will-prevent-unload` pergunta antes de fechar a meio de uma escrita.

### Cofre (`siga-portal.vault`)

```json
{
  "format": "siga-vault",
  "v": 1,
  "kdf": { "name": "scrypt", "N": 65536, "r": 8, "p": 1, "salt": "…" },
  "wrap": "device",
  "payload": "…"
}
```

AES-256-GCM com chave scrypt(PIN normalizado NFC). Por fora, o ficheiro é cifrado outra vez
pelo sistema (`safeStorage`: DPAPI no Windows, Keychain no macOS); no Linux, sem chaveiro
do sistema (`basic_text`), a protecção do dispositivo é recusada. Cinco PIN errados
bloqueiam 60 s. Abrir o ficheiro noutro computador falha sem contar como PIN errado.

### Base local (`siga-local.db`)

SQLCipher (`better-sqlite3-multiple-ciphers`, binários N-API para win32-x64, darwin-x64/arm64
e Linux: não há recompilação). Chave de 32 bytes aleatórios, guardada em `siga-local.key`
protegida pelo sistema; sem essa protecção a base não abre (falha fechada). As migrações
vêm de `desktop/local-db/*.sql` (as mesmas da fundação 1.x) em transacção `IMMEDIATE`; uma
base de versão mais nova é recusada. O comando `local_db_status` diz se está pronta.

Desde 21/12 a base está no esquema **v2** (`0002_sync_store.sql`): `sync_device` (UUID do
posto), `sync_outbox` (fila de envio) e `sync_snapshots` (cópias de trabalho). Os dados
escolares entram selados com AES-256-GCM por uma subchave HKDF do cofre: sem o PIN, nem
quem tenha a base e a chave do sistema os lê. O AAD liga cada envelope à escola, à pessoa
e ao envio ou conjunto. A origem e os dados de um envio guardado não mudam (gatilho na
base e HMAC). A v2 retira as tabelas-esboço da v1 só se estiverem vazias. «Esqueci o PIN»
apaga a fila e as cópias, que deixariam de se poder abrir.

## Comandos

Os mesmos da 1.x: `get_system_info`, `open_external_url`, `hardware_bridge_request`,
`pulse_turnstile_relay`, `print_thermal_receipt_native`, `portal_store_get|set|delete`,
`portal_vault_exists|unlock|lock|reset|get|set|delete`, `check_app_update`,
`install_app_update`, `open_payflow`. Novos na 2.x: `desktop_notify`, `set_zoom`,
`local_db_status` e, para o modo offline, `sync_status`, `sync_outbox_load|save` e
`sync_snapshot_get|put|clear` (operações com finalidade; o portal nunca envia SQL).
`install_app_update` recusa também com lançamentos na base local ou base que não abre.

No SIGA web, tudo passa por `src/lib/desktop-runtime.ts`:

- `isDesktopApp()` — dentro de uma app instalada (Electron ou Tauri);
- `desktopInvoke(comando, args)` — chama o comando na app que estiver a correr;
- `isTauriRuntime()` — só para os remendos do WebKit (imprimir no Mac, guardar ficheiros,
  zoom da webview), que o Electron dispensa.

`isTauriDesktop` deixou de existir: usar `isDesktopApp`. Testes em `tests/electron/`.

## Versões e publicação

| Tag                | App      | Workflow               |
| ------------------ | -------- | ---------------------- |
| `v1.*`             | Tauri    | `release-desktop.yml`  |
| `v2.*` e seguintes | Electron | `release-electron.yml` |

1. Subir `version` em `electron/package.json` (ex.: `2.0.1`) e fazer merge.
2. Actions → «Release SIGA Plus (Electron)» → versão `2.0.1` (ou empurrar a tag `v2.0.1`). O workflow
   confirma que a tag é a versão do pacote, corre tipos e testes, cria o rascunho e
   constrói em Windows, macOS e Linux.
3. Além dos nomes versionados (para o actualizador), sobem os **nomes fixos** que o site e
   `publish-desktop-release.yml` esperam: `SIGA-Desktop-Windows-x64-setup.exe`,
   `SIGA-Desktop-macOS-universal.dmg`, `SIGA-Desktop-Linux-x86_64.AppImage`,
   `SIGA-Desktop-Linux-amd64.deb`, `SIGA-Desktop-Linux-x86_64.rpm`.
4. Publicar com «Publicar versão do SIGA Desktop» (`publish-desktop-release.yml`). Enquanto for
   rascunho, nenhum posto recebe a actualização.

Assinatura (segredos opcionais do repositório):

- Windows: `WIN_CSC_LINK` (certificado .pfx em base64) e `WIN_CSC_KEY_PASSWORD`. Sem eles o
  instalador sai sem assinatura, o SmartScreen avisa e o actualizador não confere quem
  assinou. Com eles, o editor é o nome (CN) do certificado: a partir dessa versão o posto só
  aceita actualizações assinadas com o mesmo nome, por isso o certificado renova-se com o
  mesmo nome e não se volta a publicar sem assinatura. Não fixar `publisherName` no
  `electron-builder.yml`: sem certificado, cada posto recusava a versão seguinte (análise 23,
  P2-3).
- macOS: `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` (Developer ID Application) e, para
  notarização, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`. Sem eles a app
  é assinada ad hoc: abre com clique direito → Abrir, e a **actualização automática no
  macOS não funciona** (o Squirrel.Mac exige assinatura). No Windows e no Linux funciona.

A actualização confia na release do GitHub: o `latest.yml` e o instalador vêm do mesmo
sítio, e não há chave própria como o minisign da 1.x. Quem consegue publicar uma release no
repositório publica uma actualização para todos os postos; por isso as releases saem só do
workflow, e o certificado do Windows (e o da Apple) deve existir antes da primeira 2.x.

`electron-ci.yml` corre tipos, testes, build e um pacote Linux em cada PR que toque em
`electron/`, `desktop/local-db/` ou `src/lib/desktop-runtime.ts`.

## Passar da 1.x (Tauri) para a 2.x

- O cofre da 1.x (Stronghold) não é legível pela 2.x: no primeiro arranque cria-se um PIN
  novo e entra-se outra vez. **Antes de desinstalar a 1.x, enviar a fila de gravações sem
  rede** (o SIGA mostra quantas faltam); o que ficar no Stronghold perde-se.
- As definições do posto (IP da catraca e da impressora) também se configuram de novo.
- Podem coexistir no mesmo computador (`ao.onsoft.siga` e `ao.onsoft.sigaplus`), mas não
  convém: desinstalar a 1.x depois de enviada a fila.

## Dependência da publicação web

A ponte no lado web (PIN do cofre, modo offline do service worker, fila de gravações,
avisos, actualizações) só existe no portal depois de publicadas as alterações de `src/`
deste ramo. Enquanto a produção correr código anterior, a 2.x é apenas uma janela segura
do portal. A publicação estava parada (issue #446, token da Cloudflare).

## Fases seguintes

1. **Organização dos módulos** (fase 2, feita a 20/12): área própria de Recursos Humanos e
   Relatório geral por período (`docs/agents/CONTINUE.md`).
2. **Offline integral com a base online** (fase 3), no modelo KanGest ↔ Livraria. **Feito a
   21/12, sem tocar na produção:** fila na base local (sem o limite de 60 KiB do cofre),
   posto identificado em cada envio, cópia de trabalho selada para abrir a chamada e as
   pautas sem rede; botão «Preparar sem rede» no painel do professor, que prepara **o dia
   de hoje** com as funções existentes. **Por fazer (por aprovar):** preparar dias futuros
   (mexe no caminho de escrita das sessões) e novos tipos de lançamento (migração). Regras de conflito e contrato
   dos endpoints: [OFFLINE_SYNC_CONTRACT.md](OFFLINE_SYNC_CONTRACT.md#siga-desktop-2x--fila-e-cópia-de-trabalho-na-base-local-21122026).
