/**
 * Declarações para `check-admin-published.mjs` — JavaScript puro (corre no deploy),
 * importado a partir de TypeScript em `tests/saas/admin-published-check.test.ts`.
 */
export declare const DEFAULT_ADMIN_URL: string;
export declare const DEFAULT_SUPABASE_URL: string;
export declare const ADMIN_PAGES: readonly string[];

export interface AdminBundleFindings {
  hasUrl: boolean;
  hasKey: boolean;
  secretLeak: boolean;
}

export interface AdminPublishedResult extends Partial<AdminBundleFindings> {
  ok: boolean;
  reason?: string;
  pages?: Array<{ page: string; status: number }>;
  scripts?: number;
}

export declare function scriptUrlsFromHtml(html: string, pageUrl: string): string[];
export declare function inspectBundle(
  texts: readonly string[],
  options: { supabaseUrl: string; publishableKey?: string },
): AdminBundleFindings;
export declare function checkAdminPublished(options?: {
  adminUrl?: string;
  supabaseUrl?: string;
  publishableKey?: string;
  pages?: readonly string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<AdminPublishedResult>;
