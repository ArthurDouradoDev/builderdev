import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CLAUDE_MD_MAX_LINES, lintClaudeMd } from '../../src/memory/lint';

const skillPath = fileURLToPath(new URL('../../skills/setup/SKILL.md', import.meta.url));
const text = readFileSync(skillPath, 'utf8');
const templatePath = fileURLToPath(new URL('../../templates/CLAUDE.md', import.meta.url));
const template = readFileSync(templatePath, 'utf8');

/** Corpo do passo `## N. ...`, até o próximo passo. */
function step(n: number): string {
  const start = text.search(new RegExp(`^## ${n}\\. `, 'm'));
  const next = text.slice(start + 1).search(/^## \d+\. /m);
  return start < 0 ? '' : text.slice(start, next < 0 ? undefined : start + 1 + next);
}

// Checagem estrutural; o comportamento do modelo é validado à mão (Validação visual da f5).
describe('skills/setup/SKILL.md', () => {
  it('só é invocada pelo usuário', () => {
    const frontmatter = parse(text.split(/^---$/m)[1]!) as Record<string, unknown>;
    expect(frontmatter).toMatchObject({ name: 'setup', 'disable-model-invocation': true });
  });

  it('tem os onze passos, em ordem', () => {
    const positions = Array.from({ length: 11 },(_, i) => text.search(new RegExp(`^## ${i + 1}\\. `, 'm')));
    expect(positions.every((p) => p > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('passo 1: registra a linha de base com builderdev stats antes de qualquer mudança', () => {
    expect(step(1)).toContain('builderdev stats');
    expect(text.indexOf('builderdev stats')).toBeLessThan(text.indexOf('builderdev init'));
  });

  it('passo 3: reconhece o repositório antes de dividir a memória e grava o inventário com as premissas', () => {
    expect(step(3)).toContain('${CLAUDE_PLUGIN_ROOT}/skills/setup/reconhecimento.md');
    expect(step(3)).toContain('inventario.md');
    expect(step(3)).toContain('`## Premissas`');
    expect(text.indexOf('reconhecimento.md')).toBeLessThan(text.indexOf('builderdev migrate split'));
  });

  it('passo 7: troca o CLAUDE.md da raiz pelo atalho num commit próprio, sem esperar', () => {
    const seven = step(7);
    expect(seven).toContain('num commit próprio');
    expect(seven).toContain('@.dev/CLAUDE.md');
    expect(seven).toContain('git add CLAUDE.md .dev/CLAUDE.md');
    expect(seven).toContain('-- CLAUDE.md .dev/CLAUDE.md');
    expect(seven).toContain('a revisão é o merge da branch do setup');
    expect(seven).not.toMatch(/confirmação|espere|pergunte/i);
    expect(text.indexOf('git rm')).toBeGreaterThan(text.indexOf('@.dev/CLAUDE.md'));
  });

  it('sem arquivos de memória: pula a migração e monta o .dev/CLAUDE.md pela leitura do projeto', () => {
    expect(step(4)).toContain('## Memória');
    expect(step(4)).toContain('pule este passo e os passos 5 e 8');
    const six = step(6);
    expect(six).toContain('o inventário é a única fonte');
    expect(six).toContain('removê-la faria o Claude errar?');
    expect(six).toContain('nunca de suposição');
  });

  it('antes do passo 1: roda git init e cria a branch do setup sem esperar', () => {
    const opening = text.slice(0, text.search(/^## 1\. /m));
    expect(opening).toContain('Sem repositório, rode `git init`');
    expect(opening).toContain('rode `git switch -c chore/builderdev-setup`');
    expect(opening).toContain('Avise em uma linha e siga');
    expect(opening).not.toMatch(/proponha|espere/i);
  });

  it('o relatório traz as premissas do inventário para o usuário corrigir', () => {
    expect(step(11)).toContain('`## Premissas`');
    expect(step(11)).toContain('copiada do inventário');
  });

  it('passo 5: usa os módulos do inventário como valores de module', () => {
    expect(step(5)).toContain('`## Módulos` do inventário');
  });

  it('passo 6: lê os arquivos de instrução de todos os hosts, deixa o CLAUDE.local.md e mantém os de subpastas', () => {
    const six = step(6);
    for (const file of ['`CLAUDE.md`', '`.claude/CLAUDE.md`', '`AGENTS.md`', '`GEMINI.md`']) expect(six).toContain(file);
    expect(six).toContain('O `CLAUDE.local.md` é pessoal e fica fora.');
    expect(six).toContain('Os `CLAUDE.md` de subpastas');
    expect(step(7)).toContain('do `AGENTS.md` e do `GEMINI.md` que existirem');
  });

  it('passo 6: projeto sem código segue o greenfield.md, nomeado no ponto de uso', () => {
    expect(step(6)).toContain('${CLAUDE_PLUGIN_ROOT}/skills/setup/greenfield.md');
    expect(text.indexOf('greenfield.md')).toBeGreaterThan(text.search(/^## 6\. /m));
  });

  it('passo 10: converte os planos seguindo o planos.md, antes do relatório', () => {
    expect(step(10)).toContain('${CLAUDE_PLUGIN_ROOT}/skills/setup/planos.md');
    expect(step(11)).toContain('no passo 10');
  });

  it('usa os comandos do script para a parte mecânica', () => {
    for (const command of ['builderdev init', 'builderdev migrate split', 'builderdev entry new', 'builderdev lint', 'builderdev reindex', 'builderdev hooks install']) {
      expect(text).toContain(command);
    }
    expect(text).toContain('alguém lendo o código final repetiria o erro ou refaria uma investigação grande?');
    expect(text).toContain('decisoes.md');
  });
});

describe('skills/setup/greenfield.md', () => {
  const greenfield = readFileSync(fileURLToPath(new URL('../../skills/setup/greenfield.md', import.meta.url)), 'utf8');

  it('para uma vez só, por negócio: o que o projeto faz e para quem', () => {
    expect(greenfield.match(/\*\*Parada \(/g)).toHaveLength(1);
    expect(greenfield).toContain('**Parada (negocio):** pergunte numa mensagem só o que o projeto faz');
    expect(greenfield).toContain('e para quem');
  });

  it('recomenda stack, comandos e convenções como premissa e não cria código', () => {
    const rest = greenfield.slice(greenfield.indexOf('## Recomende o resto'));
    for (const item of ['a stack', 'os comandos', 'as convenções']) expect(rest).toContain(item);
    expect(rest).toContain('`## Premissas` do inventário');
    expect(greenfield).toContain('primeira fase do `/plan`');
  });
});

describe('skills/setup/reconhecimento.md', () => {
  const recon = readFileSync(fileURLToPath(new URL('../../skills/setup/reconhecimento.md', import.meta.url)), 'utf8');

  it('só lê e grava o inventário com as seções que os passos seguintes usam', () => {
    expect(recon).toContain('nada é movido, apagado ou reescrito');
    for (const section of ['Instrução', 'Memória', 'Documentação', 'Planos', 'Comandos', 'Convenções', 'Módulos', 'Premissas']) {
      expect(recon).toContain(`\`## ${section}\``);
    }
  });

  it('acha memória e instruções de outras ferramentas, não só MEMORY.md e ERRORS.md', () => {
    for (const file of ['.cursorrules', '.github/copilot-instructions.md', 'docs/adr/']) expect(recon).toContain(file);
  });

  it('exige a fonte de cada comando', () => {
    expect(recon).toContain('Comando sem fonte não entra.');
  });

  it('decide memória, planos, verificação e fases sem perguntar e registra o incerto em Premissas', () => {
    const decide = recon.slice(recon.indexOf('## Decida e registre'));
    expect(decide).toContain('todo plano com etapa pendente é marcado para conversão');
    expect(decide).toContain('plano todo feito fica onde está');
    expect(decide).toContain('o comando de verificação sai de `## Comandos`');
    expect(decide).toContain('a divisão em fases segue a estrutura do original');
    expect(decide).toContain('registre em `## Premissas`');
    expect(recon).not.toMatch(/\b(espere|pergunte)\b/i);
  });

  it('projeto sem código faz já a parada do greenfield.md', () => {
    expect(recon).toContain('faça já a parada de `${CLAUDE_PLUGIN_ROOT}/skills/setup/greenfield.md`');
  });
});

describe('skills/setup/planos.md', () => {
  const planos = readFileSync(fileURLToPath(new URL('../../skills/setup/planos.md', import.meta.url)), 'utf8');

  it('converte os planos marcados no reconhecimento e deixa os todo feitos onde estão', () => {
    expect(planos).toContain('os planos marcados para conversão no reconhecimento');
    expect(planos).toContain('um plano todo concluído não está na lista: fica onde está');
  });

  it('converte só o pendente, reusa as regras do /plan e valida com o lint', () => {
    expect(planos).toContain('só o trabalho pendente vira fase');
    expect(planos).toContain('${CLAUDE_PLUGIN_ROOT}/skills/plan/SKILL.md');
    expect(planos).toContain('builderdev lint .dev/plans/<id>.md');
  });

  it('guarda os originais numa subpasta que o lint, o status e o painel não leem', () => {
    expect(planos).toContain('git mv <caminho> .dev/plans/originais/');
  });
});

describe('templates/CLAUDE.md', () => {
  it('cabe no orçamento do .dev/CLAUDE.md', () => {
    expect(lintClaudeMd(templatePath)).toEqual([]);
    expect(template.split('\n').length).toBeLessThan(CLAUDE_MD_MAX_LINES);
  });

  it('traz a linha de descoberta informativa, sem mandar ler a memória', () => {
    expect(template).toContain(
      '`.dev/memory/` e `.dev/errors/`: aprendizados do projeto com frontmatter (module, tags); relevantes ao implementar ou depurar áreas documentadas.',
    );
    expect(template).not.toMatch(/sempre leia|leia antes|MEMORY\.md|ERRORS\.md/i);
  });

  it('traz as regras de mudança cirúrgica e verificação e o que preservar ao compactar', () => {
    expect(template).toContain('**Mudanças cirúrgicas.**');
    expect(template).toContain('**Verifique pelo objetivo.**');
    expect(template).toMatch(/^## Ao compactar$/m);
    expect(template).toMatch(/fase ativa.*arquivos modificados.*comandos de teste/s);
  });

  it('ensina a iniciar a fase e a commitar no formato que o status lê', () => {
    expect(template).toMatch(/^## Fluxo de fases$/m);
    expect(template).toContain('`builderdev start <plano>/<fase>`');
    expect(template).toContain('`builderdev stop`');
    expect(template).toContain('`commit_msg`');
    expect(template).toContain('Plan-Step: <plano>/<fase>');
    expect(template).toContain('Closes-Idea: <slug>');
  });

  it('ensina as quatro linhas de nota do commit da fase, antes do trailer', () => {
    const flow = template.slice(template.indexOf('## Fluxo de fases'), template.indexOf('## Ao compactar'));

    expect(flow).toContain('`Feito:`');
    expect(flow).toContain('`Desvios:`');
    expect(flow).toContain('`Pendente:`');
    expect(flow).toContain('`Validado:`');
    expect(flow).toContain('200 caracteres');
    expect(flow).toContain('sem esperar confirmação em nenhum passo');
    expect(flow).toContain('`### Validação visual`');
    expect(flow).toContain('builderdev approve');
    expect(flow.indexOf('as linhas de nota')).toBeLessThan(flow.indexOf('O trailer `Plan-Step` entra pelo git hook, depois delas'));
  });

  it('ensina a sequência de entrega: start, verify, itens (auto), commit e /wrap, sem marcar item (humano)', () => {
    const flow = template.slice(template.indexOf('## Fluxo de fases'), template.indexOf('## Ao compactar'));
    const order = ['`builderdev start <plano>/<fase>`', 'rode o `verify`', 'item `(auto)`', 'faça o commit', 'rode o `/wrap`'].map((s) => flow.indexOf(s));

    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(flow).toContain('`post-commit`');
    expect(flow).toContain('Item `(humano)`, ou sem marcador, nunca é dado como feito por você');
  });
});
