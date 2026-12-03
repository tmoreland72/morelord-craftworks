import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.foundry={applications:{api:{ApplicationV2:class{},HandlebarsApplicationMixin:Base=>Base}},utils:{deepClone:structuredClone,escapeHTML:s=>s}};
const {GatherService}=await import('../scripts/acquisition/gather-service.mjs');

test('Gather holds awards until finalize; concurrent/retried finalize posts one combined result',async()=>{
 let awards=0, cards=0, records={};
 const actor={uuid:'Actor.a',name:'Aster'};
 const scene={getFlag:()=>records,setFlag:async(ns,key,value)=>{records=value;}};
 globalThis.game={settings:{get:()=>undefined},scenes:new Map([['scene',scene]]),messages:[]};
 globalThis.fromUuid=async()=>actor;
 globalThis.MorelordCore={ui:{itemCard:()=>'<section>Gathering Results</section>'}};
 globalThis.ChatMessage={getSpeaker:()=>({}),create:async()=>{cards++;}};
 const session={id:'gather',status:'open',sceneId:'scene',terrain:{id:'grasslands',name:'Grasslands',dc:10},gatherActorsByUser:{user:['Actor.a','Actor.b','Actor.c']},participants:{'Actor.b':{status:'failed',total:2},'Actor.c':{status:'declined'}},results:[]};
 const service=new GatherService({sessions:{get:()=>session},materialRegistry:{get:id=>({materialId:id,name:id,uuid:id})},materialService:{award:async(a,id,n,options)=>{awards++;assert.equal(options.postChatCard,false);return {item:{uuid:id},recipient:actor};}}});
 const a={sessionId:'gather',actorUuid:'Actor.a',userId:'user',skillId:'sur',total:20};
 await Promise.all([service.attempt(a),service.attempt(a)]);
 assert.equal(awards,0);assert.equal(cards,0);assert.equal(session.results.length,1);
 await Promise.all([service.finalize('gather'),service.finalize('gather')]);
 assert.equal(awards,1);assert.equal(cards,1);assert.equal(session.status,'complete');
 await service.finalize('gather');assert.equal(awards,1);assert.equal(cards,1);
 await assert.rejects(service.attempt(a),/no longer open/);
});

test('Gather finalize retries only undelivered awards after an error',async()=>{
 let calls=0,fail=true,cards=0;
 const session={id:'g',status:'open',terrain:{name:'Woodland'},gatherActorsByUser:{},participants:{},results:[{actorUuid:'Actor.a',materialId:'ore',name:'Ore',quantity:1},{actorUuid:'Actor.a',materialId:'wood',name:'Wood',quantity:1}]};
 globalThis.game={messages:[]};globalThis.fromUuid=async()=>({uuid:'Actor.a',name:'Aster'});
 globalThis.ChatMessage={getSpeaker:()=>({}),create:async()=>{cards++;}};
 const service=new GatherService({sessions:{get:()=>session},materialService:{award:async(a,id)=>{calls++;if(id==='wood'&&fail)throw Error('Try again');return {item:{uuid:id},recipient:a};}}});
 await assert.rejects(service.finalize('g'),/Try again/);assert.equal(session.results[0].awarded,true);
 fail=false;await service.finalize('g');assert.equal(calls,3);assert.equal(cards,1);
});
