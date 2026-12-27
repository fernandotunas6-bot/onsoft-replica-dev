"use client"

import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Printer } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PAPERS, pageRule, paperOf, type Paper, type Sheet } from "./invoices"
import "./invoice-paper.css"

/** A fatura como sai no papel: em A4, uma folha com a tabela; num rolo, uma coluna. */
export function InvoicePaper({ sheet, paper }: { sheet: Sheet; paper: Paper }) {
  const width = `${paper.width - 2 * paper.margin}mm`
  return (
    <article className={`fatura ${paper.roll ? "rolo" : ""} ${paper.id}`} style={{ width }}>
      <header>
        <img src="/brand/siga-plus-icon.png" alt="" />
        <div>
          <p>{sheet.emitente.nome}</p>
          {sheet.emitente.linhas.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </header>
      <h1>{sheet.titulo}</h1>
      <p>{sheet.subtitulo}</p>
      <dl className="dados">
        {sheet.dados.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {paper.roll ? (
        sheet.linhas.map((l, i) => (
          <div key={i} className="rolo-linha">
            <strong>{l.descricao}</strong>
            <div>
              <span>{l.quantidade > 1 ? `${l.quantidade} × ${l.preco}` : "Valor"}</span>
              <span>{l.valor}</span>
            </div>
          </div>
        ))
      ) : (
        <table>
          <thead>
            <tr>
              <th>Descrição</th>
              <th>Qtd.</th>
              <th>Preço</th>
              <th>Valor</th>
            </tr>
          </thead>
          <tbody>
            {sheet.linhas.map((l, i) => (
              <tr key={i}>
                <td>{l.descricao}</td>
                <td>{l.quantidade}</td>
                <td>{l.preco}</td>
                <td>{l.valor}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="contas">
        {sheet.totais.map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <span>{value}</span>
          </div>
        ))}
        <div className="total">
          <span>{sheet.total[0]}</span>
          <span>{sheet.total[1]}</span>
        </div>
      </div>
      {sheet.extenso ? <p className="extenso">{sheet.extenso}</p> : null}
      {sheet.pagar ? <p className="pagar">{sheet.pagar}</p> : null}
      {[...sheet.notas, sheet.aviso].map((note) => (
        <p key={note} className="nota">
          {note}
        </p>
      ))}
    </article>
  )
}

const REMEMBER = "siga-admin-papel-fatura"
const MM = 96 / 25.4

/** Escolher o papel, ver como fica e imprimir. O papel escolhido lembra-se neste aparelho. */
export function PrintInvoice({ sheet }: { sheet: Sheet }) {
  const [paper, setPaper] = useState(() => paperOf(localStorage.getItem(REMEMBER)))
  const [scale, setScale] = useState(1)
  const frame = useRef<HTMLDivElement>(null)
  const copy = useRef<HTMLDivElement>(null)
  const rule = useRef<HTMLStyleElement>(null)

  // A folha encolhe até caber na janela; um rolo mostra-se no tamanho dele.
  useEffect(() => {
    const el = frame.current
    if (!el) return
    const watch = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / (paper.width * MM))))
    watch.observe(el)
    return () => watch.disconnect()
  }, [paper])

  const print = async () => {
    if (!copy.current || !rule.current) return
    localStorage.setItem(REMEMBER, paper.id)
    await Promise.all([...copy.current.querySelectorAll("img")].map((img) => img.decode().catch(() => undefined)))
    rule.current.textContent = pageRule(paper, copy.current.getBoundingClientRect().height / MM)
    // O nome que o navegador sugere para o PDF é o título da página.
    const title = document.title
    document.title = sheet.ficheiro
    window.addEventListener("afterprint", () => (document.title = title), { once: true })
    window.print()
  }

  return (
    <div className="grid min-w-0 gap-3">
      <div role="radiogroup" aria-label="Papel" className="flex flex-wrap gap-2">
        {PAPERS.map((p) => (
          <Button
            key={p.id}
            type="button"
            size="sm"
            role="radio"
            aria-checked={paper.id === p.id}
            variant={paper.id === p.id ? "default" : "outline"}
            onClick={() => setPaper(p)}
          >
            {p.label}
          </Button>
        ))}
      </div>
      <div className="max-h-[50dvh] overflow-y-auto rounded-md border bg-muted p-3">
        <div ref={frame}>
          <div className="mx-auto w-fit bg-white shadow-sm" style={{ zoom: scale, padding: `${paper.margin}mm` }}>
            <InvoicePaper sheet={sheet} paper={paper} />
          </div>
        </div>
      </div>
      <Button type="button" onClick={() => void print()} className="sm:justify-self-end">
        <Printer className="size-4" />
        Imprimir ou guardar em PDF
      </Button>
      {createPortal(
        <div id="fatura-impressao" ref={copy} aria-hidden="true">
          <style ref={rule} />
          <InvoicePaper sheet={sheet} paper={paper} />
        </div>,
        document.body,
      )}
    </div>
  )
}
