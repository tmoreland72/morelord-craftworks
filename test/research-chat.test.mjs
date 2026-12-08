import test from 'node:test';
import assert from 'node:assert/strict';
import {postResearchRecipes} from '../scripts/recipes/research-chat.mjs';
import {itemCard} from '../../morelord-core/scripts/ui/item-card.js';

test('Research posts one shared card with every recipe, escaped links, and only owners/GM recipients', async () => {
  let data;
  globalThis.foundry = {utils: {escapeHTML: value => value.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}};
  globalThis.MorelordCore = {ui: {itemCard}, users: {list: () => [{id:'gm',isGM:true},{id:'owner'},{id:'other'}]}};
  globalThis.ChatMessage = {getSpeaker: () => ({}), create: async value => {data=value;return value;}};
  const actor = {uuid:'Actor.hero', name:'Hero', testUserPermission: user => user.id === 'owner'};
  try {
    await postResearchRecipes(actor, [{id:'one',name:'Potion <Healing>'},{id:'two',name:'Recipe "Two"'}]);
    assert.deepEqual(data.whisper,['gm','owner']);
    assert.deepEqual(data.flags['morelord-craftworks'].research.recipeIds,['one','two']);
    assert.match(data.content,/ml-award-card/);
    assert.match(data.content,/Potion &lt;Healing&gt;/);
    assert.match(data.content,/Recipe &quot;Two&quot;/);
    assert.equal((data.content.match(/data-ml-craftworks-research-recipe=/g) ?? []).length,2);
    data=null; assert.equal(await postResearchRecipes(actor,[]),null); assert.equal(data,null);
  } finally {delete globalThis.foundry;delete globalThis.MorelordCore;delete globalThis.ChatMessage;}
});
