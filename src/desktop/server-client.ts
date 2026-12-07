// Lado do processo principal: sobe o servidor do painel num utilityProcess e conversa com ele por mensagens.
import { utilityProcess } from 'electron';
import type { Scan } from '../dashboard/scan';
import type { UserConfig } from '../user-config';
import type { HostEvent, HostRequest, HostStartOptions } from './server-protocol';

export interface HostedServer {
  url: string;
  port: number;
  /** Varredura da raiz, feita no processo utilitário (não bloqueia a janela). */
  scan(): Promise<Scan>;
  close(): Promise<void>;
}

export interface HostedServerOptions extends HostStartOptions {
  /** Caminho do `server-host.cjs` empacotado. */
  hostPath: string;
  onConfigChange?: (config: UserConfig) => void;
  onWrite?: (event: { pathname: string }) => void;
  /** O processo utilitário saiu sem que `close()` fosse pedido. */
  onUnexpectedExit?: (code: number) => void;
}

const CLOSE_TIMEOUT_MS = 5_000;

export function startHostedServer({ hostPath, onConfigChange, onWrite, onUnexpectedExit, ...options }: HostedServerOptions): Promise<HostedServer> {
  const child = utilityProcess.fork(hostPath, [], { serviceName: 'BuilderDev Painel', stdio: 'inherit' });
  const send = (message: HostRequest): void => child.postMessage(message);

  let nextId = 0;
  const pendingScans = new Map<number, { resolve: (scan: Scan) => void; reject: (err: Error) => void }>();
  let closing = false;
  let exited = false;
  let resolveClosed: () => void = () => {};
  const closed = new Promise<void>((done) => { resolveClosed = done; });

  return new Promise<HostedServer>((resolveStart, rejectStart) => {
    let started = false;

    child.on('message', (message: HostEvent) => {
      switch (message.type) {
        case 'ready':
          started = true;
          resolveStart({
            url: message.url,
            port: message.port,
            scan: () => {
              if (exited) return Promise.reject(new Error('servidor do painel encerrado'));
              const id = ++nextId;
              return new Promise<Scan>((resolve, reject) => {
                pendingScans.set(id, { resolve, reject });
                send({ type: 'scan', id });
              });
            },
            close: () => {
              if (exited) return Promise.resolve();
              if (!closing) {
                closing = true;
                send({ type: 'close' });
                setTimeout(() => { if (!exited) child.kill(); }, CLOSE_TIMEOUT_MS).unref();
              }
              return closed;
            },
          });
          return;
        case 'start-error':
          rejectStart(new Error(message.message));
          child.kill();
          return;
        case 'scan-result': {
          const waiter = pendingScans.get(message.id);
          if (!waiter) return;
          pendingScans.delete(message.id);
          if (message.scan) waiter.resolve(message.scan);
          else waiter.reject(new Error(message.error ?? 'varredura falhou'));
          return;
        }
        case 'config-change':
          onConfigChange?.(message.config);
          return;
        case 'write':
          onWrite?.({ pathname: message.pathname });
          return;
        case 'closed':
          return;
      }
    });

    child.once('exit', (code) => {
      exited = true;
      for (const waiter of pendingScans.values()) waiter.reject(new Error('servidor do painel encerrado'));
      pendingScans.clear();
      resolveClosed();
      if (!started) rejectStart(new Error(`servidor do painel saiu ao iniciar (código ${code})`));
      else if (!closing) onUnexpectedExit?.(code);
    });

    child.once('spawn', () => send({ type: 'start', options }));
  });
}
