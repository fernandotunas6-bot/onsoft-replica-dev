/**
 * Os módulos que cada escola pode ter na aplicação SIGA Plus. A regra é uma só e está no servidor dessa
 * aplicação (`/api/plataforma/modulos`, repositório SIGA-Plus): o ADMIN chama a mesma rota, com a sessão da
 * pessoa, em vez de ter aqui uma cópia que um dia deixasse de concordar.
 *
 * Sem imports com alias: os testes da raiz importam este ficheiro directamente.
 */

export type RuleId = "livre" | "obrigatorio" | "consulta" | "fechado"

export interface ModuleRule {
  regra: RuleId
  ate: string | null
  nota: string | null
  /** De onde vem: a regra desta escola, a de todas, ou nenhuma. */
  origem: "escola" | "todas" | null
  ajustes: Record<string, number>
}
export interface Setting {
  c: string
  nome: string
  de: number
  ate: number
  omissao: number
}
export interface PlatformModule extends ModuleRule {
  codigo: string
  nome: string
  diz: string
  ajusta: Setting[]
  ligadas: number
  excepcoes: number
}
export interface ModuleRequest {
  modulo: string
  nome: string
  nota: string | null
  em: string
}
export interface SchoolModules {
  /** O id da conta (`tenants.id`), o mesmo do resto do ADMIN. */
  conta: string
  nome: string
  pedidos: ModuleRequest[]
  modulos: Record<string, ModuleRule & { ligado: boolean }>
}
export interface ModulesOverview {
  hoje: string
  modulos: PlatformModule[]
  escolas: SchoolModules[]
  regras: { id: RuleId; nome: string; diz: string }[]
}
export interface RuleForm {
  regra: RuleId
  ate: string
  nota: string
  ajustes: Record<string, string>
}
export type RuleBody =
  | { regra: null }
  | { regra: RuleId; ate?: string; nota?: string; ajustes?: Record<string, number> }

/** `code` diz o que fazer: `dependentes` pede para confirmar, `exige_*` pede o código da verificação. */
export class ModulesError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message)
  }
}
export const needsConfirmation = (error: unknown) => error instanceof ModulesError && error.code === "dependentes"
export const needsCode = (error: unknown) => error instanceof ModulesError && error.code.startsWith("exige_")

async function call<T>(origin: string, token: string | undefined, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${origin}/api/plataforma/modulos`, {
      method: body ? "POST" : "GET",
      cache: "no-store",
      credentials: "omit",
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    // Uma versão da aplicação anterior a esta rota também cai aqui: não deixa o ADMIN ler a resposta.
    throw new ModulesError("A aplicação SIGA Plus não respondeu. Confirme a ligação e tente outra vez.", "sem_resposta")
  }
  const answer = (await res.json().catch(() => null)) as (T & { error?: string; mensagem?: string }) | null
  if (!res.ok || !answer) {
    throw new ModulesError(answer?.mensagem || "Não foi possível concluir. Tente outra vez.", answer?.error || `http_${res.status}`)
  }
  return answer
}

export const fetchModules = (origin: string, token?: string) => call<ModulesOverview>(origin, token)

/** `conta` a `null` muda a regra de todas as escolas; `com` confirma os módulos que vão atrás. */
export const saveRule = (
  origin: string,
  token: string | undefined,
  rule: RuleBody & { modulo: string; conta: string | null; com?: true },
) => call<{ ok: true; tambem: string[] }>(origin, token, rule)

export function formOf(module: PlatformModule, now: ModuleRule, proposed?: RuleId): RuleForm {
  return {
    regra: proposed ?? now.regra,
    ate: proposed ? "" : (now.ate ?? ""),
    nota: proposed ? "" : (now.nota ?? ""),
    ajustes: Object.fromEntries(module.ajusta.map((a) => [a.c, String(now.ajustes[a.c] ?? "")])),
  }
}

/** O que está mal no formulário, ou o pedido pronto a enviar. O servidor confirma tudo outra vez. */
export function readForm(module: PlatformModule, form: RuleForm, today: string): { error: string } | { body: RuleBody } {
  if (form.ate && form.ate < today) return { error: "A data em que a regra acaba já passou." }
  const ajustes: Record<string, number> = {}
  for (const a of module.ajusta) {
    const text = (form.ajustes[a.c] ?? "").trim()
    if (!text) continue
    const value = Number(text)
    if (!Number.isInteger(value) || value < a.de || value > a.ate) return { error: `${a.nome}: entre ${a.de} e ${a.ate}.` }
    ajustes[a.c] = value
  }
  const nota = form.nota.replace(/\s+/g, " ").trim()
  return {
    body: {
      regra: form.regra,
      ...(form.ate ? { ate: form.ate } : {}),
      ...(nota ? { nota } : {}),
      ...(Object.keys(ajustes).length ? { ajustes } : {}),
    },
  }
}

const day = (iso: string) => iso.split("-").reverse().join("/")
/** A linha por baixo do nome: numa escola, como está nela; em todas, em quantas está. */
export function describe(module: PlatformModule, school?: SchoolModules): string {
  const now = school ? school.modulos[module.codigo] : module
  const until = now?.ate ? `até ${day(now.ate)}` : null
  const parts = school
    ? [school.modulos[module.codigo]?.ligado ? "Ligado" : "Desligado", now?.origem === "escola" ? "regra só desta escola" : null, until]
    : [
        module.ligadas === 1 ? "Ligado em 1 escola" : `Ligado em ${module.ligadas} escolas`,
        module.excepcoes ? `${module.excepcoes} com regra própria` : null,
        until,
      ]
  return parts.filter(Boolean).join(" · ")
}
