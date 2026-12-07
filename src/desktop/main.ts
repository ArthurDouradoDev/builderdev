import { BrowserWindow, Notification, app, dialog, ipcMain, shell } from 'electron';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Scan } from '../dashboard/scan';
import { type HostedServer, startHostedServer } from './server-client';
import {
  EDITORS,
  type EditorKind,
  TERMINALS,
  type TerminalKind,
  type UserConfig,
  readUserConfig,
  resolveConfigDir,
  updateUserConfig,
} from '../user-config';
import {
  buildEditorSpec,
  buildExplorerSpec,
  buildTerminalSpec,
  spawnDetached,
  validateTargetPath,
} from './launch';
import { type TrayController, createTray } from './tray';
import { createUpdater } from './updater';

const POLL_INTERVAL_MS = 30_000;

export interface AwaitingNotice {
  key: string;
  label: string;
}

export interface DesktopStatusHooks {
  /** Gancho futuro (Fase 2): número de agentes atualmente em execução. */
  getRunningAgentsCount?: () => number;
  /** Gancho futuro (f3+): tarefas em `aguardando-validacao`. */
  getAwaitingTasks?: (scan: Scan) => AwaitingNotice[];
}

const statusHooks: DesktopStatusHooks = {};

app.setName('BuilderDev');
if (process.platform === 'win32') {
  app.setAppUserModelId('dev.builderdev.torre');
}

// Em testes com BUILDERDEV_CONFIG_DIR isolado, o perfil do Chromium também fica isolado na pasta temporária.
if (process.env.BUILDERDEV_CONFIG_DIR?.trim()) {
  const isolatedBase = resolveConfigDir();
  mkdirSync(isolatedBase, { recursive: true });
  app.setPath('userData', join(isolatedBase, '.userdata'));
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

function resolveAssetPath(relativeAsset: string): string {
  if (app.isPackaged) {
    const unpacked = join(process.resourcesPath, 'app.asar.unpacked', relativeAsset);
    if (existsSync(unpacked)) return unpacked;
  }
  return join(__dirname, '..', '..', relativeAsset);
}

function ensureSafeInitialRoot(config: UserConfig, configDir: string): string {
  if (existsSync(config.rootDir) && statSync(config.rootDir).isDirectory()) {
    return config.rootDir;
  }
  const emptyFallback = join(configDir, '.empty-root');
  mkdirSync(emptyFallback, { recursive: true });
  return emptyFallback;
}

function collectDeliveries(scan: Scan): AwaitingNotice[] {
  const phases: AwaitingNotice[] = scan.awaiting.map((item) => ({
    key: `phase:${item.project}/${item.plan}/${item.phase}:${item.deliveredAt}`,
    label: `${item.project} · ${item.plan}/${item.phase}${item.title ? ` (${item.title})` : ''}`,
  }));
  const tasks: AwaitingNotice[] = statusHooks.getAwaitingTasks
    ? statusHooks.getAwaitingTasks(scan)
    : scan.projects.flatMap((p) =>
        (p.builderdev?.tasks ?? [])
          .filter((t) => t.status === 'aguardando-validacao')
          .map((t) => ({
            key: `task:${p.name}/${t.id}:${t.updated ?? t.created}`,
            label: `${p.name} · tarefa ${t.id} (${t.title})`,
          })),
      );
  return [...phases, ...tasks];
}

function applyAutoLaunchSetting(enabled: boolean): void {
  try {
    app.setLoginItemSettings({ openAtLogin: enabled });
  } catch {
    // Em ambientes sem suporte ou sem pacote instalado, não derruba o app.
  }
}

function showWindow(win: BrowserWindow | null): void {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
}

function setupExternalNavigationGuard(win: BrowserWindow, serverUrl: string): void {
  const ownOrigin = new URL(serverUrl).origin;
  const isOwnUrl = (rawUrl: string): boolean => {
    try {
      return new URL(rawUrl).origin === ownOrigin;
    } catch {
      return false;
    }
  };
  const openExternalSafe = (rawUrl: string): void => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // URL inválida ou protocolo proibido: ignora.
    }
  };

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isOwnUrl(url)) openExternalSafe(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (isOwnUrl(url)) return;
    event.preventDefault();
    openExternalSafe(url);
  });
}

if (gotSingleInstanceLock) {
  let mainWindow: BrowserWindow | null = null;
  let server: HostedServer | null = null;
  let tray: TrayController | null = null;
  let pollTimer: NodeJS.Timeout | null = null;
  let awaitingCount = 0;
  let isQuitting = false;
  let serverClosed = false;
  const updater = createUpdater({ enabled: false });

  app.on('second-instance', () => {
    showWindow(mainWindow);
  });

  const shouldHideOnClose = (): boolean => {
    return awaitingCount > 0 || (statusHooks.getRunningAgentsCount?.() ?? 0) > 0;
  };

  const registerIpcHandlers = (configDir: string): void => {
    const assertSender = (event: Electron.IpcMainInvokeEvent): void => {
      if (!mainWindow || mainWindow.isDestroyed() || !server || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error('origem IPC não autorizada');
      try {
        if (new URL(event.senderFrame.url).origin !== new URL(server.url).origin) throw new Error('origem IPC não autorizada');
      } catch { throw new Error('origem IPC não autorizada'); }
    };
    ipcMain.handle('desktop:pick-folder', async (event) => {
      assertSender(event);
      const current = readUserConfig(configDir);
      const defaultPath = existsSync(current.rootDir) ? current.rootDir : undefined;
      const options: Electron.OpenDialogOptions = {
        title: 'Escolher pasta de projetos',
        properties: ['openDirectory'],
        ...(defaultPath ? { defaultPath } : {}),
      };
      const result = mainWindow && !mainWindow.isDestroyed()
        ? await dialog.showOpenDialog(mainWindow, options)
        : await dialog.showOpenDialog(options);
      return result.canceled || !result.filePaths.length ? null : result.filePaths[0]!;
    });

    ipcMain.handle('desktop:show-in-explorer', async (event, targetPath: unknown) => {
      assertSender(event);
      try {
        const resolved = validateTargetPath(targetPath);
        const spec = buildExplorerSpec(resolved);
        if (!spec) {
          shell.showItemInFolder(resolved);
          return { ok: true };
        }
        return await spawnDetached(spec);
      } catch (err) {
        return { ok: false, error: (err as Error).message };
      }
    });

    ipcMain.handle('desktop:open-in-editor', async (event, targetPath: unknown, editor?: unknown) => {
      assertSender(event);
      try {
        const resolved = validateTargetPath(targetPath);
        let chosen: EditorKind;
        if (editor === undefined) {
          chosen = readUserConfig(configDir).editor;
        } else if (typeof editor === 'string' && (EDITORS as readonly string[]).includes(editor)) {
          chosen = editor as EditorKind;
        } else {
          return { ok: false, error: 'editor inválido' };
        }
        const spec = buildEditorSpec(resolved, chosen);
        return await spawnDetached(spec);
      } catch (err) {
        return { ok: false, error: (err as Error).message };
      }
    });

    ipcMain.handle('desktop:open-in-terminal', async (event, targetPath: unknown, terminal?: unknown) => {
      assertSender(event);
      try {
        const resolved = validateTargetPath(targetPath);
        let chosen: TerminalKind;
        if (terminal === undefined) {
          chosen = readUserConfig(configDir).terminal;
        } else if (typeof terminal === 'string' && (TERMINALS as readonly string[]).includes(terminal)) {
          chosen = terminal as TerminalKind;
        } else {
          return { ok: false, error: 'terminal inválido' };
        }
        const spec = buildTerminalSpec(resolved, chosen);
        return await spawnDetached(spec);
      } catch (err) {
        return { ok: false, error: (err as Error).message };
      }
    });

    ipcMain.handle('desktop:app-info', (event) => {
      assertSender(event);
      return ({
      name: app.getName(),
      version: app.getVersion(),
      electron: process.versions.electron,
      platform: process.platform,
      isPackaged: app.isPackaged,
      configDir,
      });
    });

    ipcMain.handle('desktop:set-auto-launch', (event, enabled: unknown) => {
      assertSender(event);
      if (typeof enabled !== 'boolean') throw new Error('enabled deve ser booleano');
      const updated = updateUserConfig({ openAtLogin: enabled }, configDir);
      applyAutoLaunchSetting(updated.openAtLogin);
      tray?.update(awaitingCount, updated.openAtLogin);
      return { openAtLogin: updated.openAtLogin };
    });
  };

  app.on('before-quit', (event) => {
    isQuitting = true;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    updater.dispose();
    tray?.destroy();
    tray = null;

    if (server && !serverClosed) {
      event.preventDefault();
      serverClosed = true;
      void server.close().finally(() => {
        app.quit();
      });
    }
  });

  app.on('window-all-closed', () => {
    if (!shouldHideOnClose() || isQuitting) {
      app.quit();
    }
  });

  void app.whenReady().then(async () => {
    const configDir = resolveConfigDir(app.getPath('userData'));
    const initialConfig = readUserConfig(configDir);
    if (initialConfig.openAtLogin) applyAutoLaunchSetting(true);

    const uiDir = join(__dirname, '..', 'ui');
    const iconIcoPath = resolveAssetPath(join('assets', 'icons', 'icon.ico'));
    const iconPngPath = resolveAssetPath(join('assets', 'icons', 'icon.png'));
    const trayPngPath = resolveAssetPath(join('assets', 'icons', 'tray.png'));

    let seenKeys = new Set<string>();
    let seededInitialDeliveries = false;
    let polling = false;
    let pollAgain = false;
    let pollScheduled = false;
    let closeAfterPoll = false;
    const schedulePoll = (): void => {
      if (pollScheduled || isQuitting) return;
      pollScheduled = true;
      setTimeout(() => { pollScheduled = false; void pollStatus(false); }, 0);
    };

    const pollStatus = async (notifyNew: boolean): Promise<void> => {
      if (!server || isQuitting) return;
      if (polling) { pollAgain = true; return; }
      polling = true;
      try {
        const scan = await server.scan();
        const deliveries = collectDeliveries(scan);
        awaitingCount = deliveries.length;
        const cfg = readUserConfig(configDir);
        tray?.update(awaitingCount, cfg.openAtLogin);

        const nextKeys = new Set(deliveries.map((d) => d.key));
        if (seededInitialDeliveries && notifyNew && Notification.isSupported()) {
          const added = deliveries.filter((d) => !seenKeys.has(d.key));
          if (added.length > 0) {
            const body =
              added.length === 1
                ? `Entrega aguardando você: ${added[0]!.label}`
                : `${added.length} entregas aguardando você: ${added.slice(0, 2).map((a) => a.label).join(', ')}`;
            const note = new Notification({
              title: 'BuilderDev',
              body,
              icon: existsSync(iconPngPath) ? iconPngPath : undefined,
            });
            note.on('click', () => showWindow(mainWindow));
            note.show();
          }
        }
        seenKeys = nextKeys;
        seededInitialDeliveries = true;
      } catch {
        // Falha pontual de varredura não derruba o polling nem o app.
      } finally {
        polling = false;
        if (pollAgain && !isQuitting) {
          pollAgain = false;
          schedulePoll();
        } else if (closeAfterPoll && !isQuitting) {
          closeAfterPoll = false;
          if (!shouldHideOnClose()) mainWindow?.close();
        }
      }
    };

    // O servidor roda num utilityProcess: a varredura usa git síncrono e, aqui no processo principal,
    // congelaria a janela (cliques e pintura) enquanto durasse.
    server = await startHostedServer({
      hostPath: join(__dirname, 'server-host.cjs'),
      root: ensureSafeInitialRoot(initialConfig, configDir),
      port: 0,
      uiDir,
      configDir,
      onUnexpectedExit(code) {
        console.error(`builderdev desktop: servidor do painel saiu (código ${code})`);
        if (!isQuitting) {
          dialog.showErrorBox('BuilderDev', `O servidor do painel parou inesperadamente (código ${code}). Abra o app de novo.`);
          isQuitting = true;
          app.quit();
        }
      },
      onConfigChange(updated) {
        applyAutoLaunchSetting(updated.openAtLogin);
        tray?.update(awaitingCount, updated.openAtLogin);
        schedulePoll();
      },
      onWrite() {
        schedulePoll();
      },
    });

    registerIpcHandlers(configDir);

    tray = createTray({
      iconPath: trayPngPath,
      initialAwaiting: 0,
      initialOpenAtLogin: initialConfig.openAtLogin,
      onOpen: () => showWindow(mainWindow),
      onToggleAutoLaunch: (enabled) => {
        const updated = updateUserConfig({ openAtLogin: enabled }, configDir);
        applyAutoLaunchSetting(updated.openAtLogin);
        tray?.update(awaitingCount, updated.openAtLogin);
      },
      onQuit: () => {
        isQuitting = true;
        app.quit();
      },
    });

    mainWindow = new BrowserWindow({
      width: 1320,
      height: 860,
      minWidth: 960,
      minHeight: 620,
      title: 'BuilderDev',
      icon: existsSync(iconIcoPath) ? iconIcoPath : iconPngPath,
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        preload: join(__dirname, 'preload.cjs'),
      },
    });

    mainWindow.on('page-title-updated', (event) => {
      event.preventDefault();
    });

    mainWindow.once('ready-to-show', () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
    });

    mainWindow.on('show', () => { closeAfterPoll = false; });

    mainWindow.on('close', (event) => {
      if (!isQuitting && (polling || pollAgain || pollScheduled)) {
        event.preventDefault();
        closeAfterPoll = true;
        mainWindow?.hide();
        return;
      }
      if (!isQuitting && shouldHideOnClose()) {
        event.preventDefault();
        mainWindow?.hide();
      }
    });

    setupExternalNavigationGuard(mainWindow, server.url);

    const startUrl = initialConfig.onboardingDone ? server.url : `${server.url}/?onboarding=1`;
    await mainWindow.loadURL(startUrl);

    setTimeout(() => { if (!isQuitting) void pollStatus(false); }, 1_500).unref();
    pollTimer = setInterval(() => {
      void pollStatus(true);
    }, POLL_INTERVAL_MS);
    pollTimer.unref();
  }).catch((err) => {
    console.error('builderdev desktop erro ao iniciar:', err);
    app.exit(1);
  });
}
