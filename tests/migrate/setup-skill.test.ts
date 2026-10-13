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

  it('tem os dez passos, em ordem', () => {
    const positions = Array.from({ length: 10 },(_, i) => text.search(new RegExp(`^## ${i + 1}\\. `, 'm')));
    expect(positions.every((p) => p > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('passo 1: registra a linha de base com builderdev stats antes de qualquer mudança', () => {
    expect(step(1)).toContain('builderdev stats');
    expect(text.indexOf('builderdev stats')).toBeLessThan(text.indexOf('builderdev init'));
  });

  it('passo 6: pede confirmação antes de trocar o CLAUDE.md da raiz pelo atalho', () => {
    const six = step(6);
    expect(six).toMatch(/confirmação/);
    expect(six).toContain('@.dev/CLAUDE.md');
    expect(six).toContain('Espere a resposta');
    expect(text.indexOf('git rm')).toBeGreaterThan(text.indexOf('@.dev/CLAUDE.md'));
  });

  it('sem arquivos de memória: pula a migração e monta o .dev/CLAUDE.md pela leitura do projeto', () => {
    expect(step(3)).toContain('passe só os que existem');
    expect(step(3)).toContain('pule este passo e os passos 4 e 7');
    const five = step(5);
    expect(five).toContain('essa leitura é a única fonte');
    expect(five).toContain('removê-la faria o Claude errar?');
    expect(five).toContain('nunca de suposição');
  });

  it('sem repositório git: propõe git init antes do passo 1', () => {
    expect(text.slice(0, text.search(/^## 1\. /m))).toContain('proponha `git init` e espere a resposta');
  });

  it('passo 5: lê os arquivos de instrução de todos os hosts, deixa o CLAUDE.local.md e mantém os de subpastas', () => {
    const five = step(5);
    for (const file of ['`CLAUDE.md`', '`.claude/CLAUDE.md`', '`AGENTS.md`', '`GEMINI.md`']) expect(five).toContain(file);
    expect(five).toContain('O `CLAUDE.local.md` é pessoal e fica fora.');
    expect(five).toContain('Os `CLAUDE.md` de subpastas ficam onde estão');
    expect(step(6)).toContain('do `AGENTS.md` e do `GEMINI.md` que existirem');
  });

  it('passo 5: projeto sem código segue o greenfield.md, nomeado no ponto de uso', () => {
    expect(step(5)).toContain('${CLAUDE_PLUGIN_ROOT}/skills/setup/greenfield.md');
    expect(text.indexOf('greenfield.md')).toBeGreaterThan(text.search(/^## 5\. /m));
  });

  it('passo 9: converte os planos seguindo o planos.md, antes do relatório', () => {
    expect(step(9)).toContain('${CLAUDE_PLUGIN_ROOT}/skills/setup/planos.md');
    expect(step(10)).toContain('no passo 9');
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

describe('skills/setup/planos.md', () => {
  const planos = readFileSync(fileURLToPath(new URL('../../skills/setup/planos.md', import.meta.url)), 'utf8');

  it('confirma a lista de planos com o usuário antes de converter', () => {
    expect(planos.indexOf('espere a resposta')).toBeGreaterThan(0);
    expect(planos.indexOf('espere a resposta')).toBeLessThan(planos.indexOf('## 3. Converta'));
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
});
