import { desktopInvoke as invoke, isDesktopApp } from "@/lib/desktop-runtime";

export interface NativeSecretStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  /** Fecha o cofre: os segredos saem da memória até novo desbloqueio. */
  lock(): Promise<void>;
}

/**
 * Abre o cofre nativo do SIGA, cifrado com a palavra-passe indicada (Electron: AES-256-GCM
 * com chave scrypt e protecção do sistema; Tauri: Stronghold).
 *
 * O portal é remoto e não recebe acesso a ficheiros nem o plugin Stronghold: os
 * comandos `portal_vault_*` gravam sempre no mesmo ficheiro da pasta de dados da app.
 * A primeira abertura cria o cofre com esta palavra-passe; as seguintes exigem a mesma.
 * Cada gravação cifra o ficheiro de novo (cerca de 1 s): guardar só o que precisa.
 *
 * A palavra-passe (o PIN do posto) nunca deve ser hardcoded no bundle nem guardada em
 * localStorage. Mínimo de 6 caracteres; 5 PIN errados seguidos bloqueiam 1 minuto.
 */
export async function createNativeStrongholdStore(password: string): Promise<NativeSecretStore> {
  if (!isDesktopApp()) {
    throw new Error("O cofre só está disponível na app SIGA Desktop.");
  }

  if (!password.trim()) {
    throw new Error("É necessária uma palavra-passe não vazia para abrir o cofre.");
  }

  await invoke("portal_vault_unlock", { password });

  return {
    getItem: (key) => invoke<string | null>("portal_vault_get", { key }),
    setItem: (key, value) => invoke("portal_vault_set", { key, value }),
    removeItem: (key) => invoke("portal_vault_remove", { key }),
    lock: () => invoke("portal_vault_lock"),
  };
}

/** Se o cofre já foi criado neste computador (pedir o PIN) ou não (criar o PIN). */
export function nativeVaultExists(): Promise<boolean> {
  return invoke<boolean>("portal_vault_exists");
}

/** «Esqueci o PIN»: apaga o cofre e o que lá estava (a sessão); o próximo PIN cria outro. */
export function resetNativeVault(): Promise<void> {
  return invoke("portal_vault_reset");
}
