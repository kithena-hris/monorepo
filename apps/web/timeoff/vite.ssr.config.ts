import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { containUtilities } from './src/contain-utilities';

/*
 * The same screens, built for the shell's server to render (PEO-094, for Time Off TOF-057).
 *
 * Module Federation has no answer for the Next App Router on the server: its
 * Next plugin supports the Pages Router only and is being wound down. So the
 * remote publishes a second build beside `remoteEntry.js`: one CommonJS file,
 * `ssr/timeoff.cjs`, whose only imports are the three the shell already owns —
 * React, its JSX runtime and Reach — and which the shell evaluates with its
 * own copies of those three, exactly as federation hands them over in the
 * browser. One React on the server, one Reach, and the HTML the browser
 * hydrates is the HTML the same build drew.
 *
 * Its stylesheet, `ssr/timeoff.css`, is what the server links in the page so
 * the first paint is styled; the browser build loads the same rules again
 * with the expose, which is harmless.
 *
 * Built into `dist/ssr` after the browser build, and served from the same
 * place, so a redeploy of the remote changes both at once.
 */
const shell = ['react', 'react/jsx-runtime', 'react-dom', '@reach/ui'];

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The timeline's board is drawn in the browser only: the server's bundle takes a stand-in
  // for Reach's, so it requires nothing but the three modules the shell shares with it.
  resolve: {
    alias: {
      '@reach/ui/day-board': fileURLToPath(
        new URL('./src/calendar/day-board.server.tsx', import.meta.url),
      ),
    },
  },
  // A library build leaves `process.env.NODE_ENV` in place; fix it, so the
  // file is the production build whatever environment evaluates it.
  // The same stylesheet the browser build ships, scoped the same way.
  css: { postcss: { plugins: [containUtilities()] } },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'dist/ssr',
    emptyOutDir: true,
    target: 'node24',
    cssCodeSplit: false,
    copyPublicDir: false,
    lib: {
      entry: 'src/index.ts',
      formats: ['cjs'],
      fileName: () => 'timeoff.cjs',
      cssFileName: 'timeoff',
    },
    rolldownOptions: {
      // Everything of the shell's but the board, which is stood in for above.
      external: (id) =>
        id !== '@reach/ui/day-board' && shell.some((s) => id === s || id.startsWith(`${s}/`)),
      // One file, as the shell fetches and checks it: a part a screen fetches on a press
      // (the calendar's ways to solve a clash) is inlined here rather than split off.
      output: { codeSplitting: false },
    },
  },
});
