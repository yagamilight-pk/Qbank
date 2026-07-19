import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ProjectStore, projectStoreMigrations, resolveWithin } from './index';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) {
    if (!root.startsWith(join(tmpdir(), 'stepwise-store-')))
      throw new Error('Unsafe test cleanup path.');
    await rm(root, { recursive: true, force: true });
  }
});

describe('SQLite project store', () => {
  it('migrates, creates, persists, and reopens a project with evidence on disk', async () => {
    const root = await mkdtemp(join(tmpdir(), 'stepwise-store-'));
    roots.push(root);
    const databasePath = join(root, 'projects.sqlite');
    const workspacePath = join(root, 'workspaces');
    const store = new ProjectStore(databasePath, workspacePath);
    const project = await store.create({
      displayName: 'Synthetic Project',
      providerName: 'Provider',
      bankName: 'Bank',
      mode: 'mock',
    });
    expect(projectStoreMigrations).toEqual([1]);
    expect(isAbsolute(project.outputDirectory)).toBe(true);
    const evidence = await store.writeEvidence(
      project.id,
      'captures/SYN-1/source.xml',
      '<xml/>',
    );
    expect(await readFile(evidence, 'utf8')).toBe('<xml/>');
    store.close();

    const reopened = new ProjectStore(databasePath, workspacePath);
    expect((await reopened.get(project.id))?.displayName).toBe('Synthetic Project');
    reopened.close();
  });

  it('rejects workspace path traversal and handles Windows-style spaces', () => {
    const root = 'C:\\Stepwise Projects\\Authorized Bank';
    expect(resolveWithin(root, 'project-id', 'captures', 'question 1.xml')).toContain(
      'question 1.xml',
    );
    expect(() => resolveWithin(root, 'project-id', '..\\secrets.txt')).toThrow(/Unsafe/u);
  });
});
