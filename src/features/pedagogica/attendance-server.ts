import { z } from "zod";
import { withOfflineReceipt } from "@/features/offline-sync/receipts";
import { pagedReadClient } from "@/integrations/supabase/paged-client";
import {
  assertCanSeeStudent,
  loadStudentScope,
  resolveVerifiedAccountEmail,
} from "@/features/students/student-scope";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { publicDatabaseError } from "@/integrations/supabase/server-error";
import {
  loadSgaAdminClient,
  requireSgaWriterFor,
  requireSgaWriterForWrite,
  resolveSgaMembershipAdmin,
} from "@/integrations/supabase/sga-admin";
import { resolveUserLinkedEntities } from "@/features/auth/server";
import { schoolTodayIso } from "@/lib/school-date";
import { LOCKED_SHEET_STATUSES } from "@/features/academic/sga-grades";
import { loadShareableSchoolFile, signChatAttachmentFile } from "@/features/arquivos/server";
import { nowTimeInLuanda } from "@/features/dashboard/school-today";
import {
  readTeacherPresence,
  type TeacherPresenceFields,
} from "@/features/pedagogica/teacher-presence";
import { recordTeacherCheckin } from "@/features/pedagogica/teacher-presence-server";
import { loadSchoolPresenceMode } from "@/features/pedagogica/school-presence-mode";
import { loadAcademicAgendaForRequest } from "@/features/calendar/agenda-server";
import { civilDateSchema } from "@/features/calendar/agenda-schemas";
import { addDaysIso } from "@/features/calendar/dates";

export const attendanceStatusEnum = z.enum([
  "present",
  "absent",
  "excused",
  "late",
  "early_exit",
  "not_registered",
]);

export type AttendanceStatus = z.infer<typeof attendanceStatusEnum>;

export const listTeacherAttendanceSessionsInputSchema = z.object({
  date: civilDateSchema.optional(),
  classGroupId: z.string().guid().optional(),
  // As aulas de um professor (menu do professor). Só estreita: o professor vê
  // sempre só as suas.
  teacherId: z.string().guid().optional(),
});

export const getAttendanceCallSheetInputSchema = z.object({
  sessionId: z.string().guid().optional(),
  classGroupId: z.string().guid().optional(),
  subjectId: z.string().guid().optional(),
  date: z.string().optional(),
});

export const submitAttendanceCallBatchInputSchema = z.object({
  sessionId: z.string().guid(),
  /** Defesa do servidor contra replay offline noutra escola/conta. */
  offlineSchoolId: z.string().guid().optional(),
  offlineActorId: z.string().guid().optional(),
  /** Chave do envio na fila offline: repetir o mesmo devolve o mesmo resultado. */
  offlineOpId: z.string().uuid().optional(),
  offlineDeviceId: z.string().trim().min(1).max(128).optional(),
  markAllPresent: z.boolean().optional(),
  records: z.array(
    z.object({
      studentId: z.string().guid(),
      status: attendanceStatusEnum,
      notes: z.string().optional(),
    }),
  ),
});

export const editFinalizedAttendanceCallInputSchema = z.object({
  sessionId: z.string().guid(),
  reason: z.string().min(5, "O motivo deve ter pelo menos 5 caracteres."),
  records: z.array(
    z.object({
      studentId: z.string().guid(),
      status: attendanceStatusEnum,
      notes: z.string().optional(),
    }),
  ),
});

export const submitAttendanceJustificationInputSchema = z.object({
  studentId: z.string().guid(),
  sessionId: z.string().guid().optional(),
  attendanceRecordId: z.string().guid().optional(),
  reason: z.string().min(8, "A justificativa deve ter pelo menos 8 caracteres."),
  fileId: z.string().guid().optional(),
  fileName: z.string().optional(),
});

export const reviewAttendanceJustificationInputSchema = z.object({
  justificationId: z.string().guid(),
  status: z.enum(["approved", "rejected"]),
  reviewNotes: z.string().optional(),
});

export const getStudentAttendanceHistoryInputSchema = z.object({
  studentId: z.string().guid().optional(),
});

/**
 * Presente, dispensado (justificado), atrasado e saída antecipada contam a favor da
 * assiduidade; só a ausência sem justificação penaliza a taxa — a mesma regra da
 * exclusão por faltas (`absencePercentageFromStatuses`). A saída antecipada contava
 * aqui como falta: a ficha mostrava uma assiduidade pior do que a da pauta.
 * "not_registered" já é excluído antes de chegar aqui.
 */
export function computeAttendanceRate(records: Array<{ status: AttendanceStatus }>): number | null {
  if (records.length === 0) return null;
  const presentCount = records.filter(
    (r) =>
      r.status === "present" ||
      r.status === "excused" ||
      r.status === "late" ||
      r.status === "early_exit",
  ).length;
  return Math.round((presentCount / records.length) * 100);
}

/** Professores só podem abrir ou alterar sessões explicitamente atribuídas à sua ficha. */
export function teacherOwnsAttendanceSession(
  linkedTeacherId: string | null | undefined,
  sessionTeacherId: string | null | undefined,
): boolean {
  return Boolean(linkedTeacherId && sessionTeacherId && linkedTeacherId === sessionTeacherId);
}

type AdminDb = Awaited<ReturnType<typeof loadSgaAdminClient>>;

/**
 * Recalcula a taxa de presença de vários alunos numa só instrução
 * (`siga_recompute_attendance_rates`, migração 20260928230000). Antes eram duas
 * idas à base por aluno, e a leitura sujeita ao limite de 1000 linhas do
 * PostgREST. Se a função ainda não existir, faz o cálculo antigo aluno a aluno.
 * A taxa é derivada: uma falha aqui não desfaz a chamada já gravada.
 */
async function recomputeAttendanceRates(db: AdminDb, schoolId: string, studentIds: string[]) {
  const ids = [...new Set(studentIds)];
  if (ids.length === 0) return;
  const { error } = await db.rpc("siga_recompute_attendance_rates", {
    p_school_id: schoolId,
    p_student_ids: ids,
  });
  if (!error) return;
  if (error.code !== "PGRST202" && error.code !== "42883") {
    console.warn("[attendance] recálculo da taxa falhou:", error.message);
    return;
  }
  for (const studentId of ids) {
    await recomputeStudentAttendanceRateLegacy(db, schoolId, studentId);
  }
}

async function recomputeStudentAttendanceRateLegacy(
  db: AdminDb,
  schoolId: string,
  studentId: string,
) {
  try {
    const { data: records } = await db
      .from("siga_attendance_records")
      .select("status")
      .eq("school_id", schoolId)
      .eq("student_id", studentId)
      .neq("status", "not_registered");

    if (!records || records.length === 0) return;

    // `status` é texto com CHECK na base; os valores são os de AttendanceStatus.
    const rate = computeAttendanceRate(records as Array<{ status: AttendanceStatus }>);
    if (rate === null) return;

    await db
      .from("enrollments")
      .update({ attendance_rate: rate, updated_at: new Date().toISOString() })
      .eq("school_id", schoolId)
      .eq("student_id", studentId)
      .eq("status", "active");
  } catch {
    /* ignore fallback calculation error */
  }
}

export const listTeacherAttendanceSessions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => listTeacherAttendanceSessionsInputSchema.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    if (!context) throw new Error("Não autenticado.");
    // As aulas do dia (e as sessões que se criam para elas) são do corpo
    // docente: aluno e encarregado não chegam aqui, como na folha de chamada.
    const membership = await requireSgaWriterFor("pedagogica", context.supabase, context.userId, [
      "Administrador",
      "Secretaria",
      "Professor",
    ]);
    const db = await loadSgaAdminClient();

    const today = data.date || schoolTodayIso();

    // Leituras por páginas e com os `.in(...)` em lotes: a direcção vê as disciplinas
    // de todas as turmas, e com ~200 a lista passava o tamanho do URL — o erro era
    // ignorado e o ecrã ficava sem aulas.
    const reads = pagedReadClient(db);
    let classSubjectQuery = reads
      .from("class_subjects")
      .select("id, class_group_id, subject_id, teacher_id")
      .eq("school_id", membership.schoolId)
      .eq("status", "active");

    // O professor vê só as suas aulas; sem ficha de docente ligada, nenhuma
    // (antes via as da escola inteira).
    if (membership.appRole === "Professor") {
      const linked = await resolveUserLinkedEntities(db, membership.schoolId, context.userId);
      if (!linked.teacher_id)
        return {
          sessions: [],
          date: today,
          pendingCount: 0,
          presenceEnabled: null,
          presenceMode: "button" as const,
          viewerIsTeacher: membership.appRole === "Professor",
        };
      classSubjectQuery = classSubjectQuery.eq("teacher_id", linked.teacher_id);
    } else if (data.teacherId) {
      classSubjectQuery = classSubjectQuery.eq("teacher_id", data.teacherId);
    }
    if (data.classGroupId) {
      classSubjectQuery = classSubjectQuery.eq("class_group_id", data.classGroupId);
    }

    const { data: classSubjects, error: csError } = await classSubjectQuery;
    if (csError)
      throw publicDatabaseError(csError, "Não foi possível carregar turmas e disciplinas.");

    const classSubjectIds = (classSubjects ?? []).map((cs: { id: string }) => cs.id);
    if (classSubjectIds.length === 0) {
      return {
        sessions: [],
        date: today,
        pendingCount: 0,
        presenceEnabled: null,
        presenceMode: "button" as const,
        viewerIsTeacher: membership.appRole === "Professor",
      };
    }

    const agenda = await loadAcademicAgendaForRequest(
      { start: today, end: addDaysIso(today, 1), classGroupId: data.classGroupId },
      context,
    );
    const slots = agenda
      .filter((event) => event.extendedProps.source === "lesson" && !!event.end)
      .map((event) => ({
        id: event.extendedProps.sourceId.split("@")[0],
        class_subject_id: event.extendedProps.classSubjectId!,
        academic_year_id: event.extendedProps.academicYearId,
        starts_at: event.start.slice(11, 19),
        ends_at: event.end!.slice(11, 19),
        room: event.extendedProps.room ?? null,
      }))
      .filter((slot) => classSubjectIds.includes(slot.class_subject_id));
    if (!slots.length) {
      return {
        sessions: [],
        date: today,
        pendingCount: 0,
        presenceEnabled: null,
        presenceMode: "button" as const,
        viewerIsTeacher: membership.appRole === "Professor",
      };
    }

    const classGroupIds = [
      ...new Set((classSubjects ?? []).map((cs: { class_group_id: string }) => cs.class_group_id)),
    ];
    const subjectIds = [
      ...new Set((classSubjects ?? []).map((cs: { subject_id: string }) => cs.subject_id)),
    ];

    const [{ data: groups, error: groupError }, { data: subjects, error: subjectError }] =
      await Promise.all([
        reads
          .from("class_groups")
          .select("id, name")
          .eq("school_id", membership.schoolId)
          .in("id", classGroupIds),
        reads
          .from("subjects")
          .select("id, name")
          .eq("school_id", membership.schoolId)
          .in("id", subjectIds),
      ]);
    if (groupError || subjectError)
      throw publicDatabaseError(
        groupError ?? subjectError!,
        "Não foi possível carregar as aulas do dia.",
      );

    const groupMap = new Map(
      (groups ?? []).map((g: { id: string; name: string }) => [g.id, g.name]),
    );
    const subjectMap = new Map(
      (subjects ?? []).map((s: { id: string; name: string }) => [s.id, s.name]),
    );
    const csMap = new Map(
      (classSubjects ?? []).map(
        (cs: {
          id: string;
          class_group_id: string;
          subject_id: string;
          teacher_id: string | null;
        }) => [cs.id, cs],
      ),
    );

    // `*` traz também a presença do professor quando a migração 20261026083707 já
    // correu (sem ela, as colunas simplesmente não vêm).
    const { data: existingSessions, error: sessionsError } = await reads
      .from("siga_attendance_sessions")
      .select("*")
      .eq("school_id", membership.schoolId)
      .in(
        "timetable_slot_id",
        slots.map((slot) => slot.id),
      )
      .eq("lesson_date", today);
    if (sessionsError)
      throw publicDatabaseError(
        sessionsError,
        "Não foi possível verificar as sessões de presença.",
      );

    const sessionBySlotMap = new Map<
      string,
      { id: string; status: string } & Record<string, unknown>
    >(
      (
        (existingSessions ?? []) as Array<{
          timetable_slot_id: string | null;
          id: string;
          status: string;
        }>
      )
        .filter((s) => s.timetable_slot_id)
        .map((s) => [s.timetable_slot_id!, s]),
    );

    // Sessões que faltam para as aulas do dia: uma só escrita, com erro
    // verificado (antes era uma por aula e as falhas passavam em silêncio).
    const missing = (slots ?? []).filter(
      (slot: { id: string; class_subject_id: string }) =>
        csMap.has(slot.class_subject_id) && !sessionBySlotMap.has(slot.id),
    );
    // Criar as sessões é escrita: só com a guarda de escrita (escola que grava, conta sem
    // «Leitura» apenas). Sem ela, a lista mostra as aulas que já têm chamada aberta, em vez
    // de uma leitura gravar sessões vazias (análise 23, P3-3).
    const canOpenSessions =
      missing.length > 0 &&
      (await requireSgaWriterForWrite("pedagogica", context.supabase, context.userId, [
        "Administrador",
        "Secretaria",
        "Professor",
      ]).then(
        () => true,
        () => false,
      ));
    if (canOpenSessions) {
      const { error: createError } = await db.from("siga_attendance_sessions").upsert(
        missing.map((slot) => {
          const cs = csMap.get(slot.class_subject_id)!;
          return {
            school_id: membership.schoolId,
            academic_year_id: slot.academic_year_id,
            class_group_id: cs.class_group_id,
            subject_id: cs.subject_id,
            teacher_id: cs.teacher_id,
            timetable_slot_id: slot.id,
            lesson_date: today,
            starts_at: slot.starts_at,
            ends_at: slot.ends_at,
            status: "pending",
            created_by: context.userId,
          };
        }),
        { onConflict: "school_id,timetable_slot_id,lesson_date", ignoreDuplicates: true },
      );
      if (createError) {
        throw publicDatabaseError(createError, "Não foi possível preparar as aulas do dia.");
      }
      // Inclui as sessões que outro pedido criou entretanto, sem as actualizar.
      const { data: created, error: confirmError } = await reads
        .from("siga_attendance_sessions")
        .select("*")
        .eq("school_id", membership.schoolId)
        .eq("lesson_date", today)
        .in(
          "timetable_slot_id",
          missing.map((slot) => slot.id),
        );
      if (confirmError)
        throw publicDatabaseError(
          confirmError,
          "Não foi possível confirmar as sessões de presença.",
        );
      for (const row of (created ?? []) as Array<{
        id: string;
        status: string;
        timetable_slot_id: string | null;
      }>) {
        if (row.timetable_slot_id) sessionBySlotMap.set(row.timetable_slot_id, row);
      }
    }

    const sessionsList: Array<{
      id: string;
      class_group_id: string;
      class_group_name: string;
      subject_id: string;
      subject_name: string;
      timetable_slot_id: string | null;
      starts_at: string;
      ends_at: string;
      room: string | null;
      status: "pending" | "completed" | "cancelled";
      lesson_date: string;
      teacher_id: string | null;
      teacher_name: string | null;
      teacher_presence: TeacherPresenceFields;
    }> = [];

    let pendingCount = 0;
    const firstSession = sessionBySlotMap.values().next().value;
    // null: ainda não há aulas para saber se a migração da presença já correu.
    const presenceEnabled = firstSession ? readTeacherPresence(firstSession).enabled : null;

    // Nome do professor de cada aula, para a Direcção ver quem está (ou não) na sala.
    // O professor só vê as suas aulas e não precisa disto.
    const teacherNames = new Map<string, string>();
    if (membership.appRole !== "Professor") {
      const teacherIds = [
        ...new Set(
          (classSubjects ?? [])
            .map((cs: { teacher_id: string | null }) => cs.teacher_id)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      if (teacherIds.length) {
        const { data: teacherRows } = await reads
          .from("teachers")
          .select("id, person_id")
          .eq("school_id", membership.schoolId)
          .in("id", teacherIds);
        const personIds = (teacherRows ?? [])
          .map((row: { person_id: string | null }) => row.person_id)
          .filter((id): id is string => Boolean(id));
        if (personIds.length) {
          const { loadPeopleLite } = await import("@/features/people/lookup");
          const people = await loadPeopleLite(db, membership.schoolId, personIds);
          for (const row of (teacherRows ?? []) as Array<{
            id: string;
            person_id: string | null;
          }>) {
            const name = row.person_id ? people.get(row.person_id)?.full_name : null;
            if (name) teacherNames.set(row.id, name);
          }
        }
      }
    }

    for (const slot of slots ?? []) {
      const cs = csMap.get(slot.class_subject_id);
      if (!cs) continue;

      const existing = sessionBySlotMap.get(slot.id);
      // Sem permissão para abrir a chamada, a aula ainda sem sessão fica de fora.
      if (!existing && !canOpenSessions) continue;
      if (!existing)
        throw new Error(
          "Não foi possível confirmar a sessão de presença. Volte a carregar as aulas.",
        );
      const sessionId = existing?.id;
      const status: "pending" | "completed" | "cancelled" =
        (existing?.status as "pending" | "completed" | "cancelled" | undefined) ?? "pending";

      if (status === "pending") pendingCount += 1;

      sessionsList.push({
        id: sessionId ?? slot.id,
        class_group_id: cs.class_group_id,
        class_group_name: groupMap.get(cs.class_group_id) ?? "Turma",
        subject_id: cs.subject_id,
        subject_name: subjectMap.get(cs.subject_id) ?? "Disciplina",
        timetable_slot_id: slot.id,
        starts_at: slot.starts_at,
        ends_at: slot.ends_at,
        room: slot.room ?? null,
        status,
        lesson_date: today,
        teacher_id: cs.teacher_id ?? null,
        teacher_name: cs.teacher_id ? (teacherNames.get(cs.teacher_id) ?? null) : null,
        teacher_presence: readTeacherPresence(existing ?? null).fields,
      });
    }

    // Os lotes de ids não mantêm a ordem por hora entre si.
    sessionsList.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    return {
      sessions: sessionsList,
      date: today,
      pendingCount,
      presenceEnabled,
      presenceMode: await loadSchoolPresenceMode(db, membership.schoolId),
      viewerIsTeacher: membership.appRole === "Professor",
    };
  });

/**
 * Entre várias sessões da mesma turma e disciplina no mesmo dia (dois tempos),
 * escolhe a da aula em curso ou a próxima por fazer; senão, a última do dia.
 * Sem hora (`nowTime` nulo, outro dia), a primeira por fazer.
 */
export function pickLessonSession<
  T extends { status: string; starts_at: string | null; ends_at: string | null },
>(rows: T[], nowTime: string | null): T | null {
  if (rows.length === 0) return null;
  const sorted = [...rows]
    .filter((row) => row.status !== "cancelled")
    .sort((a, b) => String(a.starts_at ?? "").localeCompare(String(b.starts_at ?? "")));
  if (sorted.length === 0) return rows[0] ?? null;
  const pending = sorted.filter((row) => row.status !== "completed");
  if (nowTime) {
    const current = sorted.find(
      (row) =>
        row.starts_at &&
        row.ends_at &&
        String(row.starts_at).slice(0, 5) <= nowTime &&
        nowTime < String(row.ends_at).slice(0, 5),
    );
    if (current) return current;
    const next = pending.find(
      (row) => !row.starts_at || String(row.starts_at).slice(0, 5) >= nowTime,
    );
    if (next) return next;
  }
  return pending[0] ?? sorted[sorted.length - 1] ?? null;
}

/** O tempo do horário a ligar a uma sessão nova: o que está a decorrer, o próximo ou o primeiro. */
export function pickLessonSlot<T extends { starts_at: string; ends_at: string }>(
  slots: T[],
  nowTime: string | null,
): T | null {
  if (slots.length === 0) return null;
  const sorted = [...slots].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  if (nowTime) {
    const current = sorted.find(
      (slot) => slot.starts_at.slice(0, 5) <= nowTime && nowTime < slot.ends_at.slice(0, 5),
    );
    if (current) return current;
    const next = sorted.find((slot) => slot.starts_at.slice(0, 5) >= nowTime);
    if (next) return next;
    return sorted[sorted.length - 1] ?? null;
  }
  return sorted[0] ?? null;
}

export const getAttendanceCallSheet = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => getAttendanceCallSheetInputSchema.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    if (!context) throw new Error("Não autenticado.");
    // A folha de chamada lista a turma inteira: é do corpo docente, não dos alunos.
    const membership = await requireSgaWriterFor("pedagogica", context.supabase, context.userId, [
      "Administrador",
      "Secretaria",
      "Professor",
    ]);
    const db = await loadSgaAdminClient();

    let sessionRow: {
      id: string;
      class_group_id: string;
      subject_id: string;
      teacher_id: string | null;
      lesson_date: string;
      period_number: number;
      starts_at: string | null;
      ends_at: string | null;
      status: string;
      notes: string | null;
    } | null = null;

    if (data.sessionId) {
      const { data: s } = await db
        .from("siga_attendance_sessions")
        .select("*")
        .eq("id", data.sessionId)
        .eq("school_id", membership.schoolId)
        .maybeSingle();
      sessionRow = s;
    } else if (data.classGroupId && data.subjectId) {
      const today = data.date || schoolTodayIso();
      // Pode haver dois tempos da mesma disciplina no mesmo dia (uma sessão por
      // tempo). Antes lia-se com `maybeSingle()`: com duas sessões vinha erro, e o
      // código criava uma terceira, sem hora, e as presenças repartiam-se.
      const { data: sameDay, error: sameDayError } = await db
        .from("siga_attendance_sessions")
        .select("*")
        .eq("school_id", membership.schoolId)
        .eq("class_group_id", data.classGroupId)
        .eq("subject_id", data.subjectId)
        .eq("lesson_date", today);
      if (sameDayError) {
        throw publicDatabaseError(sameDayError, "Não foi possível abrir a chamada desta aula.");
      }
      sessionRow = pickLessonSession(
        (sameDay ?? []) as Array<NonNullable<typeof sessionRow>>,
        today === schoolTodayIso() ? nowTimeInLuanda() : null,
      );

      if (!sessionRow) {
        // Só se abre sessão para uma disciplina realmente atribuída à turma.
        const { data: classSubject } = await db
          .from("class_subjects")
          .select("id, teacher_id")
          .eq("school_id", membership.schoolId)
          .eq("class_group_id", data.classGroupId)
          .eq("subject_id", data.subjectId)
          .eq("status", "active")
          .maybeSingle();
        if (!classSubject) throw new Error("Turma ou disciplina não encontrada.");

        if (membership.appRole === "Professor") {
          const linked = await resolveUserLinkedEntities(db, membership.schoolId, context.userId);
          if (!teacherOwnsAttendanceSession(linked.teacher_id, classSubject.teacher_id)) {
            throw new Error("Não tem permissão para abrir a chamada de outro professor.");
          }
        }

        // Abrir a chamada grava uma sessão: pede a guarda de escrita, como gravar a chamada.
        // Uma escola suspensa ou uma conta só com «Leitura» em Pedagógica não cria sessões
        // vazias a partir de uma leitura (análise 23, P3-3).
        await requireSgaWriterForWrite("pedagogica", context.supabase, context.userId, [
          "Administrador",
          "Secretaria",
          "Professor",
        ]).catch(() => {
          throw new Error(
            "Ainda não há chamada aberta para esta aula, e esta conta não a pode abrir.",
          );
        });

        // Com tempo no horário nesse dia, a sessão fica ligada a ele (hora, sala e o
        // índice único por tempo e dia); sem horário, abre-se uma sessão avulsa.
        const { data: daySlots } = await db
          .from("timetable_slots")
          .select("id, starts_at, ends_at")
          .eq("school_id", membership.schoolId)
          .eq("class_subject_id", classSubject.id)
          .eq("weekday", new Date(`${today}T12:00:00Z`).getUTCDay())
          .eq("status", "active")
          .order("starts_at");
        const slot = pickLessonSlot(
          (daySlots ?? []) as Array<{ id: string; starts_at: string; ends_at: string }>,
          today === schoolTodayIso() ? nowTimeInLuanda() : null,
        );

        const { data: created, error: createError } = await db
          .from("siga_attendance_sessions")
          .insert({
            school_id: membership.schoolId,
            class_group_id: data.classGroupId,
            subject_id: data.subjectId,
            teacher_id: classSubject.teacher_id,
            timetable_slot_id: slot?.id ?? null,
            starts_at: slot?.starts_at ?? null,
            ends_at: slot?.ends_at ?? null,
            lesson_date: today,
            status: "pending",
            created_by: context.userId,
          })
          .select("*")
          .single();
        sessionRow = created;
        if (!sessionRow && createError?.code === "23505" && slot) {
          const { data: concurrent } = await db
            .from("siga_attendance_sessions")
            .select("*")
            .eq("school_id", membership.schoolId)
            .eq("timetable_slot_id", slot.id)
            .eq("lesson_date", today)
            .maybeSingle();
          sessionRow = concurrent;
        }
      }
    }

    if (!sessionRow) {
      throw new Error("Sessão de chamada não encontrada.");
    }

    let viewerIsSessionTeacher = false;
    if (membership.appRole === "Professor") {
      const linked = await resolveUserLinkedEntities(db, membership.schoolId, context.userId);
      if (!teacherOwnsAttendanceSession(linked.teacher_id, sessionRow.teacher_id)) {
        throw new Error("Não tem permissão para consultar a chamada de outro professor.");
      }
      viewerIsSessionTeacher = true;
    }
    const teacherPresence = readTeacherPresence(sessionRow as unknown as Record<string, unknown>);

    const [{ data: classGroup }, { data: subject }] = await Promise.all([
      db.from("class_groups").select("id, name").eq("id", sessionRow.class_group_id).single(),
      db.from("subjects").select("id, name").eq("id", sessionRow.subject_id).single(),
    ]);

    const { data: enrollments } = await db
      .from("enrollments")
      .select("id, student_id")
      .eq("school_id", membership.schoolId)
      .eq("class_group_id", sessionRow.class_group_id)
      .in("status", ["active", "pending"]);

    const studentIds = (enrollments ?? []).map((e: { student_id: string }) => e.student_id);

    const { data: studentRows } = studentIds.length
      ? await db.from("students").select("id, student_number, person_id").in("id", studentIds)
      : { data: [] as Array<{ id: string; student_number: string; person_id: string }> };

    const personIds = (studentRows ?? []).map((s: { person_id: string }) => s.person_id);
    const { loadPeopleLite } = await import("@/features/people/lookup");
    const peopleMap = await loadPeopleLite(db, membership.schoolId, personIds);

    const { data: existingRecords } = await db
      .from("siga_attendance_records")
      .select("id, student_id, status, notes")
      .eq("school_id", membership.schoolId)
      .eq("session_id", sessionRow.id);

    const recordByStudentMap = new Map(
      (existingRecords ?? []).map(
        (r: { student_id: string; status: string; notes: string | null }) => [r.student_id, r],
      ),
    );

    const studentsList = (studentRows ?? [])
      .map((st: { id: string; student_number: string; person_id: string }) => {
        const p = peopleMap.get(st.person_id);
        const rec = recordByStudentMap.get(st.id);
        return {
          student_id: st.id,
          student_number: st.student_number ?? "",
          full_name: p?.full_name ?? "Aluno",
          photo_url: p?.photo_url ?? null,
          status: (rec?.status as AttendanceStatus) || "not_registered",
          notes: rec?.notes ?? null,
        };
      })
      .sort((a, b) => a.full_name.localeCompare(b.full_name, "pt-PT"));

    return {
      session: {
        id: sessionRow.id,
        class_group_id: sessionRow.class_group_id,
        class_group_name: classGroup?.name ?? "Turma",
        subject_id: sessionRow.subject_id,
        subject_name: subject?.name ?? "Disciplina",
        lesson_date: sessionRow.lesson_date,
        period_number: sessionRow.period_number,
        starts_at: sessionRow.starts_at,
        ends_at: sessionRow.ends_at,
        status: sessionRow.status,
        notes: sessionRow.notes,
        teacher_presence: teacherPresence.fields,
        /** Falso enquanto a migração 20261026083707 não correr. */
        presence_enabled: teacherPresence.enabled,
        viewer_is_session_teacher: viewerIsSessionTeacher,
        viewer_can_register_presence:
          membership.appRole === "Administrador" || membership.appRole === "Secretaria",
        presence_mode: await loadSchoolPresenceMode(db, membership.schoolId),
      },
      students: studentsList,
      totalCount: studentsList.length,
    };
  });

/**
 * As faltas entram na pauta (o detalhe da pauta lê-as da chamada, ao vivo). Uma
 * chamada, uma correcção ou uma justificação num período cuja pauta (do período
 * ou anual) já é oficial mudava a percentagem de faltas de uma pauta homologada
 * ou publicada (auditoria 13). A regra é a das notas (`LOCKED_SHEET_STATUSES`).
 */
async function assertAttendanceNotLocked(
  db: Awaited<ReturnType<typeof loadSgaAdminClient>>,
  schoolId: string,
  session: { class_group_id: unknown; lesson_date?: unknown },
): Promise<void> {
  const classGroupId = session.class_group_id ? String(session.class_group_id) : "";
  const lessonDate = session.lesson_date ? String(session.lesson_date).slice(0, 10) : "";
  if (!classGroupId || !lessonDate) return;
  const { data: group } = await db
    .from("class_groups")
    .select("academic_year_id")
    .eq("school_id", schoolId)
    .eq("id", classGroupId)
    .maybeSingle();
  if (!group?.academic_year_id) return;
  const { data: term } = await db
    .from("terms")
    .select("id")
    .eq("school_id", schoolId)
    .eq("academic_year_id", String(group.academic_year_id))
    .lte("starts_on", lessonDate)
    .gte("ends_on", lessonDate)
    .limit(1)
    .maybeSingle();
  const { data: sheets, error } = await db
    .from("grade_sheets")
    .select("kind, term_id")
    .eq("school_id", schoolId)
    .eq("class_group_id", classGroupId)
    .in("status", LOCKED_SHEET_STATUSES);
  if (error) {
    throw publicDatabaseError(error, "Não foi possível confirmar se a pauta já é oficial.");
  }
  const locked = (sheets ?? []).some(
    (sheet: { kind: string; term_id: string | null }) =>
      sheet.kind === "annual" || (term?.id && String(sheet.term_id) === String(term.id)),
  );
  if (locked) {
    throw new Error(
      "A pauta deste período já é oficial: as presenças desta aula já não se alteram. Peça a alteração na pauta (Pedagógica → Pautas), com o motivo.",
    );
  }
}

export const submitAttendanceCallBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => submitAttendanceCallBatchInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (!context) throw new Error("Não autenticado.");
    const membership = await requireSgaWriterForWrite(
      "pedagogica",
      context.supabase,
      context.userId,
      ["Administrador", "Secretaria", "Professor"],
    );
    if (data.offlineSchoolId && data.offlineSchoolId !== membership.schoolId) {
      throw new Error("A escola activa é diferente da escola de origem do lançamento offline.");
    }
    if (data.offlineActorId && data.offlineActorId !== context.userId) {
      throw new Error("A conta actual é diferente da conta que realizou o lançamento offline.");
    }
    const db = await loadSgaAdminClient();
    const schoolId = membership.schoolId;
    const {
      offlineSchoolId: _school,
      offlineActorId: _actor,
      offlineOpId,
      offlineDeviceId,
      ...payload
    } = data;
    return withOfflineReceipt(
      {
        db,
        schoolId,
        actorId: context.userId,
        opId: offlineOpId,
        deviceId: offlineDeviceId,
        kind: "attendance.submit",
        payload,
        alreadyApplied: () => attendanceCallAlreadyApplied(db, schoolId, data),
      },
      async () => {
        const { data: session, error: sErr } = await db
          .from("siga_attendance_sessions")
          .select(
            "id, school_id, class_group_id, subject_id, teacher_id, status, lesson_date, starts_at",
          )
          .eq("id", data.sessionId)
          .eq("school_id", membership.schoolId)
          .single();

        if (sErr || !session) throw new Error("Sessão de chamada não encontrada.");
        await assertAttendanceNotLocked(db, membership.schoolId, session);
        // Chamada já fechada: mudar presenças é uma correcção, com motivo e
        // auditoria (editFinalizedAttendanceCall). Antes, reenviar a chamada
        // reescrevia-a sem rasto.
        if (session.status === "completed") {
          throw new Error(
            "Esta chamada já foi fechada. Use «Corrigir chamada» e indique o motivo.",
          );
        }
        // Aula cancelada não tem chamada: gravar presenças aqui contava-as na taxa (#128).
        if (session.status === "cancelled") {
          throw new Error("Esta aula foi cancelada: não tem chamada.");
        }

        if (membership.appRole === "Professor") {
          const linked = await resolveUserLinkedEntities(db, membership.schoolId, context.userId);
          if (!teacherOwnsAttendanceSession(linked.teacher_id, session.teacher_id)) {
            throw new Error("Não tem permissão para realizar a chamada de outro professor.");
          }
        }

        // Só alunos matriculados nesta turma entram na chamada.
        const { data: classEnrollments } = await db
          .from("enrollments")
          .select("student_id")
          .eq("school_id", membership.schoolId)
          .eq("class_group_id", session.class_group_id)
          .in("status", ["active", "pending"]);
        const enrolled = new Set((classEnrollments ?? []).map((row) => String(row.student_id)));
        const outsiders = data.records.filter((item) => !enrolled.has(item.studentId));
        if (outsiders.length) {
          throw new Error("A chamada inclui alunos que não estão matriculados nesta turma.");
        }

        // Uma só escrita para a turma inteira. Antes era um upsert por aluno, com o
        // erro ignorado: uma linha recusada pela base não impedia o "ok".
        const now = new Date().toISOString();
        if (data.records.length) {
          const { error: upsertError } = await db.from("siga_attendance_records").upsert(
            data.records.map((item) => ({
              school_id: membership.schoolId,
              session_id: session.id,
              student_id: item.studentId,
              status:
                data.markAllPresent && item.status === "not_registered" ? "present" : item.status,
              notes: item.notes ?? null,
              recorded_by: context.userId,
              updated_at: now,
            })),
            { onConflict: "session_id,student_id" },
          );
          if (upsertError)
            throw publicDatabaseError(upsertError, "Não foi possível gravar a chamada.");
        }
        await recomputeAttendanceRates(
          db,
          membership.schoolId,
          data.records.map((item) => item.studentId),
        );

        // Sem isto a chamada ficava "pendente" com as presenças gravadas; repetir é
        // seguro (o upsert acima é idempotente), por isso o erro sobe.
        const { error: completeError } = await db
          .from("siga_attendance_sessions")
          .update({
            status: "completed",
            updated_at: new Date().toISOString(),
            updated_by: context.userId,
          })
          .eq("id", session.id);
        if (completeError) {
          throw publicDatabaseError(completeError, "Presenças gravadas, mas a chamada não fechou.");
        }

        // Concluir a chamada no dia da aula também confirma que o professor esteve na
        // sala, se ainda não o tinha feito. Um envio offline que chega mais tarde não
        // conta: a hora de chegada ao servidor não é a hora da aula.
        // Só no modo «botão»: com o QR obrigatório a presença vem da leitura do QR, e
        // desligada não se regista.
        if (
          membership.appRole === "Professor" &&
          !offlineOpId &&
          String(session.lesson_date) === schoolTodayIso() &&
          (await loadSchoolPresenceMode(db, membership.schoolId)) === "button"
        ) {
          try {
            await recordTeacherCheckin(db, {
              schoolId: membership.schoolId,
              sessionId: String(session.id),
              userId: context.userId,
              method: "call",
              startsAt: session.starts_at ? String(session.starts_at) : null,
            });
          } catch (presenceError) {
            // A chamada já está gravada; a presença é um extra que não a desfaz.
            console.warn("[attendance] presença do professor não registada:", presenceError);
          }
        }

        return { ok: true, sessionId: session.id, count: data.records.length };
      },
    );
  });

/**
 * Depois de um envio offline que caiu a meio: a chamada já está fechada com estas
 * presenças? Então o envio entrou. Se alguém a corrigiu entretanto, não está, e o
 * reenvio é recusado («já foi fechada») em vez de reescrever a correcção.
 */
async function attendanceCallAlreadyApplied(
  db: Awaited<ReturnType<typeof loadSgaAdminClient>>,
  schoolId: string,
  data: z.infer<typeof submitAttendanceCallBatchInputSchema>,
) {
  const { data: session } = await db
    .from("siga_attendance_sessions")
    .select("id, status")
    .eq("id", data.sessionId)
    .eq("school_id", schoolId)
    .maybeSingle();
  if (!session || session.status !== "completed") return null;
  if (data.records.length) {
    const { data: rows, error } = await db
      .from("siga_attendance_records")
      .select("student_id, status")
      .eq("school_id", schoolId)
      .eq("session_id", session.id)
      .in(
        "student_id",
        data.records.map((item) => item.studentId),
      );
    if (error) return null;
    const stored = new Map((rows ?? []).map((row) => [String(row.student_id), String(row.status)]));
    const same = data.records.every(
      (item) =>
        stored.get(item.studentId) ===
        (data.markAllPresent && item.status === "not_registered" ? "present" : item.status),
    );
    if (!same) return null;
  }
  return { ok: true as const, sessionId: String(session.id), count: data.records.length };
}

export const editFinalizedAttendanceCall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => editFinalizedAttendanceCallInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (!context) throw new Error("Não autenticado.");
    const membership = await requireSgaWriterForWrite(
      "pedagogica",
      context.supabase,
      context.userId,
      ["Administrador", "Secretaria", "Professor"],
    );
    const db = await loadSgaAdminClient();

    const { data: session } = await db
      .from("siga_attendance_sessions")
      .select("id, school_id, lesson_date, created_at, class_group_id, teacher_id")
      .eq("id", data.sessionId)
      .eq("school_id", membership.schoolId)
      .single();

    if (!session) throw new Error("Sessão de chamada não encontrada.");
    await assertAttendanceNotLocked(db, membership.schoolId, session);

    // As mesmas regras da chamada normal: o professor só corrige as suas
    // chamadas, e só entram alunos matriculados nesta turma.
    if (membership.appRole === "Professor") {
      const linked = await resolveUserLinkedEntities(db, membership.schoolId, context.userId);
      if (!teacherOwnsAttendanceSession(linked.teacher_id, session.teacher_id)) {
        throw new Error("Não tem permissão para corrigir a chamada de outro professor.");
      }
    }
    const { data: classEnrollments } = await db
      .from("enrollments")
      .select("student_id")
      .eq("school_id", membership.schoolId)
      .eq("class_group_id", session.class_group_id)
      .in("status", ["active", "pending"]);
    const enrolled = new Set((classEnrollments ?? []).map((row) => String(row.student_id)));
    if (data.records.some((item) => !enrolled.has(item.studentId))) {
      throw new Error("A correcção inclui alunos que não estão matriculados nesta turma.");
    }

    const { data: existingRecords } = await db
      .from("siga_attendance_records")
      .select("id, student_id, status")
      .eq("session_id", session.id);

    const recordMap = new Map(
      (existingRecords ?? []).map((r: { id: string; student_id: string; status: string }) => [
        r.student_id,
        r,
      ]),
    );

    const changes = data.records
      .map((item) => {
        const prev = recordMap.get(item.studentId);
        return { item, prev, oldStatus: prev?.status ?? "not_registered" };
      })
      .filter(({ item, oldStatus }) => oldStatus !== item.status);

    if (changes.length) {
      // Primeiro o registo da correcção, depois a correcção: antes, se a auditoria
      // falhasse, as presenças ficavam mudadas sem rasto (só um aviso no servidor).
      const { data: auditRows, error: auditError } = await db
        .from("siga_attendance_audits")
        .insert(
          changes.map(({ item, prev, oldStatus }) => ({
            school_id: membership.schoolId,
            session_id: session.id,
            attendance_record_id: prev?.id ?? null,
            student_id: item.studentId,
            old_status: oldStatus,
            new_status: item.status,
            reason: data.reason.trim(),
            changed_by: context.userId,
          })),
        )
        .select("id");
      if (auditError) {
        throw publicDatabaseError(
          auditError,
          "Não foi possível registar a correcção. A chamada não foi alterada.",
        );
      }

      const now = new Date().toISOString();
      const { error: upsertError } = await db.from("siga_attendance_records").upsert(
        changes.map(({ item }) => ({
          school_id: membership.schoolId,
          session_id: session.id,
          student_id: item.studentId,
          status: item.status,
          notes: item.notes ?? null,
          recorded_by: context.userId,
          updated_at: now,
        })),
        { onConflict: "session_id,student_id" },
      );
      if (upsertError) {
        // O registo descreve uma correcção que não aconteceu: sai, se a tabela deixar.
        const ids = (auditRows ?? []).map((row: { id: string }) => row.id);
        if (ids.length) {
          await db.from("siga_attendance_audits").delete().in("id", ids);
        }
        throw publicDatabaseError(upsertError, "Não foi possível corrigir a chamada.");
      }

      await recomputeAttendanceRates(
        db,
        membership.schoolId,
        changes.map(({ item }) => item.studentId),
      );
    }

    return { ok: true, editedCount: data.records.length };
  });

export const submitAttendanceJustification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => submitAttendanceJustificationInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (!context) throw new Error("Não autenticado.");
    const membership = await resolveSgaMembershipAdmin(context.userId);
    if (!membership) throw new Error("Sem membership activa.");
    const db = await loadSgaAdminClient();
    assertCanSeeStudent(await loadStudentScope(db, membership, context.userId), data.studentId);
    // A aprovação marca este registo como justificado: tem de ser do próprio aluno.
    if (data.attendanceRecordId) {
      const { data: record } = await db
        .from("siga_attendance_records")
        .select("id")
        .eq("id", data.attendanceRecordId)
        .eq("school_id", membership.schoolId)
        .eq("student_id", data.studentId)
        .maybeSingle();
      if (!record) throw new Error("Registo de presença não encontrado para este aluno.");
    }

    // O anexo (atestado) tem de ser um ficheiro que quem envia consegue abrir nos
    // Arquivos, e o nome é o do ficheiro: antes vinham os dois do browser, sem
    // verificação, e quem decidia via só um nome.
    const attachment = data.fileId
      ? await loadShareableSchoolFile(
          db,
          membership.schoolId,
          data.fileId,
          context.userId,
          membership.appRole,
        )
      : null;

    const { data: justification, error } = await db
      .from("siga_attendance_justifications")
      .insert({
        school_id: membership.schoolId,
        student_id: data.studentId,
        session_id: data.sessionId ?? null,
        attendance_record_id: data.attendanceRecordId ?? null,
        reason: data.reason.trim(),
        file_id: attachment?.id ?? null,
        file_name: attachment?.name ?? null,
        status: "pending",
        submitted_by: context.userId,
      })
      .select("id, status")
      .single();

    if (error) throw publicDatabaseError(error, "Não foi possível enviar a justificativa.");
    return justification;
  });

type AttendanceDb = Awaited<ReturnType<typeof loadSgaAdminClient>>;

/**
 * Quem decide uma justificação: a Direcção e a Secretaria decidem todas; o professor
 * só as das suas aulas.
 */
async function assertMayDecideJustification(
  db: AttendanceDb,
  membership: { schoolId: string; allAppRoles: string[] },
  userId: string,
  just: { session_id: string | null; attendance_record_id: string | null },
) {
  const managesAll = membership.allAppRoles.some(
    (role) => role === "Administrador" || role === "Secretaria",
  );
  if (managesAll) return;
  let sessionId = just.session_id ? String(just.session_id) : null;
  if (!sessionId && just.attendance_record_id) {
    const { data: record } = await db
      .from("siga_attendance_records")
      .select("session_id")
      .eq("school_id", membership.schoolId)
      .eq("id", just.attendance_record_id)
      .maybeSingle();
    sessionId = record?.session_id ? String(record.session_id) : null;
  }
  const { data: ownSession } = sessionId
    ? await db
        .from("siga_attendance_sessions")
        .select("teacher_id")
        .eq("school_id", membership.schoolId)
        .eq("id", sessionId)
        .maybeSingle()
    : { data: null };
  const linked = await resolveUserLinkedEntities(db, membership.schoolId, userId);
  if (!teacherOwnsAttendanceSession(linked.teacher_id, ownSession?.teacher_id)) {
    throw new Error(
      "Só pode decidir justificativas das suas aulas. As restantes são da Direcção ou da Secretaria.",
    );
  }
}

/** Abre o anexo (atestado) de uma justificação, para quem a pode decidir. */
export const openAttendanceJustificationFile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ justificationId: z.string().guid() }).parse(input))
  .handler(async ({ data, context }) => {
    if (!context) throw new Error("Não autenticado.");
    const membership = await requireSgaWriterFor("pedagogica", context.supabase, context.userId, [
      "Administrador",
      "Secretaria",
      "Professor",
    ]);
    const db = await loadSgaAdminClient();
    const { data: just, error } = await db
      .from("siga_attendance_justifications")
      .select("id, session_id, attendance_record_id, file_id")
      .eq("id", data.justificationId)
      .eq("school_id", membership.schoolId)
      .maybeSingle();
    if (error) throw publicDatabaseError(error, "Não foi possível abrir o anexo.");
    if (!just?.file_id) throw new Error("Esta justificativa não tem anexo.");
    await assertMayDecideJustification(db, membership, context.userId, just);
    return { url: await signChatAttachmentFile(db, membership.schoolId, String(just.file_id)) };
  });

export const reviewAttendanceJustification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => reviewAttendanceJustificationInputSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (!context) throw new Error("Não autenticado.");
    const membership = await requireSgaWriterForWrite(
      "pedagogica",
      context.supabase,
      context.userId,
      ["Administrador", "Secretaria", "Professor"],
    );
    const db = await loadSgaAdminClient();

    const { data: just } = await db
      .from("siga_attendance_justifications")
      .select("id, school_id, student_id, attendance_record_id, session_id, status")
      .eq("id", data.justificationId)
      .eq("school_id", membership.schoolId)
      .single();

    if (!just) throw new Error("Justificativa não encontrada.");
    // Uma decisão por justificação: aprovar e depois rejeitar deixava a falta
    // justificada (a rejeição não a repunha).
    if (just.status && just.status !== "pending") {
      throw new Error("Esta justificativa já foi decidida.");
    }

    // A justificação aprovada tira a falta da contagem (e da exclusão por
    // faltas). O professor só decide as das suas próprias aulas; as outras são
    // da Direcção ou da Secretaria.
    await assertMayDecideJustification(db, membership, context.userId, just);

    // Aprovar torna a falta justificada: a pauta oficial já não muda por aqui.
    if (data.status === "approved") {
      let lockSessionId = just.session_id ? String(just.session_id) : null;
      if (!lockSessionId && just.attendance_record_id) {
        const { data: record } = await db
          .from("siga_attendance_records")
          .select("session_id")
          .eq("school_id", membership.schoolId)
          .eq("id", just.attendance_record_id)
          .maybeSingle();
        lockSessionId = record?.session_id ? String(record.session_id) : null;
      }
      if (lockSessionId) {
        const { data: lockSession } = await db
          .from("siga_attendance_sessions")
          .select("class_group_id, lesson_date")
          .eq("school_id", membership.schoolId)
          .eq("id", lockSessionId)
          .maybeSingle();
        if (lockSession) await assertAttendanceNotLocked(db, membership.schoolId, lockSession);
      }
    }

    const { data: decided, error: reviewError } = await db
      .from("siga_attendance_justifications")
      .update({
        status: data.status,
        review_notes: data.reviewNotes ?? null,
        reviewed_by: context.userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", just.id)
      // Duas pessoas a decidir ao mesmo tempo (uma aprova, outra rejeita): só a
      // primeira conta. Antes a rejeição gravava-se por cima e a falta ficava
      // justificada com a justificação «rejeitada».
      .eq("status", "pending")
      .select("id");
    if (reviewError) {
      throw publicDatabaseError(reviewError, "Não foi possível registar a decisão.");
    }
    if (!decided?.length) throw new Error("Esta justificativa já foi decidida.");

    if (data.status === "approved" && just.attendance_record_id) {
      const { error: excuseError } = await db
        .from("siga_attendance_records")
        .update({ status: "excused", updated_at: new Date().toISOString() })
        .eq("school_id", membership.schoolId)
        .eq("id", just.attendance_record_id)
        // Justificar não apaga uma presença: um registo «presente» fica como está (#128).
        .neq("status", "present");
      if (excuseError) {
        throw publicDatabaseError(excuseError, "Justificação aprovada, mas a falta não mudou.");
      }

      await recomputeAttendanceRates(db, membership.schoolId, [just.student_id]);
    }

    return { ok: true, status: data.status };
  });

export const getStudentAttendanceHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => getStudentAttendanceHistoryInputSchema.parse(input ?? {}))
  .handler(async ({ data, context }) => {
    if (!context) throw new Error("Não autenticado.");
    const membership = await resolveSgaMembershipAdmin(context.userId);
    if (!membership) throw new Error("Sem membership activa.");
    const db = await loadSgaAdminClient();

    const linked = await resolveUserLinkedEntities(
      db,
      membership.schoolId,
      context.userId,
      await resolveVerifiedAccountEmail(db, context.userId),
    );
    let targetStudentId = data.studentId || linked.student_id;

    if (membership.appRole === "Encarregado") {
      const allowedIds = linked.linked_students.map((s) => s.student_id);
      if (targetStudentId && !allowedIds.includes(targetStudentId)) {
        throw new Error("Não tem permissão para consultar dados deste educando.");
      }
      if (!targetStudentId && allowedIds.length > 0) {
        targetStudentId = allowedIds[0];
      }
    } else if (membership.appRole === "Aluno") {
      if (linked.student_id) targetStudentId = linked.student_id;
    }
    if (targetStudentId) {
      assertCanSeeStudent(await loadStudentScope(db, membership, context.userId), targetStudentId);
    }

    if (!targetStudentId) {
      return {
        records: [],
        stats: { total: 0, present: 0, absent: 0, excused: 0, late: 0, rate: 100 },
      };
    }

    const { data: records } = await db
      .from("siga_attendance_records")
      .select("id, session_id, status, notes, created_at")
      .eq("school_id", membership.schoolId)
      .eq("student_id", targetStudentId)
      .neq("status", "not_registered")
      .order("created_at", { ascending: false })
      .limit(100);

    // As contagens são de todo o histórico (a lista mostra só os últimos 100) e sem
    // «não registado», como em computeAttendanceRate. Antes eram só dos últimos 100 e
    // a taxa de um aluno com um ano de aulas saía de uma parte delas (#128).
    const countStatus = async (status: AttendanceStatus) => {
      const { count, error: countError } = await db
        .from("siga_attendance_records")
        .select("id", { count: "exact", head: true })
        .eq("school_id", membership.schoolId)
        .eq("student_id", targetStudentId)
        .eq("status", status);
      if (countError) {
        throw publicDatabaseError(countError, "Não foi possível contar as presenças.");
      }
      return count ?? 0;
    };
    const [present, absent, excused, late, earlyExit] = await Promise.all(
      (["present", "absent", "excused", "late", "early_exit"] as const).map(countStatus),
    );

    const sessionIds = [
      ...new Set((records ?? []).map((r: { session_id: string }) => r.session_id)),
    ];

    const { data: sessions } = sessionIds.length
      ? await db
          .from("siga_attendance_sessions")
          .select("id, class_group_id, subject_id, lesson_date, starts_at")
          .in("id", sessionIds)
      : {
          data: [] as Array<{
            id: string;
            class_group_id: string;
            subject_id: string;
            lesson_date: string;
            starts_at: string | null;
          }>,
        };

    const subjectIds = [
      ...new Set((sessions ?? []).map((s: { subject_id: string }) => s.subject_id)),
    ];
    const { data: subjects } = subjectIds.length
      ? await db.from("subjects").select("id, name").in("id", subjectIds)
      : { data: [] as Array<{ id: string; name: string }> };

    const subjectMap = new Map(
      (subjects ?? []).map((s: { id: string; name: string }) => [s.id, s.name]),
    );
    const sessionMap = new Map(
      (sessions ?? []).map(
        (s: { id: string; subject_id: string; lesson_date: string; starts_at: string | null }) => [
          s.id,
          s,
        ],
      ),
    );

    const formattedRecords = (records ?? []).map(
      (r: {
        id: string;
        session_id: string;
        status: string;
        notes: string | null;
        created_at: string;
      }) => {
        const sess = sessionMap.get(r.session_id);
        const subjectName = sess ? (subjectMap.get(sess.subject_id) ?? "Disciplina") : "Aula";
        const status = r.status as AttendanceStatus;

        return {
          id: r.id,
          session_id: r.session_id,
          subject_name: subjectName,
          date: sess?.lesson_date ?? r.created_at.slice(0, 10),
          time: sess?.starts_at ?? "",
          status,
          notes: r.notes ?? null,
        };
      },
    );

    // A mesma regra da ficha e da pauta (computeAttendanceRate): presente,
    // justificado, atrasado e saída antecipada contam a favor; «não registado» não conta.
    const total = present + absent + excused + late + earlyExit;
    const rate =
      total > 0 ? Math.round(((present + excused + late + earlyExit) / total) * 100) : 100;

    return {
      records: formattedRecords,
      stats: { total, present, absent, excused, late, rate },
    };
  });
