import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.foundry={applications:{api:{ApplicationV2:class{},HandlebarsApplicationMixin:Base=>Base}}};
const {buildCraftPlan, MaterialDemandService}=await import('../scripts/crafting/material-demand-service.mjs');
const material = (id, purchasable = true) => ({materialId:id,name:id,uuid:`Compendium.fixture.materials.Item.${id}`,purchasable});
const item = (id,n,uuid=id) => ({uuid,name:id,system:{quantity:n},flags:{'morelord-craftworks':{materialId:id}}});
const choice = (id,n) => ({match:{materialId:id},quantity:n,display:id});
const recipe = (id,requirements,hours=6) => ({id,name:id,craft:{hoursRequired:hours},requirementGroups:[{requirements}]});
const matches = (c,i) => c.match.materialId === i.flags?.['morelord-craftworks']?.materialId;
const plan = (recipes,inventory=[],jobs=[]) => buildCraftPlan({recipes,inventory,jobs,materials:[material('ore'),material('wood')],matches});
test('combined plan allocates each character/party stack once across competing recipes',()=>{
 const shared=item('ore',3);
 const p=plan([recipe('A',[choice('ore',2)]),recipe('B',[choice('ore',3)])],[shared,shared,item('ore',1,'personal')]);
 assert.equal(p.materials[0].required,5);assert.equal(p.materials[0].onHand,4);assert.equal(p.materials[0].missing,1);
 assert.equal(p.hoursRemaining,12);assert.equal(p.successesRemaining,6);
});
test('reserved materials stay accounted for and successful progress reduces time, not failed attempts',()=>{
 const p=plan([recipe('A',[choice('ore',3)]),recipe('B',[choice('ore',2)])],[item('ore',1)], [{recipeId:'A',materialsConsumed:true,consumedMaterials:[{quantity:3,itemData:item('ore',3)}],hoursRequired:6,successes:1,attempts:4}]);
 assert.deepEqual([p.materials[0].required,p.materials[0].reserved,p.materials[0].missing],[5,3,1]);assert.equal(p.hoursRemaining,10);
});
test('alternatives and OR groups contribute only the selected feasible path',()=>{
 const r=recipe('A',[{type:'alternatives',alternatives:[choice('wood',4),choice('ore',2)]}]);
 r.requirementGroups.push({requirements:[choice('wood',10)]});
 const p=plan([r],[item('ore',2)]);assert.equal(p.materials.length,1);assert.equal(p.materials[0].name,'ore');assert.equal(p.materials[0].missing,0);
});
test('no-check crafts need time but no successes; awarded jobs start a fresh marked craft',()=>{
 const r=recipe('A',[choice('ore',2)]);r.craft.checkRequired=false;
 const p=plan([r],[],[{recipeId:'A',outputAwarded:true,successes:3}]);assert.equal(p.hoursRemaining,6);assert.equal(p.successesRemaining,0);assert.equal(p.materials[0].missing,2);
});
test('preference doubles only eligible needed weights without adding rewards',()=>{
 const service=new MaterialDemandService({});service.summary=()=>({materials:[{materialId:'ore',missing:2},{materialId:'wood',missing:0}]});
 const entries=[{materialId:'ore',weight:3,min:1,max:2},{materialId:'wood',weight:5},{materialId:'none',weight:0}];
 assert.deepEqual(service.prioritize(entries,[{}]).map(e=>e.weight),[6,5,0]);assert.equal(entries[0].weight,3);
});

test('batch counts multiply material and time demand while counting only one active reservation',()=>{
 const r=recipe('A',[choice('ore',2)],6);
 const p=buildCraftPlan({recipes:[r],batchCounts:{A:3},inventory:[item('ore',1)],materials:[material('ore')],matches,jobs:[{recipeId:'A',materialsConsumed:true,hoursRequired:6,successes:1,consumedMaterials:[{quantity:2,itemData:item('ore',2)}]}]});
 assert.equal(p.batchCount,3);assert.equal(p.hoursRemaining,16);assert.equal(p.successesRemaining,8);
 assert.deepEqual([p.materials[0].required,p.materials[0].reserved,p.materials[0].missing],[6,2,3]);
});

test('party summary preserves two characters planning the same recipe and counts their shared stack once', () => {
 const first={id:'first',uuid:'Actor.first',type:'character',items:[]}, second={id:'second',uuid:'Actor.second',type:'character',items:[]};
 const group={type:'group',system:{members:[{actor:{id:first.id}},{actor:{id:second.id}}]},items:[item('ore',3,'Actor.party.Item.ore')]};
 const source=recipe('same',[choice('ore',2)]);
 const api={craftingJobs:{list:()=>[]},markedRecipes:{list:()=>['same'],quantity:()=>1},recipes:{get:()=>source},materials:{all:()=>[{...material('ore'),uuid:'Item.ore'}]},craftingMaterials:{recipeUsesItem:(r,i)=>matches(r.requirementGroups[0].requirements[0],i)}};
 const prior=globalThis.game;globalThis.game={user:{isGM:true},actors:[first,second,group]};
 try {const result=new MaterialDemandService(api).partySummary([first,second]);assert.equal(result.recipeCount,2);assert.equal(result.materials[0].required,4);assert.equal(result.materials[0].onHand,3);assert.equal(result.materials[0].missing,1);}
 finally{globalThis.game=prior;}
});
