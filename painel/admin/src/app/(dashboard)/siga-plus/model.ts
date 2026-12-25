/**
 * O que o ADMIN mostra da aplicação SIGA Plus. A regra de quem grava é do servidor
 * (`access_block` em GET /api/saas/tenants, `getTenantAccessBlock`), a mesma que a aplicação segue.
 */
export interface SigaPlusSchool {
  id: string
  name: string
  slug: string
  /** Escola que se abre na aplicação; `null` sem escola associada ou arquivada. */
  school_id?: string | null
  access_block?: string | null
  trial_ends_at?: string | null
  active_students_count?: number
  max_students?: number | null
  plans?: { name?: string; max_students?: number | null } | null
}

const REASON: Record<string, string> = {
  suspended: "Suspensa",
  past_due: "Pagamento em atraso",
  trial_expired: "Trial terminado",
  cancelled: "Assinatura cancelada",
}

export type SchoolAccess = { tone: "ok" | "warning" | "off"; label: string; reason: string | null }

export function accessOf(school: SigaPlusSchool): SchoolAccess {
  if (!school.school_id) return { tone: "off", label: "Não abre", reason: "Sem escola activa associada" }
  if (school.access_block) {
    return { tone: "warning", label: "Só consulta", reason: REASON[school.access_block] ?? "Bloqueada" }
  }
  return { tone: "ok", label: "Grava", reason: null }
}

/** O limite dado à escola vale antes do limite do plano; zero ou nada é sem limite. */
export function studentLimit(school: SigaPlusSchool): number | null {
  const max = Number(school.max_students ?? school.plans?.max_students ?? 0)
  return max > 0 ? max : null
}

export function isFull(school: SigaPlusSchool): boolean {
  const max = studentLimit(school)
  return max !== null && (school.active_students_count ?? 0) >= max
}

export function summarize(schools: SigaPlusSchool[]) {
  const count = (tone: SchoolAccess["tone"]) => schools.filter((s) => accessOf(s).tone === tone).length
  return { total: schools.length, writing: count("ok"), readOnly: count("warning"), full: schools.filter(isFull).length }
}

/** Primeiro as que pedem atenção: só consulta, depois as cheias; o resto por nome. */
export function sortSchools(schools: SigaPlusSchool[]): SigaPlusSchool[] {
  const weight = (s: SigaPlusSchool) => (accessOf(s).tone === "warning" ? 0 : isFull(s) ? 1 : 2)
  return [...schools].sort((a, b) => weight(a) - weight(b) || a.name.localeCompare(b.name, "pt"))
}
