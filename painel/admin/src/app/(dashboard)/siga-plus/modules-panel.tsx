"use client"

import { useCallback, useEffect, useState, type FormEvent } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { getAdminAccessToken } from "@/lib/admin-session"
import { ECOSYSTEM_URLS } from "@/lib/ecosystem-urls"
import { createClient } from "@/lib/supabase/client"
import {
  describe,
  fetchModules,
  formOf,
  needsCode,
  needsConfirmation,
  readForm,
  saveRule,
  type ModuleRule,
  type ModulesOverview,
  type PlatformModule,
  type RuleBody,
  type RuleId,
  type SchoolModules,
} from "./modules"

const TONE: Record<RuleId, "secondary" | "outline" | "destructive" | "default"> = {
  livre: "secondary",
  obrigatorio: "default",
  consulta: "outline",
  fechado: "destructive",
}

type Editing = { module: PlatformModule; school?: SchoolModules; now: ModuleRule; proposed?: RuleId }

/**
 * Que módulos cada escola pode ter na aplicação SIGA Plus: a regra de todas, a de uma escola e os pedidos.
 * Com `conta`, é só a dessa escola (separador «Módulos» da página dela).
 */
export function ModulesPanel({ conta }: { conta?: string }) {
  const [data, setData] = useState<ModulesOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picked, setPicked] = useState("")
  const [editing, setEditing] = useState<Editing | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setData(await fetchModules(ECOSYSTEM_URLS.plus, await getAdminAccessToken()))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de rede.")
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const target = conta ?? picked
  const school = data?.escolas.find((s) => s.conta === target)
  const requests = (data?.escolas ?? []).flatMap((s) => (conta && s.conta !== conta ? [] : s.pedidos.map((p) => ({ ...p, school: s }))))
  const nameOf = (id: RuleId) => data?.regras.find((r) => r.id === id)?.nome ?? id
  const open = (codigo: string, to: SchoolModules | undefined, proposed?: RuleId) => {
    const found = data?.modulos.find((m) => m.codigo === codigo)
    if (found) setEditing({ module: found, school: to, now: to?.modulos[codigo] ?? found, proposed })
  }

  return (
    <Card id="modulos">
      <CardHeader>
        <CardTitle className="text-base">Módulos</CardTitle>
        <CardDescription>
          {conta
            ? "O que esta escola pode usar. Sem regra própria, vale a de todas."
            : "O que as escolas podem usar. A regra de todas vale também para as escolas que vierem; cada uma pode ter a sua."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Tentar outra vez
            </Button>
          </div>
        ) : null}
        {requests.length ? (
          <ul className="divide-y rounded-md border">
            {requests.map((r) => (
              <li key={`${r.school.conta}:${r.modulo}`} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">
                    {conta ? `Pede «${r.nome}»` : `${r.school.nome} pede «${r.nome}»`}
                  </span>
                  {r.nota ? <span className="block text-muted-foreground break-words">{r.nota}</span> : null}
                </span>
                <Button size="sm" onClick={() => open(r.modulo, r.school, "livre")}>
                  Responder
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        {!conta && data ? (
          <div className="grid gap-2 sm:max-w-sm">
            <Label htmlFor="modulos-escola">Regra de</Label>
            <select
              id="modulos-escola"
              value={picked}
              onChange={(e) => setPicked(e.target.value)}
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs dark:bg-input/30"
            >
              <option value="">Todas as escolas</option>
              {data.escolas.map((s) => (
                <option key={s.conta} value={s.conta}>
                  {s.nome}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {!data ? (
          error ? null : <p className="text-sm text-muted-foreground">A carregar…</p>
        ) : conta && !school ? (
          <p className="text-sm text-muted-foreground">Esta conta ainda não tem escola na aplicação.</p>
        ) : (
          <ul className="divide-y">
            {data.modulos.map((m) => (
              <li key={m.codigo}>
                <button
                  type="button"
                  onClick={() => open(m.codigo, school)}
                  className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left text-sm hover:text-primary"
                >
                  <span className="min-w-0">
                    <span className="block font-medium break-words">{m.nome}</span>
                    <span className="block text-muted-foreground">{describe(m, school)}</span>
                  </span>
                  <Badge variant={TONE[(school?.modulos[m.codigo] ?? m).regra]}>
                    {nameOf((school?.modulos[m.codigo] ?? m).regra)}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {editing && data ? (
        <RuleDialog
          key={`${editing.school?.conta}:${editing.module.codigo}`}
          {...editing}
          rules={data.regras}
          today={data.hoje}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            void load()
          }}
        />
      ) : null}
    </Card>
  )
}

/** O que o servidor pediu antes de gravar: confirmar os módulos que vão atrás, ou o código da verificação. */
type Pending = { rule: RuleBody; com?: true; ask: "confirm" | "code"; text: string }

function RuleDialog({
  module: m,
  school,
  now,
  proposed,
  rules,
  today,
  onClose,
  onSaved,
}: Editing & { rules: ModulesOverview["regras"]; today: string; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState(() => formOf(m, now, proposed))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [code, setCode] = useState("")
  const read = readForm(m, form, today)
  const problem = "error" in read ? read.error : null

  const send = async (rule: RuleBody, com?: true) => {
    setBusy(true)
    setError(null)
    try {
      await saveRule(ECOSYSTEM_URLS.plus, await getAdminAccessToken(), {
        ...rule,
        modulo: m.codigo,
        conta: school?.conta ?? null,
        ...(com ? { com } : {}),
      })
      onSaved()
    } catch (err) {
      const text = err instanceof Error ? err.message : "Falha de rede."
      if (needsConfirmation(err)) setPending({ rule, ask: "confirm", text })
      else if (needsCode(err)) setPending({ rule, com, ask: "code", text })
      else {
        setPending(null)
        setError(text)
      }
    } finally {
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if ("body" in read) void send(read.body)
  }
  const verify = async (e: FormEvent) => {
    e.preventDefault()
    if (!pending) return
    setBusy(true)
    setError(null)
    const { mfa } = createClient().auth
    const { data } = await mfa.listFactors()
    const factor = data?.totp?.find((f) => f.status === "verified")
    const failed = factor ? (await mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() })).error : new Error("Sem autenticador.")
    setBusy(false)
    setCode("")
    if (failed) setError(factor ? "O código não está certo. Espere pelo seguinte e tente outra vez." : "Esta conta não tem um autenticador confirmado.")
    else await send(pending.rule, pending.com)
  }

  return (
    <Dialog open onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{m.nome}</DialogTitle>
          <DialogDescription>
            {pending ? pending.text : school ? `Em «${school.nome}».` : "Em todas as escolas que não tenham regra própria."}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {pending?.ask === "confirm" ? (
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)} disabled={busy}>
              Voltar
            </Button>
            <Button onClick={() => void send(pending.rule, true)} disabled={busy}>
              Mudar todos
            </Button>
          </DialogFooter>
        ) : pending ? (
          <form className="space-y-4" onSubmit={(e) => void verify(e)}>
            <div className="grid gap-2">
              <Label htmlFor="modulos-codigo">Código da aplicação de autenticação</Label>
              <Input
                id="modulos-codigo"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                autoFocus
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy || code.length !== 6}>
                Confirmar
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form className="space-y-4" onSubmit={submit}>
            <fieldset className="space-y-2">
              <legend className="sr-only">O que a escola pode fazer</legend>
              {rules.map((r) => (
                <label
                  key={r.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm ${form.regra === r.id ? "border-primary bg-primary/5" : ""}`}
                >
                  <input
                    type="radio"
                    name="regra"
                    value={r.id}
                    checked={form.regra === r.id}
                    onChange={() => setForm({ ...form, regra: r.id })}
                    className="mt-1 accent-primary"
                  />
                  <span>
                    <span className="block font-medium">{r.nome}</span>
                    <span className="block text-muted-foreground">{r.diz}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {m.ajusta.map((a) => (
              <div key={a.c} className="grid gap-2">
                <Label htmlFor={`ajuste-${a.c}`}>{a.nome}</Label>
                <Input
                  id={`ajuste-${a.c}`}
                  inputMode="numeric"
                  className="w-32"
                  placeholder={String(a.omissao)}
                  value={form.ajustes[a.c] ?? ""}
                  onChange={(e) => setForm({ ...form, ajustes: { ...form.ajustes, [a.c]: e.target.value.replace(/\D/g, "") } })}
                />
              </div>
            ))}
            <div className="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <div className="grid gap-2">
                <Label htmlFor="regra-ate">Até (se tiver fim)</Label>
                <Input id="regra-ate" type="date" min={today} value={form.ate} onChange={(e) => setForm({ ...form, ate: e.target.value })} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="regra-nota">Nota para a escola</Label>
                <Input id="regra-nota" maxLength={200} value={form.nota} onChange={(e) => setForm({ ...form, nota: e.target.value })} />
              </div>
            </div>
            {problem ? <p className="text-sm text-destructive">{problem}</p> : null}
            <DialogFooter>
              {school && now.origem === "escola" ? (
                <Button type="button" variant="outline" disabled={busy} onClick={() => void send({ regra: null })}>
                  Seguir a regra de todas
                </Button>
              ) : null}
              <Button type="submit" disabled={busy || !!problem}>
                Guardar
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
