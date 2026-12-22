import { z } from "zod";

import { loadSgaAdminClient } from "@/integrations/supabase/sga-admin";
import { settleGatewayPayment } from "@/features/finance/gateway-webhook-handler";
import { minorUnitsToKz } from "@/features/finance/payflow-education-sync";
import { invoiceNetTotal, invoiceStatusFromPaid } from "@/features/finance/invoice-settlement";
import { timingSafeEqual } from "@/lib/timing-safe-equal";
import { reportSigaError } from "@/lib/ops-report";

export const payflowSettlementInputSchema = z.object({
  event: z.enum(["payment.paid", "payment.refunded"]),
  school_id: z.string().guid(),
  invoice_id: z.string().guid(),
  payment_id: z.string().trim().min(6).max(80),
  amount_minor: z.number().int().positive().max(999_999_999_99),
  currency: z.string().trim().toUpperCase().regex(/^AOA$/),
  receipt_code: z.string().trim().min(4).max(80).nullable().optional(),
  reason: z.string().trim().max(500).nullable().optional(),
});

export type PayflowSettlementInput = z.infer<typeof payflowSettlementInputSchema>;

export function payflowSettlementAuthorized(authorization: string | null) {
  const expected = process.env.PAYFLOW_INTEGRATION_API_KEY?.trim() ?? "";
  if (expected.length < 24) return false;
  const supplied = authorization?.startsWith("Bearer ")
    ? authorization.slice(7).trim()
    : (authorization?.trim() ?? "");
  return timingSafeEqual(supplied, expected);
}

export async function applyPayflowSettlement(input: PayflowSettlementInput) {
  const db = await loadSgaAdminClient();
  const amountKz = minorUnitsToKz(input.amount_minor);
  if (amountKz <= 0) {
    return { ok: false as const, status: 400, message: "Valor inválido." };
  }

  const { data: invoice, error } = await db
    .from("finance_invoices")
    .select("id, status, school_id, amount, discount_amount, penalty_amount")
    .eq("id", input.invoice_id)
    .eq("school_id", input.school_id)
    .maybeSingle();
  if (error) {
    return { ok: false as const, status: 500, message: "Não foi possível ler a fatura." };
  }
  if (!invoice) {
    return { ok: false as const, status: 404, message: "Fatura não encontrada nesta escola." };
  }

  if (input.event === "payment.paid") {
    const settled = await settleGatewayPayment(db, {
      schoolId: input.school_id,
      invoiceId: input.invoice_id,
      amount: amountKz,
      method: "transfer",
      reference: input.payment_id,
      // Chave de idempotência: o índice único (school_id, external_id) de
      // `finance_receipts` impede um segundo recibo quando o PayFlow reenvia o
      // mesmo pagamento. Sem ela, numa fatura parcialmente paga cada reenvio
      // emitia outro recibo enquanto houvesse saldo.
      externalId: input.payment_id,
    });
    if (settled.alreadyPaid) {
      if (settled.duplicate) {
        // Outro pagamento já tinha liquidado a fatura: este entrou a mais e não tem recibo.
        reportSigaError(
          "finance.settlement.duplicate",
          new Error("Pagamento PayFlow com a fatura já liquidada."),
          {
            module: "finance",
            action: "payflow.settle",
            school_id: input.school_id,
            invoice_id: input.invoice_id,
            payment_id: input.payment_id,
            amount_cents: Math.round(amountKz * 100),
          },
        );
        return {
          ok: true as const,
          status: 200,
          message: "Fatura já estava liquidada no SIGA: pagamento a mais, por devolver.",
          idempotent: false,
        };
      }
      return {
        ok: true as const,
        status: 200,
        message: "Fatura já estava liquidada no SIGA.",
        idempotent: true,
      };
    }
    return {
      ok: true as const,
      status: 200,
      message: `Pagamento PayFlow lançado. Recibo ${settled.receiptNumber}.`,
      receiptNumber: settled.receiptNumber,
      idempotent: false,
    };
  }

  const { data: receipts, error: receiptsError } = await db
    .from("finance_receipts")
    .select("id, status, external_id")
    .eq("invoice_id", input.invoice_id)
    .eq("school_id", input.school_id);
  if (receiptsError) {
    return { ok: false as const, status: 500, message: "Não foi possível ler os recibos." };
  }

  const active = (receipts ?? []).filter((row) => String(row.status ?? "") !== "reversed");
  // Só o recibo deste pagamento PayFlow. Antes anulavam-se todos os recibos
  // activos da fatura — também os pagos em caixa ou por outro canal — e o
  // estorno de um pagamento parcial apagava dinheiro que tinha mesmo entrado.
  const fromThisPayment = active.filter(
    (row) =>
      String((row as { external_id?: string | null }).external_id ?? "") === input.payment_id,
  );
  if (fromThisPayment.length === 0 && active.length > 0) {
    reportSigaError(
      "finance.settlement.mismatch",
      new Error("Estorno PayFlow sem recibo correspondente ao pagamento."),
      {
        module: "finance",
        action: "payflow.refund",
        school_id: input.school_id,
        invoice_id: input.invoice_id,
        payment_id: input.payment_id,
        count: active.length,
      },
    );
    return {
      ok: false as const,
      status: 409,
      message:
        "Nenhum recibo desta fatura corresponde ao pagamento PayFlow. O estorno exige revisão manual na tesouraria.",
    };
  }
  if (fromThisPayment.length === 0 && invoice.status !== "paid") {
    return {
      ok: true as const,
      status: 200,
      message: "Estorno já reflectido no SIGA.",
      idempotent: true,
    };
  }

  const reason = input.reason?.trim() || `Estorno PayFlow ${input.payment_id}`;
  const now = new Date().toISOString();
  for (const receipt of fromThisPayment) {
    const { error: reverseError } = await db
      .from("finance_receipts")
      .update({
        status: "reversed",
        reversed_at: now,
        reversal_reason: reason,
      })
      .eq("id", receipt.id)
      .eq("school_id", input.school_id)
      // Filtrar pelo estado na própria condição, e não só pelo `active` calculado
      // acima: duas entregas simultâneas do mesmo estorno passariam ambas pelo
      // filtro em memória e a segunda sobrescreveria `reversed_at`/`reversal_reason`
      // da primeira, apagando o rasto de quando e porquê foi anulado.
      .eq("status", "issued");
    if (reverseError) {
      return {
        ok: false as const,
        status: 500,
        message: "Não foi possível anular o recibo no SIGA.",
      };
    }
  }

  // Estado da fatura a partir dos recibos que continuam válidos, como no
  // estorno manual (`finance/server.ts`). `finance_invoices` só aceita
  // open/partially_paid/paid/cancelled e não tem `updated_at`: o antigo
  // `{ status: "issued", updated_at }` era recusado sempre pela base.
  if (invoice.status !== "cancelled") {
    const { data: remaining, error: remainingError } = await db
      .from("finance_receipts")
      .select("amount")
      .eq("invoice_id", input.invoice_id)
      .eq("school_id", input.school_id)
      .eq("status", "issued");
    if (remainingError) {
      return { ok: false as const, status: 500, message: "Não foi possível ler os recibos." };
    }
    const paid = (remaining ?? []).reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const status = invoiceStatusFromPaid(invoiceNetTotal(invoice), paid);
    if (status !== invoice.status) {
      const { error: invoiceError } = await db
        .from("finance_invoices")
        .update({ status })
        .eq("id", input.invoice_id)
        .eq("school_id", input.school_id)
        .eq("status", invoice.status);
      if (invoiceError) {
        return {
          ok: false as const,
          status: 500,
          message: "Não foi possível reabrir a fatura no SIGA.",
        };
      }
    }
  }

  return {
    ok: true as const,
    status: 200,
    message: "Estorno PayFlow reflectido no caixa SIGA.",
    idempotent: false,
  };
}
