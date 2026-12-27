/**
 * As rotas do servidor da aplicação SIGA Plus que são da equipa do SIGA (`/api/plataforma/…`, repositório
 * SIGA-Plus). O ADMIN chama-as com a sessão da pessoa: a regra é uma só e está nesse servidor.
 *
 * Sem imports com alias: os testes da raiz importam estes ficheiros directamente.
 */

/** `code` diz o que fazer: `exige_*` pede o código da verificação. `fields`: o que está mal em cada campo. */
export class PlatformError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message)
  }
}
export const needsCode = (error: unknown) => error instanceof PlatformError && error.code.startsWith("exige_")

type Refusal = { error?: string; mensagem?: string; campos?: Record<string, string> }

export async function callPlatform<T>(origin: string, route: string, token: string | undefined, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${origin}/api/plataforma/${route}`, {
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
    throw new PlatformError("A aplicação SIGA Plus não respondeu. Confirme a ligação e tente outra vez.", "sem_resposta")
  }
  const answer = (await res.json().catch(() => null)) as (T & Refusal) | null
  if (!res.ok || !answer) {
    throw new PlatformError(
      answer?.mensagem || "Não foi possível concluir. Tente outra vez.",
      answer?.error || `http_${res.status}`,
      answer?.campos,
    )
  }
  return answer
}
