"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Building2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { getAdminAccessToken } from "@/lib/admin-session"
import { ECOSYSTEM_URLS } from "@/lib/ecosystem-urls"
import { InvoiceDialog } from "./invoice-dialog"
import { FILTERS, day, fetchInvoices, fetchSchoolInvoices, kz, matches, totalsOf, type FilterId, type InvoicesOverview } from "./invoices"
import { IssuerDialog } from "./issuer-dialog"
import { NewInvoiceDialog } from "./new-invoice-dialog"
import { Problem, StateBadge } from "./parts"

/** As faturas dos contratos: de todas as escolas, ou com `conta` só as de uma (separador «Cobrança» da página dela). */
export function InvoicesPanel({ conta }: { conta?: string }) {
  const [data, setData] = useState<InvoicesOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<FilterId>(conta ? "todas" : "abertas")
  const [search, setSearch] = useState("")
  const [open, setOpen] = useState<string | null>(null)
  const [dialog, setDialog] = useState<"nova" | "emitente" | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const token = await getAdminAccessToken()
      setData(await (conta ? fetchSchoolInvoices(ECOSYSTEM_URLS.plus, token, conta) : fetchInvoices(ECOSYSTEM_URLS.plus, token)))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de rede.")
    }
  }, [conta])
  useEffect(() => {
    void load()
  }, [load])

  const all = useMemo(() => data?.faturas ?? [], [data])
  const is = FILTERS.find((f) => f.id === filter)?.is
  const rows = useMemo(() => all.filter((f) => is?.(f) && matches(f, search)), [all, is, search])
  const year = data?.hoje.slice(0, 4) ?? ""
  const totals = totalsOf(all, year)

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle className="text-base">Faturas do contrato</CardTitle>
          <CardDescription>
            Notas de cobrança do SIGA, em A4 e em rolo de 88, 80, 58 e 50 mm. O documento fiscal emite-se no software
            certificado.
          </CardDescription>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!data} onClick={() => setDialog("emitente")}>
            <Building2 className="size-4" />
            Quem emite
          </Button>
          <Button size="sm" disabled={!data} onClick={() => setDialog("nova")}>
            <Plus className="size-4" />
            Nova fatura
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <div className="grid gap-3">
            <Problem>{error}</Problem>
            <Button variant="outline" size="sm" className="w-fit" onClick={() => void load()}>
              Tentar outra vez
            </Button>
          </div>
        ) : null}
        {all.length && !conta ? (
          <dl className="grid gap-4 sm:grid-cols-3">
            {[
              { label: "Por receber", value: totals.due },
              { label: "Fora do prazo", value: totals.late, alert: true },
              { label: `Faturado em ${year}`, value: totals.year },
            ].map((t) => (
              <div key={t.label}>
                <dt className="text-sm text-muted-foreground">{t.label}</dt>
                <dd className={`text-xl font-semibold tabular-nums ${t.alert && t.value ? "text-destructive" : ""}`}>{kz(t.value)}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        {all.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <div role="radiogroup" aria-label="Que faturas" className="flex flex-wrap gap-2">
              {FILTERS.map((f) => (
                <Button
                  key={f.id}
                  size="sm"
                  role="radio"
                  aria-checked={filter === f.id}
                  variant={filter === f.id ? "secondary" : "ghost"}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                  {f.id === "todas" ? null : <span className="text-muted-foreground">{all.filter(f.is).length}</span>}
                </Button>
              ))}
            </div>
            {all.length > 8 ? (
              <Input
                aria-label="Procurar fatura"
                placeholder="Procurar número ou escola"
                className="sm:ml-auto sm:max-w-60"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            ) : null}
          </div>
        ) : null}
        {!data ? (
          error ? null : <p className="text-sm text-muted-foreground">A carregar…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {all.length ? "Nenhuma fatura aqui." : "Ainda sem faturas. A escola recebe um aviso com cada uma e vê-a na Assinatura dela."}
          </p>
        ) : (
          <ul className="divide-y">
            {rows.map((f) => (
              <li key={f.id}>
                <button
                  type="button"
                  onClick={() => setOpen(f.id)}
                  className="flex min-h-11 w-full items-center justify-between gap-3 py-2.5 text-left text-sm hover:text-primary"
                >
                  <span className="min-w-0">
                    <span className="block font-medium break-words">{conta ? f.numero : f.escola}</span>
                    <span className="block text-muted-foreground tabular-nums">
                      {conta ? "" : `${f.numero} · `}
                      {f.paga ? `paga a ${day(f.paga.em)}` : f.anulada ? `anulada a ${day(f.anulada.em)}` : `até ${day(f.vence)}`}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
                    <span className="font-medium tabular-nums">{kz(f.total)}</span>
                    <StateBadge state={f.estado} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      {open && data ? <InvoiceDialog key={open} id={open} today={data.hoje} onClose={() => setOpen(null)} onChanged={() => void load()} /> : null}
      {dialog === "nova" && data ? (
        <NewInvoiceDialog
          conta={conta}
          schools={data.escolas ?? []}
          onClose={() => {
            setDialog(null)
            void load()
          }}
          onIssued={(id) => {
            setDialog(null)
            setOpen(id)
            void load()
          }}
        />
      ) : null}
      {dialog === "emitente" && data ? (
        <IssuerDialog
          issuer={data.emitente}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null)
            void load()
          }}
        />
      ) : null}
    </Card>
  )
}
