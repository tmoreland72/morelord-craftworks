import { MODULE_ID } from '../constants.mjs';
import { activeMaterialAcquisition, materialAcquisition } from '../materials/material-sources.mjs';
import { combinedCraftingInventory } from '../crafting/group-membership.mjs';
import { getHiddenRecipeIds } from '../core/settings.mjs';
import { isUuidAllowed } from '../core/allowed-packs.mjs';
import {getDrakkenheimHarvestableMaterialIds} from '../materials/drakkenheim-source-index.mjs';
import {postResearchRecipes} from './research-chat.mjs';

export const RESEARCH_SETTING = 'discoverRecipesThroughResearch';
export const LEARNED_RECIPES = 'researchedRecipeIds';

import {researchRequirements, researchInventory} from "./material-research-rules.mjs";
export async function researchMaterials(api, actorUuid, user) {
  if (!game.user.isGM) throw Error('Recipe research must be resolved by a GM.');
  if (!game.settings.get(MODULE_ID, RESEARCH_SETTING)) throw Error('Discover Recipes Through Research is disabled.');
  const actor = await fromUuid(actorUuid);
  if (actor?.type !== 'character' || !user || !actor.testUserPermission(user, 'OWNER')) throw Error('Choose a character you own.');
  return globalThis.MorelordCore.socket.runSerialized(`craftworks.research.${actor.uuid}`, async () => {
    if (!game.settings.get(MODULE_ID, RESEARCH_SETTING)) throw Error('Discover Recipes Through Research is disabled.');
    const learned = new Set(actor.getFlag(MODULE_ID, LEARNED_RECIPES) ?? []);
    const hidden = getHiddenRecipeIds();
    const candidates = api.recipes.all().filter(recipe => hidden.has(recipe.id) && !learned.has(recipe.id));
    if (!candidates.length) return [];
    const acquisition = activeMaterialAcquisition(api);
    if (acquisition.drakkenheimHarvest) for (const id of await getDrakkenheimHarvestableMaterialIds(api)) acquisition.harvestable.add(id);
    const materials = api.materials.all().filter(material => !material.uuid || isUuidAllowed(material.uuid));
    const itemNames = new Set(candidates.flatMap(recipe => (recipe.requirementGroups ?? []).flatMap(group => (group.requirements ?? [])
      .flatMap(requirement => requirement.type === 'alternatives' ? requirement.alternatives ?? [] : [requirement]).map(choice => choice.match?.itemName))).filter(Boolean));
    for (const name of itemNames) {
      if (materials.some(material => material.name === name)) continue;
      const item = await api.dnd5eItemResolver?.resolveRecipeItem(name);
      if (item && isUuidAllowed(item.uuid) && Number(item.system?.price?.value) > 0) materials.push({name: item.name, uuid: item.uuid, purchasable: true, item});
    }
    const acquired = material => Object.values(materialAcquisition(material, acquisition)).some(Boolean)
      || Object.entries(material.acquisition ?? {}).some(([key, value]) => /^(gather|gathering|harvest|loot)$/.test(key) && Boolean(value));
    const matches = (choice, material) => api.craftingMaterials.recipeUsesItem({requirementGroups: [{requirements: [choice]}]}, {
      ...(material.item?.toObject() ?? {}), name: material.name, system: material.item?.system ?? {quantity: 1, rarity: material.rarity}, flags: {[MODULE_ID]: material}
    });
    if (!game.settings.get(MODULE_ID, RESEARCH_SETTING)) throw Error('Discover Recipes Through Research is disabled.');
    if (!actor.testUserPermission(user, 'OWNER')) throw Error('You no longer own this character.');
    const allowedMaterials = materials.filter(material => !material.uuid || isUuidAllowed(material.uuid));
    const inventory = combinedCraftingInventory(actor);
    inventory.items = researchInventory(inventory.items.filter(item => !item.flags?.[MODULE_ID]?.materialId
      || allowedMaterials.some(material => material.materialId === item.flags[MODULE_ID].materialId)));
    const recipes = candidates.filter(recipe => api.recipes.get(recipe.id))
      .filter(recipe => api.recipeEvaluator.evaluate(researchRequirements(recipe, {materials: allowedMaterials, matches, acquired}), inventory).ready);
    if (recipes.length) {
      const dates = {...actor.getFlag(MODULE_ID, 'researchedRecipeDates')};
      for (const recipe of recipes) dates[recipe.id] = Date.now();
      await actor.update({[`flags.${MODULE_ID}.${LEARNED_RECIPES}`]: [...learned, ...recipes.map(recipe => recipe.id)], [`flags.${MODULE_ID}.researchedRecipeDates`]: dates});
      try { await postResearchRecipes(actor, recipes); }
      catch (error) { console.error('Morelord Craftworks | Research chat card failed.', error); ui.notifications.warn('Recipes were learned, but their chat card could not be posted.'); }
    }
    Hooks.callAll('morelordCraftworksRecipesResearched', {actorUuid: actor.uuid, recipeIds: recipes.map(recipe => recipe.id)});
    return recipes.map(recipe => ({id: recipe.id, name: recipe.name}));
  });
}
