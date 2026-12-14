import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { expect, it } from 'vitest';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();
it('Carteira aplica WIP e Plano permite selecionar fase e gravar meta em fixture', { timeout: 180000 }, async () => {
 const base = mkdtempSync(join(tmpdir(), 'bd-f6-actions-')); const root = join(base, 'root'); const config = join(base, 'config'); mkdirSync(config, {recursive:true});
 for (const [name, priority] of [['alpha','foco'], ['beta','foco'], ['gamma','ativo'], ['delta','ativo']] as const) {
  const p = join(root,name); mkdirSync(p,{recursive:true}); git(p,'init','-q','-b','main'); writePlan(p,'demo',planSource('demo',[{id:'f1'},{id:'f2'}]));
  writeFileSync(join(p,'.dev','builderdev.json'),JSON.stringify({version:'0.2.0',synced:'2026-01-01',managed:{},projectPriority:priority})); git(p,'add','.'); commit(p,'chore: fixture');
 }
 writeFileSync(join(config,'config.json'),JSON.stringify({rootDir:root,onboardingDone:true,theme:'light',wipLimit:{foco:2,ativo:3}}));
 const env=Object.fromEntries(Object.entries(process.env).filter((e):e is [string,string]=>e[1]!==undefined)); env.BUILDERDEV_CONFIG_DIR=config; delete env.ELECTRON_RUN_AS_NODE;
 const app=await electron.launch({executablePath:createRequire(import.meta.url)('electron') as string,args:[join(process.cwd(),'dist','desktop','main.cjs')],env});
 try {
  const page=await app.firstWindow(); await page.bringToFront(); await page.waitForLoadState('domcontentloaded'); await page.waitForSelector('.app', { state: 'attached' }); await page.click('.nav button[data-go="carteira"]'); await page.getByRole('link',{name:'gamma',exact:true}).waitFor();
  await page.locator('tr').filter({hasText:'gamma'}).getByRole('button',{name:'ativo',exact:true}).click(); await page.locator('[data-pmove="gamma|foco"]').click();
  await page.locator('[data-pswap^="gamma|beta|foco|"]').click();
  await expect.poll(()=>JSON.parse(readFileSync(join(root,'gamma','.dev','builderdev.json'),'utf8')).projectPriority, { timeout: 15000 }).toBe('foco');
  expect(JSON.parse(readFileSync(join(root,'beta','.dev','builderdev.json'),'utf8')).projectPriority).toBe('ativo');
  await page.locator('tr').filter({hasText:'delta'}).getByRole('button',{name:'ativo',exact:true}).click(); await page.locator('[data-pmove="delta|foco"]').click(); await page.locator('[data-pswap-force="delta|foco"]').click();
  await expect.poll(()=>JSON.parse(readFileSync(join(root,'delta','.dev','builderdev.json'),'utf8')).projectPriority, { timeout: 15000 }).toBe('foco');
  await page.locator('tr').filter({hasText:'gamma'}).getByRole('link',{name:'Plano demo'}).click(); await page.locator('.graph__svg').waitFor();
  await page.getByRole('button',{name:'Lista',exact:true}).click(); await page.locator('.plan-phase-row').filter({hasText:'f2'}).click(); expect(await page.locator('p.phase__deps').textContent()).toContain('f1');
  await page.getByRole('button',{name:'editar meta e prioridade'}).click(); await page.locator('#meta-priority').selectOption('alta'); await page.locator('#meta-target').fill('2027-01-31'); await page.getByRole('button',{name:'Salvar',exact:true}).click();
  await expect.poll(()=>readFileSync(join(root,'gamma','.dev','plans','demo.md'),'utf8'), { timeout: 15000 }).toContain('target: 2027-01-31');
  await page.getByRole('button',{name:'Commitar'}).click(); await expect.poll(()=>git(join(root,'gamma'),'log','-1','--format=%s'), { timeout: 15000 }).toContain('meta');
 } finally {await app.close(); rmSync(base,{recursive:true,force:true});}
});
