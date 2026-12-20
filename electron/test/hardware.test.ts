import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  DAEMON_ORIGIN,
  hardwareBridgeRequest,
  printThermalReceipt,
  pulseTurnstileRelay,
} from "../src/hardware";

let server: Server | null = null;
afterEach(() => {
  server?.close();
  server = null;
});

function daemon(handler: Parameters<typeof createServer>[1]): Promise<number> {
  server = createServer(handler);
  return new Promise((resolve) =>
    server!.listen(0, "127.0.0.1", () => resolve((server!.address() as AddressInfo).port)),
  );
}

describe("periféricos", () => {
  it("o pedido ao daemon leva a origem da app e devolve o JSON", async () => {
    let seen: { origin?: string; method?: string; body?: string } = {};
    const port = await daemon((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        seen = { origin: req.headers.origin, method: req.method, body };
        res.setHeader("Content-Type", "application/json");
        res.end('{"ok":true}');
      });
    });
    const response = await hardwareBridgeRequest(
      { path: "/hardware/turnstile/open", method: "POST", body: '{"gate":2}' },
      port,
    );
    expect(response).toEqual({ status: 200, body: '{"ok":true}' });
    expect(seen).toEqual({ origin: DAEMON_ORIGIN, method: "POST", body: '{"gate":2}' });
  });

  it("redireccionamento e resposta que não é JSON são recusados", async () => {
    let port = await daemon((_req, res) => {
      res.statusCode = 302;
      res.setHeader("Location", "http://mal.example/");
      res.end();
    });
    await expect(hardwareBridgeRequest({ path: "/health", method: "GET" }, port)).rejects.toThrow(
      "redireccionar",
    );
    server?.close();
    port = await daemon((_req, res) => res.end("<html>"));
    await expect(hardwareBridgeRequest({ path: "/health", method: "GET" }, port)).rejects.toThrow(
      "JSON válido",
    );
  });

  it("daemon desligado: erro que pede para não repetir a operação física", async () => {
    const port = await daemon(() => undefined);
    server?.close();
    await expect(hardwareBridgeRequest({ path: "/health", method: "GET" }, port)).rejects.toThrow(
      "Não repetir automaticamente",
    );
  });

  it("catraca e impressora recusam loopback e IP público sem enviar nada", async () => {
    for (const ipAddress of ["127.0.0.1", "8.8.8.8"]) {
      const result = await pulseTurnstileRelay({ ipAddress, gate: 1, direction: "entry" });
      expect(result).toMatchObject({ success: false, bytes_sent: 0 });
    }
    const receipt = await printThermalReceipt({ printerIp: "192.168.1.20", text: "  " });
    expect(receipt).toMatchObject({ success: false, bytes_sent: 0 });
  });
});
