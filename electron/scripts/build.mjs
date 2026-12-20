// Compila o processo principal e o preload para dist/ (CommonJS, como o Electron
// exige para o preload com sandbox). Os SQL das migrações entram como texto.
import { build } from "esbuild";
import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
rmSync(join(root, "dist"), { recursive: true, force: true });

const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  sourcemap: false,
  legalComments: "none",
  logLevel: "info",
  loader: { ".sql": "text" },
};

await build({
  ...common,
  entryPoints: [join(root, "src/main.ts")],
  outfile: join(root, "dist/main.cjs"),
  // Módulos nativos e o próprio Electron ficam fora do pacote.
  external: ["electron", "better-sqlite3-multiple-ciphers", "electron-updater"],
});

await build({
  ...common,
  entryPoints: [join(root, "src/preload.ts")],
  outfile: join(root, "dist/preload.cjs"),
  external: ["electron"],
});
