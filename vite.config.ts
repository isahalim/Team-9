import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5317, strictPort: true },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
