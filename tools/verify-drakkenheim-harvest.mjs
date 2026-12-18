import {chromium} from 'file:///E:/Code/morelord-gaming-web/node_modules/playwright/index.mjs';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
const url='http://127.0.0.1:31400';
const status=await(await fetch(url+'/api/status')).json();if(status.world!=='dev1')throw Error('Dev1 required; no world switching.');
await mkdir('tmp',{recursive:true});await mkdir('test/in-game-reports',{recursive:true});
const stamp=new Date().toISOString().slice(0,10);
const context=await chromium.launchPersistentContext(await mkdtemp('tmp/harvest-correction-'),{headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',viewport:{width:1400,height:1100}});
try{
 const page=context.pages()[0];const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url+'/join');await page.locator('[name=userId]').selectOption({label:'Chuck'});await page.locator('button[name=join]').click();
 await page.waitForFunction(()=>globalThis.game?.ready&&globalThis.MorelordCore?.socket?.ready&&game.modules.get('morelord-craftworks')?.api?.harvest,null,{timeout:60000});
 if(await page.evaluate(()=>game.world.id)!=='dev1')throw Error('Dev1 required.');
 await page.exposeFunction('saveHarvestCorrection',async(id,width)=>{await page.locator(`[id="${id}"]`).screenshot({path:`test/in-game-reports/${stamp}-drakkenheim-harvest-${width}.png`});});
 const report=await page.evaluate(async()=>{
  globalThis.captureHarvestCorrection=(id,width)=>globalThis.saveHarvestCorrection(id,width);
  const{runChecks}=await import('/modules/morelord-core/scripts/testing/in-game.js');
  const{drakkenheimHarvestCheck}=await import('/modules/morelord-craftworks/scripts/testing/drakkenheim-harvest.mjs');
  const results=await runChecks([drakkenheimHarvestCheck]);return{world:game.world.id,foundry:game.version,system:game.system.version,results,ok:results.every(row=>row.status==='pass')};
 });report.browserErrors=errors;
 await writeFile(`test/in-game-reports/${stamp}-drakkenheim-harvest.json`,JSON.stringify(report,null,2));console.log(JSON.stringify(report));if(!report.ok)process.exitCode=1;
}finally{await context.close();}
