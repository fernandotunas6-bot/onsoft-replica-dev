import type { SupabaseClient } from "@supabase/supabase-js";
import { getAppyPayCharge } from "@/lib/appypay.server";
import { settleGatewayPayment } from "@/features/finance/gateway-webhook-handler";
import { reportSigaError } from "@/lib/ops-report";

type ChargeRow = {
  id: string;
  school_id: string;
  invoice_id: string;
  method: string;
  merchant_transaction_id: string;
  provider_charge_id: string | null;
  amount: number;
  status: string;
  reference_number: string | null;
};

/**
 * Concilia uma cobrança AppyPay: confirma o estado junto da AppyPay (nunca confia
 * só no aviso recebido), e se foi paga liquida a factura e emite o recibo uma única vez.
 */
function reportChargeWrite(
  status: string,
  error: unknown,
  row: ChargeRow,
  extra: Record<string, unknown> = {},
) {
  reportSigaError("finance.appypay.charge_write_failed", error, {
    status,
    school_id: row.school_id,
    charge_id: row.id,
    invoice_id: row.invoice_id,
    ...extra,
  });
}

/**
 * Uma cobrança fica em "settling" entre reclamar e liquidar. Se o Worker morrer
 * nesse intervalo, ninguém a retomava. Passados estes minutos, pode ser reclamada
 * de novo: a liquidação usa o `provider_charge_id` como chave de idempotência, por
 * isso um recibo já emitido não se repete.
 */
export const STALE_SETTLING_MINUTES = 10;

/** Texto que a tesouraria lê na Conciliação quando o dinheiro entrou duas vezes. */
export const DUPLICATE_PAYMENT_MESSAGE =
  "Pago com a factura já liquidada: não se emitiu recibo. Confirme no portal da AppyPay e devolva o valor ao pagador.";

const MISSING_TRANSACTION_ID_MESSAGE =
  "A AppyPay não devolveu o identificador da transacção: confirme no portal da AppyPay antes de lançar.";

export type ReconcileOptions = {
  /**
   * «Conciliar agora», pedido pela tesouraria: retoma também as cobranças «em revisão»
   * (uma liquidação que falhou). Os avisos da AppyPay não o fazem, para uma falha que se
   * repete não virar um ciclo; a liquidação é idempotente pelo `provider_charge_id`.
   */
  retryReview?: boolean;
  /**
   * Identificador que um aviso trouxe para uma cobrança que ainda não o tem. Só fica
   * ligado depois de a AppyPay confirmar que a cobrança remota é esta (análise 23, P2-6):
   * antes, o `id` do corpo era gravado sem verificação.
   */
  candidateChargeId?: string;
};

export async function reconcileAppyPayCharge(
  db: SupabaseClient,
  row: ChargeRow,
  payload?: Record<string, unknown>,
  options: ReconcileOptions = {},
) {
  if (row.status === "paid") return { status: "paid", alreadyReconciled: true };
  const chargeId = row.provider_charge_id ?? options.candidateChargeId ?? null;
  if (!chargeId) return { status: row.status };
  const remote = await getAppyPayCharge(chargeId);
  if (!remote) return { status: row.status };

  // O identificador da transacção é a prova de que a cobrança da AppyPay é esta. Antes só
  // se comparava quando vinha na resposta: sem ele, qualquer cobrança paga podia liquidar
  // esta factura. Agora tem de vir e de coincidir.
  if (remote.merchantTransactionId !== row.merchant_transaction_id) {
    // Aviso com um identificador que não é desta cobrança: não se liga nem se marca nada.
    if (!row.provider_charge_id) return { status: row.status };
    const missing = !remote.merchantTransactionId;
    const status = missing ? "needs_review" : "mismatch";
    const { error } = await db
      .from("payment_gateway_charges")
      .update({
        status,
        status_message: missing
          ? MISSING_TRANSACTION_ID_MESSAGE
          : "Identificador da transacção não confere.",
      })
      .eq("id", row.id);
    if (error) reportChargeWrite(status, error, row);
    return { status };
  }

  if (!row.provider_charge_id) {
    // Só se liga a quem ainda não tem: dois avisos em simultâneo não se sobrepõem.
    const { data: bound, error: bindError } = await db
      .from("payment_gateway_charges")
      .update({ provider_charge_id: chargeId })
      .eq("id", row.id)
      .is("provider_charge_id", null)
      .select("id");
    if (bindError) {
      reportChargeWrite("bind", bindError, row);
      return { status: row.status };
    }
    if (!bound?.length) return { status: row.status };
    row = { ...row, provider_charge_id: chargeId };
  }
  const providerChargeId = chargeId;

  const s = remote.status.toLowerCase();
  const now = new Date().toISOString();
  if (remote.successful && s === "success") {
    // Sucesso sem valor confirmado, ou noutra moeda, não se lança: `normalize` dá 0
    // quando o valor não vem, e `0 || row.amount` creditava a cobrança inteira (§7:
    // verificar montante e moeda). Fica para revisão humana.
    const remoteAmount = Number(remote.amount);
    const currency = String(remote.raw["currency"] ?? "AOA")
      .trim()
      .toUpperCase();
    if (!(remoteAmount > 0) || currency !== "AOA") {
      const { error } = await db
        .from("payment_gateway_charges")
        .update({
          status: "needs_review",
          status_message:
            currency !== "AOA"
              ? `A AppyPay confirmou o pagamento em ${currency}, não em kwanzas.`
              : "A AppyPay confirmou o pagamento sem indicar o valor.",
        })
        .eq("id", row.id);
      if (error) reportChargeWrite("needs_review", error, row);
      return { status: "needs_review" };
    }
    // Marca primeiro como "a liquidar" só se ainda estiver pendente: evita recibos em dobro
    // quando a AppyPay repete o aviso em simultâneo.
    const staleBefore = new Date(Date.now() - STALE_SETTLING_MINUTES * 60_000).toISOString();
    const claimable = options.retryReview
      ? "pending,failed,expired,needs_review"
      : "pending,failed,expired";
    const { data: claimed, error: claimError } = await db
      .from("payment_gateway_charges")
      .update({ status: "settling", last_webhook_at: now, raw_last_payload: payload ?? remote.raw })
      .eq("id", row.id)
      .or(`status.in.(${claimable}),and(status.eq.settling,last_webhook_at.lt.${staleBefore})`)
      .select("id");
    // Sem reclamar não se liquida (evita recibos em dobro); mas um erro aqui não
    // é "outro pedido já está a liquidar" e tem de ficar visível.
    if (claimError) {
      reportChargeWrite("claim", claimError, row);
      return { status: row.status };
    }
    if (!claimed?.length) return { status: "settling" };

    const amount = Math.min(Number(row.amount), remoteAmount);
    try {
      const settled = await settleGatewayPayment(db, {
        schoolId: row.school_id,
        invoiceId: row.invoice_id,
        amount,
        method: row.method === "GPO" ? "multicaixa_express" : "multicaixa",
        reference: row.reference_number ?? row.merchant_transaction_id,
        externalId: providerChargeId,
      });
      if (settled.alreadyPaid && settled.duplicate) {
        // A factura já estava paga por outro pagamento: este dinheiro entrou a mais e não
        // tem recibo. Antes ficava «paid» sem nada a dizer que havia um valor a devolver.
        const { error: duplicateError } = await db
          .from("payment_gateway_charges")
          .update({
            status: "duplicate",
            status_message: DUPLICATE_PAYMENT_MESSAGE,
            reconciled_at: now,
          })
          .eq("id", row.id);
        if (duplicateError) reportChargeWrite("duplicate", duplicateError, row);
        reportSigaError(
          "finance.settlement.duplicate",
          new Error("Pagamento AppyPay com a factura já liquidada."),
          {
            module: "finance",
            action: "appypay.settle",
            school_id: row.school_id,
            invoice_id: row.invoice_id,
            transaction_id: row.merchant_transaction_id,
            amount_cents: Math.round(amount * 100),
          },
        );
        return { status: "duplicate" };
      }
      const { error: paidError } = await db
        .from("payment_gateway_charges")
        .update({
          status: "paid",
          status_message: remote.message,
          // Retomada de um "settling" já liquidado: o recibo existe e não vem de novo.
          ...(settled.receiptNumber ? { receipt_number: settled.receiptNumber } : {}),
          reconciled_at: now,
        })
        .eq("id", row.id);
      // O recibo já existe: a cobrança ficaria em "settling" sem ninguém saber.
      if (paidError) {
        reportChargeWrite("paid", paidError, row, { receipt_number: settled.receiptNumber });
      }
      return { status: "paid", receiptNumber: settled.receiptNumber };
    } catch (e) {
      const { error: reviewError } = await db
        .from("payment_gateway_charges")
        .update({ status: "needs_review", status_message: (e as Error).message.slice(0, 300) })
        .eq("id", row.id);
      if (reviewError) reportChargeWrite("needs_review", reviewError, row);
      return { status: "needs_review" };
    }
  }

  const mapped = s.includes("expir")
    ? "expired"
    : s === "failed" || (remote.successful === false && s !== "pending")
      ? "failed"
      : "pending";
  const { error: statusError } = await db
    .from("payment_gateway_charges")
    .update({
      status: mapped,
      status_message: remote.message,
      last_webhook_at: now,
      raw_last_payload: payload ?? remote.raw,
    })
    .eq("id", row.id)
    .neq("status", "paid");
  if (statusError) reportChargeWrite(mapped, statusError, row);
  return { status: mapped };
}
