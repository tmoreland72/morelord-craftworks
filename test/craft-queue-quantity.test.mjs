import test from 'node:test';
import assert from 'node:assert/strict';
import {MarkedRecipeService,completedBatchFlags} from '../scripts/crafting/marked-recipe-service.mjs';
import {CraftingJobService} from '../scripts/crafting/crafting-job-service.mjs';
test('legacy marks default to one; saved batches decrement once on output completion',async()=>{
 globalThis.foundry={utils:{deepClone:structuredClone}};
 const actor={uuid:'Actor.a',flags:{'morelord-craftworks':{markedRecipes:['recipe']}},async update(changes){for(const [path,v]of Object.entries(changes)){const [,ns,key]=path.split('.');(this.flags[ns]??={})[key]=structuredClone(v);}},async setFlag(ns,key,v){(this.flags[ns]??={})[key]=structuredClone(v);}};
 const marked=new MarkedRecipeService();assert.equal(marked.quantity(actor,'recipe'),1);
 await assert.rejects(marked.setQuantity(actor,'recipe',0),/1 to 999/);
 await assert.rejects(marked.setQuantity(actor,'recipe',1.5),/whole number/);
 await marked.setQuantity(actor,'recipe',3);assert.equal(marked.quantity(actor,'recipe'),3);
 const jobs=new CraftingJobService();await jobs.start({recipeId:'recipe',crafter:actor,hoursRequired:2,consumedMaterials:[]});
 await jobs.markOutputAwarded('recipe',actor);assert.equal(marked.quantity(actor,'recipe'),2);
 await jobs.markOutputAwarded('recipe',actor);assert.equal(marked.quantity(actor,'recipe'),2);
 await marked.setQuantity(actor,'recipe',1);await actor.update(completedBatchFlags(actor,'recipe'));
 assert.deepEqual(marked.list(actor),[]);assert.equal(marked.quantity(actor,'recipe'),1);
});
