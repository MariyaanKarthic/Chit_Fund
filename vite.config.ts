import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' so the built files load from disk inside the desktop app.
export default defineConfig({
  base: './',
  plugins: [react()],
  // During development (npm run web) the data comes from the office PC server (npm run server / desktop app).
  server: { proxy: { '/api': { target: 'http://localhost:4173', changeOrigin: false } } },
});
