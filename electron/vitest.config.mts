import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    {
      // As migrações SQL entram como texto (como no esbuild, `loader: { ".sql": "text" }`).
      name: "sql-como-texto",
      transform(code, id) {
        if (id.endsWith(".sql")) return { code: `export default ${JSON.stringify(code)};`, map: null };
      },
    },
  ],
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
