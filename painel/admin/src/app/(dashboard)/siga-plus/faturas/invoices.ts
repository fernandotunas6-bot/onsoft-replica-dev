/**
 * As faturas dos contratos das escolas com o SIGA. Numeram-se, guardam-se e desenham-se num só sítio, o
 * servidor da aplicação SIGA Plus (`/api/plataforma/faturas`); o ADMIN emite-as e imprime-as por essa rota.
 * São notas de cobrança: o SIGA não é software certificado pela AGT, e o papel di-lo.
 *
 * Sem imports com alias: os testes da raiz importam este ficheiro directamente.
 */
import { callPlatform } from "../platform"

export type InvoiceState = "aberta" | "vencida" | "paga" | "anulada"

export interface Client {
  nome: string
  nif: string | null
  morada: string | null
  email: string | null
}
export interface Issuer {
  nome: string
  nif: string | null
  morada: string | null
  telefone: string | null
  email: string | null
  banco: string | null
  iban: string | null
  titular: string | null
  taxa: number
  prazo: number
  nota: string | null
}
export interface Invoice {
  id: string
  /** O id da conta (`tenants.id`), o mesmo do resto do ADMIN. */
  conta: string
  escola: string
  numero: string
  emitida: string
  vence: string
  cliente: Client
  linhas: { descricao: string; quantidade: number; preco: number; valor: number }[]
  desconto: number
  taxa: number
  iva: number
  total: number
  nota: string | null
  plano: { codigo: string; nome: string } | null
  meses: number | null
  de: string | null
  ate: string | null
  fiscal: string | null
  paga: { em: string; referencia: string | null } | null
  anulada: { em: string; motivo: string | null } | null
  estado: InvoiceState
}
export interface InvoicesOverview {
  hoje: string
  emitente: Issuer | null
  faturas: Invoice[]
  escolas?: { conta: string; nome: string }[]
}
export interface Plan {
  codigo: string
  nome: string
  /** Por número de meses. */
  precos: Record<string, number | null>
}
export interface NextInvoice {
  nome: string
  cliente: Client
  plano: string | null
  de: string
  vence: string
  planos: Plan[]
}
export interface SchoolInvoices extends InvoicesOverview {
  nova: NextInvoice
}
/** Uma fatura pronta a pôr no papel, com os textos e os valores já escritos. */
export interface Sheet {
  titulo: string
  subtitulo: string
  ficheiro: string
  emitente: { nome: string; linhas: string[] }
  dados: [string, string][]
  linhas: { descricao: string; quantidade: number; preco: string; valor: string }[]
  totais: [string, string][]
  total: [string, string]
  extenso: string | null
  pagar: string | null
  notas: string[]
  aviso: string
}
export interface InvoiceSheet {
  fatura: Invoice
  folha: Sheet
  mensagem: string
  telefone: string | null
}

const ROUTE = "faturas"
export const fetchInvoices = (origin: string, token?: string) => callPlatform<InvoicesOverview>(origin, ROUTE, token)
export const fetchSchoolInvoices = (origin: string, token: string | undefined, conta: string) =>
  callPlatform<SchoolInvoices>(origin, `${ROUTE}?conta=${encodeURIComponent(conta)}`, token)
export const fetchInvoiceSheet = (origin: string, token: string | undefined, id: string) =>
  callPlatform<InvoiceSheet>(origin, `${ROUTE}?fatura=${encodeURIComponent(id)}`, token)

export type InvoiceAction =
  | { accao: "emitir"; conta: string; [field: string]: unknown }
  | { accao: "pagar"; fatura: string; pago: string; referencia: string }
  | { accao: "anular"; fatura: string; motivo: string }
  | { accao: "fiscal"; fatura: string; numero: string }
  | { accao: "emitente"; [field: string]: unknown }
export type InvoiceAnswer = { ok: true; id?: string; numero?: string }
export const sendInvoiceAction = (origin: string, token: string | undefined, action: InvoiceAction) =>
  callPlatform<InvoiceAnswer>(origin, ROUTE, token, action)

/* ------------------------------------ A lista ------------------------------------ */

export const STATES: Record<InvoiceState, string> = {
  aberta: "Por pagar",
  vencida: "Vencida",
  paga: "Paga",
  anulada: "Anulada",
}
export const isOpen = (f: Pick<Invoice, "estado">) => f.estado === "aberta" || f.estado === "vencida"
export type FilterId = "abertas" | "vencidas" | "pagas" | "todas"
export const FILTERS: { id: FilterId; label: string; is: (f: Invoice) => boolean }[] = [
  { id: "abertas", label: "Por pagar", is: isOpen },
  { id: "vencidas", label: "Vencidas", is: (f) => f.estado === "vencida" },
  { id: "pagas", label: "Pagas", is: (f) => f.estado === "paga" },
  { id: "todas", label: "Todas", is: () => true },
]
/** O que falta receber, o que passou do prazo e o que se faturou no ano. As anuladas não contam. */
export function totalsOf(rows: Invoice[], year: string) {
  const sum = (is: (f: Invoice) => boolean) => rows.filter((f) => f.estado !== "anulada" && is(f)).reduce((n, f) => n + f.total, 0)
  return { due: sum(isOpen), late: sum((f) => f.estado === "vencida"), year: sum((f) => f.emitida.startsWith(year)) }
}
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
export const matches = (f: Invoice, search: string) =>
  plain(`${f.numero} ${f.escola} ${f.fiscal ?? ""}`).includes(plain(search.trim()))

const AMOUNT = new Intl.NumberFormat("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true })
/** Sempre com o espaço dos milhares: em português, o `Intl` só o põe a partir de cinco algarismos. */
export const kz = (n: number) => {
  const [whole, cents] = AMOUNT.format(Math.abs(n)).replace(/\s/g, "").split(",")
  return `${n < 0 ? "-" : ""}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0")},${cents}\u00a0Kz`
}
export const day = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/")

/* ------------------------------------ Uma fatura nova ------------------------------------ */

export const MONTHS = [1, 3, 6, 12]
export const monthsLabel = (n: number) => (n === 1 ? "1 mês" : `${n} meses`)
export const MAX_LINES = 12
export type Line = { descricao: string; quantidade: string; preco: string }
export const EMPTY_LINE: Line = { descricao: "", quantidade: "1", preco: "" }
export interface InvoiceForm {
  doPlano: boolean
  plano: string
  meses: number
  de: string
  linhas: Line[]
  desconto: string
  vence: string
  nota: string
  cliente: Record<keyof Client, string>
}

/** «12 500,50» em número, ou `null` se não for um valor. */
export function amountOf(text: string): number | null {
  const t = text
    .replace(/\s/g, "")
    .replace(/\.(?=\d{3}(\D|$))/g, "")
    .replace(",", ".")
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : null
}
const amountText = (n: number | null | undefined) =>
  n == null
    ? ""
    : String(n)
        .replace(".", ",")
        .replace(/\B(?=(\d{3})+(?!\d))/g, " ")

/** A linha do plano, com o preço que a escola tem para esse tempo. */
export function planLine(next: NextInvoice, plano: string, meses: number): Line {
  const plan = next.planos.find((p) => p.codigo === plano)
  if (!plan) return EMPTY_LINE
  return { descricao: `Plano ${plan.nome}, ${monthsLabel(meses)}`, quantidade: "1", preco: amountText(plan.precos[meses]) }
}
export function newForm(next: NextInvoice): InvoiceForm {
  const plano = next.plano ?? next.planos[0]?.codigo ?? ""
  const c = next.cliente
  return {
    doPlano: true,
    plano,
    meses: 1,
    de: next.de,
    linhas: [planLine(next, plano, 1)],
    desconto: "",
    vence: next.vence,
    nota: "",
    cliente: { nome: c.nome, nif: c.nif ?? "", morada: c.morada ?? "", email: c.email ?? "" },
  }
}
/** Quanto dá, enquanto se escreve; `null` se algum número não estiver certo. O servidor refaz as contas. */
export function previewOf(form: InvoiceForm, taxa: number) {
  const cents = (n: number) => Math.round(n * 100)
  const lines = form.linhas.map((l) => ({ n: Number(l.quantidade), price: amountOf(l.preco) }))
  const off = form.desconto.trim() ? amountOf(form.desconto) : 0
  if (off == null || lines.some((l) => l.price == null || !Number.isInteger(l.n) || l.n < 1)) return null
  const base = lines.reduce((sum, l) => sum + l.n * cents(l.price ?? 0), 0) - cents(off)
  const iva = Math.round((base * taxa) / 100)
  return base > 0 ? { iva: iva / 100, total: (base + iva) / 100 } : null
}
export const requestOf = (conta: string, form: InvoiceForm): InvoiceAction => ({
  accao: "emitir",
  conta,
  ...(form.doPlano ? { plano: form.plano, meses: form.meses, de: form.de } : {}),
  linhas: form.linhas.map((l) => ({ descricao: l.descricao, quantidade: Number(l.quantidade), preco: amountOf(l.preco) })),
  ...(form.desconto.trim() ? { desconto: amountOf(form.desconto) ?? -1 } : {}),
  vence: form.vence,
  nota: form.nota,
  cliente: form.cliente,
})

/** O WhatsApp da escola com a mensagem escrita; sem um telemóvel de Angola, escolhe-se lá a pessoa. */
export function whatsappLink(phone: string | null, message: string) {
  const digits = (phone ?? "").replace(/\D/g, "").replace(/^(00)?244(?=9\d{8}$)/, "")
  return `https://wa.me/${/^9\d{8}$/.test(digits) ? `244${digits}` : ""}?text=${encodeURIComponent(message)}`
}

/* ------------------------------------ O papel ------------------------------------ */

export type PaperId = "a4" | "r88" | "r80" | "r58" | "r50"
export interface Paper {
  id: PaperId
  label: string
  /** Em milímetros. */
  width: number
  margin: number
  roll: boolean
}
export const PAPERS: Paper[] = [
  { id: "a4", label: "A4", width: 210, margin: 14, roll: false },
  { id: "r88", label: "88 mm", width: 88, margin: 4, roll: true },
  { id: "r80", label: "80 mm", width: 80, margin: 4, roll: true },
  { id: "r58", label: "58 mm", width: 58, margin: 5, roll: true },
  { id: "r50", label: "50 mm", width: 50, margin: 3, roll: true },
]
export const paperOf = (id: string | null) => PAPERS.find((p) => p.id === id) ?? PAPERS[0]
/** Um rolo mais comprido do que isto corta-se em pedaços: as impressoras não aceitam páginas sem fim. */
const LONGEST = 2900
/** O tamanho da página. `height`: o comprimento do que está escrito, em milímetros; o rolo corta-se aí. */
export const pageRule = (paper: Paper, height: number) =>
  paper.roll
    ? `@page { size: ${paper.width}mm ${Math.min(LONGEST, Math.ceil(height) + 2 * paper.margin + 2)}mm; margin: ${paper.margin}mm; }`
    : `@page { size: A4 portrait; margin: ${paper.margin}mm; }`
