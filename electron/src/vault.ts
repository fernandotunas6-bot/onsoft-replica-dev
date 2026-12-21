/**
 * Cofre do posto (`portal_vault_*`): a sessão do SIGA e a fila de lançamentos sem rede.
 *
 * Mesmo contrato da app Tauri (que usava o Stronghold):
 *  - abre com o PIN do posto (6 caracteres ou mais); a primeira abertura cria o cofre;
 *  - 5 PIN errados seguidos bloqueiam 1 minuto;
 *  - «Esqueci o PIN» apaga o cofre (é preciso entrar de novo; os dados da escola não se
 *    perdem, estão no servidor);
 *  - valores até 64 KiB, chaves `[A-Za-z0-9._:-]` até 128 caracteres.
 *
 * Cifra: AES-256-GCM com chave derivada do PIN por scrypt (N=2^16, r=8, p=1, sal de 32
 * bytes). Por fora, quando o sistema a oferece, a protecção do utilizador do computador
 * (DPAPI no Windows, Keychain no macOS, `safeStorage` do Electron): o ficheiro copiado
 * para outra máquina não se abre, nem deixa tentar PINs fora deste computador.
 *
 * Os comandos `portal_vault_*` gravam sempre no mesmo ficheiro: o portal nunca indica
 * um caminho.
 */
import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
  scrypt as scryptCallback,
} from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { promisify } from "node:util";
import { writeFileAtomic } from "./files";
import {
  CommandError,
  MAX_PASSWORD_LEN,
  MAX_VALUE_BYTES,
  MIN_PIN_LEN,
  requireString,
  utf8Bytes,
  validKey,
} from "./validation";

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

export const OUTBOX_KEY = "siga.offline-outbox";
export const MAX_FAILURES = 5;
export const LOCKOUT_MS = 60_000;
const FORMAT = "siga-vault";
const VERSION = 1;
const AAD = Buffer.from("siga-vault/1", "utf8");

export type KdfParams = { N: number; r: number; p: number };
const DEFAULT_KDF: KdfParams = { N: 2 ** 16, r: 8, p: 1 };

/** Protecção do sistema operativo para o utilizador actual (safeStorage do Electron). */
export interface DeviceProtection {
  /** `false` sem cofre do sistema (ex.: Linux sem chaveiro). */
  available(): boolean;
  protect(data: Buffer): Buffer;
  unprotect(data: Buffer): Buffer;
}

type VaultFile = {
  format: typeof FORMAT;
  v: typeof VERSION;
  kdf: KdfParams & { name: "scrypt"; salt: string };
  wrap: "device" | "none";
  payload: string;
};

type Opened = { key: Buffer; salt: Buffer; kdf: KdfParams; entries: Map<string, string> };

export class PortalVault {
  private opened: Opened | null = null;
  private failures = 0;
  private blockedUntil = 0;
  /** Gravações em fila: duas escritas seguidas nunca se cruzam no disco. */
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly device: DeviceProtection,
    private readonly kdf: KdfParams = DEFAULT_KDF,
    private readonly now: () => number = Date.now,
  ) {}

  exists(): boolean {
    return existsSync(this.file);
  }

  isOpen(): boolean {
    return this.opened !== null;
  }

  async unlock(password: unknown): Promise<void> {
    const pin = requireString(password, `O PIN tem de ter pelo menos ${MIN_PIN_LEN} caracteres.`);
    if (!pin.trim() || [...pin].length < MIN_PIN_LEN || utf8Bytes(pin) > MAX_PASSWORD_LEN) {
      throw new CommandError(`O PIN tem de ter pelo menos ${MIN_PIN_LEN} caracteres.`);
    }
    const now = this.now();
    if (this.blockedUntil > now) {
      const seconds = Math.max(1, Math.ceil((this.blockedUntil - now) / 1000));
      throw new CommandError(`Demasiadas tentativas com o PIN errado. Aguarde ${seconds} s.`);
    }

    if (!this.exists()) {
      const salt = randomBytes(32);
      const key = await deriveKey(pin, salt, this.kdf);
      const opened: Opened = { key, salt, kdf: this.kdf, entries: new Map() };
      // Grava logo: o PIN fica definido mesmo que a pessoa feche a app sem guardar nada.
      await this.persist(opened);
      this.lockMemory();
      this.opened = opened;
      this.succeeded();
      return;
    }

    const file = this.readFile();
    const salt = Buffer.from(file.kdf.salt, "base64");
    const kdf = { N: file.kdf.N, r: file.kdf.r, p: file.kdf.p };
    const key = await deriveKey(pin, salt, kdf);
    let entries: Map<string, string>;
    try {
      entries = decryptEntries(key, this.unwrap(file));
    } catch (error) {
      key.fill(0);
      if (error instanceof CommandError) throw error;
      this.failed();
      throw new CommandError("PIN incorrecto ou cofre danificado.");
    }
    this.lockMemory();
    this.opened = { key, salt, kdf, entries };
    this.succeeded();
  }

  /** Fecha o cofre: os segredos deixam de estar em memória até novo desbloqueio. */
  lock(): void {
    this.lockMemory();
  }

  /** «Esqueci o PIN»: fecha e apaga o cofre. O próximo desbloqueio cria um novo. */
  reset(): void {
    this.lockMemory();
    this.succeeded();
    try {
      rmSync(this.file, { force: true });
    } catch (error) {
      throw new CommandError(`Não foi possível apagar o cofre: ${(error as Error).message}`);
    }
  }

  get(key: unknown): string | null {
    const valid = validKey(key);
    return this.requireOpen().entries.get(valid) ?? null;
  }

  async set(key: unknown, value: unknown): Promise<void> {
    const valid = validKey(key);
    const text = requireString(value, "Valor do cofre inválido.");
    if (utf8Bytes(text) > MAX_VALUE_BYTES) {
      throw new CommandError("Valor demasiado grande para o cofre.");
    }
    const opened = this.requireOpen();
    const previous = opened.entries.get(valid);
    opened.entries.set(valid, text);
    try {
      await this.persist(opened);
    } catch (error) {
      if (previous === undefined) opened.entries.delete(valid);
      else opened.entries.set(valid, previous);
      throw error;
    }
  }

  async remove(key: unknown): Promise<void> {
    const valid = validKey(key);
    const opened = this.requireOpen();
    const previous = opened.entries.get(valid);
    if (previous === undefined) return;
    opened.entries.delete(valid);
    try {
      await this.persist(opened);
    } catch (error) {
      opened.entries.set(valid, previous);
      throw error;
    }
  }

  /**
   * Subchaves para a base local (`sync-store.ts`): cifra e HMAC, derivadas por HKDF da
   * chave do PIN. Só com o cofre aberto; o PIN nunca sai daqui. Quem as recebe limpa-as.
   */
  syncKeys(): { enc: Buffer; mac: Buffer } {
    const opened = this.requireOpen();
    const derive = (info: string) =>
      Buffer.from(hkdfSync("sha256", opened.key, opened.salt, `siga-sync/1/${info}`, 32));
    return { enc: derive("enc"), mac: derive("mac") };
  }

  /**
   * Antes de instalar uma versão nova: com o cofre fechado (não se pode ver a fila) ou
   * com qualquer lançamento na fila offline, recusa. Não confia na contagem do portal.
   */
  ensureUpdateSafe(): void {
    if (!this.exists()) return;
    if (!this.opened) {
      throw new CommandError(
        "Desbloqueie o cofre deste computador antes de instalar uma actualização.",
      );
    }
    if (this.opened.entries.has(OUTBOX_KEY)) {
      throw new CommandError(
        "Existem lançamentos no cofre offline. Verifique-os no SIGA antes de actualizar.",
      );
    }
  }

  private requireOpen(): Opened {
    if (!this.opened) throw new CommandError("O cofre está fechado.");
    return this.opened;
  }

  private lockMemory() {
    if (this.opened) this.opened.key.fill(0);
    this.opened = null;
  }

  private failed() {
    this.failures += 1;
    if (this.failures >= MAX_FAILURES) {
      this.failures = 0;
      this.blockedUntil = this.now() + LOCKOUT_MS;
    }
  }

  private succeeded() {
    this.failures = 0;
    this.blockedUntil = 0;
  }

  private readFile(): VaultFile {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.file, "utf8"));
    } catch {
      throw new CommandError("O ficheiro do cofre está danificado.");
    }
    const file = parsed as Partial<VaultFile>;
    const kdf = file?.kdf;
    if (
      file?.format !== FORMAT ||
      file.v !== VERSION ||
      kdf?.name !== "scrypt" ||
      typeof kdf.salt !== "string" ||
      ![kdf.N, kdf.r, kdf.p].every((n) => Number.isInteger(n) && (n as number) > 0) ||
      (kdf.N as number) > 2 ** 20 ||
      (file.wrap !== "device" && file.wrap !== "none") ||
      typeof file.payload !== "string"
    ) {
      throw new CommandError("O ficheiro do cofre está danificado.");
    }
    return file as VaultFile;
  }

  private unwrap(file: VaultFile): Buffer {
    const payload = Buffer.from(file.payload, "base64");
    if (file.wrap === "none") return payload;
    if (!this.device.available()) {
      throw new CommandError(
        "Este cofre está protegido pela conta do computador, que não está disponível agora.",
      );
    }
    try {
      return this.device.unprotect(payload);
    } catch {
      throw new CommandError(
        "Este cofre foi criado noutro computador ou noutra conta do sistema e não abre aqui.",
      );
    }
  }

  private persist(opened: Opened): Promise<void> {
    const write = this.writing.then(() => {
      const sealed = encryptEntries(opened.key, opened.entries);
      const wrap = this.device.available() ? "device" : "none";
      const file: VaultFile = {
        format: FORMAT,
        v: VERSION,
        kdf: { name: "scrypt", ...opened.kdf, salt: opened.salt.toString("base64") },
        wrap,
        payload: (wrap === "device" ? this.device.protect(sealed) : sealed).toString("base64"),
      };
      try {
        writeFileAtomic(this.file, JSON.stringify(file));
      } catch {
        throw new CommandError("Não foi possível gravar o cofre.");
      }
    });
    this.writing = write.catch(() => undefined);
    return write;
  }
}

function deriveKey(pin: string, salt: Buffer, kdf: KdfParams): Promise<Buffer> {
  // 128 * N * r bytes de memória (64 MiB com os valores por omissão).
  return scrypt(pin.normalize("NFC"), salt, 32, { ...kdf, maxmem: 256 * 1024 * 1024 });
}

function encryptEntries(key: Buffer, entries: Map<string, string>): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(AAD);
  const plain = Buffer.from(JSON.stringify(Object.fromEntries(entries)), "utf8");
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  plain.fill(0);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

function decryptEntries(key: Buffer, sealed: Buffer): Map<string, string> {
  if (sealed.length < 28) throw new Error("curto");
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
  decipher.setAAD(AAD);
  decipher.setAuthTag(sealed.subarray(12, 28));
  const plain = Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
  const parsed = JSON.parse(plain.toString("utf8")) as Record<string, unknown>;
  plain.fill(0);
  const entries = new Map<string, string>();
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === "string") entries.set(key, value);
  }
  return entries;
}
