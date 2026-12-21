import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { timingSafeEqual } from "@/lib/timing-safe-equal";
import { BODY_LIMITS, readJsonBodyLimited } from "@/lib/read-json-body";

// Aviso (webhook) da AppyPay. A AppyPay não assina os avisos: por isso exigimos
// um token secreto no endereço e confirmamos SEMPRE a cobrança na própria AppyPay
// antes de lançar qualquer pagamento.
//
// O token vai na query string porque é o endereço que se regista na AppyPay, e por isso
// pode aparecer em registos de acesso. Não é ele que protege o dinheiro: a conciliação
// só lança o que a AppyPay confirmar, com o identificador da transacção desta cobrança, e
// o `id` do aviso só se liga à cobrança depois dessa confirmação (análise 23, P2-6).
const payloadSchema = z
  .object({
    id: z.string().min(1).max(100),
    merchantTransactionId: z.string().max(40).optional(),
  })
  .passthrough();

export const Route = createFileRoute("/api/public/payments/appypay")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const expected = process.env["APPYPAY_WEBHOOK_TOKEN"]?.trim() ?? "";
        const got = new URL(request.url).searchParams.get("token") ?? "";
        if (!expected || expected.length < 16 || !timingSafeEqual(got, expected)) {
          return new Response("Unauthorized", { status: 401 });
        }
        const read = await readJsonBodyLimited(request, BODY_LIMITS.webhook);
        if (!read.ok) {
          return read.reason === "too_large"
            ? new Response("Payload Too Large", { status: 413 })
            : new Response("Invalid JSON", { status: 400 });
        }
        const body = read.value;
        const parsed = payloadSchema.safeParse(body);
        if (!parsed.success) return new Response("Invalid payload", { status: 400 });

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tabela nova, tipos gerados podem estar desactualizados
        const db = supabaseAdmin as any;
        const { data: row } = await db
          .from("payment_gateway_charges")
          .select("*")
          .or(
            `provider_charge_id.eq.${parsed.data.id.replace(/[^A-Za-z0-9-]/g, "")}` +
              (parsed.data.merchantTransactionId
                ? `,merchant_transaction_id.eq.${parsed.data.merchantTransactionId.replace(/[^A-Za-z0-9]/g, "")}`
                : ""),
          )
          .maybeSingle();
        // Devolvemos 200 mesmo para cobranças desconhecidas, para a AppyPay não repetir sem fim.
        if (!row) return Response.json({ ok: true, known: false });
        const { reconcileAppyPayCharge } =
          await import("@/features/finance/appypay-reconcile.server");
        try {
          // Uma cobrança ainda sem identificador da AppyPay recebe o do aviso só se a
          // AppyPay confirmar que é a mesma transacção (merchantTransactionId).
          const result = await reconcileAppyPayCharge(
            db,
            row,
            parsed.data as Record<string, unknown>,
            row.provider_charge_id ? {} : { candidateChargeId: parsed.data.id },
          );
          return Response.json({ ok: true, status: result.status });
        } catch {
          // 500 → a AppyPay volta a tentar mais tarde.
          return new Response("Retry later", { status: 500 });
        }
      },
    },
  },
});
