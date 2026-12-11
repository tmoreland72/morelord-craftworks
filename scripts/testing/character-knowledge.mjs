import { assert } from '../../../morelord-core/scripts/testing/in-game.js';
import { getHiddenRecipeIds, setHiddenRecipeIds } from '../core/settings.mjs';

export const characterKnowledgeCheck = { id: 'craftworks.gm-character-knowledge', async run() {
  assert(game.world.id === 'dev1' && game.user.isGM, 'Dev1 GM required.');
  const api = game.modules.get('morelord-craftworks').api;
  const id = `knowledge-regression-${foundry.utils.randomID()}`;
  const hidden = getHiddenRecipeIds();
  const player = MorelordCore.users.list().find(user => !user.isGM);
  assert(player, 'A non-ignored player is required for the character fixture.');
  const actor = await Actor.create({ name: 'Recipe knowledge regression', type: 'character', ownership: { [player.id]: 3 }, flags: { 'morelord-craftworks': { researchedRecipeIds: [id] } } });
  let app;
  try {
    const base = api.recipes.all()[0];
    assert(base, 'An enabled recipe is required.');
    api.recipes._recipes.set(id, { ...structuredClone(base), id, name: 'Character knowledge regression recipe' });
    await setHiddenRecipeIds(new Set([...hidden, id]));
    app = await api.openRecipes({ recipeIds: [id], crafterActorUuid: actor.uuid });
    const badge = () => app.element.querySelector(`[data-action="toggle-recipe-knowledge"][data-recipe-id="${id}"]`);
    assert(badge()?.textContent.trim() === 'Known', 'A GM sees the selected character\'s researched recipe as Known even while globally hidden.');
    assert(badge().title.includes(actor.name), 'The tooltip identifies whose knowledge is displayed and explains the global action.');
    app.knownFilterState = 1; await app.render({ force: true });
    assert(badge(), 'The Known filter includes privately learned recipes for the selected character.');
    app.knownFilterState = 0; app.unknownFilterState = 1; await app.render({ force: true });
    assert(!badge(), 'The Unknown filter excludes privately learned recipes.');
    app.unknownFilterState = 0;
    await actor.setFlag('morelord-craftworks', 'researchedRecipeIds', []);
    await app.render({ force: true });
    assert(badge()?.textContent.trim() === 'Unknown', 'The GM\'s own access does not mark an unknown character recipe Known.');
    assert(getHiddenRecipeIds().has(id), 'Viewing knowledge does not change global recipe visibility.');
    return { privateKnowledge: true, filters: true, gmAccessSeparated: true };
  } finally {
    await app?.close();
    api.recipes._recipes.delete(id);
    await setHiddenRecipeIds(hidden);
    await actor.delete();
  }
} };
