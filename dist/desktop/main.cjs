const __importMetaUrl = require('node:url').pathToFileURL(__filename).href;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/desktop/main.ts
var main_exports = {};
module.exports = __toCommonJS(main_exports);
var import_electron3 = require("electron");
var import_node_fs3 = require("node:fs");
var import_node_path3 = require("node:path");

// src/desktop/server-client.ts
var import_electron = require("electron");
var CLOSE_TIMEOUT_MS = 5e3;
function startHostedServer({ hostPath, onConfigChange, onWrite, onUnexpectedExit, ...options }) {
  const child = import_electron.utilityProcess.fork(hostPath, [], { serviceName: "BuilderDev Painel", stdio: "inherit" });
  const send = (message) => child.postMessage(message);
  let nextId = 0;
  const pendingScans = /* @__PURE__ */ new Map();
  let closing = false;
  let exited = false;
  let resolveClosed = () => {
  };
  const closed = new Promise((done) => {
    resolveClosed = done;
  });
  return new Promise((resolveStart, rejectStart) => {
    let started = false;
    child.on("message", (message) => {
      switch (message.type) {
        case "ready":
          started = true;
          resolveStart({
            url: message.url,
            port: message.port,
            scan: () => {
              if (exited) return Promise.reject(new Error("servidor do painel encerrado"));
              const id = ++nextId;
              return new Promise((resolve3, reject) => {
                pendingScans.set(id, { resolve: resolve3, reject });
                send({ type: "scan", id });
              });
            },
            close: () => {
              if (exited) return Promise.resolve();
              if (!closing) {
                closing = true;
                send({ type: "close" });
                setTimeout(() => {
                  if (!exited) child.kill();
                }, CLOSE_TIMEOUT_MS).unref();
              }
              return closed;
            }
          });
          return;
        case "start-error":
          rejectStart(new Error(message.message));
          child.kill();
          return;
        case "scan-result": {
          const waiter = pendingScans.get(message.id);
          if (!waiter) return;
          pendingScans.delete(message.id);
          if (message.scan) waiter.resolve(message.scan);
          else waiter.reject(new Error(message.error ?? "varredura falhou"));
          return;
        }
        case "config-change":
          onConfigChange?.(message.config);
          return;
        case "write":
          onWrite?.({ pathname: message.pathname });
          return;
        case "closed":
          return;
      }
    });
    child.once("exit", (code) => {
      exited = true;
      for (const waiter of pendingScans.values()) waiter.reject(new Error("servidor do painel encerrado"));
      pendingScans.clear();
      resolveClosed();
      if (!started) rejectStart(new Error(`servidor do painel saiu ao iniciar (c\xF3digo ${code})`));
      else if (!closing) onUnexpectedExit?.(code);
    });
    child.once("spawn", () => send({ type: "start", options }));
  });
}

// src/user-config.ts
var import_node_crypto = require("node:crypto");
var import_node_fs = require("node:fs");
var import_node_os = require("node:os");
var import_node_path = require("node:path");
var THEME_MODES = ["light", "dark", "auto"];
var EDITORS = ["code", "cursor", "zed"];
var TERMINALS = ["wt", "powershell"];
var DEFAULT_EXECUTION_LIMITS = { host: 4, project: 2, provider: 2 };
var DEFAULT_JOURNAL_RETENTION = { maxEvents: 1e4, maxDays: 90 };
var DEFAULT_WIP_LIMIT = { foco: 2, ativo: 3 };
function defaultRootDir() {
  return (0, import_node_path.join)((0, import_node_os.homedir)(), "Desktop", "Projetos");
}
function defaultUserConfig() {
  return {
    rootDir: defaultRootDir(),
    onboardingDone: false,
    theme: "auto",
    railCollapsed: false,
    wipLimit: { ...DEFAULT_WIP_LIMIT },
    editor: "code",
    terminal: "wt",
    openAtLogin: false,
    pricing: {},
    journalRetention: { ...DEFAULT_JOURNAL_RETENTION },
    executionLimits: { ...DEFAULT_EXECUTION_LIMITS },
    worktreeRoot: null
  };
}
function resolveConfigDir(configDir, env = process.env) {
  const override = env.BUILDERDEV_CONFIG_DIR?.trim();
  if (override) return (0, import_node_path.resolve)(override);
  const explicit = configDir?.trim();
  if (explicit) return (0, import_node_path.resolve)(explicit);
  return (0, import_node_path.join)((0, import_node_os.homedir)(), ".builderdev");
}
function userConfigPath(configDir, env = process.env) {
  return (0, import_node_path.join)(resolveConfigDir(configDir, env), "config.json");
}
function isOneOf(value, allowed) {
  return typeof value === "string" && allowed.includes(value);
}
function isValidWipValue(value) {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}
function isBoundedInteger(value, min, max) {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}
function normalizeUserConfig(raw) {
  const config = defaultUserConfig();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return config;
  const data = raw;
  if (typeof data.rootDir === "string" && data.rootDir.trim()) config.rootDir = data.rootDir.trim();
  if (typeof data.onboardingDone === "boolean") config.onboardingDone = data.onboardingDone;
  if (isOneOf(data.theme, THEME_MODES)) config.theme = data.theme;
  if (typeof data.railCollapsed === "boolean") config.railCollapsed = data.railCollapsed;
  if (isOneOf(data.editor, EDITORS)) config.editor = data.editor;
  if (isOneOf(data.terminal, TERMINALS)) config.terminal = data.terminal;
  if (typeof data.openAtLogin === "boolean") config.openAtLogin = data.openAtLogin;
  if (data.pricing && typeof data.pricing === "object" && !Array.isArray(data.pricing)) {
    for (const [model, value] of Object.entries(data.pricing)) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(model) || !value || typeof value !== "object" || Array.isArray(value)) continue;
      const price = value;
      if (["input", "output", "cacheRead", "cacheCreation"].every((key) => typeof price[key] === "number" && Number.isFinite(price[key]) && price[key] >= 0)) {
        config.pricing[model] = { input: price.input, output: price.output, cacheRead: price.cacheRead, cacheCreation: price.cacheCreation };
      }
    }
  }
  if (data.journalRetention && typeof data.journalRetention === "object" && !Array.isArray(data.journalRetention)) {
    const retention = data.journalRetention;
    if (isBoundedInteger(retention.maxEvents, 500, 1e6)) config.journalRetention.maxEvents = retention.maxEvents;
    if (isBoundedInteger(retention.maxDays, 1, 3650)) config.journalRetention.maxDays = retention.maxDays;
  }
  if (data.wipLimit && typeof data.wipLimit === "object" && !Array.isArray(data.wipLimit)) {
    const wip = data.wipLimit;
    if (isValidWipValue(wip.foco)) config.wipLimit.foco = wip.foco;
    if (isValidWipValue(wip.ativo)) config.wipLimit.ativo = wip.ativo;
  }
  if (data.executionLimits && typeof data.executionLimits === "object" && !Array.isArray(data.executionLimits)) {
    const limits = data.executionLimits;
    if (isBoundedInteger(limits.host, 1, 32)) config.executionLimits.host = limits.host;
    if (isBoundedInteger(limits.project, 1, 16)) config.executionLimits.project = limits.project;
    if (isBoundedInteger(limits.provider, 1, 16)) config.executionLimits.provider = limits.provider;
  }
  if (typeof data.worktreeRoot === "string") {
    const trimmed = data.worktreeRoot.trim();
    if (trimmed && !trimmed.includes("\0")) config.worktreeRoot = trimmed;
  }
  return config;
}
function readUserConfig(configDir, env = process.env) {
  const file = userConfigPath(configDir, env);
  if (!(0, import_node_fs.existsSync)(file)) return defaultUserConfig();
  try {
    const raw = (0, import_node_fs.readFileSync)(file, "utf8").replace(/^\uFEFF/, "");
    return normalizeUserConfig(JSON.parse(raw));
  } catch {
    return defaultUserConfig();
  }
}
function writeUserConfig(config, configDir, env = process.env) {
  const normalized = normalizeUserConfig(config);
  const dir = resolveConfigDir(configDir, env);
  const file = (0, import_node_path.join)(dir, "config.json");
  (0, import_node_fs.mkdirSync)(dir, { recursive: true });
  const tmp = (0, import_node_path.join)(dir, `.config-${process.pid}-${(0, import_node_crypto.randomBytes)(6).toString("hex")}.tmp`);
  try {
    (0, import_node_fs.writeFileSync)(tmp, `${JSON.stringify(normalized, null, 2)}
`, "utf8");
    (0, import_node_fs.renameSync)(tmp, file);
  } catch (err) {
    (0, import_node_fs.rmSync)(tmp, { force: true });
    throw err;
  }
  return normalized;
}
function updateUserConfig(patch, configDir, env = process.env) {
  const current = readUserConfig(configDir, env);
  const merged = {
    ...current,
    ...patch,
    wipLimit: {
      ...current.wipLimit,
      ...patch.wipLimit ?? {}
    },
    journalRetention: {
      ...current.journalRetention,
      ...patch.journalRetention ?? {}
    },
    executionLimits: {
      ...current.executionLimits,
      ...patch.executionLimits ?? {}
    }
  };
  return writeUserConfig(merged, configDir, env);
}

// src/desktop/launch.ts
var import_node_child_process = require("node:child_process");
var import_node_fs2 = require("node:fs");
var import_node_path2 = require("node:path");
function validateTargetPath(targetPath) {
  if (typeof targetPath !== "string") throw new Error("caminho inv\xE1lido: esperado texto");
  const trimmed = targetPath.trim();
  if (!trimmed || trimmed.includes("\0")) throw new Error("caminho inv\xE1lido");
  if (!(0, import_node_path2.isAbsolute)(trimmed) || process.platform === "win32" && !/^[A-Za-z]:[\\/]/.test(trimmed)) throw new Error("caminho precisa ser absoluto");
  const resolved = (0, import_node_path2.resolve)(trimmed);
  if (!(0, import_node_fs2.existsSync)(resolved)) throw new Error(`caminho n\xE3o encontrado: ${resolved}`);
  return resolved;
}
function pathEntries(env) {
  const key = Object.keys(env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
  return (env[key] ?? "").split(import_node_path2.delimiter).filter(Boolean);
}
function findInPath(names, env) {
  for (const dir of pathEntries(env)) {
    for (const name of names) {
      const candidate = (0, import_node_path2.join)(dir, name);
      if ((0, import_node_fs2.existsSync)(candidate)) return candidate;
    }
  }
  return null;
}
function findWindowsAppExe(candidates, pathExeNames, cmdLauncherName, guiExeName, env) {
  for (const p of candidates) {
    if (p && (0, import_node_fs2.existsSync)(p)) return p;
  }
  const direct = findInPath(pathExeNames, env);
  if (direct) return direct;
  if (cmdLauncherName) {
    const cmd = findInPath([cmdLauncherName], env);
    if (cmd) {
      const gui = (0, import_node_path2.join)((0, import_node_path2.dirname)((0, import_node_path2.dirname)(cmd)), guiExeName);
      if ((0, import_node_fs2.existsSync)(gui)) return gui;
    }
  }
  return null;
}
function resolveEditorExecutable(editor, env = process.env, platform = process.platform) {
  if (platform !== "win32") return findInPath([editor], env);
  const localAppData = env.LOCALAPPDATA ?? "";
  const programFiles = env.ProgramFiles ?? "C:\\Program Files";
  const programFilesX86 = env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
  if (editor === "code") {
    return findWindowsAppExe(
      [
        localAppData ? (0, import_node_path2.join)(localAppData, "Programs", "Microsoft VS Code", "Code.exe") : "",
        (0, import_node_path2.join)(programFiles, "Microsoft VS Code", "Code.exe"),
        (0, import_node_path2.join)(programFilesX86, "Microsoft VS Code", "Code.exe")
      ],
      ["Code.exe", "code.exe"],
      "code.cmd",
      "Code.exe",
      env
    );
  }
  if (editor === "cursor") {
    return findWindowsAppExe(
      [
        localAppData ? (0, import_node_path2.join)(localAppData, "Programs", "cursor", "Cursor.exe") : "",
        localAppData ? (0, import_node_path2.join)(localAppData, "Programs", "Cursor", "Cursor.exe") : "",
        (0, import_node_path2.join)(programFiles, "Cursor", "Cursor.exe")
      ],
      ["Cursor.exe", "cursor.exe"],
      "cursor.cmd",
      "Cursor.exe",
      env
    );
  }
  return findWindowsAppExe(
    [
      localAppData ? (0, import_node_path2.join)(localAppData, "Programs", "Zed", "Zed.exe") : "",
      localAppData ? (0, import_node_path2.join)(localAppData, "Zed", "Zed.exe") : "",
      (0, import_node_path2.join)(programFiles, "Zed", "Zed.exe")
    ],
    ["Zed.exe", "zed.exe"],
    null,
    "Zed.exe",
    env
  );
}
function buildExplorerSpec(targetPath, platform = process.platform, env = process.env) {
  const resolved = validateTargetPath(targetPath);
  if (platform !== "win32") return null;
  const explorer = (0, import_node_path2.join)(env.SystemRoot ?? "C:\\Windows", "explorer.exe");
  const command = (0, import_node_fs2.existsSync)(explorer) ? explorer : "explorer.exe";
  const isDir = (0, import_node_fs2.statSync)(resolved).isDirectory();
  return { command, args: isDir ? [resolved] : [`/select,${resolved}`] };
}
function buildEditorSpec(targetPath, editor, env = process.env, platform = process.platform) {
  const resolved = validateTargetPath(targetPath);
  const exe = resolveEditorExecutable(editor, env, platform);
  if (!exe) throw new Error(`editor "${editor}" n\xE3o encontrado no sistema`);
  return { command: exe, args: [resolved] };
}
function buildTerminalSpec(targetPath, terminal, env = process.env, platform = process.platform) {
  const resolved = validateTargetPath(targetPath);
  const folder = (0, import_node_fs2.statSync)(resolved).isDirectory() ? resolved : (0, import_node_path2.dirname)(resolved);
  if (platform !== "win32") {
    const bin = findInPath(platform === "darwin" ? ["open"] : ["x-terminal-emulator", "gnome-terminal", "konsole", "xterm"], env);
    if (!bin) throw new Error("nenhum terminal encontrado no sistema");
    return platform === "darwin" ? { command: bin, args: ["-a", "Terminal", folder] } : { command: bin, args: [], cwd: folder };
  }
  if (terminal === "wt") {
    const localAppData = env.LOCALAPPDATA ?? "";
    const wtCandidate = localAppData ? (0, import_node_path2.join)(localAppData, "Microsoft", "WindowsApps", "wt.exe") : "";
    const wt = (wtCandidate && (0, import_node_fs2.existsSync)(wtCandidate) ? wtCandidate : null) ?? findInPath(["wt.exe"], env);
    if (wt) return { command: wt, args: ["-d", folder], cwd: folder };
  }
  const psCandidate = (0, import_node_path2.join)(env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const ps = ((0, import_node_fs2.existsSync)(psCandidate) ? psCandidate : null) ?? findInPath(["powershell.exe", "pwsh.exe"], env);
  if (!ps) throw new Error("PowerShell n\xE3o encontrado no sistema");
  return { command: ps, args: ["-NoExit"], cwd: folder };
}
function spawnDetached(spec) {
  return new Promise((resolveOutcome) => {
    try {
      const child = (0, import_node_child_process.spawn)(spec.command, spec.args, {
        cwd: spec.cwd,
        shell: false,
        detached: true,
        stdio: "ignore",
        windowsHide: false
      });
      let settled = false;
      const finish = (outcome) => {
        if (settled) return;
        settled = true;
        resolveOutcome(outcome);
      };
      child.once("spawn", () => {
        child.unref();
        finish({ ok: true });
      });
      child.once("error", (err) => {
        finish({ ok: false, error: err.message });
      });
    } catch (err) {
      resolveOutcome({ ok: false, error: err.message });
    }
  });
}

// src/desktop/tray.ts
var import_electron2 = require("electron");
function trayTooltip(awaitingCount) {
  if (awaitingCount === 1) return "BuilderDev \xB7 1 aguardando voc\xEA";
  return `BuilderDev \xB7 ${awaitingCount} aguardando voc\xEA`;
}
function createTray(options) {
  let awaitingCount = options.initialAwaiting;
  let openAtLogin = options.initialOpenAtLogin;
  const icon = import_electron2.nativeImage.createFromPath(options.iconPath);
  const tray = new import_electron2.Tray(icon);
  const rebuild = () => {
    tray.setToolTip(trayTooltip(awaitingCount));
    tray.setContextMenu(
      import_electron2.Menu.buildFromTemplate([
        { label: "Abrir", click: () => options.onOpen() },
        {
          label: "Iniciar com o Windows",
          type: "checkbox",
          checked: openAtLogin,
          click: (item) => options.onToggleAutoLaunch(Boolean(item.checked))
        },
        { type: "separator" },
        { label: "Sair", click: () => options.onQuit() }
      ])
    );
  };
  tray.on("click", () => options.onOpen());
  tray.on("double-click", () => options.onOpen());
  rebuild();
  return {
    update(nextAwaiting, nextOpenAtLogin) {
      if (nextAwaiting === awaitingCount && nextOpenAtLogin === openAtLogin) return;
      awaitingCount = nextAwaiting;
      openAtLogin = nextOpenAtLogin;
      rebuild();
    },
    destroy() {
      if (!tray.isDestroyed()) tray.destroy();
    }
  };
}

// src/desktop/updater.ts
function createUpdater(options = {}) {
  const requested = Boolean(options.enabled);
  const state = {
    enabled: false,
    autoDownload: false,
    status: "disabled",
    lastCheckedAt: null,
    availableVersion: null,
    message: requested ? "Atualiza\xE7\xE3o autom\xE1tica desativada nesta vers\xE3o (aguarda assinatura de c\xF3digo)." : "Atualiza\xE7\xE3o autom\xE1tica desligada."
  };
  return {
    getState: () => ({ ...state }),
    async checkForUpdates() {
      return { ...state };
    },
    dispose() {
    }
  };
}

// src/desktop/main.ts
var POLL_INTERVAL_MS = 3e4;
var statusHooks = {};
import_electron3.app.setName("BuilderDev");
if (process.platform === "win32") {
  import_electron3.app.setAppUserModelId("dev.builderdev.torre");
}
if (process.env.BUILDERDEV_CONFIG_DIR?.trim()) {
  const isolatedBase = resolveConfigDir();
  (0, import_node_fs3.mkdirSync)(isolatedBase, { recursive: true });
  import_electron3.app.setPath("userData", (0, import_node_path3.join)(isolatedBase, ".userdata"));
}
var gotSingleInstanceLock = import_electron3.app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  import_electron3.app.quit();
}
function resolveAssetPath(relativeAsset) {
  if (import_electron3.app.isPackaged) {
    const unpacked = (0, import_node_path3.join)(process.resourcesPath, "app.asar.unpacked", relativeAsset);
    if ((0, import_node_fs3.existsSync)(unpacked)) return unpacked;
  }
  return (0, import_node_path3.join)(__dirname, "..", "..", relativeAsset);
}
function ensureSafeInitialRoot(config, configDir) {
  if ((0, import_node_fs3.existsSync)(config.rootDir) && (0, import_node_fs3.statSync)(config.rootDir).isDirectory()) {
    return config.rootDir;
  }
  const emptyFallback = (0, import_node_path3.join)(configDir, ".empty-root");
  (0, import_node_fs3.mkdirSync)(emptyFallback, { recursive: true });
  return emptyFallback;
}
function collectDeliveries(scan) {
  const phases = scan.awaiting.map((item) => ({
    key: `phase:${item.project}/${item.plan}/${item.phase}:${item.deliveredAt}`,
    label: `${item.project} \xB7 ${item.plan}/${item.phase}${item.title ? ` (${item.title})` : ""}`
  }));
  const tasks = statusHooks.getAwaitingTasks ? statusHooks.getAwaitingTasks(scan) : scan.projects.flatMap(
    (p) => (p.builderdev?.tasks ?? []).filter((t) => t.status === "aguardando-validacao").map((t) => ({
      key: `task:${p.name}/${t.id}:${t.updated ?? t.created}`,
      label: `${p.name} \xB7 tarefa ${t.id} (${t.title})`
    }))
  );
  return [...phases, ...tasks];
}
function applyAutoLaunchSetting(enabled) {
  try {
    import_electron3.app.setLoginItemSettings({ openAtLogin: enabled });
  } catch {
  }
}
function showWindow(win) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
}
function setupExternalNavigationGuard(win, serverUrl) {
  const ownOrigin = new URL(serverUrl).origin;
  const isOwnUrl = (rawUrl) => {
    try {
      return new URL(rawUrl).origin === ownOrigin;
    } catch {
      return false;
    }
  };
  const openExternalSafe = (rawUrl) => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        void import_electron3.shell.openExternal(parsed.toString());
      }
    } catch {
    }
  };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!isOwnUrl(url)) openExternalSafe(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (isOwnUrl(url)) return;
    event.preventDefault();
    openExternalSafe(url);
  });
}
if (gotSingleInstanceLock) {
  let mainWindow = null;
  let server = null;
  let tray = null;
  let pollTimer = null;
  let awaitingCount = 0;
  let isQuitting = false;
  let serverClosed = false;
  const updater = createUpdater({ enabled: false });
  import_electron3.app.on("second-instance", () => {
    showWindow(mainWindow);
  });
  const shouldHideOnClose = () => {
    return awaitingCount > 0 || (statusHooks.getRunningAgentsCount?.() ?? 0) > 0;
  };
  const registerIpcHandlers = (configDir) => {
    const assertSender = (event) => {
      if (!mainWindow || mainWindow.isDestroyed() || !server || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error("origem IPC n\xE3o autorizada");
      try {
        if (new URL(event.senderFrame.url).origin !== new URL(server.url).origin) throw new Error("origem IPC n\xE3o autorizada");
      } catch {
        throw new Error("origem IPC n\xE3o autorizada");
      }
    };
    import_electron3.ipcMain.handle("desktop:pick-folder", async (event) => {
      assertSender(event);
      const current = readUserConfig(configDir);
      const defaultPath = (0, import_node_fs3.existsSync)(current.rootDir) ? current.rootDir : void 0;
      const options = {
        title: "Escolher pasta de projetos",
        properties: ["openDirectory"],
        ...defaultPath ? { defaultPath } : {}
      };
      const result = mainWindow && !mainWindow.isDestroyed() ? await import_electron3.dialog.showOpenDialog(mainWindow, options) : await import_electron3.dialog.showOpenDialog(options);
      return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
    });
    import_electron3.ipcMain.handle("desktop:show-in-explorer", async (event, targetPath) => {
      assertSender(event);
      try {
        const resolved = validateTargetPath(targetPath);
        const spec = buildExplorerSpec(resolved);
        if (!spec) {
          import_electron3.shell.showItemInFolder(resolved);
          return { ok: true };
        }
        return await spawnDetached(spec);
      } catch (err) {
        return { ok: false, error: err.message };
      }
    });
    import_electron3.ipcMain.handle("desktop:open-in-editor", async (event, targetPath, editor) => {
      assertSender(event);
      try {
        const resolved = validateTargetPath(targetPath);
        let chosen;
        if (editor === void 0) {
          chosen = readUserConfig(configDir).editor;
        } else if (typeof editor === "string" && EDITORS.includes(editor)) {
          chosen = editor;
        } else {
          return { ok: false, error: "editor inv\xE1lido" };
        }
        const spec = buildEditorSpec(resolved, chosen);
        return await spawnDetached(spec);
      } catch (err) {
        return { ok: false, error: err.message };
      }
    });
    import_electron3.ipcMain.handle("desktop:open-in-terminal", async (event, targetPath, terminal) => {
      assertSender(event);
      try {
        const resolved = validateTargetPath(targetPath);
        let chosen;
        if (terminal === void 0) {
          chosen = readUserConfig(configDir).terminal;
        } else if (typeof terminal === "string" && TERMINALS.includes(terminal)) {
          chosen = terminal;
        } else {
          return { ok: false, error: "terminal inv\xE1lido" };
        }
        const spec = buildTerminalSpec(resolved, chosen);
        return await spawnDetached(spec);
      } catch (err) {
        return { ok: false, error: err.message };
      }
    });
    import_electron3.ipcMain.handle("desktop:app-info", (event) => {
      assertSender(event);
      return {
        name: import_electron3.app.getName(),
        version: import_electron3.app.getVersion(),
        electron: process.versions.electron,
        platform: process.platform,
        isPackaged: import_electron3.app.isPackaged,
        configDir
      };
    });
    import_electron3.ipcMain.handle("desktop:set-auto-launch", (event, enabled) => {
      assertSender(event);
      if (typeof enabled !== "boolean") throw new Error("enabled deve ser booleano");
      const updated = updateUserConfig({ openAtLogin: enabled }, configDir);
      applyAutoLaunchSetting(updated.openAtLogin);
      tray?.update(awaitingCount, updated.openAtLogin);
      return { openAtLogin: updated.openAtLogin };
    });
  };
  import_electron3.app.on("before-quit", (event) => {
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
        import_electron3.app.quit();
      });
    }
  });
  import_electron3.app.on("window-all-closed", () => {
    if (!shouldHideOnClose() || isQuitting) {
      import_electron3.app.quit();
    }
  });
  void import_electron3.app.whenReady().then(async () => {
    const configDir = resolveConfigDir(import_electron3.app.getPath("userData"));
    const initialConfig = readUserConfig(configDir);
    if (initialConfig.openAtLogin) applyAutoLaunchSetting(true);
    const uiDir = (0, import_node_path3.join)(__dirname, "..", "ui");
    const iconIcoPath = resolveAssetPath((0, import_node_path3.join)("assets", "icons", "icon.ico"));
    const iconPngPath = resolveAssetPath((0, import_node_path3.join)("assets", "icons", "icon.png"));
    const trayPngPath = resolveAssetPath((0, import_node_path3.join)("assets", "icons", "tray.png"));
    let seenKeys = /* @__PURE__ */ new Set();
    let seededInitialDeliveries = false;
    let polling = false;
    let pollAgain = false;
    let pollScheduled = false;
    let closeAfterPoll = false;
    const schedulePoll = () => {
      if (pollScheduled || isQuitting) return;
      pollScheduled = true;
      setTimeout(() => {
        pollScheduled = false;
        void pollStatus(false);
      }, 0);
    };
    const pollStatus = async (notifyNew) => {
      if (!server || isQuitting) return;
      if (polling) {
        pollAgain = true;
        return;
      }
      polling = true;
      try {
        const scan = await server.scan();
        const deliveries = collectDeliveries(scan);
        awaitingCount = deliveries.length;
        const cfg = readUserConfig(configDir);
        tray?.update(awaitingCount, cfg.openAtLogin);
        const nextKeys = new Set(deliveries.map((d) => d.key));
        if (seededInitialDeliveries && notifyNew && import_electron3.Notification.isSupported()) {
          const added = deliveries.filter((d) => !seenKeys.has(d.key));
          if (added.length > 0) {
            const body = added.length === 1 ? `Entrega aguardando voc\xEA: ${added[0].label}` : `${added.length} entregas aguardando voc\xEA: ${added.slice(0, 2).map((a) => a.label).join(", ")}`;
            const note = new import_electron3.Notification({
              title: "BuilderDev",
              body,
              icon: (0, import_node_fs3.existsSync)(iconPngPath) ? iconPngPath : void 0
            });
            note.on("click", () => showWindow(mainWindow));
            note.show();
          }
        }
        seenKeys = nextKeys;
        seededInitialDeliveries = true;
      } catch {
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
    server = await startHostedServer({
      hostPath: (0, import_node_path3.join)(__dirname, "server-host.cjs"),
      root: ensureSafeInitialRoot(initialConfig, configDir),
      port: 0,
      uiDir,
      configDir,
      onUnexpectedExit(code) {
        console.error(`builderdev desktop: servidor do painel saiu (c\xF3digo ${code})`);
        if (!isQuitting) {
          import_electron3.dialog.showErrorBox("BuilderDev", `O servidor do painel parou inesperadamente (c\xF3digo ${code}). Abra o app de novo.`);
          isQuitting = true;
          import_electron3.app.quit();
        }
      },
      onConfigChange(updated) {
        applyAutoLaunchSetting(updated.openAtLogin);
        tray?.update(awaitingCount, updated.openAtLogin);
        schedulePoll();
      },
      onWrite() {
        schedulePoll();
      }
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
        import_electron3.app.quit();
      }
    });
    mainWindow = new import_electron3.BrowserWindow({
      width: 1320,
      height: 860,
      minWidth: 960,
      minHeight: 620,
      title: "BuilderDev",
      icon: (0, import_node_fs3.existsSync)(iconIcoPath) ? iconIcoPath : iconPngPath,
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        preload: (0, import_node_path3.join)(__dirname, "preload.cjs")
      }
    });
    mainWindow.on("page-title-updated", (event) => {
      event.preventDefault();
    });
    mainWindow.once("ready-to-show", () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
    });
    mainWindow.on("show", () => {
      closeAfterPoll = false;
    });
    mainWindow.on("close", (event) => {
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
    setTimeout(() => {
      if (!isQuitting) void pollStatus(false);
    }, 1500).unref();
    pollTimer = setInterval(() => {
      void pollStatus(true);
    }, POLL_INTERVAL_MS);
    pollTimer.unref();
  }).catch((err) => {
    console.error("builderdev desktop erro ao iniciar:", err);
    import_electron3.app.exit(1);
  });
}
