"use client"

import { useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { createClient } from "@/lib/supabase/client"

/** O código da aplicação de autenticação, quando o servidor o pede antes de gravar. `onVerified` repete o pedido. */
export function CodeForm({ busy, onVerified }: { busy: boolean; onVerified: () => void }) {
  const [code, setCode] = useState("")
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const verify = async (e: FormEvent) => {
    e.preventDefault()
    setChecking(true)
    setError(null)
    const { mfa } = createClient().auth
    const { data } = await mfa.listFactors()
    const factor = data?.totp?.find((f) => f.status === "verified")
    const failed = factor
      ? (await mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() })).error
      : new Error("Sem autenticador.")
    setChecking(false)
    setCode("")
    if (!failed) onVerified()
    else setError(factor ? "O código não está certo. Espere pelo seguinte e tente outra vez." : "Esta conta não tem um autenticador confirmado.")
  }

  return (
    <form className="space-y-4" onSubmit={(e) => void verify(e)}>
      {error ? (
        <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="grid gap-2">
        <Label htmlFor="codigo-autenticacao">Código da aplicação de autenticação</Label>
        <Input
          id="codigo-autenticacao"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
          autoFocus
        />
      </div>
      <DialogFooter>
        <Button type="submit" disabled={busy || checking || code.length !== 6}>
          Confirmar
        </Button>
      </DialogFooter>
    </form>
  )
}
