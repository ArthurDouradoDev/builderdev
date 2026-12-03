// Rotas por `#`: o servidor devolve o index.html para qualquer caminho, mas a UI navega só pelo hash.
//   #/                          tela Agora (padrão; com ?filtro=...&busca=... opcionais)
//   #/agora                     tela Agora
//   #/quadro                    Quadro (f4/f5)
//   #/carteira                  Carteira de projetos
//   #/plano                     índice de planos
//   #/agentes                   Agentes (f7)
//   #/capacidades               Capacidades (f7)
//   #/memoria                   Memória e erros (f6)
//   #/config[/<secao>]          Configurações
//   #/p/<nome>                  página do projeto
//   #/p/<nome>/<plano>[/<fase>] fluxo do plano, com a fase selecionada

export type TorreView = 'agora' | 'quadro' | 'carteira' | 'plano' | 'agentes' | 'capacidades' | 'memoria' | 'config';

export const TORRE_VIEWS: readonly TorreView[] = [
  'agora',
  'quadro',
  'carteira',
  'plano',
  'agentes',
  'capacidades',
  'memoria',
  'config',
];

export const VIEW_NAME: Record<TorreView, string> = {
  agora: 'Agora',
  quadro: 'Quadro',
  carteira: 'Carteira',
  plano: 'Planos',
  agentes: 'Agentes',
  capacidades: 'Capacidades',
  memoria: 'Memória e erros',
  config: 'Configurações',
};

export type Route =
  | { view: 'agora' }
  | { view: 'quadro' }
  | { view: 'carteira' }
  | { view: 'plano' }
  | { view: 'agentes' }
  | { view: 'capacidades' }
  | { view: 'memoria' }
  | { view: 'config'; section?: string }
  | { view: 'project'; name: string }
  | { view: 'plan'; name: string; plan: string; phase: string | null };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '').split('?')[0] ?? '';
  const parts = path.split('/').filter(Boolean);
  if (!parts.length) return { view: 'agora' };

  const head = parts[0]!.toLowerCase();
  if (head === 'p') {
    if (parts.length < 2 || parts.length > 4) return { view: 'agora' };
    let decoded: string[];
    try {
      decoded = parts.slice(1).map(decodeURIComponent);
    } catch {
      return { view: 'agora' };
    }
    const [name, plan, phase] = decoded;
    if (!name) return { view: 'agora' };
    if (!plan) return { view: 'project', name };
    return { view: 'plan', name, plan, phase: phase ?? null };
  }

  if (head === 'home') return { view: 'agora' };
  if (head === 'planos') return { view: 'plano' };
  if (head === 'config') {
    let section: string | undefined;
    if (parts[1]) {
      try {
        section = decodeURIComponent(parts[1]);
      } catch {
        section = undefined;
      }
    }
    return section ? { view: 'config', section } : { view: 'config' };
  }

  if ((TORRE_VIEWS as readonly string[]).includes(head)) {
    return { view: head as TorreView };
  }
  return { view: 'agora' };
}

export function routeHash(route: Route): string {
  const enc = encodeURIComponent;
  switch (route.view) {
    case 'agora':
      return '#/';
    case 'quadro':
    case 'carteira':
    case 'plano':
    case 'agentes':
    case 'capacidades':
    case 'memoria':
      return `#/${route.view}`;
    case 'config':
      return route.section ? `#/config/${enc(route.section)}` : '#/config';
    case 'project':
      return `#/p/${enc(route.name)}`;
    case 'plan':
      return `#/p/${enc(route.name)}/${enc(route.plan)}${route.phase ? `/${enc(route.phase)}` : ''}`;
  }
}

/** Qual vista da casca fica destacada no menu para a rota atual. */
export function activeShellView(route: Route): TorreView {
  if (route.view === 'project') return 'carteira';
  if (route.view === 'plan') return 'plano';
  return route.view;
}
