import test from 'node:test';
import assert from 'node:assert/strict';

test('Gather recovery follows a connected player, then reassigns a disconnected pending character to the GM once', async () => {
  const hooks=new Map();
  globalThis.Hooks={on:(name,callback)=>{hooks.set(name,callback);return name;},off:name=>hooks.delete(name)};
  globalThis.foundry={applications:{api:{ApplicationV2:class{async _onRender(){}async close(){}},HandlebarsApplicationMixin:Base=>Base}}};
  const {GatherApp}=await import('../scripts/ui/gather-app.mjs');
  const actor={id:'hero',uuid:'Actor.hero'}, gm={id:'gm',isGM:true}, player={id:'player',active:true};
  globalThis.game={user:gm,actors:new Map([['hero',actor]])};
  globalThis.MorelordCore={users:{activePlayerForActor:()=>player.active?player:null}};
  const calls=[];
  const app=new GatherApp({socket:{emit:async(type,data,options)=>calls.push({type,data,options})}});
  app.session={id:'pending',gatherActorsByUser:{player:[actor.uuid]},participants:{}};
  let reopen,rerenders=0;
  const button={dataset:{gmGather:actor.uuid},addEventListener:(_name,callback)=>{reopen=callback;}};
  app.element={querySelector:()=>null,querySelectorAll:selector=>selector==='[data-gm-gather]'?[button]:[]};
  app.rendered=true;app.render=async()=>{rerenders++;};
  await app._onRender({},{});
  await reopen();assert.equal(calls[0].options.targetUserId,player.id);
  player.active=false;hooks.get('updateUser')();assert.equal(rerenders,1);
  await reopen();assert.equal(calls[1].options.targetUserId,gm.id);
  assert.deepEqual(app.session.gatherActorsByUser.gm,[actor.uuid]);
  assert.equal(Object.values(app.session.gatherActorsByUser).flat().filter(uuid=>uuid===actor.uuid).length,1);
  await app.close();assert(!hooks.has('updateUser'));
  delete globalThis.Hooks;delete globalThis.foundry;delete globalThis.game;delete globalThis.MorelordCore;
});
