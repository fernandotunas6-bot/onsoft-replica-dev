import {
  desktopInvoke,
  isDesktopApp,
  isElectronDesktop,
  isTauriRuntime,
} from "@/lib/desktop-runtime";

/**
 * Utilitários para integração do SIGA com a app instalada (Electron 2.x ou Tauri 1.x).
 */

export interface HardwareCommandResult {
  success: boolean;
  message: string;
  bytes_sent: number;
}

export interface SystemInfo {
  os_type: string;
  arch: string;
  is_desktop_native: boolean;
}

export { isDesktopApp };

/**
 * Abre links externos no navegador padrão do sistema operativo (macOS / Windows).
 */
export async function openExternalLink(url: string): Promise<void> {
  const target = new URL(url);
  if (
    !["https:", "http:", "mailto:", "tel:"].includes(target.protocol) ||
    target.username ||
    target.password
  ) {
    throw new Error("Ligação externa não permitida.");
  }
  if (isDesktopApp()) {
    await desktopInvoke("open_external_url", { url: target.href });
    return;
  }

  if (typeof window !== "undefined") {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * Envia uma notificação do sistema apenas dentro da app instalada.
 * A permissão é solicitada somente quando esta função é chamada explicitamente.
 */
export async function notifyNative(title: string, body?: string): Promise<boolean> {
  if (isElectronDesktop()) {
    try {
      return await desktopInvoke<boolean>("desktop_notify", { title, body: body ?? "" });
    } catch (e) {
      console.warn("Erro ao enviar notificação nativa do SIGA", e);
      return false;
    }
  }
  if (!isTauriRuntime()) return false;

  try {
    const { isPermissionGranted, requestPermission, sendNotification } =
      await import("@tauri-apps/plugin-notification");

    let permissionGranted = await isPermissionGranted();
    if (!permissionGranted) {
      permissionGranted = (await requestPermission()) === "granted";
    }

    if (!permissionGranted) return false;

    sendNotification({ title, body });
    return true;
  } catch (e) {
    console.warn("Erro ao enviar notificação nativa do SIGA", e);
    return false;
  }
}

/**
 * Aciona o relé da catraca via TCP pela app instalada (Desktop).
 */
export async function pulseTurnstileRelay(
  ipAddress: string,
  gate: number,
  direction: "entry" | "exit",
): Promise<HardwareCommandResult> {
  if (isDesktopApp()) {
    try {
      return await desktopInvoke<HardwareCommandResult>("pulse_turnstile_relay", {
        ipAddress,
        gate,
        direction,
      });
    } catch (e) {
      console.warn("Erro ao invocar comando nativo pulse_turnstile_relay", e);
      return { success: false, message: String(e), bytes_sent: 0 };
    }
  }
  return {
    success: false,
    message:
      "O comando de catraca exige o SIGA Desktop ou o daemon local. Nenhum pulso foi enviado.",
    bytes_sent: 0,
  };
}

/**
 * Envia comando ESC/POS de impressão térmica via TCP pela app instalada (Desktop).
 */
export async function printThermalReceiptNative(
  printerIp: string,
  text: string,
): Promise<HardwareCommandResult> {
  if (isDesktopApp()) {
    try {
      return await desktopInvoke<HardwareCommandResult>("print_thermal_receipt_native", {
        printerIp,
        text,
      });
    } catch (e) {
      console.warn("Erro ao invocar comando nativo print_thermal_receipt_native", e);
      return { success: false, message: String(e), bytes_sent: 0 };
    }
  }
  return {
    success: false,
    message:
      "A impressão térmica exige o SIGA Desktop ou o daemon local. Nenhum recibo foi enviado.",
    bytes_sent: 0,
  };
}

/**
 * Obtém informações nativas sobre o sistema operativo e arquitetura.
 */
export async function getSystemInfo(): Promise<SystemInfo> {
  if (isDesktopApp()) {
    try {
      return await desktopInvoke<SystemInfo>("get_system_info");
    } catch (e) {
      console.warn("Erro ao invocar get_system_info", e);
    }
  }
  return {
    os_type: typeof navigator !== "undefined" ? navigator.platform : "web",
    arch: "unknown",
    is_desktop_native: false,
  };
}
