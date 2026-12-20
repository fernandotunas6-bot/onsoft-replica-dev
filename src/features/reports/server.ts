import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { pagedReadClient } from "@/integrations/supabase/paged-client";
import { resolveSgaMembershipAdmin } from "@/integrations/supabase/sga-admin";
import { addDaysIso, todayInLuanda } from "@/features/calendar/dates";
import { schoolTodayIso } from "@/lib/school-date";
import {
  PERIOD_PRESETS,
  attendanceRate,
  compared,
  comparedRate,
  invoicesDueTotal,
  previousPeriod,
  receiptSeries,
  receiptsByMethod,
  resolvePeriod,
  seriesGranularity,
  summariseReceipts,
  validatePeriod,
  type GeneralReport,
  type ReportPeriod,
} from "./general-report";

/**
 * Relatório geral da escola (`/relatorios/geral`).
 *
 * Só leitura, com `context.supabase` (o JWT de quem pede): a RLS da produção
 * continua a decidir cada linha, e a função só abre ao Administrador, que é quem
 * lê todas as áreas. Cada área falha sozinha: o que a base recusar aparece como
 * indisponível, nunca como zero.
 *
 * Poucas chamadas à base (o servidor corre num Worker com limite de
 * subpedidos): contagens `head` para o que só se conta e uma leitura por tabela,
 * do início do período anterior ao fim do actual, para o resto.
 */

const inputSchema = z.object({
  preset: z.enum(PERIOD_PRESETS),
  from: z.string().max(10).optional(),
  to: z.string().max(10).optional(),
});

export type GeneralReportInput = z.infer<typeof inputSchema>;

/** Angola não muda de hora: o dia civil da escola começa às 00:00 de UTC+1. */
function dayStart(day: string) {
  return `${day}T00:00:00+01:00`;
}

/** O dia civil da escola de um instante gravado (`created_at`, `published_at`…). */
function schoolDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : schoolTodayIso(date);
}

function countDays(days: Array<string | null>, period: ReportPeriod) {
  return days.filter((day) => day !== null && day >= period.from && day <= period.to).length;
}

const FAVOURABLE_ATTENDANCE = ["present", "excused", "late", "early_exit"];
const ISSUED_DOCUMENT = ["approved", "fulfilled"];

export const getGeneralReport = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ context, data }): Promise<GeneralReport> => {
    const membership = await resolveSgaMembershipAdmin(context.userId);
    if (!membership || membership.appRole !== "Administrador") {
      throw new Error("O relatório geral é só para a direcção da escola (Administrador).");
    }
    const db = context.supabase;
    const reads = pagedReadClient(db);
    const schoolId = membership.schoolId;
    const today = todayInLuanda();

    const { data: yearRow } = await db
      .from("academic_years")
      .select("name, starts_on, ends_on")
      .eq("school_id", schoolId)
      .eq("status", "active")
      .order("starts_on", { ascending: false })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle();
    const academicYear = yearRow
      ? { name: yearRow.name, starts_on: yearRow.starts_on, ends_on: yearRow.ends_on }
      : null;

    const period = resolvePeriod(data.preset, today, {
      academicYear,
      custom: { from: data.from, to: data.to },
    });
    const invalid = validatePeriod(period);
    if (invalid) throw new Error(invalid);
    const previous = previousPeriod(period);
    const rangeStart = dayStart(previous.from);
    const rangeEnd = dayStart(addDaysIso(period.to, 1));

    const attendanceCount = (target: ReportPeriod, statuses: string[] | null) => {
      let query = db
        .from("siga_attendance_records")
        .select("id, siga_attendance_sessions!inner(lesson_date, status)", {
          count: "exact",
          head: true,
        })
        .eq("school_id", schoolId)
        .neq("siga_attendance_sessions.status", "cancelled")
        .gte("siga_attendance_sessions.lesson_date", target.from)
        .lte("siga_attendance_sessions.lesson_date", target.to);
      query = statuses ? query.in("status", statuses) : query.neq("status", "not_registered");
      return query;
    };
    const lessonsCount = (target: ReportPeriod) =>
      db
        .from("siga_attendance_sessions")
        .select("id", { count: "exact", head: true })
        .eq("school_id", schoolId)
        .eq("status", "completed")
        .gte("lesson_date", target.from)
        .lte("lesson_date", target.to);

    const [
      applications,
      enrollments,
      documentsRequested,
      documentsIssued,
      lessonsNow,
      lessonsBefore,
      registeredNow,
      registeredBefore,
      favourableNow,
      favourableBefore,
      receipts,
      invoices,
      announcements,
    ] = await Promise.all([
      reads
        .from("enrollment_applications")
        .select("id, created_at, status")
        .eq("school_id", schoolId)
        .is("deleted_at", null)
        .gte("created_at", rangeStart)
        .lt("created_at", rangeEnd),
      reads
        .from("enrollments")
        .select("id, enrolled_on")
        .eq("school_id", schoolId)
        .neq("status", "cancelled")
        .gte("enrolled_on", previous.from)
        .lte("enrolled_on", period.to),
      reads
        .from("document_requests")
        .select("id, created_at")
        .eq("school_id", schoolId)
        .gte("created_at", rangeStart)
        .lt("created_at", rangeEnd),
      reads
        .from("document_requests")
        .select("id, reviewed_at")
        .eq("school_id", schoolId)
        .in("status", ISSUED_DOCUMENT)
        .gte("reviewed_at", rangeStart)
        .lt("reviewed_at", rangeEnd),
      lessonsCount(period),
      lessonsCount(previous),
      attendanceCount(period, null),
      attendanceCount(previous, null),
      attendanceCount(period, FAVOURABLE_ATTENDANCE),
      attendanceCount(previous, FAVOURABLE_ATTENDANCE),
      reads
        .from("finance_receipts")
        .select("id, amount, paid_on, status, payment_method")
        .eq("school_id", schoolId)
        .gte("paid_on", previous.from)
        .lte("paid_on", period.to),
      reads
        .from("finance_invoices")
        .select("id, amount, discount_amount, penalty_amount, due_date, status")
        .eq("school_id", schoolId)
        .gte("due_date", previous.from)
        .lte("due_date", period.to),
      reads
        .from("school_announcements")
        .select("id, published_at")
        .eq("school_id", schoolId)
        .eq("status", "sent")
        .is("deleted_at", null)
        .gte("published_at", rangeStart)
        .lt("published_at", rangeEnd),
    ]);

    const unavailable: GeneralReport["unavailable"] = [];
    if (
      applications.error ||
      enrollments.error ||
      documentsRequested.error ||
      documentsIssued.error
    ) {
      unavailable.push("secretaria");
    }
    if (
      lessonsNow.error ||
      lessonsBefore.error ||
      registeredNow.error ||
      registeredBefore.error ||
      favourableNow.error ||
      favourableBefore.error
    ) {
      unavailable.push("academico");
    }
    if (receipts.error || invoices.error) unavailable.push("financeiro");
    if (announcements.error) unavailable.push("comunicacao");

    const applicationRows = (applications.data ?? []).map((row) => ({
      day: schoolDay(row.created_at),
      accepted: row.status === "accepted",
    }));
    const applicationDays = applicationRows.map((row) => row.day);
    const acceptedDays = applicationRows.filter((row) => row.accepted).map((row) => row.day);
    const enrollmentDays = (enrollments.data ?? []).map((row) =>
      row.enrolled_on ? String(row.enrolled_on).slice(0, 10) : null,
    );
    const requestedDays = (documentsRequested.data ?? []).map((row) => schoolDay(row.created_at));
    const issuedDays = (documentsIssued.data ?? []).map((row) => schoolDay(row.reviewed_at));
    const announcementDays = (announcements.data ?? []).map((row) => schoolDay(row.published_at));

    const receiptRows = receipts.data ?? [];
    const receivedNow = summariseReceipts(receiptRows, period);
    const receivedBefore = summariseReceipts(receiptRows, previous);
    const invoiceRows = invoices.data ?? [];
    const dueNow = invoicesDueTotal(invoiceRows, period);
    const dueBefore = invoicesDueTotal(invoiceRows, previous);

    const rateNow = attendanceRate(favourableNow.count ?? 0, registeredNow.count ?? 0);
    const rateBefore = attendanceRate(favourableBefore.count ?? 0, registeredBefore.count ?? 0);

    return {
      period,
      previous,
      granularity: seriesGranularity(period),
      generatedAt: new Date().toISOString(),
      academicYear,
      secretaria: {
        applications: compared(
          countDays(applicationDays, period),
          countDays(applicationDays, previous),
        ),
        applicationsAccepted: compared(
          countDays(acceptedDays, period),
          countDays(acceptedDays, previous),
        ),
        enrollments: compared(
          countDays(enrollmentDays, period),
          countDays(enrollmentDays, previous),
        ),
        documentsRequested: compared(
          countDays(requestedDays, period),
          countDays(requestedDays, previous),
        ),
        documentsIssued: compared(countDays(issuedDays, period), countDays(issuedDays, previous)),
      },
      academico: {
        lessons: compared(lessonsNow.count ?? 0, lessonsBefore.count ?? 0),
        attendanceRecords: compared(registeredNow.count ?? 0, registeredBefore.count ?? 0),
        attendanceRate: comparedRate(rateNow, rateBefore),
      },
      financeiro: {
        received: compared(receivedNow.total, receivedBefore.total),
        receipts: compared(receivedNow.count, receivedBefore.count),
        averageReceipt: compared(receivedNow.average, receivedBefore.average),
        invoicesDue: compared(dueNow.total, dueBefore.total),
        series: receiptSeries(receiptRows, period),
        byMethod: receiptsByMethod(receiptRows, period),
      },
      comunicacao: {
        announcementsSent: compared(
          countDays(announcementDays, period),
          countDays(announcementDays, previous),
        ),
      },
      unavailable,
    };
  });
