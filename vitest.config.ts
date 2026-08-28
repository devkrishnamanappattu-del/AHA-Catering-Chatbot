import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globals: false,
    // Config/prompt tests read files relative to the project root.
    root: process.cwd(),
  },
});
