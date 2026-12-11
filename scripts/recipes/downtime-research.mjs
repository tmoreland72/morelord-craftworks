import { MODULE_ID } from '../constants.mjs';
import { isRecipeKnownToCharacter } from '../core/settings.mjs';
import { isUuidAllowed } from '../core/allowed-packs.mjs';
import { RESEARCH_SETTING, LEARNED_RECIPES } from './material-research.mjs';

export function unknownResearchRecipes(api, actor) {
  return api.recipes.all().filter(recipe =>
    (!recipe.output?.uuid || isUuidAllowed(recipe.output.uuid))
    && !isRecipeKnownToCharacter(recipe, actor, api.toolInspector));
}

// The project receipt prevents a retried Downtime completion from awarding another recipe.
export async function researchOneRecipe(api, actorUuid, projectId, { random = Math.random } = {}) {
  if (!game.user.isGM) throw Error('Recipe research must be resolved by a GM.');
  const actor = await fromUuid(actorUuid);
  if (actor?.type !== 'character' || !projectId) throw Error('Choose a character and a research project.');
  return globalThis.MorelordCore.socket.runSerialized(`craftworks.research.${actor.uuid}`, async () => {
    const receipts = { ...actor.getFlag(MODULE_ID, 'recipeResearchProjects') };
    if (Object.hasOwn(receipts, projectId)) return receipts[projectId];
    if (!game.settings.get(MODULE_ID, RESEARCH_SETTING)) throw Error('Discover Recipes Through Research is disabled.');
    const candidates = unknownResearchRecipes(api, actor);
    if (!candidates.length) throw Error('This character has no unknown recipes in the enabled sources.');
    const recipe = candidates[Math.floor(random() * candidates.length)];
    const result = { id: recipe.id, name: recipe.name, img: recipe.img || recipe.output?.img || 'icons/sundries/books/book-open-brown.webp' };
    receipts[projectId] = result;
    const learned = new Set(actor.getFlag(MODULE_ID, LEARNED_RECIPES) ?? []);
    learned.add(recipe.id);
    await actor.update({
      [`flags.${MODULE_ID}.${LEARNED_RECIPES}`]: [...learned],
      [`flags.${MODULE_ID}.researchedRecipeDates`]: { ...actor.getFlag(MODULE_ID, 'researchedRecipeDates'), [recipe.id]: Date.now() },
      [`flags.${MODULE_ID}.recipeResearchProjects`]: receipts
    });
    Hooks.callAll('morelordCraftworksRecipesResearched', { actorUuid: actor.uuid, recipeIds: [recipe.id] });
    return result;
  });
}
