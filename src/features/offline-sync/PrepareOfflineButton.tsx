import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CloudCheck, CloudDownload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FeedbackIcon } from "@/components/ui/feedback-icon";
import { readStoredActiveSchool } from "@/features/auth/active-school";
import { useSchoolSettings } from "@/features/auth/use-school-settings";
import { todayInLuanda } from "@/features/calendar/dates";
import {
  prepareOfflineWork,
  readPreparedWork,
  type PreparedWork,
} from "@/features/offline-sync/prepare-offline";
import { useOnlineStatus } from "@/hooks/use-breakpoint";
import { localSyncStatus } from "@/lib/offline/local-sync-store";
import { currentUserId } from "@/lib/offline/outbox-session";
import { toast } from "@/lib/toast";

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-PT", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Luanda",
  });

/**
 * Botão do painel do professor que prepara o dia para trabalhar sem rede. Só aparece na
 * app de computador com a base local (SIGA Desktop 2.x); no navegador e na app Tauri não
 * se mostra, porque lá a cópia de trabalho não existe.
 */
export function PrepareOfflineButton() {
  const queryClient = useQueryClient();
  const { selectedYearId } = useSchoolSettings();
  const { online } = useOnlineStatus();
  const [available, setAvailable] = useState(false);
  const [prepared, setPrepared] = useState<PreparedWork | null>(null);
  const [busy, setBusy] = useState(false);
  const schoolId = readStoredActiveSchool();

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!(await localSyncStatus()) || !active) return;
      setAvailable(true);
      const actorId = await currentUserId();
      if (!actorId || !schoolId) return;
      const last = await readPreparedWork({ schoolId, actorId });
      if (active) setPrepared(last);
    })();
    return () => {
      active = false;
    };
  }, [schoolId]);

  if (!available) return null;

  const today = todayInLuanda();
  const readyToday = prepared?.date === today;

  const prepare = async () => {
    const actorId = await currentUserId();
    if (!actorId || !schoolId) {
      toast.error("Sem sessão ou sem escola escolhida: não é possível preparar.");
      return;
    }
    setBusy(true);
    try {
      const result = await prepareOfflineWork(queryClient, {
        schoolId,
        actorId,
        date: today,
        academicYearId: selectedYearId,
      });
      setPrepared(result);
      const chamadas = `${result.sheets} ${result.sheets === 1 ? "chamada" : "chamadas"}`;
      if (result.failed > 0) {
        toast.warning("Preparado em parte", {
          description: `${chamadas} de hoje ficaram neste computador; ${result.failed} não vieram e precisam de rede.`,
        });
      } else {
        toast.success("Pronto para trabalhar sem rede", {
          description: `${chamadas} de hoje, as suas turmas e as pautas ficaram neste computador. O que lançar sem rede segue quando a Internet voltar.`,
        });
      }
    } catch (error) {
      toast.error("Não foi possível preparar o trabalho sem rede.", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  const label = busy
    ? "A preparar…"
    : readyToday
      ? `Pronto sem rede · ${clock(prepared.preparedAt)}`
      : "Preparar sem rede";
  const title = readyToday
    ? `Preparado às ${clock(prepared.preparedAt)}: ${prepared.sheets} chamadas de hoje. Toque para actualizar.`
    : online
      ? "Descarrega as aulas e chamadas de hoje, as suas turmas e as pautas para este computador."
      : "Precisa de rede para preparar.";

  return (
    <Button
      size="sm"
      variant="outline"
      className="gap-1.5 text-xs font-medium"
      onClick={() => void prepare()}
      disabled={busy || !online}
      title={title}
      aria-label={title}
    >
      {busy ? (
        <FeedbackIcon state="processing" className="size-3.5" />
      ) : readyToday ? (
        <CloudCheck className="size-3.5" aria-hidden />
      ) : (
        <CloudDownload className="size-3.5" aria-hidden />
      )}
      {label}
    </Button>
  );
}
