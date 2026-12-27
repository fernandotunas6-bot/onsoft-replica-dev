"use client"

import { useState } from "react"
import { getAdminAccessToken } from "@/lib/admin-session"
import { ECOSYSTEM_URLS } from "@/lib/ecosystem-urls"
import { PlatformError, needsCode } from "../platform"
import { sendInvoiceAction, type InvoiceAction, type InvoiceAnswer } from "./invoices"

type State = { busy: boolean; error: string | null; fields: Record<string, string>; pending: InvoiceAction | null }
const IDLE: State = { busy: false, error: null, fields: {}, pending: null }

/** Grava uma decisão sobre faturas. `pending`: a que ficou à espera do código da verificação. */
export function useInvoiceAction(onDone: (answer: InvoiceAnswer, action: InvoiceAction) => void) {
  const [state, setState] = useState(IDLE)
  const run = async (action: InvoiceAction) => {
    setState((s) => ({ ...s, busy: true, error: null, fields: {} }))
    try {
      const answer = await sendInvoiceAction(ECOSYSTEM_URLS.plus, await getAdminAccessToken(), action)
      setState(IDLE)
      onDone(answer, action)
    } catch (err) {
      const text = err instanceof Error ? err.message : "Falha de rede."
      if (needsCode(err)) setState({ ...IDLE, pending: action })
      else {
        // O que está mal num campo diz-se ao pé dele.
        const fields = err instanceof PlatformError ? err.fields : {}
        setState({ ...IDLE, error: Object.keys(fields).length ? null : text, fields })
      }
    }
  }
  return { ...state, run, reset: () => setState(IDLE) }
}
