import { SystemAdapter } from "../core/system-adapter.mjs";
import { getMorelordCoreService, getMorelordCurrency } from "../core/morelord-core-api.mjs";
import { compendiumCollection, isUuidAllowed } from "../core/allowed-packs.mjs";
import { addItemAsGm, needsGmForInventoryWrite } from "../core/party-inventory-relay.mjs";

export class Dnd5eAdapter extends SystemAdapter {
  constructor({ sourceFilter = null } = {}) {
    super();
    this.sourceFilter = sourceFilter;
  }

  getActorForUser(user) {
    const controlled = canvas?.tokens?.controlled ?? [];
    const ownedControlled = controlled.find(t => t.actor?.isOwner);
    if (ownedControlled?.actor) return ownedControlled.actor;
    return user?.character ?? null;
  }

  getCreatureType(actor) {
    const type = actor?.system?.details?.type;
    if (typeof type === "string") return type.toLowerCase();
    return (type?.value ?? type?.custom ?? "").toString().toLowerCase();
  }

  getCreatureCR(actor) {
    const raw = actor?.system?.details?.cr;
    if (typeof raw === "number") return raw;
    if (raw && typeof raw === "object") {
      const value = Number(raw.value ?? raw.challenge ?? 0);
      return Number.isFinite(value) ? value : 0;
    }
    const value = Number(raw ?? 0);
    return Number.isFinite(value) ? value : 0;
  }

  getCreatureHarvestTraits(actor) {
    const creatureType = this.getCreatureType(actor);
    const cr = this.getCreatureCR(actor);
    const size = String(actor?.system?.traits?.size ?? "med").toLowerCase();
    const ac = Number(actor?.system?.attributes?.ac?.value ?? 0);
    const damageResistances = actor?.system?.traits?.dr?.value;
    const resistanceValues = damageResistances instanceof Set
      ? [...damageResistances]
      : Array.isArray(damageResistances)
        ? damageResistances
        : [];
    const elementalResistance = resistanceValues.some(value =>
      ["acid", "cold", "fire", "lightning", "thunder"].includes(String(value).toLowerCase())
    );
    const typeDetails = actor?.system?.details?.type;
    const customType = typeof typeDetails === "object"
      ? String(typeDetails?.custom ?? "")
      : "";
    const incorporeal = /incorporeal/i.test(customType)
      || /\b(banshee|ghost|poltergeist|shadow|specter|spectre|wraith|will[- ]o['’]?-wisp)\b/i.test(actor?.name ?? "");

    return {
      creatureType,
      cr,
      size,
      ac: Number.isFinite(ac) ? ac : 0,
      elementalResistance,
      incorporeal
    };
  }

  isDeadCreatureToken(token) {
    const actor = token?.actor;
    if (!actor) return false;

    // D&D5e represents monsters, ordinary NPCs, and many hazards with the
    // same `npc` Actor type. Restrict automatic candidates to NPC Actors,
    // then let the GM make the authoritative harvestability choice during
    // Harvest preflight instead of relying on unreliable name/type heuristics.
    if (actor.type !== "npc") return false;

    const hp = Number(actor.system?.attributes?.hp?.value);
    const hpDead = Number.isFinite(hp) && hp <= 0;

    const combatant = game.combat?.combatants?.find(c => c.tokenId === token.id);
    const defeated = Boolean(combatant?.defeated);

    return hpDead || defeated;
  }

  getDeadCreatureTokens() {
    const placeables = canvas?.tokens?.placeables ?? [];
    return placeables.filter(token => this.isDeadCreatureToken(token));
  }

  async rollSkill(
    actor,
    skillId,
    {
      dc,
      flavor,
      configure = true,
      create = true
    } = {}
  ) {
    const coreRolls = getMorelordCoreService("rolls");
    if (!coreRolls?.skill) throw new Error("Morelord Core skill-roll services are unavailable.");
    return coreRolls.skill(actor, skillId, { dc, flavor, configure, create });
  }

  getCurrencyCopper(actor) {
    return getMorelordCurrency().getCurrencyCopper(actor);
  }

  formatCopper(copper) {
    const amount = Math.max(0, Math.round(Number(copper ?? 0)));
    const parts = Object.entries(getMorelordCurrency().cpToCurrency(amount))
      .filter(([, quantity]) => quantity)
      .map(([denomination, quantity]) => `${quantity} ${denomination}`);
    return parts.length ? parts.join(", ") : "0 gp";
  }

  async adjustCurrencyCopper(actor, deltaCopper) {
    return getMorelordCurrency().adjustCurrencyCopper(actor, deltaCopper);
  }

  async addItemToActor(actor, sourceItem, quantity = 1) {
    if (!actor || !sourceItem) throw new Error("Actor and source Item are required.");
    if (needsGmForInventoryWrite(actor)) return addItemAsGm(actor, sourceItem, quantity);
    return this.#commitItem(actor, sourceItem, quantity);
  }

  async #commitItem(actor, sourceItem, quantity) {
    const sourceUuid = sourceItem.uuid
      ?? (sourceItem.pack
        ? `Compendium.${sourceItem.pack}.${sourceItem.documentName ?? "Item"}.${sourceItem.id ?? sourceItem._id ?? "0"}`
        : "");
    if (compendiumCollection(sourceUuid) && !isUuidAllowed(sourceUuid)) {
      throw new Error(
        `${sourceItem.name} cannot be awarded because its compendium is disabled in D&D5e Configure Sources.`
      );
    }

    const inventory = getMorelordCoreService("inventory");
    if (!inventory?.addItems) throw new Error("Morelord Core inventory services are unavailable.");
    const data = sourceItem.toObject();
    delete data._id;
    foundry.utils.setProperty(data, "system.quantity", quantity);
    if (sourceUuid) {
      foundry.utils.setProperty(data, "_stats.compendiumSource", sourceUuid);
      foundry.utils.setProperty(data, "flags.core.sourceId", sourceUuid);
    }
    const result = await inventory.addItems(actor, [data], {
      stackIdentity: (item, source) => {
        const materialId = item.flags?.["morelord-craftworks"]?.materialId;
        return materialId ? `craftworks-material:${materialId}` : source;
      }
    });
    return result.created[0] ?? actor.items.get(result.updated[0]?.id);

  }
}
