import { isUuidAllowed } from "../core/allowed-packs.mjs";

const DISABLED_SOURCE = "That source is disabled in D&D5e Configure Sources.";

export async function openCraftworksChatLink(uuid) {
  if (!isUuidAllowed(uuid)) {
    ui.notifications.warn(DISABLED_SOURCE);
    return;
  }

  try {
    const document = await fromUuid(uuid);
    if (!document) throw new Error("Document not found");
    document.sheet?.render(true);
  } catch {
    ui.notifications.warn("The source Item could not be opened.");
  }
}

export async function handleCraftworksChatLinkClick(event) {
  const recipeLink = event.target.closest?.('[data-ml-craftworks-research-recipe]');
  if (recipeLink) {
    event.preventDefault(); event.stopPropagation();
    try {
      const {isRecipeKnownToActor} = await import('../core/settings.mjs');
      const api = game.modules.get('morelord-craftworks')?.api;
      const actor = await fromUuid(recipeLink.dataset.actorUuid);
      const recipe = api?.recipes.get(recipeLink.dataset.mlCraftworksResearchRecipe);
      if (!actor || !actor.testUserPermission(game.user, 'OWNER')) throw Error('You do not own this character.');
      if (!recipe || !isRecipeKnownToActor(recipe, actor, api.toolInspector)) throw Error('This recipe is unavailable or excluded by Configure Sources.');
      await api.openRecipes({recipeIds: [recipe.id], crafterActorUuid: actor.uuid});
    } catch (error) { ui.notifications.warn(error.message); }
    return;
  }
  const row = event.target.closest?.("[data-ml-craftworks-link-target]");
  if (!row) return;

  // Let Foundry handle its native UUID link so the normal document preview,
  // pinning, and click behavior remain available on the linked item name.
  if (event.target.closest?.(".content-link")) return;

  event.preventDefault();
  event.stopPropagation();

  const uuid = row.dataset.mlCraftworksLinkTarget;
  if (!uuid) return;
  await openCraftworksChatLink(uuid);
}
