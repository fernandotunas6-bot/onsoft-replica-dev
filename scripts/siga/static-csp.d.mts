export type StaticApp = { out: string; scripts: string[] };
export const APPS: Record<"web" | "admin" | "docs", StaticApp>;
export function inlineScriptHashes(html: string): string[];
export function inlineHandlers(html: string): string[];
export function withStaticCsp(html: string, sources?: string[]): string;
export function applyStaticCsp(out: string, scripts?: string[]): number;
