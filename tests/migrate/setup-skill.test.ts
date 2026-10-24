import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CLAUDE_MD_MAX_LINES, lintClaudeMd } from '../../src/memory/lint';

const skillPath = fileURLToPath(new URL('../../skills/setup/SKILL.md', import.meta.url));
const skill = readFileSync(skillPath);
const text = skill.toString('utf8');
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
  it('tem no máximo 8.000 bytes, onde o Codex corta', () => {
    expect(skill.byteLength).toBeLessThanOrEqual(8000);
  });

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

  it('passo 3: reconhece o repositório antes de dividir a memória e grava o inventário', () => {
    expect(step(3)).toContain('${CLAUDE_PLUGIN_ROOT}/skills/setup/reconhecimento.md');
    expect(step(3)).toContain('inventario.md');
    expect(text.indexOf('reconhecimento.md')).toBeLessThan(text.indexOf('builderdev migrate split'));
  });

  it('passo 7: pede confirmação antes de trocar o CLAUDE.md da raiz pelo atalho', () => {
    const seven = step(7);
    expect(seven).toMatch(/confirmação/);
    expect(seven).toContain('@.dev/CLAUDE.md');
    expect(seven).toContain('Espere a resposta');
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

  it('sem repositório git: propõe git init antes do passo 1', () => {
    expect(text.slice(0, text.search(/^## 1\. /m))).toContain('proponha `git init` e espere a resposta');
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

  it('faz as cinco perguntas e espera as respostas antes de gravar', () => {
    expect(greenfield.match(/^\d\. /gm)).toHaveLength(5);
    expect(greenfield).toContain('Espere as respostas antes de gravar.');
  });

  it('não inventa comandos nem cria código', () => {
    expect(greenfield).toContain('Um comando que o usuário não confirmou fica de fora');
    expect(greenfield).toContain('primeira fase do `/plan`');
  });
});

describe('skills/setup/reconhecimento.md', () => {
  const recon = readFileSync(fileURLToPath(new URL('../../skills/setup/reconhecimento.md', import.meta.url)), 'utf8');

  it('só lê e grava o inventário com as seções que os passos seguintes usam', () => {
    expect(recon).toContain('nada é movido, apagado ou reescrito');
    for (const section of ['Instrução', 'Memória', 'Documentação', 'Planos', 'Comandos', 'Convenções', 'Módulos', 'Pendências']) {
      expect(recon).toContain(`\`## ${section}\``);
    }
  });

  it('acha memória e instruções de outras ferramentas, não só MEMORY.md e ERRORS.md', () => {
    for (const file of ['.cursorrules', '.github/copilot-instructions.md', 'docs/adr/']) expect(recon).toContain(file);
  });

  it('exige a fonte de cada comando', () => {
    expect(recon).toContain('Comando sem fonte não entra.');
  });

  it('confirma memória, planos e pendências numa pergunta só e espera a resposta', () => {
    const ask = recon.slice(recon.indexOf('## Pergunte uma vez'));
    expect(ask).toContain('numa mensagem só');
    expect(ask).toContain('quais planos converter');
    expect(ask).toContain('Espere a resposta');
  });
});

describe('skills/setup/planos.md', () => {
  const planos = readFileSync(fileURLToPath(new URL('../../skills/setup/planos.md', import.meta.url)), 'utf8');

  it('converte só os planos que o usuário escolheu no reconhecimento', () => {
    expect(planos).toContain('os planos que o usuário escolheu no reconhecimento');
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

  it('ensina as três linhas de nota do commit da fase, antes do trailer', () => {
    const flow = template.slice(template.indexOf('## Fluxo de fases'), template.indexOf('## Ao compactar'));

    expect(flow).toContain('`Feito:`');
    expect(flow).toContain('`Desvios:`');
    expect(flow).toContain('`Pendente:`');
    expect(flow).toContain('200 caracteres');
    expect(flow).toContain('checklist de `### Validação visual`, junto com as notas do commit');
    expect(flow.indexOf('as linhas de nota')).toBeLessThan(flow.indexOf('O trailer `Plan-Step` entra pelo git hook, depois delas'));
  });
});
