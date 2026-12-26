export interface SigaPlusHealth {
  /** `mute`: respondeu, mas não se lê o quê (uma versão antiga, ou uma página de erro). */
  state: "up" | "mute" | "down"
  /** O servidor tem a chave da base? Sem ela as escolas não gravam. */
  ready: boolean
  version: string | null
  publishedAt: string | null
}

type Answer = { ok?: boolean; validacao?: boolean; versao?: string | null; publicada?: string | null }

/** Estado público da aplicação SIGA Plus (`GET /api/saude`): sem sessão e sem dados de escolas. */
export async function fetchSigaPlusHealth(origin: string): Promise<SigaPlusHealth> {
  const url = `${origin}/api/saude`
  const ask = (mode: RequestMode) =>
    fetch(url, { mode, cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(10_000) })
  try {
    const res = await ask("cors")
    const body = (await res.json()) as Answer
    return {
      state: res.ok && body.ok === true ? "up" : "down",
      ready: body.validacao === true,
      version: body.versao ?? null,
      publishedAt: body.publicada ?? null,
    }
  } catch {
    const answered = await ask("no-cors").then(() => true, () => false)
    return { state: answered ? "mute" : "down", ready: false, version: null, publishedAt: null }
  }
}
