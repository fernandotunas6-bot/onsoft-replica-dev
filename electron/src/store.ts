/**
 * Definições do posto (`portal_store_*`): IPs de catracas e impressoras, preferências.
 * Um ficheiro JSON na pasta de dados da app (`siga-portal.json`), sempre o mesmo: o
 * portal só indica a chave, nunca um caminho. Mesmos limites da app Tauri.
 */
import { MAX_STORE_KEYS, MAX_VALUE_BYTES, CommandError, utf8Bytes, validKey } from "./validation";
import { readJsonFile, writeFileAtomic } from "./files";

export class PortalStore {
  private data: Record<string, unknown> | null = null;

  constructor(private readonly file: string) {}

  private load(): Record<string, unknown> {
    if (this.data) return this.data;
    const parsed = readJsonFile(this.file);
    this.data =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    return this.data;
  }

  private save() {
    writeFileAtomic(this.file, JSON.stringify(this.data ?? {}, null, 2));
  }

  get(key: unknown): unknown {
    const valid = validKey(key);
    const data = this.load();
    return Object.hasOwn(data, valid) ? data[valid] : null;
  }

  set(key: unknown, value: unknown): void {
    const valid = validKey(key);
    const serialized = JSON.stringify(value ?? null);
    if (utf8Bytes(serialized) > MAX_VALUE_BYTES) {
      throw new CommandError("Valor demasiado grande para guardar.");
    }
    const data = this.load();
    if (!Object.hasOwn(data, valid) && Object.keys(data).length >= MAX_STORE_KEYS) {
      throw new CommandError("Limite de definições guardadas atingido.");
    }
    data[valid] = JSON.parse(serialized);
    this.save();
  }

  delete(key: unknown): boolean {
    const valid = validKey(key);
    const data = this.load();
    if (!Object.hasOwn(data, valid)) return false;
    delete data[valid];
    this.save();
    return true;
  }
}
