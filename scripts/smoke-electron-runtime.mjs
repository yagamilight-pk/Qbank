/* global process, console */

import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { _electron as electron } from '@playwright/test';

const root = resolve(import.meta.dirname, '..');
const desktopRoot = join(root, 'apps', 'desktop');
const require = createRequire(import.meta.url);
const electronEntry = require.resolve('electron', { paths: [desktopRoot] });
const electronExecutable = require(electronEntry);
const smokeRoot = await mkdtemp(join(tmpdir(), 'stepwise-electron-smoke-'));
if (!basename(smokeRoot).startsWith('stepwise-electron-smoke-'))
  throw new Error(`Unexpected smoke directory: ${smokeRoot}`);
const sourceRoot = join(smokeRoot, 'authorized-source');
const environment = { ...process.env };
delete environment.ELECTRON_RUN_AS_NODE;
environment.APPDATA = join(smokeRoot, 'appdata');
environment.LOCALAPPDATA = join(smokeRoot, 'localappdata');
environment.TEMP = join(smokeRoot, 'temp');
environment.TMP = environment.TEMP;
await Promise.all([
  mkdir(sourceRoot, { recursive: true }),
  mkdir(environment.APPDATA, { recursive: true }),
  mkdir(environment.LOCALAPPDATA, { recursive: true }),
  mkdir(environment.TEMP, { recursive: true }),
]);

let application;
try {
  application = await electron.launch({
    executablePath: electronExecutable,
    args: [desktopRoot],
    env: environment,
    timeout: 30_000,
  });
  const window = await application.firstWindow({ timeout: 30_000 });
  await window.waitForLoadState('domcontentloaded');
  if ((await window.title()) !== 'STEPWISE QBank Extractor')
    throw new Error(`Unexpected Electron window title: ${await window.title()}`);

  const bridgeMethods = await window.evaluate(() => Object.keys(window.stepwise ?? {}));
  for (const method of [
    'bootstrap',
    'createProject',
    'selectLocalFolder',
    'probeLocalPackage',
  ]) {
    if (!bridgeMethods.includes(method))
      throw new Error(`Secure preload bridge is missing ${method}.`);
  }

  const project = await window.evaluate(() =>
    window.stepwise?.createProject({
      displayName: 'Electron runtime smoke',
      providerName: 'Synthetic provider',
      bankName: 'Synthetic bank',
      mode: 'mock',
    }),
  );
  if (project === undefined) throw new Error('The secure preload bridge is unavailable.');

  await application.evaluate(({ dialog }, selectedPath) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [selectedPath],
    });
  }, sourceRoot);
  const selection = await window.evaluate((projectId) => {
    if (window.stepwise === undefined)
      throw new Error('The secure preload bridge is unavailable.');
    return window.stepwise.selectLocalFolder(projectId);
  }, project.id);
  if (selection.sourceRoot !== sourceRoot)
    throw new Error(`Folder selection returned an unexpected path: ${selection.sourceRoot}`);

  const snapshot = await window.evaluate((projectId) => {
    if (window.stepwise === undefined)
      throw new Error('The secure preload bridge is unavailable.');
    return window.stepwise.localPackageSnapshot(projectId);
  }, project.id);
  if (snapshot.sourceRoot !== sourceRoot || snapshot.androidStagesRequired !== false)
    throw new Error(
      'The selected local source was not persisted through the real IPC service.',
    );

  await application.close();
  application = await electron.launch({
    executablePath: electronExecutable,
    args: [desktopRoot],
    env: environment,
    timeout: 30_000,
  });
  const restartedWindow = await application.firstWindow({ timeout: 30_000 });
  const restarted = await restartedWindow.evaluate(async () => {
    if (window.stepwise === undefined)
      throw new Error('The secure preload bridge is unavailable.');
    const bootstrap = await window.stepwise.bootstrap();
    const active = bootstrap.projects.find(
      (candidate) => candidate.id === bootstrap.activeProjectId,
    );
    if (active === undefined) throw new Error('The smoke project was not restored.');
    const local = await window.stepwise.localPackageSnapshot(active.id);
    return { displayName: active.displayName, sourceRoot: local.sourceRoot };
  });
  if (restarted.displayName !== 'Electron runtime smoke' || restarted.sourceRoot !== sourceRoot)
    throw new Error('Project or local-folder state did not survive an Electron restart.');

  console.log(`Electron runtime smoke passed: ${sourceRoot}`);
  console.log(`Secure bridge methods: ${bridgeMethods.length}`);
  console.log('Restart persistence: passed');
} finally {
  await application?.close().catch(() => undefined);
  await rm(smokeRoot, { recursive: true, force: true });
}
