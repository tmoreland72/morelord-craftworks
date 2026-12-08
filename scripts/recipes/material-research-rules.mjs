import {isResearchSupply} from '../../data/material-research.mjs';

/** Research counts identical materials across personal and party stacks without spending them. */
export function researchInventory(items) {
  const materials = new Map(), other = [];
  for (const item of items) {
    const flags = item.flags?.['morelord-craftworks'];
    if (!flags?.materialId) {other.push(item); continue;}
    const key = JSON.stringify([flags.materialId, flags.category, flags.rarity, flags.stage, [...(flags.tags ?? [])].sort()]);
    if (!materials.has(key)) materials.set(key, {...(item.toObject?.() ?? item), uuid: item.uuid, system: {...item.system, quantity: 0}});
    materials.get(key).system.quantity += Math.max(0, Number(item.system?.quantity ?? 1) || 0);
  }
  return [...materials.values(), ...other];
}

/** Keep acquired ingredients; waive only catalog entries explicitly sold as supplies. */
export function researchRequirements(recipe, { materials, matches, acquired }) {
  const groups = [];
  for (const group of recipe.requirementGroups ?? []) {
    const requirements = [];
    let hasAcquired = false;
    for (const requirement of group.requirements ?? []) {
      const choices = requirement.type === 'alternatives' ? requirement.alternatives ?? [] : [requirement];
      const kept = [];
      let waived = false;
      for (const choice of choices) {
        const candidates = materials.filter(material => matches(choice, material));
        if (candidates.length && candidates.every(isResearchSupply)) waived = true;
        else if (candidates.some(acquired)) kept.push(choice);
        else if (candidates.length && candidates.every(material => material.purchasable === true)) waived = true;
        else kept.push(choice); // Unclassified ingredients must still be present.
      }
      if (waived) continue;
      if (kept.some(choice => materials.some(material => acquired(material) && matches(choice, material)))) hasAcquired = true;
      if (!kept.length) { requirements.push(requirement); continue; }
      requirements.push(kept.length === 1 ? kept[0] : {...requirement, type: 'alternatives', alternatives: kept});
    }
    if (hasAcquired && requirements.length) groups.push({...group, requirements});
  }
  return {...recipe, requirementGroups: groups};
}
