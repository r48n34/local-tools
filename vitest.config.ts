import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "jsdom",
        environmentOptions: {
            jsdom: {
                url: "http://localhost/",
            },
        },
        setupFiles: ["./test/setup.ts"],
        include: ["test/**/*.test.{ts,tsx}", "src/**/*.test.{ts,tsx}"],
        pool: "threads",
        restoreMocks: true,
        clearMocks: true,
        coverage: {
            provider: "v8",
            reporter: ["text", "html"],
            reportsDirectory: "coverage",
            include: ["src/**/*.{ts,tsx}"],
            exclude: ["src/main.tsx", "src/vite-env.d.ts", "src/**/*.d.ts"],
        },
    },
});
