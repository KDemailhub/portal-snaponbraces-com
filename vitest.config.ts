/**
 * Test-only config.
 *
 * The app config carries the framework plugins; tests need none of them. What
 * they DO need is a single copy of React — without `dedupe` the renderer loads a
 * second copy and every hook test dies with "Invalid hook call".
 */
import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
    dedupe: ['react', 'react-dom'],
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
