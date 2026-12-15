import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';

function validateProdEnvPlugin(mode: string): Plugin {
  return {
    name: 'validate-prod-env',
    configResolved(config) {
      if (config.command === 'build' && mode === 'production') {
        const env = loadEnv(mode, config.root, 'VITE_');
        if (env.VITE_USE_MOCK === 'true') {
          throw new Error(
            'Production build aborted: VITE_USE_MOCK must be "false" in production (.env.production).',
          );
        }
        if (!env.VITE_API_BASE_URL || !env.VITE_API_BASE_URL.trim()) {
          throw new Error(
            'Production build aborted: VITE_API_BASE_URL must be set in production (.env.production).',
          );
        }
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), validateProdEnvPlugin(mode)],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
  build: {
    sourcemap: false,
  },
}));
