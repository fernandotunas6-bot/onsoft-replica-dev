"use client"

import { useCallback, useEffect, useState, type FormEvent } from "react"
import { MessageCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { getAdminAccessToken } from "@/lib/admin-session"
import { ECOSYSTEM_URLS } from "@/lib/ecosystem-urls"
import { CodeForm } from "../code-form"
import { PrintInvoice } from "./invoice-paper"
import { fetchInvoiceSheet, isOpen, kz, monthsLabel, whatsappLink, type Invoice, type InvoiceAction, type InvoiceSheet } from "./invoices"
import { Field, Problem, StateBadge } from "./parts"
import { useInvoiceAction } from "./use-invoice-action"

type Step = "pagar" | "anular" | "fiscal"

/** Uma fatura: como sai no papel, mandá-la à escola, dá-la por paga, anulá-la e guardar o número fiscal. */
export function InvoiceDialog({ id, today, onClose, onChanged }: { id: string; today: string; onClose: () => void; onChanged: () => void }) {
  const [data, setData] = useState<InvoiceSheet | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [step, setStep] = useState<Step | null>(null)
  const load = useCallback(async () => {
    setError(null)
    try {
      setData(await fetchInvoiceSheet(ECOSYSTEM_URLS.plus, await getAdminAccessToken(), id))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha de rede.")
    }
  }, [id])
  useEffect(() => {
    void load()
  }, [load])
  const send = useInvoiceAction(() => {
    setStep(null)
    void load()
    onChanged()
  })
  const f = data?.fatura
  const back = () => {
    setStep(null)
    send.reset()
  }

  return (
    <Dialog open onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent className="max-h-[92dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {f ? `Fatura ${f.numero}` : "Fatura"}
            {f ? <StateBadge state={f.estado} /> : null}
          </DialogTitle>
          <DialogDescription>{f ? `${f.escola} · ${kz(f.total)}` : "A carregar…"}</DialogDescription>
        </DialogHeader>
        <Problem>{error}</Problem>
        {!data || !f ? null : send.pending ? (
          <CodeForm busy={send.busy} onVerified={() => send.pending && void send.run(send.pending)} />
        ) : step ? (
          <StepForm key={step} step={step} f={f} today={today} busy={send.busy} error={send.error} onBack={back} onSend={(a) => void send.run(a)} />
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {isOpen(f) ? (
                <Button size="sm" onClick={() => setStep("pagar")}>
                  Registar pagamento
                </Button>
              ) : null}
              <Button size="sm" variant="outline" asChild>
                <a href={whatsappLink(data.telefone, data.mensagem)} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="size-4" />
                  WhatsApp
                </a>
              </Button>
              {f.anulada ? null : (
                <Button size="sm" variant="outline" onClick={() => setStep("fiscal")}>
                  Número fiscal
                </Button>
              )}
              {isOpen(f) ? (
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setStep("anular")}>
                  Anular
                </Button>
              ) : null}
            </div>
            <PrintInvoice sheet={data.folha} />
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

type StepProps = {
  step: Step
  f: Invoice
  today: string
  busy: boolean
  error: string | null
  onBack: () => void
  onSend: (action: InvoiceAction) => void
}
function StepForm({ step, f, today, busy, error, onBack, onSend }: StepProps) {
  const [date, setDate] = useState(today)
  const [text, setText] = useState(step === "fiscal" ? (f.fiscal ?? "") : "")
  const about = {
    pagar: {
      says: f.meses
        ? `Só depois de o dinheiro ter chegado: a escola fica logo activa por ${monthsLabel(f.meses)}.`
        : "Só depois de o dinheiro ter chegado.",
      label: "Referência",
      max: 80,
      button: "Confirmar pagamento",
    },
    anular: {
      says: "A escola é avisada para não a pagar. O número não volta a servir.",
      label: "Motivo, que a escola vai ler",
      max: 200,
      button: "Anular fatura",
    },
    fiscal: {
      says: "O número que o software certificado pela AGT deu ao documento fiscal. Em branco, retira-se.",
      label: "Número do documento fiscal",
      max: 60,
      button: "Guardar",
    },
  }[step]
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const value = text.trim()
    if (step === "pagar") onSend({ accao: "pagar", fatura: f.id, pago: date, referencia: value })
    else if (step === "anular") onSend({ accao: "anular", fatura: f.id, motivo: value })
    else onSend({ accao: "fiscal", fatura: f.id, numero: value })
  }
  return (
    <form className="grid gap-4" onSubmit={submit}>
      <p className="text-sm text-muted-foreground">{about.says}</p>
      {step === "pagar" ? (
        <Field id="passo-data" label="Data">
          <Input id="passo-data" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      ) : null}
      <Field id="passo-texto" label={about.label}>
        <Input id="passo-texto" maxLength={about.max} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
      </Field>
      <Problem>{error}</Problem>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onBack}>
          Voltar
        </Button>
        <Button
          type="submit"
          variant={step === "anular" ? "destructive" : "default"}
          disabled={busy || (step === "anular" && text.trim().length < 5) || (step === "pagar" && !date)}
        >
          {about.button}
        </Button>
      </DialogFooter>
    </form>
  )
}
