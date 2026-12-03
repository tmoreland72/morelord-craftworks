import {runInGameTests, assert} from '../../../morelord-core/scripts/testing/in-game.js';
import {CraftApp} from '../ui/craft-app.mjs';
import {GatherService} from '../acquisition/gather-service.mjs';
import {MaterialService} from '../materials/material-service.mjs';
import {getGatherProfiles} from '../acquisition/gather-profiles.mjs';
import {WishlistService} from '../../../morelord-marketplace/scripts/services/wishlist-service.js';
import {verifyActionButtons} from '../../../morelord-marketplace/scripts/testing/action-buttons.mjs';
import {MorelordMarketplaceApp} from '../../../morelord-marketplace/scripts/apps/marketplace-app.js';

const ID='morelord-craftworks';
export async function runCraftPlanTests({onRendered=async()=>{}}={}) {
 return runInGameTests({checks:[{
 id:'craftworks.plan-and-live-wishlist',
 async run(){
  assert(game.world.id==='dev1','Dev1 required.');
  const api=game.modules.get(ID).api;
  const material=api.materials.all().find(m=>m.purchasable && MorelordCore.sources.isUuidAllowed(m.uuid));
  const base=api.recipes.all()[0];
  assert(material&&base,'Enabled material and recipe catalogs required.');
  const fixtures=[], ids=[], oldCrafter=api.crafterContext.selectedActorUuid;
  let craft,market;
  try{
   const player=MorelordCore.users.list().find(u=>!u.isGM);
   assert(player,'Player account required for character eligibility.');
   const actor=await Actor.create({name:'Craft plan regression',type:'character',ownership:{[player.id]:3}});fixtures.push(actor);
   const group=await Actor.create({name:'Craft plan regression party',type:'group',system:{members:[{actor:actor.id}]}});fixtures.push(group);
   const unrelated=await Actor.create({name:'Unrelated regression inventory',type:'group'});fixtures.push(unrelated);
   const item=n=>({name:material.name,type:'loot',system:{quantity:n},flags:{[ID]:{materialId:material.materialId}}});
   await actor.createEmbeddedDocuments('Item',[item(1)]);
   const [partyItem]=await group.createEmbeddedDocuments('Item',[item(2)]);
   await unrelated.createEmbeddedDocuments('Item',[item(99)]);
   for(const [index,n] of [2,3].entries()){
    const id='regression-plan-'+foundry.utils.randomID();ids.push(id);
    api.recipes._recipes.set(id,{...structuredClone(base),id,name:`Plan recipe ${index+1}`,craft:{...base.craft,hoursRequired:6,checkRequired:true},requirementGroups:[{id:'fixture',requirements:[{match:{materialId:material.materialId},quantity:n,display:material.name}]}]});
    await api.markedRecipes.set(actor,id,true);
   }
   let summary=api.materialDemand.summary(actor),row=summary.materials.find(r=>r.materialId===material.materialId);
   assert(row.required===5&&row.onHand===3&&row.missing===2,'Plan combines character and member party inventory once, excluding unrelated groups.');
   assert(summary.hoursRemaining===12&&summary.successesRemaining===6,'Time estimate assumes successful two-hour checks.');
   assert(WishlistService.getEntries(actor).find(e=>e.uuid===material.uuid)?.craftingQuantity===2,'Purchasable shortage appears in Marketplace wishlist.');
   await WishlistService.add({uuid:material.uuid,name:material.name},actor);
   craft=new CraftApp(api,{crafterActorUuid:actor.uuid});await craft.render({force:true});
   let panel=craft.element.querySelector('[data-ml-section-key="morelord-craftworks.craft-plan"]');
   assert(panel?.textContent.includes('Missing: 2'),'Actual Craft view shows plan shortage.');
   assert(!panel.open,'Craft Plan starts collapsed.');
   craft.element.querySelector(`[data-craft-quantity="${ids[0]}"]`).closest('.ml-stepper').querySelector('[data-step="up"]').click();
   for(let i=0;i<100&&api.markedRecipes.quantity(actor,ids[0])!==2;i++)await new Promise(r=>setTimeout(r,30));
   assert(api.materialDemand.summary(actor).materials.find(r=>r.materialId===material.materialId).required===7,'Batch control changes total demand.');
   assert(WishlistService.getEntries(actor).find(e=>e.uuid===material.uuid)?.craftingQuantity===4,'Batch count changes wishlist shortage.');
   await api.markedRecipes.setQuantity(actor,ids[0],1);await craft.render({force:true});
   panel=craft.element.querySelector('[data-ml-section-key="morelord-craftworks.craft-plan"]');
   assert(getComputedStyle(panel).getPropertyValue('--ml-space-2').trim(),'Core styles are loaded.');
   panel.open=false;assert(!panel.open,'Plan supports native disclosure.');panel.open=true;
   for(const theme of ['dark','light'])for(const width of [1000,600]){
    craft.element.classList.remove('theme-dark','theme-light');craft.element.classList.add('themed','theme-'+theme);craft.element.style.colorScheme=theme;
    craft.setPosition({width});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    assert(panel.scrollWidth<=panel.clientWidth+2,'Plan fits its content width.');
    await onRendered(craft,`craft-plan-${theme}-${width}`);
   }
   market=new MorelordMarketplaceApp();market.actorId=actor.id;market.actor=actor;market.activeTab='wishlist';await market.render({force:true});
   assert(market.element.textContent.includes('Craft: 2 missing'),'Marketplace shows the generated shortage quantity.');
   await onRendered(market,'craft-wishlist');
   await verifyActionButtons(market,{onRendered});
   await partyItem.update({'system.quantity':5});
   assert(!WishlistService.getEntries(actor).find(e=>e.uuid===material.uuid)?.craftingWish,'Party acquisition clears generated shortage.');
   assert(WishlistService.getEntries(actor).some(e=>e.uuid===material.uuid),'Manual wish survives shortage completion.');
   await partyItem.update({'system.quantity':2});
   for(const id of ids)await api.markedRecipes.set(actor,id,false);
   assert(!WishlistService.getEntries(actor).some(e=>e.craftingWish),'Removing planned recipes clears generated wishes.');
  }finally{
   await market?.close();await craft?.close();
   api.crafterContext.selectedActorUuid=oldCrafter;
   for(const id of ids)api.recipes._recipes.delete(id);
   for(const actor of fixtures.reverse())await actor.delete();
  }
 }
 },{
 id:'craftworks.gather-deferred-summary',
 async run(){
  assert(game.world.id==='dev1','Dev1 required.');
  const api=game.modules.get(ID).api;
  const fixtures=[];let session;
  try{
   const actor=await Actor.create({name:'Gather summary regression',type:'character'});fixtures.push(actor);
   const scene=await Scene.create({name:'Gather regression scene'});fixtures.push(scene);
   const profile=getGatherProfiles().find(p=>p.results?.some(r=>api.materials.get(r.materialId)));
   assert(profile,'An installed Gathering profile is required.');
   session=api.sessions.create({type:'gather',sceneId:scene.id,terrain:{id:profile.id,name:profile.name,dc:10},gatherActorsByUser:{[game.user.id]:[actor.uuid]},participants:{},results:[]});
   const gather=new GatherService({adapter:api.adapter,materialRegistry:api.materials,sessions:api.sessions,
    materialService:new MaterialService({registry:api.materials,adapter:api.adapter,recipientResolver:{resolve:async a=>a}})});
   gather.materialDemand=api.materialDemand;
   const before=game.messages.size;
   await api.adapter.rollSkill(actor,'sur',{configure:false,create:false,dc:10});
   assert(game.messages.size===before,'Gathering native check can be held without posting an individual roll.');
   const data={sessionId:session.id,actorUuid:actor.uuid,userId:game.user.id,skillId:'sur',total:100};
   await Promise.all([gather.attempt(data),gather.attempt(data)]);
   assert(actor.items.size===0&&game.messages.size===before,'Gathering holds awards and cards until Finalize.');
   assert(session.results.length===1,'Racing attempts resolve once.');
   await Promise.all([gather.finalize(session.id),gather.finalize(session.id)]);
   assert(actor.items.size>0,'Finalize delivers held material.');
   assert([...game.messages].filter(m=>m.getFlag(ID,'gatherSessionId')===session.id).length===1,'Finalize posts one combined summary.');
   const quantity=[...actor.items].reduce((n,i)=>n+i.system.quantity,0);
   await gather.finalize(session.id);
   assert([...actor.items].reduce((n,i)=>n+i.system.quantity,0)===quantity,'Retry does not duplicate awards.');
  }finally{
   if(session){for(const m of [...game.messages].filter(m=>m.getFlag(ID,'gatherSessionId')===session.id))await m.delete();api.sessions.delete(session.id);}
   for(const fixture of fixtures.reverse())await fixture.delete();
  }
 }
 }]});
}
