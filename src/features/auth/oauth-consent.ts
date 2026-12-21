/**
 * Ligações de aplicações por OAuth (agentes de IA, `/mcp`): o que mostrar antes de a pessoa
 * aprovar e depois, na lista das ligadas (análise 23, P1-2).
 *
 * O nome da aplicação escolhe-o quem a regista, e qualquer pessoa pode registar uma
 * «SIGA Plus». O que identifica a aplicação é o endereço para onde vai o acesso.
 */
export type ReturnAddress =
  /** Um site (https). */
  | { kind: "web"; label: string }
  /** Um programa neste computador (localhost), como os assistentes de código. */
  | { kind: "local"; label: string }
  /** Uma aplicação instalada que se abre por um endereço próprio (`cursor://…`). */
  | { kind: "app"; label: string }
  /** Sem endereço, mal formado, ou um site sem https: não se aprova. */
  | { kind: "invalid"; label: string | null };

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const NEVER_RETURN_TO = new Set(["javascript:", "data:", "file:", "vbscript:", "blob:", "about:"]);

export function describeReturnAddress(value: unknown): ReturnAddress {
  if (typeof value !== "string" || !value.trim()) return { kind: "invalid", label: null };
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return { kind: "invalid", label: null };
  }
  if (url.username || url.password || NEVER_RETURN_TO.has(url.protocol)) {
    return { kind: "invalid", label: null };
  }
  const web = url.protocol === "https:" || url.protocol === "http:";
  if (web && LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
    return { kind: "local", label: url.host };
  }
  if (url.protocol === "https:" && url.host) return { kind: "web", label: url.host };
  if (web) return { kind: "invalid", label: url.host || null };
  // Esquema próprio de uma aplicação instalada (OAuth 2.1 aceita-os para apps nativas).
  return { kind: "app", label: `${url.protocol}//${url.host}` };
}

export const RETURN_ADDRESS_HINT: Record<ReturnAddress["kind"], string> = {
  web: "Um site. Confirme que é o do assistente que está a ligar.",
  local: "Um programa neste computador.",
  app: "Uma aplicação instalada neste computador.",
  invalid: "Endereço inválido ou sem ligação segura: não é possível aprovar.",
};

/** Data de uma ligação, para a lista das aplicações ligadas. */
export function grantedOn(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString("pt-PT");
}
