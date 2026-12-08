export function craftworksOverview(api, {actors}) {
  const activities = [], history = [];
  for (const actor of actors) for (const [id, at] of Object.entries(actor.getFlag('morelord-craftworks', 'researchedRecipeDates') ?? {})) {
    const recipe = api.recipes.get(id);
    if (recipe) history.push({id: `research:${actor.uuid}:${id}`, at, name: recipe.name, detail: `${actor.name} discovered this recipe.`, openLabel: 'Open Recipe', open: () => api.openRecipes({recipeIds: [id], crafterActorUuid: actor.uuid})});
  }
  for (const actor of actors) for (const job of api.craftingJobs.list(actor)) {
    const recipe = api.recipes.get(job.recipeId);
    if (!recipe) continue;
    const entry = {name: recipe.name, detail: actor.name, openLabel: 'Open Craftworks', open: () => api.openCraftworks()};
    if (job.materialsConsumed && !job.outputAwarded) activities.push({...entry, detail: `${actor.name} · Crafting in progress`});
    for (const [index, completion] of (job.history ?? []).entries()) if (completion.completedAt) history.push({...entry, id: `${actor.uuid}:${job.recipeId}:${index}`, at: completion.completedAt, detail: `${actor.name} completed this craft.`});
  }
  const supplies = api.materialDemand.partySummary(actors).materials.filter(row => row.missing > 0).map(row => ({
    name: row.name, detail: `Required: ${row.required} · On hand: ${row.onHand} · Set aside: ${row.reserved} · Still needed: ${row.missing}`,
    openLabel: 'Open Craftworks', open: () => api.openCraftworks()
  }));
  return {activities, supplies, history};
}
