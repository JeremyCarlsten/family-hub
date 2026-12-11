import { defineConfig } from "vitest/config"

// The factory (#478) is Node tooling, not frontend code. Its tests run in a
// plain Node environment, separate from vitest.config.ts's jsdom setup and
// frontend coverage scope. New factory suites go under factory/.
export default defineConfig({
  test: {
    environment: "node",
    include: ["factory/**/*.story.test.ts"],
    globals: false,
  },
})
