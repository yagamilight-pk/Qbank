import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';

for (const directory of ['apps/desktop/out', 'apps/desktop/dist', 'release', 'coverage']) {
  await rm(resolve(directory), { force: true, recursive: true });
}
