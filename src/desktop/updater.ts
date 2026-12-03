export interface UpdateState {
  enabled: boolean;
  autoDownload: boolean;
  status: 'disabled' | 'idle' | 'checking' | 'available' | 'downloaded' | 'error';
  lastCheckedAt: string | null;
  availableVersion: string | null;
  message: string | null;
}

export interface DesktopUpdater {
  getState(): UpdateState;
  checkForUpdates(): Promise<UpdateState>;
  dispose(): void;
}

/**
 * Estrutura prevista para o `electron-updater` (Fase 2, após assinatura de código).
 * Permanece desligada por padrão: não faz requisições de rede nem download automático.
 */
export function createUpdater(options: { enabled?: boolean } = {}): DesktopUpdater {
  const requested = Boolean(options.enabled);
  const state: UpdateState = {
    enabled: false,
    autoDownload: false,
    status: 'disabled',
    lastCheckedAt: null,
    availableVersion: null,
    message: requested
      ? 'Atualização automática desativada nesta versão (aguarda assinatura de código).'
      : 'Atualização automática desligada.',
  };

  return {
    getState: () => ({ ...state }),
    async checkForUpdates() {
      return { ...state };
    },
    dispose() {
      // Sem timers nem listeners enquanto o updater estiver desligado.
    },
  };
}
