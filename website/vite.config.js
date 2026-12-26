import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [tailwindcss()],
  base: '/Semantic-Anchors/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
    // No manualChunks: anchor-modal.js imports @asciidoctor/core dynamically,
    // so Vite already splits it into its own lazy chunk. A manualChunks rule
    // for it also pulled Vite's preload helper into that chunk, which made
    // every page import, download and run asciidoctor (#968).
    rollupOptions: {
      output: {
        // Only names the lazy chunk; it does not regroup modules.
        chunkFileNames: (chunk) =>
          chunk.moduleIds.some((id) => id.includes('node_modules/@asciidoctor/core'))
            ? 'assets/asciidoctor-core-[hash].js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
  server: {
    port: 5173,
    open: false,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.js', 'src/**/__tests__/**/*.js'],
    exclude: ['tests/e2e/**', 'node_modules/**', 'dist/**'],
  },
})
