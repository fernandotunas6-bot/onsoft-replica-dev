/**
 * Declarações para `admin-build-env.mjs` — JavaScript puro (usado por `deploy-all.mjs`),
 * importado a partir de TypeScript em `tests/saas/admin-build-env.test.ts`.
 */
export interface AdminSupabaseEnv {
  NEXT_PUBLIC_SUPABASE_URL: string;
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: string;
}
export declare function resolveAdminSupabaseEnv(
  ...sources: Array<Record<string, string | undefined> | null | undefined>
): AdminSupabaseEnv;
export declare function publishableKeyProblem(key: string): string | null;
export declare function assertAdminSupabaseEnv(env: Partial<AdminSupabaseEnv>): void;
export declare function adminBundleHasSupabaseUrl(outDir: string, supabaseUrl: string): boolean;
