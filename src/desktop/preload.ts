import { contextBridge, ipcRenderer } from 'electron';
import type { EditorKind, TerminalKind } from '../user-config';

export interface AppInfo {
  name: string;
  version: string;
  electron: string;
  platform: NodeJS.Platform;
  isPackaged: boolean;
  configDir: string;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
}

export interface DesktopBridge {
  readonly isDesktop: true;
  readonly platform: NodeJS.Platform;
  pickFolder: () => Promise<string | null>;
  showInExplorer: (targetPath: string) => Promise<ActionResult>;
  openInEditor: (targetPath: string, editor?: EditorKind) => Promise<ActionResult>;
  openInTerminal: (targetPath: string, terminal?: TerminalKind) => Promise<ActionResult>;
  getAppInfo: () => Promise<AppInfo>;
  setAutoLaunch: (enabled: boolean) => Promise<{ openAtLogin: boolean }>;
}

const bridge: DesktopBridge = {
  isDesktop: true,
  platform: process.platform,
  pickFolder: () => ipcRenderer.invoke('desktop:pick-folder') as Promise<string | null>,
  showInExplorer: (targetPath: string) =>
    ipcRenderer.invoke('desktop:show-in-explorer', targetPath) as Promise<ActionResult>,
  openInEditor: (targetPath: string, editor?: EditorKind) =>
    ipcRenderer.invoke('desktop:open-in-editor', targetPath, editor) as Promise<ActionResult>,
  openInTerminal: (targetPath: string, terminal?: TerminalKind) =>
    ipcRenderer.invoke('desktop:open-in-terminal', targetPath, terminal) as Promise<ActionResult>,
  getAppInfo: () => ipcRenderer.invoke('desktop:app-info') as Promise<AppInfo>,
  setAutoLaunch: (enabled: boolean) =>
    ipcRenderer.invoke('desktop:set-auto-launch', enabled) as Promise<{ openAtLogin: boolean }>,
};

contextBridge.exposeInMainWorld('builderdevDesktop', bridge);
