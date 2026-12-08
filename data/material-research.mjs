// These containers can appear as incidental loot but do not teach a recipe.
export const RESEARCH_PURCHASED_SUPPLIES = new Set(['glass-vial', 'glass-flask', 'crystal-vial']);
export function isResearchSupply(material) {
  return material.purchasable === true && (material.acquisition?.researchRequired === false
    || RESEARCH_PURCHASED_SUPPLIES.has(material.materialId));
}
