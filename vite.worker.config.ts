import { reactRouter } from "@react-router/dev/vite";
import { defineConfig, loadEnv } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import path from "node:path";

export default defineConfig(({ isSsrBuild, mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    plugins: [
      {
        name: "shopify-server-redirect",
        enforce: "pre",
        resolveId(source, importer) {
          if (
            source.endsWith("/shopify.server") ||
            source.endsWith("/shopify.server.ts")
          ) {
            return path.resolve(__dirname, "./app/shopify.server.worker.ts");
          }
          if (
            source.endsWith("/entry.server") ||
            source.endsWith("/entry.server.tsx")
          ) {
            return path.resolve(__dirname, "./app/entry.server.worker.tsx");
          }
          return null;
        },
      },
      reactRouter(),
      tsconfigPaths(),
    ],
    resolve: {
      mainFields: ["browser", "module", "main"],
      alias: [
        {
          find: /.*\/app\/shopify\.server(\.ts)?$/,
          replacement: path.resolve(
            __dirname,
            "./app/shopify.server.worker.ts",
          ),
        },
        {
          find: /.*\/app\/entry\.server\.tsx$/,
          replacement: path.resolve(__dirname, "./app/entry.server.worker.tsx"),
        },
        {
          find: "~/shopify.server",
          replacement: path.resolve(
            __dirname,
            "./app/shopify.server.worker.ts",
          ),
        },
        {
          find: "~/entry.server",
          replacement: path.resolve(__dirname, "./app/entry.server.worker.tsx"),
        },
      ],
    },
    build: {
      target: "es2022",
      rollupOptions: isSsrBuild
        ? {
            input: "./app/entry.worker.ts",
            output: {
              entryFileNames: "worker.js",
            },
          }
        : undefined,
    },
    define: {
      "process.env.TARGET": JSON.stringify("worker"),
    },
    ssr: {
      target: "webworker",
      noExternal: true,
      resolve: {
        conditions: ["workerd", "worker", "browser"],
        externalConditions: ["workerd", "worker"],
      },
      external: ["node:async_hooks"],
    },
  };
});
