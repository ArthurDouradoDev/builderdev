/** Fronteira do piloto. Os identificadores do executor são opacos para o núcleo. */
export interface PilotSession {
  threadId: string;
  runId: string;
}

export interface PilotLaunch {
  title: string;
  context: string;
}

export interface PilotObservation {
  state: 'executando' | 'aguardando-entrada' | 'encerrada' | 'falha' | 'cancelada';
  result?: string;
}

export interface PilotRunner {
  check(): Promise<void>;
  launch(input: PilotLaunch): Promise<PilotSession>;
  observe(session: PilotSession, title: string): Promise<PilotObservation>;
  reconcile(title: string, contextDigest: string): Promise<PilotSession>;
}
