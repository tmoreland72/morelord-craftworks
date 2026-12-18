import test from 'node:test';
import assert from 'node:assert/strict';
import {DeleriumSearchService} from '../scripts/acquisition/delerium-search-service.mjs';

test('Craftworks accepts all three skills at the shared DCs and applies a single party location bonus', async()=>{
  globalThis.canvas={scene:{id:'scene',name:'Scene'}};
  const store=new Map();let serial=0;
  const sessions={create:data=>{const session={id:String(++serial),status:'open',...data};store.set(session.id,session);return session;},get:id=>store.get(id)};
  const service=new DeleriumSearchService({sessions,contentPacks:{enabled:()=>[{id:'monsters-of-drakkenheim'}]}});
  assert.deepEqual(service.getSkillOptions().map(skill=>skill.id),['arc','inv','sur']);
  for(const [zoneId,dc]of [['outer',15],['inner',20]]) {
    const session=service.start(zoneId);assert.equal(session.zone.dc,dc);assert.equal(session.durationHours,1);assert.equal(session.successes,0);
    for(const skillId of ['arc','inv','sur']){
      assert.equal(service.attempt({sessionId:session.id,userId:skillId,skillId,total:dc}).successes,1);
      assert.equal(service.attempt({sessionId:session.id,userId:skillId+'-margin',skillId,total:dc+5}).successes,2);
    }
  }
  const near=service.start('outer',{nearCraterEdge:true});assert.equal(near.successes,1);assert.equal(near.automaticSuccesses,1);
  for(const userId of ['a','b'])assert.equal(service.attempt({sessionId:near.id,userId,skillId:'sur',total:14,naturalD20:20}).successes,0);
  assert.equal(near.failures,2);assert.equal(near.successes,1);
  service.attempt({sessionId:near.id,userId:'c',skillId:'inv',total:20});service.decline({sessionId:near.id,userId:'d'});
  assert.equal(near.successes,3);assert.equal(near.failures,2);
  const failed=service.start('inner',{nearCraterEdge:true});
  for(const userId of ['x','y'])service.attempt({sessionId:failed.id,userId,skillId:'inv',total:19});
  await service.finalize(failed.id);
  assert.equal(failed.randomEncounter,true);assert.equal(failed.successes,1);assert.equal(failed.failures,2);
  assert.throws(()=>service.attempt({sessionId:near.id,userId:'a',skillId:'arc',total:40}),/already resolved/);
});
