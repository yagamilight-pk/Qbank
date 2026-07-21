import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';

const workspacePackages = [
  '@stepwise/adb',
  '@stepwise/appium',
  '@stepwise/checkpointing',
  '@stepwise/diagnostics',
  '@stepwise/domain',
  '@stepwise/emulator',
  '@stepwise/extraction-core',
  '@stepwise/extraction-local',
  '@stepwise/import-export',
  '@stepwise/jadx',
  '@stepwise/network-observation',
  '@stepwise/process-runner',
  '@stepwise/project-store',
  '@stepwise/reporting',
  '@stepwise/schemas',
  '@stepwise/test-fixtures',
  '@stepwise/validation',
];

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: [...workspacePackages, 'pino', 'zod'] })],
    build: {
      rollupOptions: {
        input: resolve('src/main/index.ts'),
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: workspacePackages })],
    build: {
      rollupOptions: {
        input: resolve('src/preload/index.ts'),
        output: {
          format: 'cjs',
          entryFileNames: 'index.cjs',
        },
      },
    },
  },
  renderer: {
    root: resolve('src/renderer'),
    plugins: [react()],
    build: {
      rollupOptions: {
        input: resolve('src/renderer/index.html'),
      },
    },
  },
});
