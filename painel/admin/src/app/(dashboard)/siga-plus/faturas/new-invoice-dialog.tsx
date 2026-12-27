"use client"

import { useCallback, useEffect, useState, type FormEvent } from "react"
import { Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { getAdminAccessToken } from "@/lib/admin-session"
import { ECOSYSTEM_URLS } from "@/lib/ecosystem-urls"
import { CodeForm } from "../code-form"
import {
  EMPTY_LINE,
  MAX_LINES,
  MONTHS,
  fetchSchoolInvoices,
  kz,
  monthsLabel,
  newForm,
  planLine,
  previewOf,
  requestOf,
  type InvoiceForm,
  type SchoolInvoices,
} from "./invoices"
import { IssuerDialog } from "./issuer-dialog"
import { Field, Problem, SELECT_CLASS } from "./parts"
import { useInvoiceAction } from "./use-invoice-action"

type Props = {
  /** De quem é; sem ela, escolhe-se em `schools`. */
  conta?: string
  schools: { conta: string; nome: string }[]
  onClose: () => void
  onIssued: (id: string) => void
}

/** Uma fatura nova para uma escola: do plano dela, ou de outro serviço. */
export function NewInvoiceDialog({ conta: given, schools, onClose, onIssued }: Props) {
  const [conta, setConta] = useState(given ?? "")
  const [data, setData] = useState<SchoolInvoices | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    if (!conta) return
    setError(null)
    try {
      setData(await fetchSchoolInvoices(ECOSYSTEM_URLS.plus, await getAdminAccessToken(), conta))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de rede.")
    }
  }, [conta])
  useEffect(() => {
    void load()
  }, [load])

  if (data && !data.emitente) return <IssuerDialog issuer={null} onClose={onClose} onSaved={() => void load()} />
  return (
    <Dialog open onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Nova fatura</DialogTitle>
          <DialogDescription>{data?.nova.nome ?? "Escolha a escola a quem se passa."}</DialogDescription>
        </DialogHeader>
        {given ? null : (
          <Field id="fatura-escola" label="Escola">
            <select
              id="fatura-escola"
              className={SELECT_CLASS}
              value={conta}
              onChange={(e) => {
                setData(null)
                setConta(e.target.value)
              }}
            >
              <option value="">Escolha…</option>
              {schools.map((s) => (
                <option key={s.conta} value={s.conta}>
                  {s.nome}
                </option>
              ))}
            </select>
          </Field>
        )}
        {error ? (
          <div className="grid gap-3">
            <Problem>{error}</Problem>
            <Button variant="outline" size="sm" className="w-fit" onClick={() => void load()}>
              Tentar outra vez
            </Button>
          </div>
        ) : data ? (
          <InvoiceFields key={conta} conta={conta} data={data} onIssued={onIssued} />
        ) : conta ? (
          <p className="text-sm text-muted-foreground">A carregar…</p>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function InvoiceFields({ conta, data, onIssued }: { conta: string; data: SchoolInvoices; onIssued: (id: string) => void }) {
  const [form, setForm] = useState(() => newForm(data.nova))
  const send = useInvoiceAction((answer) => answer.id && onIssued(answer.id))
  const set = (patch: Partial<InvoiceForm>) => setForm((f) => ({ ...f, ...patch }))
  // A primeira linha segue o plano e o tempo; as outras são de quem as escreveu.
  const setPlan = (patch: Partial<InvoiceForm>) =>
    setForm((f) => {
      const next = { ...f, ...patch }
      return { ...next, linhas: [planLine(data.nova, next.plano, next.meses), ...f.linhas.slice(1)] }
    })
  const setKind = (doPlano: boolean) =>
    set({ doPlano, linhas: [doPlano ? planLine(data.nova, form.plano, form.meses) : EMPTY_LINE] })
  const setLine = (at: number, patch: Partial<InvoiceForm["linhas"][number]>) =>
    set({ linhas: form.linhas.map((l, i) => (i === at ? { ...l, ...patch } : l)) })
  const setClient = (key: keyof InvoiceForm["cliente"]) => (e: { target: { value: string } }) =>
    set({ cliente: { ...form.cliente, [key]: e.target.value } })
  const total = previewOf(form, data.emitente?.taxa ?? 0)

  if (send.pending) return <CodeForm busy={send.busy} onVerified={() => send.pending && void send.run(send.pending)} />
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void send.run(requestOf(conta, form))
  }
  return (
    <form className="grid gap-5" onSubmit={submit} noValidate>
      <div role="radiogroup" aria-label="O que se cobra" className="flex flex-wrap gap-2">
        {[true, false].map((doPlano) => (
          <Button
            key={String(doPlano)}
            type="button"
            size="sm"
            role="radio"
            aria-checked={form.doPlano === doPlano}
            variant={form.doPlano === doPlano ? "default" : "outline"}
            onClick={() => setKind(doPlano)}
          >
            {doPlano ? "O plano" : "Outro serviço"}
          </Button>
        ))}
      </div>

      {form.doPlano ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Field id="fatura-plano" label="Plano" className="max-sm:col-span-2">
            <select id="fatura-plano" className={SELECT_CLASS} value={form.plano} onChange={(e) => setPlan({ plano: e.target.value })}>
              {data.nova.planos.map((p) => (
                <option key={p.codigo} value={p.codigo}>
                  {p.nome}
                </option>
              ))}
            </select>
          </Field>
          <Field id="fatura-meses" label="Tempo">
            <select
              id="fatura-meses"
              className={SELECT_CLASS}
              value={form.meses}
              onChange={(e) => setPlan({ meses: Number(e.target.value) })}
            >
              {MONTHS.map((n) => (
                <option key={n} value={n}>
                  {monthsLabel(n)}
                </option>
              ))}
            </select>
          </Field>
          <Field id="fatura-de" label="Começa em">
            <Input id="fatura-de" type="date" value={form.de} onChange={(e) => set({ de: e.target.value })} />
          </Field>
        </div>
      ) : null}

      <fieldset className="grid gap-3">
        <legend className="mb-2 text-sm font-medium">Linhas</legend>
        {form.linhas.map((l, i) => (
          <div
            key={i}
            className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.25rem] items-center gap-2 border-b pb-3 sm:grid-cols-[minmax(0,1fr)_4.5rem_9rem_2.25rem] sm:border-0 sm:pb-0"
          >
            <Input
              aria-label={`Descrição da linha ${i + 1}`}
              placeholder="Ex.: formação da equipa"
              className="max-sm:col-span-3"
              maxLength={160}
              value={l.descricao}
              onChange={(e) => setLine(i, { descricao: e.target.value })}
            />
            <Input
              aria-label={`Quantidade da linha ${i + 1}`}
              inputMode="numeric"
              maxLength={6}
              value={l.quantidade}
              onChange={(e) => setLine(i, { quantidade: e.target.value.replace(/\D/g, "") })}
            />
            <Input
              aria-label={`Preço da linha ${i + 1}, em kwanzas`}
              placeholder="Preço (Kz)"
              inputMode="decimal"
              className="text-right tabular-nums"
              maxLength={16}
              value={l.preco}
              onChange={(e) => setLine(i, { preco: e.target.value.replace(/[^\d\s.,]/g, "") })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={form.linhas.length === 1}
              aria-label={`Tirar a linha ${i + 1}`}
              onClick={() => set({ linhas: form.linhas.filter((_, k) => k !== i) })}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
        {send.fields.linhas ? <p className="text-xs text-destructive">{send.fields.linhas}</p> : null}
        {form.linhas.length < MAX_LINES ? (
          <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => set({ linhas: [...form.linhas, EMPTY_LINE] })}>
            <Plus className="size-4" />
            Juntar linha
          </Button>
        ) : null}
      </fieldset>

      <div className="grid grid-cols-2 gap-4">
        <Field id="fatura-desconto" label="Desconto (Kz)" error={send.fields.desconto}>
          <Input
            id="fatura-desconto"
            inputMode="decimal"
            maxLength={16}
            value={form.desconto}
            onChange={(e) => set({ desconto: e.target.value.replace(/[^\d\s.,]/g, "") })}
          />
        </Field>
        <Field id="fatura-vence" label="Pagar até" error={send.fields.vence}>
          <Input id="fatura-vence" type="date" min={data.hoje} value={form.vence} onChange={(e) => set({ vence: e.target.value })} />
        </Field>
        <Field id="fatura-nota" label="Nota na fatura" className="col-span-2">
          <Input id="fatura-nota" maxLength={240} value={form.nota} onChange={(e) => set({ nota: e.target.value })} />
        </Field>
      </div>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-medium">Em nome de</legend>
        <Field id="fatura-nome" label="Nome" error={send.fields.cliente}>
          <Input id="fatura-nome" maxLength={160} value={form.cliente.nome} onChange={setClient("nome")} />
        </Field>
        <Field id="fatura-nif" label="NIF" error={send.fields.nif}>
          <Input id="fatura-nif" maxLength={20} value={form.cliente.nif} onChange={setClient("nif")} />
        </Field>
        <Field id="fatura-morada" label="Morada">
          <Input id="fatura-morada" maxLength={200} value={form.cliente.morada} onChange={setClient("morada")} />
        </Field>
        <Field id="fatura-email" label="E-mail" error={send.fields.email}>
          <Input id="fatura-email" type="email" maxLength={120} value={form.cliente.email} onChange={setClient("email")} />
        </Field>
      </fieldset>

      <Problem>{send.error}</Problem>
      <DialogFooter className="items-center sm:justify-between">
        <p aria-live="polite" className="text-sm text-muted-foreground">
          Total <strong className="text-lg text-foreground tabular-nums">{total ? kz(total.total) : "—"}</strong>
          {total?.iva ? <span className="block text-xs">com {kz(total.iva)} de IVA</span> : null}
        </p>
        <Button type="submit" disabled={send.busy || !total}>
          {send.busy ? "A emitir…" : "Emitir fatura"}
        </Button>
      </DialogFooter>
    </form>
  )
}
