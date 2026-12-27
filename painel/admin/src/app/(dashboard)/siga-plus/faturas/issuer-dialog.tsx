"use client"

import { useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { CodeForm } from "../code-form"
import type { Issuer } from "./invoices"
import { Field, Problem, SELECT_CLASS } from "./parts"
import { useInvoiceAction } from "./use-invoice-action"

const FIELDS: { key: keyof Issuer; label: string; max: number; wide?: boolean; type?: string; hint?: string }[] = [
  { key: "nome", label: "Nome da empresa", max: 120, wide: true },
  { key: "nif", label: "NIF", max: 20 },
  { key: "telefone", label: "Telefone", max: 40, type: "tel" },
  { key: "morada", label: "Morada", max: 200, wide: true },
  { key: "email", label: "E-mail", max: 120, type: "email" },
  { key: "banco", label: "Banco", max: 60 },
  { key: "iban", label: "IBAN", max: 40, wide: true },
  { key: "titular", label: "Titular da conta", max: 120, wide: true, hint: "Se não for a empresa." },
]
const VAT = [
  ["0", "Não juntar IVA"],
  ["7", "Juntar 7%"],
  ["14", "Juntar 14%"],
]
const textOf = (value: unknown) => (value == null ? "" : String(value))

/** Quem emite as faturas: a empresa e a conta onde recebe. Vale para as próximas; as que já saíram ficam como estão. */
export function IssuerDialog({ issuer, onClose, onSaved }: { issuer: Issuer | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(FIELDS.map(({ key }) => [key, textOf(issuer?.[key])])),
    taxa: textOf(issuer?.taxa ?? 0),
    prazo: textOf(issuer?.prazo ?? 8),
    nota: textOf(issuer?.nota),
  }))
  const save = useInvoiceAction(onSaved)
  const bind = (key: string) => ({
    id: `emitente-${key}`,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void save.run({ accao: "emitente", ...form })
  }
  return (
    <Dialog open onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Quem emite</DialogTitle>
          <DialogDescription>
            {issuer
              ? "A empresa e a conta que aparecem nas faturas. As que já saíram ficam como estão."
              : "Antes da primeira fatura, escreva a empresa e a conta que aparecem nelas."}
          </DialogDescription>
        </DialogHeader>
        {save.pending ? (
          <CodeForm busy={save.busy} onVerified={() => save.pending && void save.run(save.pending)} />
        ) : (
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={submit} noValidate>
            {FIELDS.map((f) => (
              <Field
                key={f.key}
                id={`emitente-${f.key}`}
                label={f.label}
                hint={f.hint}
                error={save.fields[f.key]}
                className={f.wide ? "sm:col-span-2" : ""}
              >
                <Input {...bind(f.key)} type={f.type ?? "text"} maxLength={f.max} />
              </Field>
            ))}
            <Field id="emitente-taxa" label="IVA" error={save.fields.taxa}>
              <select {...bind("taxa")} className={SELECT_CLASS}>
                {VAT.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field id="emitente-prazo" label="Dias para pagar" error={save.fields.prazo}>
              <Input {...bind("prazo")} inputMode="numeric" maxLength={2} />
            </Field>
            <Field id="emitente-nota" label="Frase no fim de cada fatura" className="sm:col-span-2">
              <Input {...bind("nota")} maxLength={240} />
            </Field>
            <div className="grid gap-4 sm:col-span-2">
              <Problem>{save.error}</Problem>
              <DialogFooter>
                <Button type="submit" disabled={save.busy || form.nome.trim().length < 3}>
                  Guardar
                </Button>
              </DialogFooter>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
