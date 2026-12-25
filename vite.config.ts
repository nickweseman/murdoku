import { execSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { offline } from './pwa/plugin.ts';

function getBuildSha(): string {
  const cfSha = process.env.CF_PAGES_COMMIT_SHA?.trim();
  if (cfSha) return cfSha.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'local';
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), offline()],
  define: { __BUILD_SHA__: JSON.stringify(getBuildSha()) },
  server: { port: 5174, strictPort: true, proxy: { '/api': 'http://localhost:8788' } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
