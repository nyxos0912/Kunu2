import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'client/src/assets');
          const distAssets = path.resolve(distDir, 'assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
          const mediaAssets = path.resolve(__dirname, 'client/public/assets/media');
          const distMediaAssets = path.resolve(distDir, 'assets/media');
          if (fs.existsSync(distDir) && fs.existsSync(mediaAssets)) {
            fs.cpSync(mediaAssets, distMediaAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react', 'socket.io-client', 'zod'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@shared': path.resolve(__dirname, 'shared/src'),
        '@client': path.resolve(__dirname, 'client/src'),
        '@server': path.resolve(__dirname, 'server/src'),
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      hmr: false as const,
      ws: false as const,
      watch: null,
    },
    build: {
      outDir: path.resolve(__dirname, 'dist'),
      emptyOutDir: true,
    },
  };
});
