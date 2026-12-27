import { InvoicesPanel } from "./invoices-panel"

/** As faturas dos contratos das escolas com o SIGA: emitir, imprimir em A4 ou em rolo, dar por pagas e anular. */
export default function SchoolInvoicesPage() {
  return (
    <div className="flex flex-col gap-4 px-4 lg:px-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Faturas das escolas</h1>
        <p className="text-muted-foreground">O que o SIGA cobra a cada escola. Dar por paga activa logo a escola pelo tempo facturado.</p>
      </div>
      <InvoicesPanel />
    </div>
  )
}
