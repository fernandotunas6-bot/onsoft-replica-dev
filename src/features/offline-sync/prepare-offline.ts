import type { QueryClient } from "@tanstack/react-query";
import { academicCalendarKey } from "@/features/academic/calendar-status";
import { getLocalSnapshot, putLocalSnapshot } from "@/lib/offline/local-sync-store";
import { saveOfflineSnapshot, SNAPSHOT_TTL_SECONDS } from "@/lib/offline/offline-snapshots";

/**
 * «Preparar para trabalhar sem rede» (SIGA Desktop 2.x): com rede, descarrega já o que o
 * professor precisa para o dia e grava a cópia de trabalho selada, em vez de esperar que
 * cada ecrã seja aberto.
 *
 * Só usa as funções de servidor que os ecrãs já chamam, com as mesmas chaves, e só para
 * **hoje**: `listTeacherAttendanceSessions` cria as sessões de chamada do dia pedido, por
 * isso pedir dias futuros criaria sessões antecipadas na produção (e chamadas «em falta»
 * se o horário mudasse). Abrir a folha pelo id da sessão é só leitura.
 *
 * Nada de finanças nem das definições da escola (IBAN, AGT): ficam fora da cópia.
 */

export const PREPARED_DATASET = "workset/v1";
/** Folhas de chamada descarregadas de cada vez (um professor tem menos aulas por dia). */
export const MAX_PREPARED_SHEETS = 20;
const CONCURRENCY = 3;

export type PreparedWork = {
  preparedAt: string;
  /** Dia civil de Luanda a que a preparação se refere. */
  date: string;
  lessons: number;
  sheets: number;
  /** Folhas que não vieram (a chamada dessa aula precisa de rede). */
  failed: number;
  /** Consultas guardadas na cópia de trabalho. */
  saved: number;
};

type Scope = { schoolId: string; actorId: string };

type TeacherDay = {
  sessions: Array<{ id: string; status: string }>;
};

/** O que os ecrãs pedem; injectável nos testes. */
export type PrepareFetchers = {
  teacherWorkspace: () => Promise<unknown>;
  yearWorkspace: (academicYearId: string | null) => Promise<unknown>;
  teacherDay: (date: string) => Promise<TeacherDay>;
  attendanceSheet: (sessionId: string) => Promise<unknown>;
  passingValue: () => Promise<unknown>;
  academicCalendar: (academicYearId: string | null) => Promise<unknown>;
};

const defaultFetchers: PrepareFetchers = {
  teacherWorkspace: async () => {
    const { listPedagogicalWorkspace } = await import("@/features/academic/server");
    return listPedagogicalWorkspace({});
  },
  yearWorkspace: async (academicYearId) => {
    const { listPedagogicalWorkspace } = await import("@/features/academic/server");
    return listPedagogicalWorkspace({ data: academicYearId ? { academicYearId } : {} });
  },
  teacherDay: async (date) => {
    const { listTeacherAttendanceSessions } =
      await import("@/features/pedagogica/attendance-server");
    return listTeacherAttendanceSessions({ data: { date } }) as Promise<TeacherDay>;
  },
  attendanceSheet: async (sessionId) => {
    const { getAttendanceCallSheet } = await import("@/features/pedagogica/attendance-server");
    return getAttendanceCallSheet({
      data: { sessionId, classGroupId: undefined, subjectId: undefined, date: undefined },
    });
  },
  passingValue: async () => {
    const { getActivePassingValue } = await import("@/features/academic/assessment-models");
    return getActivePassingValue();
  },
  academicCalendar: async (academicYearId) => {
    const { listAcademicCalendar } = await import("@/features/academic/academic-calendar");
    return listAcademicCalendar({ data: { academicYearId: academicYearId ?? undefined } });
  },
};

/**
 * Descarrega o trabalho de hoje e grava a cópia. Lança se não houver rede ou se as aulas
 * do dia não vierem; uma folha que falhe conta em `failed` e não pára as outras.
 */
export async function prepareOfflineWork(
  queryClient: QueryClient,
  scope: Scope & { date: string; academicYearId: string | null },
  fetchers: PrepareFetchers = defaultFetchers,
): Promise<PreparedWork> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("Sem ligação. Ligue-se à Internet para preparar o trabalho de hoje.");
  }
  const fetch = <T>(queryKey: readonly unknown[], queryFn: () => Promise<T>) =>
    queryClient.fetchQuery({ queryKey, queryFn, staleTime: 0 });

  // As mesmas chaves dos ecrãs: painel do professor, pedagógica e pauta.
  const [, , day] = await Promise.all([
    fetch(["pedagogical-workspace"], fetchers.teacherWorkspace),
    fetch(["academic", "pedagogical-workspace", scope.academicYearId], () =>
      fetchers.yearWorkspace(scope.academicYearId),
    ),
    fetch(["teacher-attendance-sessions", scope.date], () => fetchers.teacherDay(scope.date)),
  ]);
  // Pequenos e não essenciais: se falharem, a pauta usa os valores por omissão.
  await Promise.allSettled([
    fetch(["academic", "passing-value"], fetchers.passingValue),
    fetch(academicCalendarKey(scope.schoolId, scope.academicYearId), () =>
      fetchers.academicCalendar(scope.academicYearId),
    ),
  ]);

  const sessions = (day?.sessions ?? [])
    .filter((session) => session.status !== "cancelled")
    .slice(0, MAX_PREPARED_SHEETS);
  let sheets = 0;
  let failed = 0;
  for (let i = 0; i < sessions.length; i += CONCURRENCY) {
    const batch = sessions.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map((session) =>
        // Chave igual à do diálogo da chamada aberto pelo id da sessão.
        fetch(["attendance-sheet", session.id, undefined, undefined, undefined], () =>
          fetchers.attendanceSheet(session.id),
        ),
      ),
    );
    for (const result of results) {
      if (result.status === "fulfilled") sheets += 1;
      else failed += 1;
    }
  }

  const saved = await saveOfflineSnapshot(queryClient, scope);
  const summary: PreparedWork = {
    preparedAt: new Date().toISOString(),
    date: scope.date,
    lessons: day?.sessions?.length ?? 0,
    sheets,
    failed,
    saved,
  };
  await putLocalSnapshot({
    schoolId: scope.schoolId,
    actorId: scope.actorId,
    dataset: PREPARED_DATASET,
    value: JSON.stringify(summary),
    ttlSeconds: SNAPSHOT_TTL_SECONDS,
  });
  return summary;
}

/** O resumo da última preparação desta escola e pessoa, se ainda for válido. */
export async function readPreparedWork(scope: Scope): Promise<PreparedWork | null> {
  const snapshot = await getLocalSnapshot({ ...scope, dataset: PREPARED_DATASET }).catch(
    () => null,
  );
  if (!snapshot) return null;
  try {
    const value = JSON.parse(snapshot.value) as Partial<PreparedWork>;
    if (
      typeof value.preparedAt !== "string" ||
      typeof value.date !== "string" ||
      ![value.lessons, value.sheets, value.failed, value.saved].every(
        (n) => typeof n === "number" && Number.isInteger(n) && n >= 0,
      )
    ) {
      return null;
    }
    return value as PreparedWork;
  } catch {
    return null;
  }
}
