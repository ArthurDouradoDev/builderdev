import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { startServer } from '../../src/dashboard/server';

it('recusa gravar metadados quando .dev é junction para fora da raiz', { timeout: 30000 }, async () => {
 const base = mkdtempSync(join(tmpdir(), 'bd-f6-junction-write-')); const root = join(base, 'root'); const project = join(root, 'project'); const outside = join(base, 'outside');
 mkdirSync(join(project, '.git'), { recursive:true }); mkdirSync(join(outside, 'plans'), { recursive:true });
 const file = join(outside, 'builderdev.json'); const before = JSON.stringify({version:'0.2.0',managed:{},projectPriority:'ativo'}); writeFileSync(file,before); symlinkSync(outside,join(project,'.dev'),'junction');
 const srv = await startServer({ root, port:0, uiDir:base, env:{}, configDir:join(base,'config') });
 try {
  const res = await fetch(`${srv.url}/api/projects/project/meta`,{method:'POST',headers:{'content-type':'application/json','origin':srv.url,'x-builderdev-token':srv.token},body:JSON.stringify({projectPriority:'foco'})});
  expect.soft([403,404]).toContain(res.status); expect(readFileSync(file,'utf8')).toBe(before);
 } finally { await srv.close(); rmSync(base,{recursive:true,force:true}); }
});
