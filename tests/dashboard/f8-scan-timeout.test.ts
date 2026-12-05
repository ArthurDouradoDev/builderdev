import { afterEach, expect, it, vi } from 'vitest';
import { fetchProjects } from '../../src/dashboard/ui/api';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it('mantém varredura longa ativa após 30 s e permite cancelá-la ao trocar a raiz', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  let requestSignal: AbortSignal | null = null;
  vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
    requestSignal = init.signal as AbortSignal;
    return new Promise((_resolve, reject) => requestSignal!.addEventListener('abort', () => reject(new Error('cancelado'))));
  }));
  const result = fetchProjects(controller.signal).catch((error: Error) => error);
  await vi.advanceTimersByTimeAsync(31_000);
  expect(requestSignal).not.toBeNull();
  expect(requestSignal!.aborted).toBe(false);
  expect(controller.signal.aborted).toBe(false);
  controller.abort();
  expect(await result).toBeInstanceOf(Error);
  expect((await result as Error).message).toContain('cancelado');
});

it('continua expondo falha real de rede', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('conexão recusada')));
  await expect(fetchProjects(new AbortController().signal)).rejects.toThrow('conexão recusada');
});


it('limita a espera de scan a três minutos', async () => {
  const timeout = new AbortController();
  const spy = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
  vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal!.addEventListener('abort', () => reject(new Error('tempo esgotado')));
  })));
  const result = fetchProjects(new AbortController().signal).catch((error: Error) => error);
  expect(spy).toHaveBeenCalledWith(180_000);
  timeout.abort();
  expect(await result).toBeInstanceOf(Error);
  expect((await result as Error).message).toContain('tempo esgotado');
  spy.mockRestore();
});
