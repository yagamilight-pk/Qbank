import { contextBridge, ipcRenderer } from 'electron';
import type { StepwiseApi } from '../shared/api';

const api: StepwiseApi = {
  bootstrap: () => ipcRenderer.invoke('stepwise:bootstrap'),
  createProject: (input) => ipcRenderer.invoke('stepwise:project:create', input),
  activateProject: (projectId) =>
    ipcRenderer.invoke('stepwise:project:activate', { projectId }),
  runDiagnostics: (projectId) => ipcRenderer.invoke('stepwise:diagnostics:run', { projectId }),
  runReconnaissance: (projectId) =>
    ipcRenderer.invoke('stepwise:reconnaissance:run', { projectId }),
  approveMethod: (projectId, method) =>
    ipcRenderer.invoke('stepwise:method:approve', { projectId, method }),
  saveMockSelectors: (projectId) =>
    ipcRenderer.invoke('stepwise:selectors:save-mock', { projectId }),
  captureOne: (projectId) => ipcRenderer.invoke('stepwise:capture:run', { projectId }),
  decideCapture: (projectId, action) =>
    ipcRenderer.invoke('stepwise:capture:decide', { projectId, action }),
  runPilot: (projectId) => ipcRenderer.invoke('stepwise:pilot:run', { projectId }),
  overridePilot: (projectId, reason) =>
    ipcRenderer.invoke('stepwise:pilot:override', { projectId, reason }),
  bulkAction: (projectId, action) =>
    ipcRenderer.invoke('stepwise:bulk:action', { projectId, action }),
  reviewAction: (projectId, questionId, action, note) =>
    ipcRenderer.invoke('stepwise:review:action', { projectId, questionId, action, note }),
  exportProject: (projectId, includeStagingPackage) =>
    ipcRenderer.invoke('stepwise:export:run', { projectId, includeStagingPackage }),
  runtimeAction: (projectId, target, action, confirmed) =>
    ipcRenderer.invoke('stepwise:runtime:action', { projectId, target, action, confirmed }),
};

contextBridge.exposeInMainWorld('stepwise', Object.freeze(api));
