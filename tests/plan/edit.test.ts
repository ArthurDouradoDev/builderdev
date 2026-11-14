import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyMeta, setPlanMeta } from '../../src/plan/edit';
import { ProjectError } from '../../src/plan/find';
import { lintPlanSource } from '../../src/plan/lint';
import { planSource } from '../helpers/repo';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'builderdev-edit-'));
  file = join(dir, 'plano.md');
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const errors = (source: string) => lintPlanSource(source).filter((p) => p.severity === 'erro');

// Frontmatter com comentários, como sai do template, e CRLF.
const COMENTADO = [
  '---',
  '# Estrutura (lida por máquina).',
  'id: demo',
  'title: Plano demo',
  'created: 2026-11-01',
  '# priority: alta              # opcional: alta | media | baixa',
  '# target: AAAA-MM-DD          # opcional: meta de entrega',
  'phases:',
  ...planSource('demo', [{ id: 'f1' }]).split('\n').slice(4),
].join('\r\n');

describe('setPlanMeta', () => {
  it('troca target preservando comentários, o resto do arquivo e o CRLF', () => {
    const source = COMENTADO.replace('created: 2026-11-01', 'created: 2026-11-01\r\ntarget: 2026-11-20   # combinado com o time');
    writeFileSync(file, source);

    const result = setPlanMeta(file, { target: '2026-11-25' });

    const after = readFileSync(file, 'utf8');
    expect(result).toEqual({ changed: true, priority: null, target: '2026-11-25' });
    expect(after).toBe(source.replace('target: 2026-11-20', 'target: 2026-11-25'));
    expect(after.split('\r\n').length).toBe(source.split('\r\n').length);
    expect(after.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('acrescenta o campo logo abaixo do comentário do template, que fica', () => {
    writeFileSync(file, COMENTADO);

    setPlanMeta(file, { priority: 'alta', target: '2026-12-01' });

    const lines = readFileSync(file, 'utf8').split('\r\n');
    const at = lines.indexOf('# priority: alta              # opcional: alta | media | baixa');
    expect(lines[at + 1]).toBe('priority: alta');
    const t = lines.indexOf('# target: AAAA-MM-DD          # opcional: meta de entrega');
    expect(lines[t + 1]).toBe('target: 2026-12-01');
    expect(errors(lines.join('\n'))).toEqual([]);
  });

  it('sem o campo nem o comentário, entra antes de phases:', () => {
    const source = planSource('demo', [{ id: 'f1' }]);
    writeFileSync(file, source);
    setPlanMeta(file, { target: '2026-12-01' });
    expect(readFileSync(file, 'utf8')).toBe(source.replace('phases:', 'target: 2026-12-01\nphases:'));
  });

  it('valor vazio ou null remove a linha; o comentário do template fica', () => {
    writeFileSync(file, COMENTADO.replace('phases:', 'priority: media\r\ntarget: 2026-12-01\r\nphases:'));
    expect(setPlanMeta(file, { priority: '', target: null })).toMatchObject({ changed: true, priority: null, target: null });
    expect(readFileSync(file, 'utf8')).toBe(COMENTADO);
  });

  it('campo ausente do pedido fica como está; nada a mudar não grava', () => {
    const source = planSource('demo', [{ id: 'f1' }]).replace('phases:', 'priority: baixa\nphases:');
    writeFileSync(file, source);
    expect(setPlanMeta(file, { priority: 'baixa' })).toEqual({ changed: false, priority: 'baixa', target: null });
    expect(setPlanMeta(file, { target: undefined })).toMatchObject({ changed: false });
    expect(readFileSync(file, 'utf8')).toBe(source);
  });

  it('data ou prioridade inválida não grava', () => {
    const source = planSource('demo', [{ id: 'f1' }]);
    writeFileSync(file, source);
    for (const patch of [{ target: '2026-02-30' }, { target: '15/11/2026' }, { priority: 'média' }, { priority: 'urgente' }]) {
      expect(() => setPlanMeta(file, patch), JSON.stringify(patch)).toThrow(ProjectError);
    }
    expect(readFileSync(file, 'utf8')).toBe(source);
  });

  it('mantém o BOM', () => {
    const source = `﻿${planSource('demo', [{ id: 'f1' }])}`;
    expect(applyMeta(source, { priority: 'alta' }).startsWith('﻿---\n')).toBe(true);
  });

  it('não grava quando o resultado tem erro de lint que o arquivo não tinha', () => {
    // Meta antes do created vira só aviso: grava.
    const source = planSource('demo', [{ id: 'f1' }]).replace('phases:', 'created: 2026-11-10\nphases:');
    writeFileSync(file, source);
    expect(setPlanMeta(file, { target: '2026-11-01' }).changed).toBe(true);

    // Frontmatter sem fechamento é recusado antes de qualquer gravação.
    writeFileSync(file, '---\nid: x\n');
    expect(() => setPlanMeta(file, { target: '2026-11-01' })).toThrow(/não fecha/);
  });
});
