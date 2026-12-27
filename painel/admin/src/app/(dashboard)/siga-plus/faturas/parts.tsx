import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { STATES, type InvoiceState } from "./invoices"

export const SELECT_CLASS =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs dark:bg-input/30"

const TONE: Record<InvoiceState, "outline" | "destructive" | "default" | "secondary"> = {
  aberta: "outline",
  vencida: "destructive",
  paga: "default",
  anulada: "secondary",
}
export const StateBadge = ({ state }: { state: InvoiceState }) => <Badge variant={TONE[state]}>{STATES[state]}</Badge>

export function Field({
  id,
  label,
  error,
  hint,
  className = "",
  children,
}: {
  id: string
  label: string
  error?: string
  hint?: string
  className?: string
  children: ReactNode
}) {
  return (
    <div className={`grid content-start gap-2 ${className}`}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

export const Problem = ({ children }: { children: ReactNode }) =>
  children ? (
    <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
      {children}
    </p>
  ) : null
