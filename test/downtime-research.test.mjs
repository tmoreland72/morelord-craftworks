import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.foundry = { applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: Base => Base } } };
const { isRecipeKnownToActor, isRecipeKnownToCharacter } = await import('../scripts/core/settings.mjs');
const { unknownResearchRecipes, researchOneRecipe } = await import('../scripts/recipes/downtime-research.mjs');

test('GM access does not turn character knowledge into Known; research, global visibility, and proficiency do', () => {
  let learned = [], proficient = false, preferred = true;
  globalThis.game = { user: { isGM: true }, settings: { get: (_, key) => key === 'hiddenRecipeIds' ? '["hidden"]' : preferred } };
  const actor = { getFlag: () => learned }, recipe = { id: 'hidden', craft: { tool: "Smith's Tools" } };
  const tools = { inspect: () => ({ proficient }) };
  try {
    assert.equal(isRecipeKnownToActor(recipe, actor, tools), true);
    assert.equal(isRecipeKnownToCharacter(recipe, actor, tools), false);
    learned = ['hidden'];
    assert.equal(isRecipeKnownToCharacter(recipe, actor, tools), true);
    learned = []; proficient = true;
    assert.equal(isRecipeKnownToCharacter(recipe, actor, tools), true);
    preferred = false;
    assert.equal(isRecipeKnownToCharacter(recipe, actor, tools), false);
    assert.equal(isRecipeKnownToCharacter({ id: 'visible' }, actor, tools), true);
  } finally { delete globalThis.game; }
});

test('one recipe per project, no repeat discoveries, Configure Sources and authority enforced', async () => {
  const flags = {}, ID = 'morelord-craftworks';
  let enabled = true, writes = 0;
  const actor = { uuid: 'Actor.test', type: 'character', getFlag: (_, key) => flags[key], async update(changes) {
    writes++; for (const [key, value] of Object.entries(changes)) flags[key.slice(`flags.${ID}.`.length)] = value;
  } };
  const rows = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'excluded', output: { uuid: 'Compendium.blocked.items.Item.x' } }];
  globalThis.game = { user: { isGM: true }, modules: new Map([['morelord-core', { api: { sources: { isUuidAllowed: uuid => !uuid.includes('blocked') } } }]]),
    settings: { get: (_, key) => key === 'hiddenRecipeIds' ? JSON.stringify(rows.map(row => row.id)) : enabled } };
  globalThis.fromUuid = async () => actor;
  globalThis.MorelordCore = { socket: { runSerialized: async (_, run) => run() } };
  globalThis.Hooks = { callAll() {} };
  const api = { recipes: { all: () => rows } };
  try {
    assert.deepEqual(unknownResearchRecipes(api, actor).map(row => row.id), ['a', 'b']);
    const first = await researchOneRecipe(api, actor.uuid, 'project-one', { random: () => 0 });
    assert.equal(first.id, 'a');
    assert.deepEqual(await researchOneRecipe(api, actor.uuid, 'project-one'), first);
    assert.equal(writes, 1);
    assert.equal((await researchOneRecipe(api, actor.uuid, 'project-two', { random: () => 0 })).id, 'b');
    await assert.rejects(() => researchOneRecipe(api, actor.uuid, 'project-three'), /no unknown recipes/);
    assert.deepEqual(flags.researchedRecipeIds, ['a', 'b']);
    enabled = false;
    await assert.rejects(() => researchOneRecipe(api, actor.uuid, 'disabled'), /disabled/);
    game.user.isGM = false;
    await assert.rejects(() => researchOneRecipe(api, actor.uuid, 'player'), /GM/);
  } finally { delete globalThis.game; delete globalThis.fromUuid; delete globalThis.MorelordCore; delete globalThis.Hooks; }
});
