// Processo utilitário do Electron que hospeda o servidor do painel.
// A varredura roda `git` síncrono (execFileSync) e lê muitos arquivos de forma bloqueante; no processo principal isso
// congelava a janela inteira (cliques, pintura) por vários segundos a cada varredura. Aqui o bloqueio fica isolado.
import { type DashboardServer, startServer } from '../dashboard/server';
import type { HostRequest, HostEvent, HostStartOptions } from './server-protocol';

interface ParentPort {
  on(event: 'message', listener: (event: { data: HostRequest }) => void): void;
  postMessage(message: HostEvent): void;
}

const parentPort = (process as unknown as { parentPort?: ParentPort }).parentPort;
if (!parentPort) throw new Error('server-host precisa rodar como utilityProcess do Electron');

const port = parentPort;
let server: DashboardServer | null = null;

const post = (message: HostEvent): void => port.postMessage(message);

async function start(options: HostStartOptions): Promise<void> {
  try {
    server = await startServer({
      ...options,
      onConfigChange: (config) => post({ type: 'config-change', config }),
      onWrite: (event) => post({ type: 'write', pathname: event.pathname }),
    });
    post({ type: 'ready', url: server.url, port: server.port });
  } catch (err) {
    post({ type: 'start-error', message: (err as Error).message });
  }
}

port.on('message', ({ data }) => {
  switch (data.type) {
    case 'start':
      void start(data.options);
      return;
    case 'scan':
      if (!server) {
        post({ type: 'scan-result', id: data.id, error: 'servidor ainda não iniciou' });
        return;
      }
      server.scan().then(
        (scan) => post({ type: 'scan-result', id: data.id, scan }),
        (err: unknown) => post({ type: 'scan-result', id: data.id, error: (err as Error).message }),
      );
      return;
    case 'close':
      void (server ? server.close() : Promise.resolve()).finally(() => {
        post({ type: 'closed' });
        process.exit(0);
      });
      return;
  }
});
