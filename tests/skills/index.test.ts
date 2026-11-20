import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { discoverSkills, formatSkills, indexSkills, SKILLS_INDEX } from '../../src/skills/index';

it('indexa projeto, usuário e plugins com saída determinística e tolera frontmatter inválido', () => {
  const dir = mkdtempSync(join(tmpdir(), 'builderdev skills '));
  const root = join(dir, 'projeto');
  const config = join(dir, 'perfil Claude');
  const plugin = join(config, 'plugins/cache/market/tool/1.0');
  const foreign = join(dir, 'outro projeto');
  const write = (file: string, content: string) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  const skill = (path: string, name: string) =>
    write(join(path, 'SKILL.md'), `---\r\nname: ${name}\r\ndescription: >\r\n  Primeira frase.\r\n  Segunda frase.\r\n---\r\n`);
  try {
    skill(join(root, '.claude/skills/revisao'), 'review');
    skill(join(config, 'skills/backup'), 'backup');
    skill(join(plugin, 'skills/inspecao'), 'inspect');
    skill(join(plugin, 'extras/revisao'), 'design');
    skill(join(foreign, 'skills/nao-carregar'), 'nao-carregar');
    write(join(plugin, '.claude-plugin/plugin.json'), JSON.stringify({ skills: ['./extras'] }));
    write(join(root, '.claude/skills/quebrada/SKILL.md'), '---\nname: [sem-fechamento\n---\n');
    write(join(config, 'plugins/installed_plugins.json'), JSON.stringify({
      version: 2,
      plugins: {
        'tool@market': [{ scope: 'user', installPath: plugin }],
        'outro@market': [{ scope: 'project', projectPath: foreign, installPath: foreign }],
      },
    }));

    vi.stubEnv('CLAUDE_CONFIG_DIR', config);
    const indexed = indexSkills(root);
    expect(indexed.map(({ id, origin }) => [id, origin])).toEqual([
      ['backup', 'usuario'], ['review', 'projeto'], ['tool:design', 'plugin'], ['tool:inspect', 'plugin'],
    ]);
    expect(indexed.every(({ description }) => description === 'Primeira frase. Segunda frase.')).toBe(true);
    expect(discoverSkills(root, config)).toEqual(indexed);
    expect(readFileSync(join(root, SKILLS_INDEX), 'utf8')).toBe(formatSkills(indexed));
    expect(formatSkills(indexed)).toContain('- tool:design · plugin tool@market · Primeira frase.');
  } finally {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});
