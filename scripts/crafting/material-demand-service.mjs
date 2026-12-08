import { MODULE_ID } from '../constants.mjs';
import { combinedCraftingInventory, isCharacterMemberOfGroup } from './group-membership.mjs';
import { isUuidAllowed } from '../core/allowed-packs.mjs';
import { isRecipeKnownToActor } from '../core/settings.mjs';

const quantity = value => Math.max(0, Number(value) || 0);
const keyFor = item => item.flags?.[MODULE_ID]?.materialId ?? `item:${String(item.name ?? '').trim().toLowerCase()}`;
const catalogItem = material => ({name: material.name, system: {quantity: 0, rarity: material.rarity}, flags: {[MODULE_ID]: material}});

/** One inventory allocation across the whole plan; this never reserves or spends items. */
export function buildCraftPlan({recipes, jobs = [], inventory, materials, matches, batchCounts = {}}) {
  let stock = [...new Map(inventory.map(item => [item.uuid ?? item, item])).values()]
    .map(item => ({item, remaining: quantity(item.system?.quantity ?? 1)}));
  const totals = new Map();
  const jobByRecipe = new Map(jobs.map(job => [job.recipeId, job]));
  const paths = [];
  let hoursRemaining = 0;
  let successesRemaining = 0;
  let unknownTimeCount = 0;
  const addRecipeUse = (row, recipe, amount) => {
    let use = row.recipes.find(entry => entry.id === recipe.id);
    if (!use) { use = {id: recipe.id, name: recipe.name, quantity: 0}; row.recipes.push(use); }
    use.quantity += amount;
  };
  const rowFor = item => {
    const key = keyFor(item);
    if (!totals.has(key)) {
      const material = materials.find(entry => entry.materialId === key);
      totals.set(key, {key, materialId: material?.materialId ?? null, name: material?.name ?? item.name,
        material, required: 0, reserved: 0, missing: 0,
        onHand: stock.filter(entry => keyFor(entry.item) === key).reduce((n, entry) => n + quantity(entry.item.system?.quantity ?? 1), 0), recipes: []});
    }
    return totals.get(key);
  };
  const batches = recipes.flatMap(recipe => Array.from({length: Math.max(1, Math.min(999, Math.floor(Number(batchCounts[recipe.id]) || 1)))}, () => recipe));
  for (const recipe of batches) {
    const job = jobByRecipe.get(recipe.id);
    jobByRecipe.delete(recipe.id);
    const active = job?.materialsConsumed && !job.outputAwarded;
    const duration = active ? job.hoursRequired ?? recipe.craft?.hoursRequired : recipe.craft?.hoursRequired;
    if (duration == null) unknownTimeCount++;
    const hours = quantity(duration);
    const remainingHours = Math.max(0, hours - (active ? quantity(job.successes) * 2 : 0));
    hoursRemaining += remainingHours;
    if (recipe.craft?.checkRequired !== false) successesRemaining += Math.ceil(remainingHours / 2);
    if (active) {
      for (const entry of job.consumedMaterials ?? []) {
        const item = entry.itemData ?? {name: entry.name, flags: {[MODULE_ID]: {materialId: entry.materialId}}};
        const row = rowFor(item);
        row.required += quantity(entry.quantity);
        row.reserved += quantity(entry.quantity);
        addRecipeUse(row, recipe, quantity(entry.quantity));
      }
      paths.push({name: recipe.name, path: job.materialPlanSummary ?? 'Materials already set aside'});
      continue;
    }
    const choices = (recipe.requirementGroups ?? []).map(group => {
      let available = stock.map(entry => ({...entry}));
      const lines = [];
      const labels = [];
      for (const requirement of group.requirements ?? []) {
        const alternatives = requirement.type === 'alternatives' ? requirement.alternatives ?? [] : [requirement];
        const options = alternatives.map(choice => {
          const matching = available.filter(entry => matches(choice, entry.item));
          const candidates = materials.filter(material => matches(choice, catalogItem(material)));
          const needed = Math.max(1, quantity(choice.quantity ?? 1));
          const have = choice.sameMaterial ? Math.max(0, ...matching.map(entry => entry.remaining)) : matching.reduce((n, entry) => n + entry.remaining, 0);
          return {choice, matching, candidates, needed, missing: Math.max(0, needed - have)};
        }).sort((a, b) => a.missing - b.missing);
        const option = options[0];
        if (!option) continue;
        let remaining = option.needed;
        const matching = option.matching.sort((a, b) => b.remaining - a.remaining);
        for (const entry of (option.choice.sameMaterial ? matching.slice(0, 1) : matching)) {
          const used = Math.min(remaining, entry.remaining);
          if (used > 0) lines.push({item: entry.item, required: used, missing: 0});
          entry.remaining -= used;
          remaining -= used;
          if (!remaining) break;
        }
        if (remaining > 0) {
          const material = option.candidates.find(candidate => candidate.materialId === keyFor(matching[0]?.item ?? {})) ?? option.candidates[0];
          const item = material ? catalogItem(material) : matching[0]?.item ?? {name: option.choice.display ?? requirement.display ?? option.choice.match?.itemName ?? 'Unresolved ingredient'};
          lines.push({item, required: remaining, missing: remaining});
        }
        labels.push(option.choice.display ?? requirement.display ?? option.candidates[0]?.name ?? option.choice.match?.itemName ?? 'Ingredient');
      }
      return {available, lines, path: labels.join(' + '), missing: lines.reduce((n, line) => n + line.missing, 0)};
    }).sort((a, b) => a.missing - b.missing);
    const chosen = choices[0];
    if (!chosen) continue;
    for (const line of chosen.lines) {
      const row = rowFor(line.item);
      row.required += line.required;
      row.missing += line.missing;
      addRecipeUse(row, recipe, line.required);
    }
    stock = chosen.available;
    paths.push({name: recipe.name, path: chosen.path});
  }
  return {recipeCount: recipes.length, batchCount: batches.length, hoursRemaining, successesRemaining, unknownTimeCount, paths,
    materials: [...totals.values()].sort((a, b) => a.name.localeCompare(b.name))};
}

export class MaterialDemandService {
  constructor(craftworks) { this.craftworks = craftworks; }

  partySummary(actors) {
    const api = this.craftworks, recipes = [], jobs = [], inventory = new Map(), batchCounts = {};
    for (const actor of actors) {
      for (const item of combinedCraftingInventory(actor).items) inventory.set(item.uuid, item);
      const active = api.craftingJobs.list(actor, {activeOnly: true});
      for (const id of new Set([...api.markedRecipes.list(actor), ...active.map(job => job.recipeId)])) {
        const recipe = api.recipes.get(id);
        const job = active.find(job => job.recipeId === id);
        if (!recipe || !job && !isRecipeKnownToActor(recipe, actor, api.toolInspector)) continue;
        const key = `${actor.uuid}:${id}`;
        recipes.push({...recipe, id: key});
        batchCounts[key] = api.markedRecipes.quantity(actor, id);
        if (job) jobs.push({...job, recipeId: key});
      }
    }
    return buildCraftPlan({recipes, jobs, inventory: [...inventory.values()], batchCounts,
      materials: api.materials.all().filter(material => isUuidAllowed(material.uuid)),
      matches: (choice, item) => api.craftingMaterials.recipeUsesItem({requirementGroups: [{requirements: [choice]}]}, item)});
  }

  usesInventory(crafter, actor) {
    return crafter?.id === actor?.id || isCharacterMemberOfGroup(crafter, actor);
  }

  summary(crafter) {
    if (!crafter || crafter.type !== 'character') return buildCraftPlan({recipes: [], inventory: [], materials: [], matches: () => false});
    const api = this.craftworks;
    const jobs = api.craftingJobs.list(crafter, {activeOnly: true});
    const ids = [...new Set([...api.markedRecipes.list(crafter), ...jobs.map(job => job.recipeId)])];
    const recipes = ids.map(id => api.recipes.get(id, {includeDisabled: true})).filter(Boolean)
      .filter(recipe => jobs.some(job => job.recipeId === recipe.id) || isRecipeKnownToActor(recipe, crafter, api.toolInspector));
    return buildCraftPlan({recipes, jobs, inventory: combinedCraftingInventory(crafter).items,
      batchCounts: Object.fromEntries(recipes.map(recipe => [recipe.id, api.markedRecipes.quantity(crafter, recipe.id)])),
      materials: api.materials.all().filter(material => isUuidAllowed(material.uuid)),
      matches: (choice, item) => api.craftingMaterials.recipeUsesItem({requirementGroups: [{requirements: [choice]}]}, item)});
  }

  /** Preference only: never changes the eligible pool, quantities, or reward chances. */
  prioritize(entries, actors = null) {
    const characters = actors ?? globalThis.MorelordCore?.ui?.participation?.listCharacterActors?.()
      ?? [...(game.actors ?? [])].filter(actor => actor.type === 'character' && actor.hasPlayerOwner);
    const needed = new Set(characters.flatMap(actor => this.summary(actor).materials.filter(row => row.missing > 0).map(row => row.materialId)));
    return entries.map(entry => ({...entry, weight: Number(entry.weight ?? 0) * (needed.has(entry.materialId) ? 2 : 1)}));
  }
}
