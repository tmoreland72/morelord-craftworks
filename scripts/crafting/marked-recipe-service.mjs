import { MODULE_ID } from "../constants.mjs";

const FLAG_KEY = "markedRecipes";
const QUANTITIES_KEY = 'markedRecipeQuantities';

export function completedBatchFlags(crafter, recipeId) {
  const marked = [...(crafter.flags?.[MODULE_ID]?.[FLAG_KEY] ?? [])];
  if (!marked.includes(recipeId)) return {};
  const quantities = {...(crafter.flags?.[MODULE_ID]?.[QUANTITIES_KEY] ?? {})};
  const remaining = Math.max(1, Math.min(999, Number(quantities[recipeId]) || 1)) - 1;
  if (remaining) quantities[recipeId] = remaining;
  else delete quantities[recipeId];
  return {[`flags.${MODULE_ID}.${FLAG_KEY}`]: remaining ? marked : marked.filter(id => id !== recipeId),
    [`flags.${MODULE_ID}.${QUANTITIES_KEY}`]: quantities};
}

export class MarkedRecipeService {
  quantity(crafter, recipeId) {
    const count = Number(crafter?.flags?.[MODULE_ID]?.[QUANTITIES_KEY]?.[recipeId]);
    return Number.isInteger(count) && count >= 1 && count <= 999 ? count : 1;
  }

  async setQuantity(crafter, recipeId, count) {
    if (!crafter || !Number.isSafeInteger(count) || count < 1 || count > 999) throw new Error('Choose a whole number of batches from 1 to 999.');
    const quantities = {...(crafter.flags?.[MODULE_ID]?.[QUANTITIES_KEY] ?? {}), [recipeId]: count};
    const marked = [...new Set([...this.list(crafter), String(recipeId)])];
    await crafter.update({[`flags.${MODULE_ID}.${QUANTITIES_KEY}`]: quantities, [`flags.${MODULE_ID}.${FLAG_KEY}`]: marked});
  }

  list(crafter) {
    if (!crafter) return [];

    const raw =
      crafter.flags?.[MODULE_ID]?.[FLAG_KEY];

    return Array.from(
      new Set(
        Array.isArray(raw)
          ? raw.map(String).filter(Boolean)
          : []
      )
    );
  }

  has(crafter, recipeId) {
    return this.list(crafter)
      .includes(String(recipeId));
  }

  async set(crafter, recipeId, marked) {
    if (!crafter) {
      throw new Error(
        "A crafter character is required to mark recipes."
      );
    }

    const recipeIds = new Set(this.list(crafter));
    const id = String(recipeId);

    if (marked) recipeIds.add(id);
    else recipeIds.delete(id);

    const next = [...recipeIds].sort();

    await crafter.setFlag(
      MODULE_ID,
      FLAG_KEY,
      next
    );

    return next;
  }

  async toggle(crafter, recipeId) {
    const marked = !this.has(crafter, recipeId);
    await this.set(crafter, recipeId, marked);
    return marked;
  }

  async addAll(crafter, recipeIds) {
    if (!crafter) throw new Error("A crafter character is required to mark recipes.");
    const next = [...new Set([...this.list(crafter), ...recipeIds.map(String)])].sort();
    await crafter.setFlag(MODULE_ID, FLAG_KEY, next);
    return next;
  }
}
