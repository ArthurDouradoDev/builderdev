// Mensagens entre o processo principal do Electron e o processo utilitário que hospeda o servidor do painel.
import type { Scan } from '../dashboard/scan';
import type { UserConfig } from '../user-config';

export interface HostStartOptions {
  root: string;
  port: number;
  uiDir: string;
  configDir?: string;
}

export type HostRequest =
  | { type: 'start'; options: HostStartOptions }
  | { type: 'scan'; id: number }
  | { type: 'close' };

export type HostEvent =
  | { type: 'ready'; url: string; port: number }
  | { type: 'start-error'; message: string }
  | { type: 'scan-result'; id: number; scan?: Scan; error?: string }
  | { type: 'config-change'; config: UserConfig }
  | { type: 'write'; pathname: string }
  | { type: 'closed' };
