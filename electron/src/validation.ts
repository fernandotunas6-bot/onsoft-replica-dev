/**
 * Regras de entrada dos comandos nativos — as mesmas da app Tauri 1.x
 * (`src-tauri/src/school/*.rs`), para o SIGA web não notar a diferença.
 *
 * Sem `electron` nem ficheiros aqui: só funções puras, testadas em `test/validation.test.ts`.
 */
import { isIP } from "node:net";

export const MAX_KEY_LEN = 128;
export const MAX_VALUE_BYTES = 64 * 1024;
export const MAX_STORE_KEYS = 256;
export const MIN_PIN_LEN = 6;
export const MAX_PASSWORD_LEN = 1024;
/** Maior ficheiro exportado que a app grava (CSV, XLSX, PDF, ICS…). */
export const MAX_SAVE_BYTES = 50 * 1024 * 1024;
/** Maior documento aceite numa página interna (impressão, PayFlow). */
export const MAX_PAGE_BYTES = 5 * 1024 * 1024;
export const MAX_RECEIPT_BYTES = 65536;
export const MAX_BRIDGE_REQUEST_BYTES = 256 * 1024;
export const MAX_BRIDGE_RESPONSE_BYTES = 1024 * 1024;
export const MAX_ASSERTION_LEN = 8192;

export class CommandError extends Error {}

/** Chaves do Store e do cofre: letras, números e `-_.:`, até 128 caracteres. */
export function validKey(key: unknown): string {
  if (
    typeof key !== "string" ||
    key.length === 0 ||
    key.length > MAX_KEY_LEN ||
    !/^[A-Za-z0-9._:-]+$/.test(key)
  ) {
    throw new CommandError("Chave inválida.");
  }
  return key;
}

export function requireString(value: unknown, message: string): string {
  if (typeof value !== "string") throw new CommandError(message);
  return value;
}

/** Tamanho em bytes UTF-8 (o Rust mede `len()` em bytes). */
export function utf8Bytes(value: string): number {
  return Buffer.byteLength(value, "utf8");
}

/**
 * Hardware só em IP privado explícito: sem nomes, sem loopback, sem endereços públicos.
 * Um sucesso simulado ou um envio para a Internet não podem passar por catraca aberta.
 */
export function privateHardwareAddress(raw: unknown): string {
  const invalid = "Indique um endereço IP de rede local válido.";
  if (typeof raw !== "string") throw new CommandError(invalid);
  const ip = raw.trim();
  const family = isIP(ip);
  if (family === 0) throw new CommandError(invalid);
  const allowed = family === 4 ? isPrivateIPv4(ip) : isUniqueLocalIPv6(ip);
  if (!allowed) {
    throw new CommandError(
      "O hardware exige um IP privado configurado; simulação e endereços públicos não são aceites.",
    );
  }
  return ip;
}

function isPrivateIPv4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** fc00::/7, como o Rust (`segments()[0] & 0xfe00 == 0xfc00`). */
function isUniqueLocalIPv6(ip: string): boolean {
  const first = ip.toLowerCase().split(":")[0];
  if (!first) return false;
  const segment = Number.parseInt(first, 16);
  return Number.isFinite(segment) && (segment & 0xfe00) === 0xfc00;
}

/** Pacote do relé da catraca: 55 AA <entrada 01 | saída 02> <catraca 1-255> 03. */
export function turnstilePayload(gate: unknown, direction: unknown): Buffer {
  const normalized = typeof direction === "string" ? direction.trim().toLowerCase() : "";
  const dir = normalized === "entry" ? 0x01 : normalized === "exit" ? 0x02 : null;
  if (dir === null) {
    throw new CommandError(`Direção inválida: ${String(direction)}. Use 'entry' ou 'exit'.`);
  }
  if (typeof gate !== "number" || !Number.isInteger(gate) || gate < 1 || gate > 255) {
    throw new CommandError("A catraca deve estar entre 1 e 255.");
  }
  return Buffer.from([0x55, 0xaa, dir, gate, 0x03]);
}

/**
 * Recibo ESC/POS: o texto pedido, sem caracteres de controlo (impede inserir comandos
 * na impressora), entre o reinício/centrar e o corte do papel.
 */
export function thermalReceiptBuffer(text: unknown): Buffer {
  if (
    typeof text !== "string" ||
    text.trim().length === 0 ||
    utf8Bytes(text) > MAX_RECEIPT_BYTES ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: é mesmo isso que se recusa.
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(text)
  ) {
    throw new CommandError("Texto de impressão inválido ou demasiado longo.");
  }
  return Buffer.concat([
    Buffer.from([0x1b, 0x40, 0x1b, 0x61, 0x01]),
    Buffer.from(text, "utf8"),
    Buffer.from([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x41, 0x03]),
  ]);
}

/** Ligações que podem sair para o navegador ou programa do sistema. */
export function externalUrl(raw: unknown): string {
  const refused = new CommandError("Ligação externa não permitida.");
  if (typeof raw !== "string") throw new CommandError("Ligação inválida.");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CommandError("Ligação inválida.");
  }
  if (!["https:", "http:", "mailto:", "tel:"].includes(url.protocol)) throw refused;
  if (url.username || url.password) throw refused;
  return url.href;
}

/** Descodifica `%XX` sem falhar em sequências partidas (o nome chega em encodeURIComponent). */
export function percentDecode(value: string): string {
  const bytes = Buffer.from(value, "utf8");
  const out: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0x25 && i + 2 < bytes.length) {
      const hex = bytes.subarray(i + 1, i + 3).toString("latin1");
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        out.push(Number.parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    out.push(bytes[i]);
  }
  return Buffer.from(out).toString("utf8");
}

/**
 * Nome sugerido no «Guardar como»: sem separadores de caminho, sem caracteres que o
 * Windows recusa e sem pontos ou espaços nas pontas.
 */
export function safeFileName(raw: unknown): string {
  const decoded = typeof raw === "string" ? percentDecode(raw) : "";
  const cleaned = Array.from(decoded)
    .map((c) => (/[/\\:*?"<>|]/.test(c) || /\p{Cc}/u.test(c) ? "-" : c))
    .slice(0, 180)
    .join("");
  const trimmed = cleaned.replace(/^[.\s]+|[.\s]+$/gu, "");
  return trimmed || "exportacao-siga";
}

type BridgeRequest = { path: string; method: "GET" | "POST"; body: string | null };

/** Pedidos ao daemon Python local: lista fechada de métodos e caminhos. */
export function bridgeRequest(path: unknown, method: unknown, body: unknown): BridgeRequest {
  const refused = new CommandError("Operação do daemon local não permitida.");
  const hasBody = body !== null && body !== undefined;
  if (typeof path !== "string" || typeof method !== "string") throw refused;
  if (hasBody && typeof body !== "string") throw refused;
  const gets = ["/health", "/hardware/discover", "/hardware/allowlist", "/hardware/bridge-config"];
  const posts = [
    "/hardware/allowlist",
    "/hardware/bridge-config",
    "/hardware/turnstile/open",
    "/hardware/printer/thermal",
  ];
  if (method === "GET") {
    if (!gets.includes(path) || hasBody) throw refused;
    return { path, method, body: null };
  }
  if (method !== "POST" || !posts.includes(path)) throw refused;
  if (!hasBody) throw new CommandError("Envie um objecto JSON ao daemon local.");
  const text = body as string;
  if (utf8Bytes(text) > MAX_BRIDGE_REQUEST_BYTES) {
    throw new CommandError("Pedido ao daemon local demasiado grande.");
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new CommandError("Pedido JSON inválido.");
  }
  if (json === null || typeof json !== "object" || Array.isArray(json)) {
    throw new CommandError("Envie um objecto JSON ao daemon local.");
  }
  return { path, method, body: text };
}

/** A asserção do PayFlow só vai para a troca SSO oficial. */
export function payflowExchangeUrl(raw: unknown, allowLocal: boolean): URL {
  const invalid = new CommandError("Endereço do PayFlow inválido.");
  if (typeof raw !== "string") throw invalid;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw invalid;
  }
  if (
    url.pathname !== "/api/v1/sso/exchange" ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  ) {
    throw invalid;
  }
  const local =
    allowLocal && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.origin === "https://payflow.portal-siga.com" || local) return url;
  throw new CommandError("O PayFlow só abre no endereço oficial.");
}

export function payflowRedirect(path: unknown): string {
  if (
    typeof path === "string" &&
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("\\") &&
    path.length <= 200
  ) {
    return path;
  }
  return "/admin";
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Zoom da janela: os mesmos limites do SIGA web (`desktop-shortcuts.ts`). */
export function zoomFactor(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0.5 || value > 2) {
    throw new CommandError("Zoom inválido.");
  }
  return value;
}

export function notificationText(title: unknown, body: unknown): { title: string; body: string } {
  if (typeof title !== "string" || !title.trim() || title.length > 200) {
    throw new CommandError("Aviso inválido.");
  }
  const text = typeof body === "string" ? body.slice(0, 500) : "";
  return { title, body: text };
}
