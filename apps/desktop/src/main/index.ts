import { join } from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import { z } from 'zod';
import {
  bulkActionInputSchema,
  createProjectInputSchema,
  extractionMethodSchema,
  projectIdInputSchema,
  reviewActionInputSchema,
  runtimeActionInputSchema,
} from '@stepwise/schemas';
import { localMappingDefinitionSchema } from '@stepwise/extraction-local';
import { StepwiseService } from './service';

let mainWindow: BrowserWindow | null = null;
let service: StepwiseService | null = null;
let closing = false;

function getService(): StepwiseService {
  if (service === null) throw new Error('Application service is not initialized.');
  return service;
}

function registerIpc(): void {
  ipcMain.handle('stepwise:bootstrap', () => getService().bootstrap());
  ipcMain.handle('stepwise:project:create', (_event, input: unknown) =>
    getService().createProject(createProjectInputSchema.parse(input)),
  );
  ipcMain.handle('stepwise:project:activate', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().activateProject(projectId);
  });
  ipcMain.handle('stepwise:diagnostics:run', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().runDiagnostics(projectId);
  });
  ipcMain.handle('stepwise:reconnaissance:run', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().runReconnaissance(projectId);
  });
  ipcMain.handle('stepwise:method:approve', (_event, input: unknown) => {
    const parsed = projectIdInputSchema
      .extend({ method: extractionMethodSchema.exclude(['hybrid']) })
      .parse(input);
    return getService().approveMethod(parsed.projectId, parsed.method);
  });
  ipcMain.handle('stepwise:selectors:save-mock', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().saveMockSelectors(projectId);
  });
  ipcMain.handle('stepwise:capture:run', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().captureOne(projectId);
  });
  ipcMain.handle('stepwise:capture:decide', (_event, input: unknown) => {
    const parsed = projectIdInputSchema
      .extend({ action: z.enum(['approve', 'reject', 'review']) })
      .parse(input);
    return getService().decideCapture(parsed.projectId, parsed.action);
  });
  ipcMain.handle('stepwise:pilot:run', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().runPilot(projectId);
  });
  ipcMain.handle('stepwise:pilot:override', (_event, input: unknown) => {
    const parsed = projectIdInputSchema
      .extend({ reason: reviewActionInputSchema.shape.note })
      .parse(input);
    return getService().overridePilot(parsed.projectId, parsed.reason);
  });
  ipcMain.handle('stepwise:bulk:action', (_event, input: unknown) => {
    const parsed = bulkActionInputSchema.parse(input);
    return getService().bulkAction(parsed.projectId, parsed.action);
  });
  ipcMain.handle('stepwise:review:action', (_event, input: unknown) => {
    const parsed = reviewActionInputSchema.parse(input);
    return getService().reviewAction(
      parsed.projectId,
      parsed.questionId,
      parsed.action,
      parsed.note,
    );
  });
  ipcMain.handle('stepwise:export:run', (_event, input: unknown) => {
    const parsed = projectIdInputSchema
      .extend({ includeStagingPackage: z.boolean().default(false) })
      .parse(input);
    return getService().exportProject(parsed.projectId, parsed.includeStagingPackage);
  });
  ipcMain.handle('stepwise:local:select-folder', async (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    const selected = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
    });
    if (selected.canceled || selected.filePaths[0] === undefined)
      throw new Error('No local package folder was selected.');
    return getService().selectLocalFolder(projectId, selected.filePaths[0]);
  });
  ipcMain.handle('stepwise:local:probe', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().probeLocalPackage(projectId);
  });
  ipcMain.handle('stepwise:local:approve-mapping', (_event, input: unknown) => {
    const parsed = projectIdInputSchema
      .extend({
        candidateId: z.string().min(1),
        mapping: localMappingDefinitionSchema,
        decisions: z
          .array(z.object({ decision: z.string().min(1), resolvedBy: z.string().min(1) }))
          .default([]),
      })
      .parse(input);
    return getService().approveLocalMapping(
      parsed.projectId,
      parsed.candidateId,
      parsed.mapping,
      parsed.decisions,
    );
  });
  ipcMain.handle('stepwise:local:one-question', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().runLocalOneQuestion(projectId);
  });
  ipcMain.handle('stepwise:local:approve-one-question', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().approveLocalOneQuestion(projectId);
  });
  ipcMain.handle('stepwise:local:pilot', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().runLocalPilot(projectId);
  });
  ipcMain.handle('stepwise:local:export', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().runLocalExport(projectId);
  });
  ipcMain.handle('stepwise:local:bulk-action', (_event, input: unknown) => {
    const parsed = bulkActionInputSchema.parse(input);
    return getService().localBulkAction(parsed.projectId, parsed.action);
  });
  ipcMain.handle('stepwise:local:snapshot', (_event, input: unknown) => {
    const { projectId } = projectIdInputSchema.parse(input);
    return getService().localPackageSnapshot(projectId);
  });
  ipcMain.handle('stepwise:runtime:action', (_event, input: unknown) => {
    return getService().runtimeAction(runtimeActionInputSchema.parse(input));
  });
}

async function createWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    backgroundColor: '#e9eef1',
    title: 'STEPWISE QBank Extractor',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const currentUrl = mainWindow?.webContents.getURL();
    if (currentUrl !== undefined && url !== currentUrl) event.preventDefault();
  });
  mainWindow.webContents.once('did-finish-load', () => {
    void mainWindow?.webContents
      .executeJavaScript("typeof window.stepwise?.bootstrap === 'function'")
      .then((bridgeReady: unknown) => {
        if (bridgeReady === true) return;
        dialog.showErrorBox(
          'STEPWISE startup error',
          'The secure desktop bridge did not load. Reinstall STEPWISE using the latest installer.',
        );
        app.quit();
      })
      .catch((cause: unknown) => {
        dialog.showErrorBox(
          'STEPWISE startup error',
          `The secure desktop bridge could not be verified: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
        app.quit();
      });
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    await mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    await mainWindow.loadFile(join(import.meta.dirname, '../renderer/index.html'));
  }
}

void app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) =>
    callback(false),
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  service = await StepwiseService.create(join(app.getPath('userData'), 'stepwise-data'));
  registerIpc();
  await createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', (event) => {
  if (closing || service === null) return;
  event.preventDefault();
  closing = true;
  void service.close().finally(() => app.quit());
});
