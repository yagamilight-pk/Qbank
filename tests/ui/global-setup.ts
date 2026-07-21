import { resolve } from 'node:path';
import { createServer } from 'vite';

export default async function startRendererPreview(): Promise<() => Promise<void>> {
  const server = await createServer({
    configFile: resolve('apps/desktop/vite.renderer.config.ts'),
    logLevel: 'silent',
    server: {
      host: '127.0.0.1',
      port: 4173,
      strictPort: true,
    },
  });
  await server.listen();
  return async () => {
    await server.close();
  };
}
