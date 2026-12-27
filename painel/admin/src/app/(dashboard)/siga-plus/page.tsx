"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ExternalLink, RefreshCw } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { getAdminAccessToken } from "@/lib/admin-session"
import { ECOSYSTEM_URLS, getSaasApiUrl, getSigaPlusUrl } from "@/lib/ecosystem-urls"
import { fetchSigaPlusHealth, type SigaPlusHealth } from "./health"
import { ModulesPanel } from "./modules-panel"
import { accessOf, isFull, sortSchools, studentLimit, summarize, type SigaPlusSchool } from "./model"

const HOST = new URL(ECOSYSTEM_URLS.plus).host

/**
 * A aplicação SIGA Plus das escolas (repositório SIGA-Plus), gerida a partir daqui: se está no ar,
 * que versão serve, que escolas gravam nela e quantos alunos lhes cabem. Mudar o estado, o plano ou
 * o trial faz-se na página de cada escola, e a aplicação segue-o.
 */
export default function SigaPlusPage() {
  const [health, setHealth] = useState<SigaPlusHealth | null>(null)
  const [schools, setSchools] = useState<SigaPlusSchool[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const loadSchools = useCallback(async () => {
    const token = await getAdminAccessToken()
    const res = await fetch(getSaasApiUrl("/api/saas/tenants"), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    const body = (await res.json().catch(() => ({}))) as { tenants?: SigaPlusSchool[]; error?: string }
    if (!res.ok) throw new Error(body.error || "Não foi possível listar as escolas.")
    setSchools(body.tenants ?? [])
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    await Promise.all([
      fetchSigaPlusHealth(ECOSYSTEM_URLS.plus).then(setHealth),
      loadSchools().catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Falha de rede.")
      }),
    ])
    setLoading(false)
  }, [loadSchools])

  useEffect(() => {
    void load()
  }, [load])

  const totals = useMemo(() => (schools ? summarize(schools) : null), [schools])
  const rows = useMemo(() => sortSchools(schools ?? []), [schools])

  return (
    <div className="flex flex-col gap-4 px-4 lg:px-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Aplicação SIGA Plus</h1>
          <p className="text-muted-foreground">
            Um só endereço para todas as escolas. O que decidir aqui sobre cada escola vale também lá.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
            Actualizar
          </Button>
          <Button size="sm" asChild>
            <a href={getSigaPlusUrl()} target="_blank" rel="noopener noreferrer">
              Abrir aplicação
              <ExternalLink className="size-4" />
            </a>
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
          <div className="min-w-0">
            <CardTitle className="text-base break-words">{HOST}</CardTitle>
            <CardDescription>{health ? healthText(health) : "A confirmar o estado…"}</CardDescription>
          </div>
          {health ? <HealthBadge health={health} /> : null}
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Total label="Escolas" value={totals?.total} />
            <Total label="Gravam" value={totals?.writing} />
            <Total label="Só consulta" value={totals?.readOnly} alert />
            <Total label="No limite de alunos" value={totals?.full} alert />
          </dl>
        </CardContent>
      </Card>

      {error ? (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <ModulesPanel />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Escolas na aplicação</CardTitle>
          <CardDescription>
            Abrir pede uma conta nessa escola. Suspender, reactivar, prolongar o trial e mudar o plano fazem-se em
            Gerir.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {loading ? "A carregar…" : error ? "Sem dados." : "Nenhuma escola registada."}
            </p>
          ) : (
            <ul className="divide-y">
              {rows.map((school) => (
                <SchoolRow key={school.id} school={school} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function healthText(health: SigaPlusHealth) {
  if (health.state === "down") return "Não respondeu. Confirme a ligação e tente actualizar."
  if (health.state === "mute") {
    return "Respondeu, mas não disse a versão: ou é uma versão antiga, ou está com um erro. Abra a aplicação para confirmar."
  }
  if (!health.ready) return "Está no ar, mas sem a chave da base: as escolas não conseguem gravar."
  const when = health.publishedAt
    ? new Date(health.publishedAt).toLocaleString("pt-AO", { dateStyle: "short", timeStyle: "short" })
    : null
  return [health.version && `Versão ${health.version}`, when && `publicada a ${when}`].filter(Boolean).join(", ") || "No ar."
}

function HealthBadge({ health }: { health: SigaPlusHealth }) {
  if (health.state === "down") return <Badge variant="destructive">Sem resposta</Badge>
  if (health.state === "mute") return <Badge variant="outline">Por confirmar</Badge>
  return health.ready ? <Badge variant="secondary">No ar</Badge> : <Badge variant="destructive">Não grava</Badge>
}

function Total({ label, value, alert = false }: { label: string; value?: number; alert?: boolean }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd
        className={`text-2xl font-bold tabular-nums ${alert && value ? "text-amber-600 dark:text-amber-400" : ""}`}
      >
        {value ?? "—"}
      </dd>
    </div>
  )
}

function SchoolRow({ school }: { school: SigaPlusSchool }) {
  const access = accessOf(school)
  const max = studentLimit(school)
  const manage = `/tenants/escola?id=${encodeURIComponent(school.id)}&tab=plano`
  return (
    <li className="grid gap-3 py-3 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1fr)_12rem_9rem_11rem] md:items-center">
      <div className="min-w-0">
        <Link href={manage} className="font-medium break-words hover:underline">
          {school.name}
        </Link>
        <div className="font-mono text-xs text-muted-foreground">{school.slug}</div>
      </div>
      <div className="flex flex-wrap items-center gap-2 md:flex-col md:items-start md:gap-1">
        <Badge variant={access.tone === "warning" ? "destructive" : access.tone === "ok" ? "secondary" : "outline"}>
          {access.label}
        </Badge>
        {access.reason ? <span className="text-xs text-muted-foreground">{access.reason}</span> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm tabular-nums">
        <span>
          {school.active_students_count ?? 0}
          {max ? ` / ${max}` : ""} alunos
        </span>
        {isFull(school) ? <Badge variant="destructive">Limite</Badge> : null}
      </div>
      <div className="flex items-center gap-2 md:justify-end">
        <Button variant="outline" size="sm" asChild>
          <Link href={manage}>Gerir</Link>
        </Button>
        {school.in_siga_plus ? (
          <Button variant="ghost" size="sm" asChild>
            <a
              href={getSigaPlusUrl(school.slug)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Abrir ${school.name} na aplicação`}
            >
              Abrir <ExternalLink className="size-4" />
            </a>
          </Button>
        ) : null}
      </div>
    </li>
  )
}
