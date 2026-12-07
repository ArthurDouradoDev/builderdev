import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultProjectsDir, projectSessions } from '../stats/transcripts';
import { DEFAULT_PRICES, estimateCost, type ModelPrice } from '../stats/costs';

export async function agentsView(root: string, env: NodeJS.ProcessEnv, pricing: Record<string, ModelPrice>) {
  const projects = (await readdir(root, { withFileTypes: true })).filter((x) => x.isDirectory() && !x.name.startsWith('.') && x.name !== 'node_modules');
  const prices = { ...DEFAULT_PRICES, ...pricing };
  const projectsDir = defaultProjectsDir(env);
  const sessions = [];
  for (const { name } of projects) {
    // Cede o event loop entre projetos para não bloquear outras rotas HTTP durante leituras frias.
    await new Promise<void>((r) => setImmediate(r));
    const data = projectSessions(join(root, name), projectsDir);
    for (const { file: _file, ...session } of data.sessions) {
      sessions.push({
        ...session, project: name,
        costs: Object.fromEntries(Object.entries(session.usageByModel).map(([model, usage]) => [model, session.cacheOneHourByModel[model] || session.usageGapsByModel[model]?.some(field => field === 'input' || field === 'output') ? null : estimateCost(model, usage, prices)])),
      });
    }
  }
  sessions.sort((a, b) => b.end.localeCompare(a.end));
  return { sessions, note: 'Históricos locais; estado em tempo real indisponível. Custos são estimativas da API padrão; cache criado considera 5 minutos. Campos de cache ausentes são presumidos zero; entrada ou saída ausente e cache de 1 hora tornam o custo indisponível.' };
}
