import { Menu, Tray, nativeImage } from 'electron';

export interface TrayOptions {
  iconPath: string;
  initialAwaiting: number;
  initialOpenAtLogin: boolean;
  onOpen: () => void;
  onToggleAutoLaunch: (enabled: boolean) => void;
  onQuit: () => void;
}

export interface TrayController {
  update(awaitingCount: number, openAtLogin: boolean): void;
  destroy(): void;
}

/** Formata a dica da bandeja com a contagem de itens aguardando o humano. */
export function trayTooltip(awaitingCount: number): string {
  if (awaitingCount === 1) return 'BuilderDev · 1 aguardando você';
  return `BuilderDev · ${awaitingCount} aguardando você`;
}

/** Cria o ícone na bandeja do sistema com Abrir, Iniciar com o Windows e Sair. */
export function createTray(options: TrayOptions): TrayController {
  let awaitingCount = options.initialAwaiting;
  let openAtLogin = options.initialOpenAtLogin;

  const icon = nativeImage.createFromPath(options.iconPath);
  const tray = new Tray(icon);

  const rebuild = () => {
    tray.setToolTip(trayTooltip(awaitingCount));
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Abrir', click: () => options.onOpen() },
        {
          label: 'Iniciar com o Windows',
          type: 'checkbox',
          checked: openAtLogin,
          click: (item) => options.onToggleAutoLaunch(Boolean(item.checked)),
        },
        { type: 'separator' },
        { label: 'Sair', click: () => options.onQuit() },
      ]),
    );
  };

  tray.on('click', () => options.onOpen());
  tray.on('double-click', () => options.onOpen());
  rebuild();

  return {
    update(nextAwaiting: number, nextOpenAtLogin: boolean) {
      if (nextAwaiting === awaitingCount && nextOpenAtLogin === openAtLogin) return;
      awaitingCount = nextAwaiting;
      openAtLogin = nextOpenAtLogin;
      rebuild();
    },
    destroy() {
      if (!tray.isDestroyed()) tray.destroy();
    },
  };
}
