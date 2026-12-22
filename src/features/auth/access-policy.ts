import type { Plan } from "@/features/saas/types";
import { planIncludesModule } from "@/features/saas/plan-features";

export const applicationRoles = [
  "Administrador",
  "Secretaria",
  "Tesouraria",
  "Professor",
  "Encarregado",
  "Aluno",
  "Utilizador",
] as const;

export type ApplicationRole = (typeof applicationRoles)[number];

/**
 * Cargos que uma permissão por módulo pode elevar. Alunos e encarregados, nunca.
 * A mesma lista decide no servidor (`grantElevates` em sga-admin) e no ecrã.
 */
export const GRANT_ELEVATABLE_ROLES: readonly ApplicationRole[] = [
  "Secretaria",
  "Tesouraria",
  "Professor",
];

/**
 * Ordem fixa dos papéis de uma conta com vários na mesma escola (análise 23, P2-1). O papel
 * principal é o primeiro desta lista que a pessoa tem, e não o que a base devolver primeiro;
 * a base usa a mesma ordem em `private.sga_app_role` e `current_profile_role`
 * (20261221110000_school_roles_union.sql). Para autorizar conta qualquer papel da pessoa: o
 * servidor age com o primeiro desta lista que a operação aceita (`actingRole` em sga-admin),
 * e a base verifica com `private.sga_has_app_role(escola, papéis)`.
 */
export const APP_ROLE_PRECEDENCE: readonly ApplicationRole[] = [
  "Administrador",
  "Secretaria",
  "Tesouraria",
  "Professor",
  "Encarregado",
  "Aluno",
  "Utilizador",
];

/** Posição do papel em `APP_ROLE_PRECEDENCE` (0 = Administrador); menor é mais forte. */
export function appRoleRank(role: ApplicationRole): number {
  const rank = APP_ROLE_PRECEDENCE.indexOf(role);
  return rank === -1 ? APP_ROLE_PRECEDENCE.length : rank;
}

/**
 * Áreas que só o cargo abre. A permissão por módulo alarga o departamento
 * (p.ex. Financeiro a um Professor), mas não estas: o servidor também só as
 * aceita pelo cargo — RH e folha salarial (`requireHrReader`,
 * `requirePayrollAdmin`) e as configurações da escola (só Administrador).
 */
const roleOnlyPrefixes = [
  "/financeiro/rh",
  "/configuracoes",
  "/website",
  // Relatório geral: junta todas as áreas; o servidor (`getGeneralReport`) também só
  // aceita o Administrador.
  "/relatorios/geral",
] as const;

export const accessModules = [
  { key: "dashboard", label: "Dashboard", prefixes: ["/", "/portal", "/relatorios/geral"] },
  {
    key: "pessoas",
    label: "Pessoas / Alunos / Alumni",
    prefixes: ["/pessoas", "/alunos", "/alumni", "/documentos", "/professores"],
  },
  {
    key: "financeiro",
    label: "Financeiro",
    prefixes: ["/financeiro", "/faturas", "/relatorios/financeiros", "/tesouraria"],
  },
  {
    key: "pedagogica",
    label: "Pedagógica",
    prefixes: [
      "/pedagogica",
      "/calendario",
      "/relatorios/academicos",
      "/comunicacoes",
      "/planos-aula",
    ],
  },
  {
    key: "gestao",
    label: "Acessos / Config",
    prefixes: ["/acessos", "/configuracoes", "/catracas", "/website"],
  },
  { key: "arquivos", label: "Arquivos", prefixes: ["/arquivos"] },
  { key: "importacao", label: "Importar Dados", prefixes: ["/importar"] },
] as const;

const accessRules: Array<{ prefixes: string[]; roles: ApplicationRole[] }> = [
  {
    prefixes: ["/", "/portal"],
    roles: ["Administrador", "Secretaria", "Tesouraria", "Professor", "Encarregado", "Aluno"],
  },
  { prefixes: ["/alumni"], roles: ["Administrador", "Secretaria"] },
  // SIGA AI: assistente de consulta, sem escrita nos dados escolares. Aberto a
  // quem a escola autorizar nas Configurações — o servidor confirma o perfil em
  // cada pergunta (`allowed_profiles`), por isso o ecrã não é a fronteira.
  //
  // Deliberadamente fora de `accessModules`: pô-lo sob "pedagogica" fazia
  // `accessLevelForRole` concluir que a Tesouraria lê a área pedagógica (basta
  // um prefixo do módulo acessível), e com isso abria os relatórios académicos.
  // A permissão deste módulo é a da escola, não a de um departamento.
  {
    prefixes: ["/siga-ai"],
    roles: ["Administrador", "Secretaria", "Tesouraria", "Professor", "Encarregado", "Aluno"],
  },
  { prefixes: ["/acessos", "/catracas"], roles: ["Administrador", "Secretaria"] },
  { prefixes: ["/configuracoes", "/website", "/relatorios/geral"], roles: ["Administrador"] },
  { prefixes: ["/tesouraria"], roles: ["Administrador", "Tesouraria"] },
  {
    prefixes: ["/faturas", "/relatorios/financeiros"],
    roles: ["Administrador", "Tesouraria"],
  },
  // Mais específico do que /financeiro — bloquear RH a alunos/encarregados.
  {
    prefixes: ["/financeiro/rh", "/financeiro/conciliacao"],
    roles: ["Administrador", "Tesouraria"],
  },
  {
    prefixes: ["/professor/presenca"],
    roles: ["Administrador", "Tesouraria", "Professor"],
  },
  {
    prefixes: ["/financeiro"],
    roles: ["Administrador", "Tesouraria", "Encarregado", "Aluno"],
  },
  // Casos de risco são dados sensíveis de menores: o servidor
  // (risk-followup.functions) só aceita estes cargos.
  {
    // Ensino Superior: planos, inscrições por cadeira e regulamento são da secretaria.
    prefixes: ["/pedagogica/superior"],
    roles: ["Administrador", "Secretaria"],
  },
  {
    // Pauta por cadeira: o professor lança nas cadeiras que dá (o servidor confirma).
    prefixes: ["/pedagogica/pautas-superior"],
    roles: ["Administrador", "Secretaria", "Professor"],
  },
  {
    prefixes: ["/pedagogica/risco"],
    roles: ["Administrador", "Secretaria", "Professor"],
  },
  {
    // Catálogo de referência (cursos, disciplinas, etapas): só leitura, para quem configura e ensina.
    prefixes: ["/pedagogica/catalogo"],
    roles: ["Administrador", "Secretaria", "Professor"],
  },
  // Ecrãs de gestão: o aluno não tem ligação para eles no menu e vê o que é seu no
  // portal. O encarregado mantém-nos: o chat abre a ficha do educando.
  {
    prefixes: ["/pessoas", "/alunos"],
    roles: ["Administrador", "Secretaria", "Encarregado"],
  },
  {
    prefixes: ["/documentos"],
    roles: ["Administrador", "Secretaria", "Encarregado", "Aluno"],
  },
  {
    prefixes: ["/professores"],
    roles: ["Administrador", "Secretaria", "Professor"],
  },
  {
    prefixes: [
      "/pedagogica",
      "/calendario",
      "/relatorios/academicos",
      "/comunicacoes",
      "/planos-aula",
    ],
    roles: ["Administrador", "Secretaria", "Professor", "Encarregado", "Aluno"],
  },
  // O aluno não lê nenhuma área dos Arquivos (`canReadFileArea`): a página abria vazia.
  {
    prefixes: ["/arquivos"],
    roles: ["Administrador", "Secretaria", "Tesouraria", "Professor"],
  },
  {
    prefixes: ["/importar"],
    roles: ["Administrador", "Secretaria", "Tesouraria"],
  },
];

export type AccessLevel = "Nenhum" | "Leitura" | "Escrita" | "Total";
export type ModuleGrantMap = Partial<Record<(typeof accessModules)[number]["key"], AccessLevel>>;

function moduleForPath(pathname: string) {
  const matches = accessModules.flatMap((item) =>
    item.prefixes
      .filter((prefix) =>
        prefix === "/"
          ? pathname === "/"
          : pathname === prefix || pathname.startsWith(`${prefix}/`),
      )
      .map((prefix) => ({ item, prefix })),
  );
  matches.sort((a, b) => b.prefix.length - a.prefix.length);
  return matches[0]?.item;
}

export function canAccessPath(
  pathname: string,
  role: string,
  grants: ModuleGrantMap = {},
  plan?: Plan | null,
) {
  if (
    pathname === "/alterar-senha" ||
    pathname === "/perfil" ||
    pathname === "/criar-escola" ||
    pathname === "/saas-admin" ||
    pathname.startsWith("/matricula") ||
    pathname === "/verificar" ||
    pathname.startsWith("/convite") ||
    pathname.startsWith("/calendario/ics") ||
    pathname.startsWith("/api/")
  ) {
    return true;
  }

  // Classroom content is additionally authorized per school and enrollment by the Edge Function.
  if (pathname === "/aulas-virtuais") {
    return ["Administrador", "Professor", "Aluno"].includes(role);
  }

  if (pathname === "/alumni/portal" || pathname.startsWith("/alumni/portal/")) {
    if (plan && !planIncludesModule(plan, "pessoas")) return false;
    if (grants.pessoas === "Nenhum") return false;
    return ["Administrador", "Secretaria", "Aluno"].includes(role);
  }

  const module = moduleForPath(pathname);
  if (module) {
    if (plan && !planIncludesModule(plan, module.key)) return false;
    const grant = grants[module.key];
    if (grant === "Nenhum") return false;
    const roleOnly = roleOnlyPrefixes.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );
    if (grant && !roleOnly && GRANT_ELEVATABLE_ROLES.some((allowed) => allowed === role)) {
      return true;
    }
  }

  const rule = accessRules.find(({ prefixes }) =>
    prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)),
  );
  if (!rule) return pathname === "/alterar-senha";
  return rule.roles.some((allowedRole) => allowedRole === role);
}

export function accessLevelForRole(
  role: string,
  moduleKey: (typeof accessModules)[number]["key"],
  grants: ModuleGrantMap = {},
): AccessLevel {
  const granted = grants[moduleKey];
  // Em alunos e encarregados a permissão só retira ("Nenhum"), nunca alarga.
  if (granted === "Nenhum") return granted;
  if (granted && (role === "Administrador" || GRANT_ELEVATABLE_ROLES.some((r) => r === role))) {
    return granted;
  }
  const module = accessModules.find((item) => item.key === moduleKey);
  if (!module) return "Nenhum";
  if (role === "Administrador") return "Total";
  const allowed = module.prefixes.some((prefix) => canAccessPath(prefix, role));
  if (!allowed) return "Nenhum";
  if (moduleKey === "financeiro" && role === "Tesouraria") return "Total";
  if (moduleKey === "pessoas" && role === "Secretaria") return "Total";
  if (moduleKey === "pedagogica" && (role === "Secretaria" || role === "Professor")) {
    return role === "Professor" ? "Leitura" : "Escrita";
  }
  if (moduleKey === "dashboard") return "Leitura";
  if (moduleKey === "arquivos") {
    if (role === "Administrador" || role === "Secretaria") return "Total";
    return "Escrita";
  }
  if (moduleKey === "importacao") {
    if (role === "Administrador" || role === "Secretaria" || role === "Tesouraria") return "Total";
    return "Nenhum";
  }
  return "Leitura";
}

export function canReadModule(
  role: string,
  moduleKey: (typeof accessModules)[number]["key"],
  grants: ModuleGrantMap = {},
) {
  return accessLevelForRole(role, moduleKey, grants) !== "Nenhum";
}

export function canWriteModule(
  role: string,
  moduleKey: (typeof accessModules)[number]["key"],
  grants: ModuleGrantMap = {},
) {
  const level = accessLevelForRole(role, moduleKey, grants);
  return level === "Escrita" || level === "Total";
}
