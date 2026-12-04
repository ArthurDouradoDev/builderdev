import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { expect, it } from 'vitest';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();
it('Carteira e Plano mantêm a estrutura de navegação e indicadores da referência', { timeout: 90000 }, async () => {
 const base = mkdtempSync(join(tmpdir(), 'bd-f6-actions-')); const root = join(base, 'root'); const config = join(base, 'config'); mkdirSync(config, {recursive:true});
 for (const [name, priority] of [['alpha','foco'], ['beta','foco'], ['gamma','ativo'], ['delta','ativo']] as const) {
  const p = join(root,name); mkdirSync(p,{recursive:true}); git(p,'init','-q','-b','main'); writePlan(p,'demo',planSource('demo',[{id:'f1'},{id:'f2'}]));
  writeFileSync(join(p,'.dev','builderdev.json'),JSON.stringify({version:'0.2.0',synced:'2026-01-01',managed:{},projectPriority:priority})); git(p,'add','.'); commit(p,'chore: fixture');
 }
 writeFileSync(join(config,'config.json'),JSON.stringify({rootDir:root,onboardingDone:true,theme:'light',wipLimit:{foco:2,ativo:3}}));
 const env=Object.fromEntries(Object.entries(process.env).filter((e):e is [string,string]=>e[1]!==undefined)); env.BUILDERDEV_CONFIG_DIR=config; delete env.ELECTRON_RUN_AS_NODE;
 const app=await electron.launch({executablePath:createRequire(import.meta.url)('electron') as string,args:[join(process.cwd(),'dist','desktop','main.cjs')],env});
 try {
  const page=await app.firstWindow(); await page.waitForSelector('.app'); await page.click('.nav button[data-go="carteira"]'); await page.getByRole('link',{name:'gamma',exact:true}).waitFor();
  await page.locator('#v-carteira.on').getByRole('button', { name: /^Todos/ }).waitFor({ state: 'visible' });
  await page.locator('#v-carteira.on').getByRole('button', { name: /^Aguardando/ }).waitFor({ state: 'visible' });
  expect.soft(await page.getByRole('button', { name: /^Todos/ }).count(), 'Carteira deve mostrar filtros segmentados').toBeGreaterThan(0);
  expect.soft(await page.getByRole('button', { name: /^Aguardando/ }).count(), 'Carteira deve permitir filtrar entregas aguardando').toBeGreaterThan(0);
  await page.locator('tr').filter({hasText:'gamma'}).getByRole('link',{name:'Plano demo'}).click();
  await page.locator('.graph__svg').waitFor();
  expect.soft(await page.locator('.plan-head').getByText('Progresso', { exact: true }).count(), 'Cabeçalho deve apresentar progresso').toBe(1);
  expect.soft(await page.locator('.plan-head').getByText('Previsão', { exact: true }).count(), 'Cabeçalho deve apresentar previsão').toBe(1);
  expect.soft(await page.locator('.plan-head').getByText('Ritmo', { exact: true }).count(), 'Cabeçalho deve apresentar ritmo').toBe(1);
 } finally {await app.close(); rmSync(base,{recursive:true,force:true});}
});


