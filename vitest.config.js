import { defineConfig } from "vitest/config";
import { reactRouter } from "@react-router/dev/vite";
import tsconfigPaths from "vite-tsconfig-paths";
export default defineConfig({
    plugins: [reactRouter(), tsconfigPaths()],
    test: {
        environment: "node",
        include: ["**/*.test.{ts,tsx}"],
        globals: true,
    },
});
