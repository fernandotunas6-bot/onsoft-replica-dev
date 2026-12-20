/**
 * Periféricos do posto: relé de catracas, impressora térmica e daemon Python local.
 *
 * Como na app Tauri: TCP só para IP privado explícito, com limites de ligação e
 * escrita; o daemon só em 127.0.0.1:8088, lista fechada de pedidos, sem proxy nem
 * redireccionamentos nem repetições. Um envio TCP bem-sucedido não prova que o papel
 * saiu nem que a catraca abriu; e uma falha nunca se repete sozinha, porque uma
 * transmissão parcial pode já ter accionado o dispositivo.
 */
import { request as httpRequest } from "node:http";
import { Socket } from "node:net";
import {
  CommandError,
  MAX_BRIDGE_RESPONSE_BYTES,
  bridgeRequest,
  privateHardwareAddress,
  thermalReceiptBuffer,
  turnstilePayload,
} from "./validation";

export type HardwareCommandResult = { success: boolean; message: string; bytes_sent: number };

const failure = (message: string): HardwareCommandResult => ({
  success: false,
  message,
  bytes_sent: 0,
});

function sendTcp(
  ip: string,
  port: number,
  payload: Buffer,
  connectTimeoutMs: number,
  writeTimeoutMs = 3000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = new Socket();
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(connectTimer);
      clearTimeout(writeTimer);
      socket.destroy();
      if (error) reject(error);
      else resolve();
    };
    let writeTimer: NodeJS.Timeout | undefined;
    const connectTimer = setTimeout(
      () => finish(new Error("tempo de ligação esgotado")),
      connectTimeoutMs,
    );
    socket.once("error", (error) => finish(error));
    socket.connect({ host: ip, port }, () => {
      clearTimeout(connectTimer);
      writeTimer = setTimeout(() => finish(new Error("tempo de envio esgotado")), writeTimeoutMs);
      socket.end(payload, () => finish());
    });
  });
}

export async function pulseTurnstileRelay(
  args: Record<string, unknown>,
): Promise<HardwareCommandResult> {
  let ip: string;
  let payload: Buffer;
  try {
    payload = turnstilePayload(args.gate, args.direction);
    ip = privateHardwareAddress(args.ipAddress);
  } catch (error) {
    return failure((error as Error).message);
  }
  const direction = String(args.direction).trim().toUpperCase();
  try {
    await sendTcp(ip, 4370, payload, 2000);
    return {
      success: true,
      message: `Nativo: pulso de ${direction} enviado para ${ip}`,
      bytes_sent: payload.length,
    };
  } catch (error) {
    return failure(`Erro de conexão com catraca ${ip}: ${(error as Error).message}`);
  }
}

export async function printThermalReceipt(
  args: Record<string, unknown>,
): Promise<HardwareCommandResult> {
  let ip: string;
  let buffer: Buffer;
  try {
    buffer = thermalReceiptBuffer(args.text);
    ip = privateHardwareAddress(args.printerIp);
  } catch (error) {
    return failure((error as Error).message);
  }
  try {
    await sendTcp(ip, 9100, buffer, 3000);
    return {
      success: true,
      message: `Nativo: dados enviados à impressora ${ip}`,
      bytes_sent: buffer.length,
    };
  } catch (error) {
    return failure(`Impressora térmica ${ip} inacessível: ${(error as Error).message}`);
  }
}

export type BridgeResponse = { status: number; body: string };

/** Origem que o daemon aceita da app Electron (ver `python/hardware_bridge`). */
export const DAEMON_ORIGIN = "app://siga-desktop";

export function hardwareBridgeRequest(
  args: Record<string, unknown>,
  port = 8088,
): Promise<BridgeResponse> {
  const { path, method, body } = bridgeRequest(args.path, args.method, args.body);
  const timeout = path === "/health" ? 2500 : 5000;
  return new Promise((resolve, reject) => {
    const unreachable = () =>
      new CommandError(
        "Daemon local inacessível ou operação sem resposta. Não repetir automaticamente uma operação física.",
      );
    const headers: Record<string, string | number> = {
      Accept: "application/json",
      Origin: DAEMON_ORIGIN,
    };
    if (body !== null) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = Buffer.byteLength(body, "utf8");
    }
    const req = httpRequest(
      { host: "127.0.0.1", port, path, method, headers, timeout, agent: false },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          reject(new CommandError("O daemon local tentou redireccionar o pedido."));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BRIDGE_RESPONSE_BYTES) {
            req.destroy();
            reject(new CommandError("Resposta do daemon local demasiado grande."));
            return;
          }
          chunks.push(chunk);
        });
        res.on("error", () => reject(new CommandError("Resposta incompleta do daemon local.")));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          try {
            JSON.parse(text);
          } catch {
            reject(new CommandError("O daemon local não devolveu JSON válido."));
            return;
          }
          resolve({ status, body: text });
        });
      },
    );
    req.on("timeout", () => req.destroy(unreachable()));
    req.on("error", () => reject(unreachable()));
    if (body !== null) req.write(body);
    req.end();
  });
}
