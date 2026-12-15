import { HARVEST_SKILLS_DND5E, MODULE_ID } from "../constants.mjs";
import { SETTINGS, getSetting } from "../core/settings.mjs";
import { harvestParticipantKey } from "./harvest-participants.mjs";
import { getHarvestChoiceCount, getHarvestDC, getHarvestSessionDC } from "./harvest-rules.mjs";
import { findHarvestProfile } from "./harvest-profiles.mjs";
import { resolveKibblesHarvest } from "./kibbles-harvest-resolver.mjs";
import { weightedDistinctSample } from "./weighted-choice.mjs";
import { DrakkenheimMonsterDataService } from "../integrations/drakkenheim-monster-data-service.mjs";
import { DrakkenheimMaterialMatchService } from "../integrations/drakkenheim-material-match-service.mjs";
import { AwardChatCardService } from "../core/award-chat-card-service.mjs";

const HARVEST_FLAG = "harvestAttempts";

export class HarvestService {
  constructor({ adapter, materialRegistry, materialService, sessions, contentPacks = null }) {
    this.adapter = adapter;
    this.materialRegistry = materialRegistry;
    this.materialService = materialService;
    this.sessions = sessions;
    this.contentPacks = contentPacks;
    this.diagnosticHarvests = [];
    DrakkenheimMaterialMatchService.configure(materialRegistry);
  }

  async buildCreatureContext(token) {
    const actor = token.actor;
    const harvestTraits = this.adapter.getCreatureHarvestTraits(actor);
    const cr = harvestTraits.cr;
    const creatureType = harvestTraits.creatureType;
    const activePackIds = this.contentPacks?.enabled({ capability: "harvest" }).map(pack => pack.id) ?? null;
    const profile = findHarvestProfile(creatureType, { activePackIds });

    let standardComponents = [];
    const seenStandardMaterialIds = new Set();

    for (const result of profile?.results ?? []) {
      if (cr < Number(result.minCR ?? 0)) continue;
      if (!result.materialId || seenStandardMaterialIds.has(result.materialId)) continue;

      const material = this.materialRegistry.get(result.materialId);
      if (!material) continue;

      seenStandardMaterialIds.add(result.materialId);
      standardComponents.push({
        id: `${token.document.uuid}::standard::${result.materialId}`,
        category: material.category ?? "Harvest Material",
        componentName: material.name,
        rarity: material.rarity ?? null,
        matched: true,
        status: "available",
        materialId: material.materialId,
        name: material.name,
        img: material.img ?? null,
        weight: Number(result.weight ?? 1),
        minCR: Number(result.minCR ?? 0)
      });
    }

    const context = {
      tokenUuid: token.document.uuid,
      actorUuid: actor.uuid,
      name: actor.name,
      img: token.document.texture?.src ?? actor.img,
      cr,
      creatureType,
      dc: getHarvestDC(cr),
      profileId: profile?.id ?? null,
      harvestMode: "standard",
      harvestRarity: null,
      components: standardComponents,
      specialItems: []
    };

    const applyKibblesContext = () => {
      const standardHarvestEnabled = activePackIds == null || activePackIds.includes("standard-core");
      if (!standardHarvestEnabled) return context;

      const harvestDcModifier = Number(getSetting(SETTINGS.HARVEST_DC_MODIFIER) ?? 0);
      const components = resolveKibblesHarvest(harvestTraits)
        .map(component => {
          const material = this.materialRegistry.get(component.materialId);
          if (!material || component.quantity <= 0) return null;

          return {
            id: `${token.document.uuid}::kibbles::${component.id}`,
            category: component.categoryLabel ?? material.category ?? "Harvest Material",
            componentName: material.name,
            rarity: material.rarity ?? null,
            matched: true,
            status: "available",
            materialId: material.materialId,
            name: material.name,
            img: material.img ?? null,
            quantity: component.quantity,
            quantityFormula: component.quantityFormula,
            harvestDc: component.dc == null
              ? getHarvestDC(cr)
              : Number(component.dc) + harvestDcModifier,
            harvestKind: component.kind,
            sourceRoll: component.sourceRoll ?? null
          };
        })
        .filter(Boolean);

      if (!components.length) return context;
      const dcs = components
        .map(component => Number(component.harvestDc))
        .filter(Number.isFinite);

      context.components = components;
      context.dc = dcs.length ? Math.min(...dcs) : getHarvestDC(cr);
      context.profileId = "kibbles-exact";
      context.harvestMode = "kibbles";
      return context;
    };

    applyKibblesContext();

    const finish = reason => {
      this.diagnosticHarvests.push({
        at: new Date().toISOString(), reason, mode: context.harvestMode,
        componentCount: context.components.length,
        matchedCount: context.components.filter(component => component.matched).length
      });
      this.diagnosticHarvests = this.diagnosticHarvests.slice(-20);
      return context;
    };

    // Drakkenheim is an enhancement path, never a dependency. A Drakkenheim
    // actor uses exact book components only when that content pack is both
    // configured and entitled. Otherwise it stays on the standard profile.
    const drakkenheimEnabled =
      this.contentPacks?.isEnabled?.("monsters-of-drakkenheim") ?? false;

    if (!drakkenheimEnabled) return finish("drakkenheim-pack-unavailable");

    try {
      let monsterActor = actor;
      let harvestData = await DrakkenheimMonsterDataService.inspectHarvestData(actor);
      if (!harvestData.harvestDocuments.length) {
        monsterActor = await DrakkenheimMonsterDataService.findMonsterActor(actor);
        if (!monsterActor) return finish("drakkenheim-monster-not-matched");
        harvestData = await DrakkenheimMonsterDataService.inspectHarvestData(monsterActor);
      }
      if (!harvestData.harvestDocuments.length) return finish("drakkenheim-harvest-data-missing");
      const matches = await DrakkenheimMaterialMatchService.matchHarvestComponents(monsterActor, harvestData);

      context.harvestMode = "drakkenheim";
      context.harvestRarity = harvestData.rarity ?? null;
      context.profileId = "monsters-of-drakkenheim-exact";
      context.specialItems =
        Array.isArray(harvestData.specialItems)
          ? harvestData.specialItems
          : [];
      context.components = matches.map((match, index) => {
        const materialId = match.item?.materialId ?? match.item?.id ?? null;
        const material = materialId ? this.materialRegistry.get(materialId) : null;
        return {
          id: `${token.document.uuid}::${index}::${materialId ?? "unmatched"}`,
          index,
          category: match.component?.category ?? "Unknown",
          componentName: match.component?.name ?? "Unknown",
          rarity: harvestData.rarity ?? null,
          matched: Boolean(match.matched && material),
          status: match.status ?? "unmatched",
          materialId,
          name: material?.name ?? match.item?.name ?? null,
          img: material?.img ?? match.item?.img ?? null
        };
      });
    } catch (error) {
      console.warn(`Morelord Craftworks | Drakkenheim harvest inspection failed for ${actor.name}.`, error);
      return finish("drakkenheim-inspection-failed");
    }

    return finish(context.components.some(component => !component.matched)
      ? "drakkenheim-components-unmatched" : "drakkenheim-resolved");
  }

  async start({
    creatureContexts = null,
    harvestActorsByUser = {},
    skipSkillChecks = false,
    harvestAllCreatures = false,
    rollMode = "creature"
  } = {}) {
    if (skipSkillChecks === true && !game.user.isGM) throw new Error("Only the GM can skip Harvest skill checks.");
    if (harvestAllCreatures === true && !game.user.isGM) throw Error('Only the GM can override the Drakkenheim harvest limit.');
    let creatures =
      Array.isArray(creatureContexts)
        ? foundry.utils.deepClone(creatureContexts)
        : null;

    if (!creatures) {
      const tokens =
        this.adapter.getDeadCreatureTokens();

      creatures = [];

      for (
        const token of tokens.filter(
          entry => entry.actor
        )
      ) {
        creatures.push(
          await this.buildCreatureContext(token)
        );
      }
    }

    if (!creatures.length) {
      throw new Error(
        "No dead creatures were found on the current scene."
      );
    }

    // Kibbles-style harvesting presents one shared randomized offering per
    // creature. Every successful participant receives the same choices and
    // may harvest from that offering independently. Drakkenheim components
    // remain exact, finite monster parts and are not changed here.
    for (const creature of creatures) {
      if (
        creature.harvestMode !== "drakkenheim"
        && creature.harvestMode !== "kibbles"
        && !Array.isArray(creature.sharedChoiceMaterialIds)
      ) {
        creature.sharedChoiceMaterialIds = this.#buildChoices(creature)
          .map(choice => choice.materialId)
          .filter(Boolean);
      }

      if (
        creature.harvestMode === "kibbles"
        && !Array.isArray(creature.sharedChoiceComponentIds)
      ) {
        creature.sharedChoiceComponentIds = (creature.components ?? [])
          .filter(component => component.matched && component.materialId)
          .map(component => component.id);
      }
    }

    const session = this.sessions.create({
      type: "harvest",
      sceneId: canvas.scene?.id ?? null,
      sceneName: canvas.scene?.name ?? null,
      creatures,
      participants: {},
      results: [],
      harvestActorsByUser: foundry.utils.deepClone(harvestActorsByUser ?? {}),
      harvestRolls: {},
      skipSkillChecks: skipSkillChecks === true,
      harvestAllCreatures: harvestAllCreatures === true,
      rollMode,
      participantProgress: {}
    });

    for (const [userId, actors] of Object.entries(session.harvestActorsByUser)) {
      for (const actorUuid of Array.isArray(actors) ? actors : [actors]) {
        for (const creature of session.creatures) {
          if (await this.hasHarvested(creature.tokenUuid, actorUuid)) {
            session.participants[harvestParticipantKey(actorUuid, creature.tokenUuid)] = {
              userId, actorUuid, creatureTokenUuid: creature.tokenUuid, status: "previously-harvested"
            };
            continue;
          }
          if (!session.skipSkillChecks) continue;
          await this.recordAttempt({ sessionId: session.id, userId, actorUuid, creatureTokenUuid: creature.tokenUuid });
        }
      }
    }
    return session;
  }

  getSkillOptions() {
    return HARVEST_SKILLS_DND5E;
  }

  async getHarvestRecord(tokenUuid, actorUuid) {
    const token = await fromUuid(tokenUuid);
    if (!token || !actorUuid) return null;
    const records = foundry.utils.deepClone(token.getFlag(MODULE_ID, HARVEST_FLAG) ?? {});
    return records[actorUuid] ?? null;
  }

  async hasHarvested(tokenUuid, actorUuid) {
    return Boolean(await this.getHarvestRecord(tokenUuid, actorUuid));
  }

  async #writeHarvestRecord(tokenUuid, actorUuid, record) {
    const token = await fromUuid(tokenUuid);
    if (!token) throw new Error("The harvested creature token could not be resolved.");

    const records = foundry.utils.deepClone(
      token.getFlag(MODULE_ID, HARVEST_FLAG) ?? {}
    );

    records[actorUuid] = {
      ...record,
      actorUuid,
      tokenUuid,
      resolvedAt: Date.now()
    };

    await token.setFlag(MODULE_ID, HARVEST_FLAG, records);
    return records[actorUuid];
  }

  async resetSceneHarvesting() {
    const tokens = this.adapter.getDeadCreatureTokens();
    await Promise.all(tokens.map(token => token.document.unsetFlag(MODULE_ID, HARVEST_FLAG)));
    return tokens.length;
  }

  getParticipant(sessionId, actorUuid, creatureTokenUuid) {
    const session = this.sessions.get(sessionId);
    return session?.participants?.[harvestParticipantKey(actorUuid, creatureTokenUuid)] ?? null;
  }

  #buildChoices(creature, total = null) {
    if (creature.harvestMode === "drakkenheim") {
      return (creature.components ?? [])
        .filter(
          component =>
            component.matched
            && component.materialId
        )
        .map(component => {
          const material =
            this.materialRegistry.get(
              component.materialId
            );

          return material
            ? {
                ...material,
                componentId: component.id,
                componentName:
                  component.componentName,
                category:
                  component.category
              }
            : null;
        })
        .filter(Boolean);
    }

    if (creature.harvestMode === "kibbles") {
      const allowedIds = new Set(
        creature.sharedChoiceComponentIds
        ?? (creature.components ?? []).map(component => component.id)
      );

      return (creature.components ?? [])
        .filter(component =>
          component.matched
          && component.materialId
          && allowedIds.has(component.id)
          && (
            total == null
            || component.harvestDc == null
            || Number(total) >= Number(component.harvestDc)
          )
        )
        .map(component => {
          const material = this.materialRegistry.get(component.materialId);
          return material ? {
            ...material,
            componentId: component.id,
            componentName: component.componentName ?? material.name,
            category: component.category ?? material.category ?? "Harvest Material",
            quantity: Number(component.quantity ?? 1),
            quantityFormula: component.quantityFormula ?? "1",
            harvestDc: component.harvestDc ?? null,
            harvestKind: component.harvestKind ?? null,
            sourceRoll: component.sourceRoll ?? null
          } : null;
        })
        .filter(Boolean);
    }

    const candidates =
      (creature.components ?? [])
        .filter(
          component =>
            component.matched
            && component.materialId
        )
        .map(component => ({
          materialId:
            component.materialId,
          weight:
            Number(component.weight ?? 1)
        }));

    const rareBias =
      Number(
        getSetting(
          SETTINGS.HARVEST_RARE_BIAS
        ) ?? 0
      );

    const weightedCandidates =
      this.#applyRarityBias(
        candidates,
        rareBias
      );

    const activePartySize = Math.max(
      1,
      (globalThis.MorelordCore?.users?.list() ?? game.users).filter(user => user.active && !user.isGM).length
    );

    const selectedCandidates = Array.isArray(creature.sharedChoiceMaterialIds)
      ? creature.sharedChoiceMaterialIds.map(materialId => ({ materialId }))
      : weightedDistinctSample(
          weightedCandidates,
          Math.max(
            getHarvestChoiceCount(),
            activePartySize
          )
        );

    return selectedCandidates
      .map(result => {
        const material =
          this.materialRegistry.get(
            result.materialId
          );

        if (!material) return null;

        const component =
          (creature.components ?? [])
            .find(
              entry =>
                entry.materialId ===
                result.materialId
            );

        return {
          ...material,
          componentId:
            component?.id ?? null,
          componentName:
            component?.componentName
            ?? material.name,
          category:
            component?.category
            ?? material.category
            ?? "Harvest Material",
          quantity: Number(component?.quantity ?? 1),
          quantityFormula: component?.quantityFormula ?? "1"
        };
      })
      .filter(Boolean);
  }

  #buildSuccessfulState({
    ignoreComponentDC = false,
    checkDC = null,
    creature,
    userId,
    actorUuid,
    skillId,
    total,
    naturalD20 = null
  }) {
    const choices =
      this.#buildChoices(creature, ignoreComponentDC ? null : total);

    if (!choices.length) {
      return {
        userId,
        actorUuid,
        creatureTokenUuid:
          creature.tokenUuid,
        skillId,
        status: "no-results",
        total,
        naturalD20
      };
    }

    const doubleClaimEnabled =
      Boolean(
        getSetting(
          SETTINGS.HARVEST_NAT20_DOUBLE_CLAIM
        )
      );

    const claimsAllowed = 1;

    return {
      userId,
      actorUuid,
      creatureTokenUuid:
        creature.tokenUuid,
      skillId,
      status: "awaiting-claim",
      total,
      naturalD20:
        Number(naturalD20) || null,
      claimsAllowed,
      claimsMade: 0,
      claimsRemaining: claimsAllowed,
      claimedComponentIds: [],
      claimedMaterialIds: [],
      claimedNames: [],
      choices: choices.map(choice => ({
        materialId:
          choice.materialId,
        name:
          choice.name,
        img:
          choice.img,
        rarity:
          choice.rarity,
        componentId:
          choice.componentId ?? null,
        componentName:
          choice.componentName
          ?? choice.name,
        category:
          choice.category ?? null,
        quantity: Number(choice.quantity ?? 1) + (doubleClaimEnabled && total != null
          && Number(total) >= Number(checkDC ?? choice.harvestDc ?? creature.dc) + 10 ? 1 : 0),
        quantityFormula: choice.quantityFormula ?? "1",
        harvestDc: choice.harvestDc ?? null,
        harvestKind: choice.harvestKind ?? null,
        sourceRoll: choice.sourceRoll ?? null
      }))
    };
  }

  async recordAttempt({
    sessionId,
    creatureTokenUuid,
    userId,
    actorUuid,
    skillId,
    total,
    naturalD20 = null
  }) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error("Harvest session not found.");
    if (session.status !== "open") throw new Error("This harvest session is no longer open.");
    if ((session.completedParticipantIds ?? []).includes(actorUuid)) throw new Error("This character has finished harvesting.");
    const permittedActors = session.harvestActorsByUser?.[userId] ?? [];
    if (!(Array.isArray(permittedActors) ? permittedActors : [permittedActors]).includes(actorUuid)) {
      throw new Error("This character is not part of the Harvest session.");
    }

    const creature = session.creatures.find(c => c.tokenUuid === creatureTokenUuid);
    if (!creature) throw new Error("Creature is not part of this harvest session.");

    const key = harvestParticipantKey(actorUuid, creature.tokenUuid);
    if (session.participants[key]?.status) throw new Error("This player has already attempted to harvest this creature.");

    if (session.skipSkillChecks === true) {
      const state = this.#buildSuccessfulState({ creature, userId, actorUuid, skillId: null, total: null });
      session.participants[key] = state;
      if (state.status === "no-results") {
        await this.#writeHarvestRecord(creatureTokenUuid, actorUuid, { status: state.status, skillId: null, total: null });
      }
      return state;
    }

    session.harvestRolls ??= {};
    const rollKey = session.rollMode === "creature" ? key : actorUuid;
    const priorRoll = session.harvestRolls[rollKey]
      ?? (session.rollMode === "creature" ? null :
        Object.values(session.participants).find(state => state.actorUuid === actorUuid && state.total != null && Number.isFinite(Number(state.total))));
    const numericTotal = Number(priorRoll?.total ?? total);
    if (!Number.isFinite(numericTotal) || (!priorRoll && total == null)) throw new Error("A valid Harvest roll is required.");
    if (priorRoll) {
      skillId = priorRoll.skillId;
      naturalD20 = priorRoll.naturalD20;
    }
    // Reserve the roll before asynchronous work so retries cannot reroll it.
    session.harvestRolls[rollKey] ??= { skillId, total: numericTotal, naturalD20 };
    const success = Number.isFinite(numericTotal) && numericTotal >= (session.rollMode === "session" ? getHarvestSessionDC(session) : creature.dc);
    if (!success) {
      session.participants[key] = {
        userId,
        actorUuid,
        creatureTokenUuid,
        skillId,
        status: "failed",
        total: numericTotal,
        naturalD20: Number(naturalD20) || null
      };

      await this.#writeHarvestRecord(creatureTokenUuid, actorUuid, {
        status: "failed",
        skillId,
        total: numericTotal
      });

      return session.participants[key];
    }

    const successState =
      this.#buildSuccessfulState({
        ignoreComponentDC: session.rollMode === "session",
        checkDC: session.rollMode === 'session' ? getHarvestSessionDC(session) : null,
        creature,
        userId,
        actorUuid,
        skillId,
        total: numericTotal,
        naturalD20
      });

    session.participants[key] =
      successState;

    if (
      successState.status ===
      "no-results"
    ) {
      await this.#writeHarvestRecord(
        creatureTokenUuid,
        actorUuid,
        {
          status: "no-results",
          skillId,
          total: numericTotal
        }
      );
    }

    return session.participants[key];
  }

  async recordBatchAttempt({ sessionId, userId, actorUuid, ...roll }) {
    const session = this.sessions.get(sessionId);
    if (!session || session.status !== "open") throw new Error("This harvest session is no longer open.");
    for (const creature of session.creatures) {
      if (this.getParticipant(sessionId, actorUuid, creature.tokenUuid)?.status) continue;
      if (await this.hasHarvested(creature.tokenUuid, actorUuid)) continue;
      // Recheck after the asynchronous token lookup to prevent duplicate resolution.
      if (this.getParticipant(sessionId, actorUuid, creature.tokenUuid)?.status) continue;
      await this.recordAttempt({ ...roll, sessionId, userId, actorUuid, creatureTokenUuid: creature.tokenUuid });
    }
    return session;
  }

  advance({ sessionId, userId, actorUuid, creatureTokenUuid, action }) {
    const session = this.sessions.get(sessionId);
    if (!session || session.status !== "open") throw new Error("This harvest session is no longer open.");
    const actors = session.harvestActorsByUser?.[userId] ?? [];
    if (!(Array.isArray(actors) ? actors : [actors]).includes(actorUuid)) throw new Error("This character is not part of the Harvest session.");
    if (!["next", "skip", "done", "pass"].includes(action)) throw new Error("Invalid Harvest action.");
    if ((session.completedParticipantIds ?? []).includes(actorUuid)) return session;
    session.participantProgress ??= {};
    const index = session.participantProgress[actorUuid] ?? 0;
    if (session.creatures[index]?.tokenUuid !== creatureTokenUuid) throw new Error("This Harvest page has already changed. Reopen the window.");
    if (action === 'pass') {
      if (index >= session.creatures.length - 1) throw Error('Use Done on the last creature.');
      const key = harvestParticipantKey(actorUuid, creatureTokenUuid);
      const state = session.participants[key];
      if (!state || state.status === 'awaiting-claim') session.participants[key] = {...state, userId, actorUuid, creatureTokenUuid, status: state?.claimsMade ? 'claimed' : 'skipped', claimsRemaining: 0};
      session.participantProgress[actorUuid] = index + 1;
    } else if (action === "next") {
      const state = this.getParticipant(sessionId, actorUuid, creatureTokenUuid);
      if (state?.status === "awaiting-claim" && (state.claimsMade > 0 || !(state.choices ?? []).some(choice => {
        const componentId = choice.componentId ?? `${creatureTokenUuid}::${choice.materialId}`;
        return !(state.claimedComponentIds ?? []).includes(componentId)
          && (session.creatures[index].harvestMode !== "drakkenheim" || !session.results.some(result => result.creatureTokenUuid === creatureTokenUuid && result.componentId === componentId));
      }))) {
        state.status = state.claimsMade ? "claimed" : "no-results";
        state.claimsRemaining = 0;
      }
      if (!state || ["pending", "awaiting-claim"].includes(state.status)) throw new Error("Resolve the current creature and claim its components before continuing.");
      if (index >= session.creatures.length - 1) throw new Error("Use Done on the last creature.");
      session.participantProgress[actorUuid] = index + 1;
    } else {
      if (action === "done" && index !== session.creatures.length - 1 && !(session.rollMode === "session" && session.harvestRolls?.[actorUuid]?.total < getHarvestSessionDC(session))) throw new Error("Use Skip Remaining to finish early.");
      for (const creature of session.creatures) {
        const key = harvestParticipantKey(actorUuid, creature.tokenUuid);
        const state = session.participants[key];
        if (!state || state.status === "awaiting-claim") {
          session.participants[key] = { ...state, userId, actorUuid, creatureTokenUuid: creature.tokenUuid,
            status: state?.claimsMade ? "claimed" : "skipped", claimsRemaining: 0 };
        }
      }
      session.completedParticipantIds = [...(session.completedParticipantIds ?? []), actorUuid];
    }
    return session;
  }

  async claim({
    sessionId,
    creatureTokenUuid,
    userId,
    actorUuid,
    materialId,
    componentId = null
  }) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error("Harvest session not found.");

    if (session.status !== "open" || (session.completedParticipantIds ?? []).includes(actorUuid)) throw new Error("This character cannot claim from this Harvest session.");

    const key = harvestParticipantKey(actorUuid, creatureTokenUuid);
    const state = session.participants?.[key];

    if (!state || state.userId !== userId || state.status !== "awaiting-claim") {
      throw new Error(
        "A successful harvest check is required before claiming."
      );
    }

    const choice = (state.choices ?? []).find(candidate =>
      componentId
        ? candidate.componentId === componentId
        : candidate.materialId === materialId
    );

    if (!choice) {
      throw new Error(
        "That component is not one of this player's harvest choices."
      );
    }

    const resolvedComponentId =
      choice.componentId
      ?? componentId
      ?? `${creatureTokenUuid}::${choice.materialId}`;

    const creature = session.creatures.find(
      entry => entry.tokenUuid === creatureTokenUuid
    );
    const isExclusiveComponent =
      creature?.harvestMode === "drakkenheim";
    const limitedDrakkenheim = isExclusiveComponent && !session.harvestAllCreatures;
    if (limitedDrakkenheim && session.results.some(result => result.actorUuid === actorUuid
      && session.creatures.find(entry => entry.tokenUuid === result.creatureTokenUuid)?.harvestMode === 'drakkenheim')) {
      throw new Error('This character has already chosen a Drakkenheim component this Harvest.');
    }

    if (
      (state.claimedComponentIds ?? [])
        .includes(resolvedComponentId)
    ) {
      throw new Error(
        "You have already claimed that component."
      );
    }

    const alreadyClaimed = isExclusiveComponent
      ? (session.results ?? []).find(result =>
          result.creatureTokenUuid === creatureTokenUuid
          && result.componentId === resolvedComponentId
        )
      : null;

    if (alreadyClaimed) {
      throw new Error(
        `${alreadyClaimed.componentName ?? alreadyClaimed.materialName ?? "That component"} `
        + `was already claimed by ${alreadyClaimed.actorName ?? alreadyClaimed.userName ?? "another player"}.`
      );
    }

    const actor = await fromUuid(state.actorUuid);
    if (!actor) {
      throw new Error(
        "The harvesting character could not be resolved."
      );
    }

    const material = this.materialRegistry.get(choice.materialId);
    if (!material) {
      throw new Error(
        "The selected Craftworks material could not be resolved."
      );
    }

    const recipient =
      await this.materialService.getRecipient(
        actor,
        { preferParty: true }
      );

    if (!recipient) {
      throw new Error(
        "No recipient Actor is available for this Harvest claim."
      );
    }

    const user = game.users.get(userId);

    // Lookups above may yield to another claim or the character's Done action.
    if (state.status !== "awaiting-claim" || (session.completedParticipantIds ?? []).includes(actorUuid)
      || (state.claimedComponentIds ?? []).includes(resolvedComponentId)
      || (isExclusiveComponent && session.results.some(result => result.creatureTokenUuid === creatureTokenUuid && result.componentId === resolvedComponentId))
      || (limitedDrakkenheim && session.results.some(result => result.actorUuid === actorUuid
        && session.creatures.find(entry => entry.tokenUuid === result.creatureTokenUuid)?.harvestMode === 'drakkenheim'))) {
      throw new Error("That component is no longer available to this character.");
    }

    state.claimedComponentIds = [
      ...(state.claimedComponentIds ?? []),
      resolvedComponentId
    ];

    state.claimedMaterialIds = [
      ...(state.claimedMaterialIds ?? []),
      choice.materialId
    ];

    state.claimedNames = [
      ...(state.claimedNames ?? []),
      material.name
    ];

    state.claimsMade =
      Number(state.claimsMade ?? 0) + 1;

    const availableUnclaimedChoices =
      (state.choices ?? []).filter(candidate => {
        const id =
          candidate.componentId
          ?? `${creatureTokenUuid}::${candidate.materialId}`;

        if (
          (state.claimedComponentIds ?? [])
            .includes(id)
        ) {
          return false;
        }

        return !isExclusiveComponent
          || !(session.results ?? []).some(result =>
            result.creatureTokenUuid === creatureTokenUuid
            && result.componentId === id
          );
      });

    const targetClaims =
      Math.max(
        1,
        Number(state.claimsAllowed ?? 1)
      );

    const mayClaimAgain =
      state.claimsMade < targetClaims
      && availableUnclaimedChoices.length > 0;

    state.claimsRemaining = mayClaimAgain
      ? targetClaims - state.claimsMade
      : 0;

    state.status = mayClaimAgain
      ? "awaiting-claim"
      : "claimed";

    state.claimedMaterialId = choice.materialId;
    state.claimedComponentId = resolvedComponentId;
    state.claimedName = material.name;
    state.recipientUuid = recipient.uuid;
    state.recipientName = recipient.name;



    const result = {
      id:
        `${creatureTokenUuid}::${resolvedComponentId}::${Date.now()}`,
      claimedAt: Date.now(),
      userId,
      userName: user?.name ?? null,
      actorUuid: actor.uuid,
      actorName: actor.name,
      recipientUuid: recipient.uuid,
      recipientName: recipient.name,
      creatureTokenUuid,
      creatureName: creature?.name ?? "Unknown Creature",
      componentId: resolvedComponentId,
      componentName:
        choice.componentName
        ?? material.name,
      category:
        choice.category
        ?? material.category
        ?? null,
      materialId: choice.materialId,
      materialName: material.name,
      materialImg: material.img ?? null,
      rarity:
        choice.rarity
        ?? material.rarity
        ?? creature?.harvestRarity
        ?? null,
      quantity: Number(choice.quantity ?? 1),
      quantityFormula: choice.quantityFormula ?? "1",
      harvestDc: choice.harvestDc ?? null,
      harvestKind: choice.harvestKind ?? null,
      sourceRoll: choice.sourceRoll ?? null,
      rollTotal: state.total,
      skillId: state.skillId,
      itemUuid: null,
      sourceItemUuid: material.uuid,
      awarded: false,
      awardedAt: null
    };

    // Reserve the finite component before writing flags, which can yield to another player.
    session.results.push(result);
    if (limitedDrakkenheim) {
      for (const other of session.creatures.filter(entry => entry.harvestMode === 'drakkenheim' && entry.tokenUuid !== creatureTokenUuid)) {
        const otherKey = harvestParticipantKey(actorUuid, other.tokenUuid);
        const entry = session.participants[otherKey];
        if (!entry || entry.status === 'awaiting-claim') session.participants[otherKey] = {
          ...entry, userId, actorUuid, creatureTokenUuid: other.tokenUuid, status: 'skipped', claimsRemaining: 0
        };
      }
    }

    await this.#writeHarvestRecord(creatureTokenUuid, actor.uuid, {
      status: state.status,
      skillId: state.skillId,
      total: state.total,
      naturalD20: state.naturalD20 ?? null,
      claimsAllowed: targetClaims,
      claimsMade: state.claimsMade,
      claimedMaterialIds: state.claimedMaterialIds,
      claimedComponentIds: state.claimedComponentIds,
      claimedNames: state.claimedNames,
      materialId: choice.materialId,
      componentId: resolvedComponentId,
      claimedName: state.claimedName,
      recipientUuid: recipient.uuid,
      recipientName: recipient.name,
      itemUuid: null,
      sourceItemUuid: material.uuid,
      awarded: false
    });

    return {
      state,
      result,
      session
    };
  }

  async releaseClaims(sessionId, userId, actorUuid = null) {
    const session = this.sessions.get(sessionId);
    if (!session || session.status !== "open") throw new Error("Harvest session not found.");

    session.results = (session.results ?? []).filter(result =>
      actorUuid ? result.actorUuid !== actorUuid : result.userId !== userId
    );
    session.completedParticipantIds = (session.completedParticipantIds ?? []).filter(id =>
      actorUuid ? id !== actorUuid : !id.startsWith(`${userId}:`)
    );

    for (const [key, state] of Object.entries(session.participants ?? {})) {
      if (actorUuid ? state?.actorUuid !== actorUuid : state?.userId !== userId) continue;
      state.claimedComponentIds = [];
      state.claimedMaterialIds = [];
      state.claimedNames = [];
      state.claimsMade = 0;
      state.claimsRemaining = Math.max(1, Number(state.claimsAllowed ?? 1));
      state.claimedMaterialId = null;
      state.claimedComponentId = null;
      state.claimedName = null;
      state.recipientUuid = null;
      state.recipientName = null;
      if (state.choices?.length) state.status = "awaiting-claim";

      const token = await fromUuid(state.creatureTokenUuid);
      if (token && state.actorUuid) {
        const records = foundry.utils.deepClone(token.getFlag(MODULE_ID, HARVEST_FLAG) ?? {});
        delete records[state.actorUuid];
        if (Object.keys(records).length) await token.setFlag(MODULE_ID, HARVEST_FLAG, records);
        else await token.unsetFlag(MODULE_ID, HARVEST_FLAG);
      }
    }

    return session;
  }

  async updatePlayerCompletions(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error("Harvest session not found.");
    if (["creature", "session"].includes(session.rollMode)) return []; // Completion is explicitly acknowledged with Done or Skip Remaining.

    const participants = new Map(
      Object.values(session.participants ?? {})
        .filter(state => state?.userId && state?.actorUuid)
        .map(state => [state.actorUuid, { userId: state.userId, actorUuid: state.actorUuid }])
    );
    const completedParticipantIds = new Set(session.completedParticipantIds ?? []);
    const completed = [];

    for (const { userId, actorUuid } of participants.values()) {
      if (completedParticipantIds.has(actorUuid)) continue;

      let isComplete = true;
      for (const creature of session.creatures ?? []) {
        const state = session.participants?.[harvestParticipantKey(actorUuid, creature.tokenUuid)];
        if (!state?.status) {
          isComplete = false;
          break;
        }

        if (state.status === "awaiting-claim") {
          const hasAvailableChoice = (state.choices ?? []).some(choice => {
            const componentId = choice.componentId
              ?? `${creature.tokenUuid}::${choice.materialId}`;
            if ((state.claimedComponentIds ?? []).includes(componentId)) return false;
            return creature.harvestMode !== "drakkenheim"
              || !(session.results ?? []).some(result =>
                result.creatureTokenUuid === creature.tokenUuid
                && result.componentId === componentId
              );
          });

          if (hasAvailableChoice) {
            isComplete = false;
            break;
          }

          state.status = Number(state.claimsMade ?? 0) > 0
            ? "claimed"
            : "no-results";
          state.claimsRemaining = 0;
          await this.#writeHarvestRecord(creature.tokenUuid, state.actorUuid, {
            status: state.status,
            skillId: state.skillId,
            total: state.total,
            naturalD20: state.naturalD20 ?? null
          });
        }

        if (!["failed", "no-results", "claimed"].includes(state.status)) {
          isComplete = false;
          break;
        }
      }

      if (!isComplete) continue;
      completedParticipantIds.add(actorUuid);
      completed.push({
        userId,
        actorUuid,
        userName: game.users.get(userId)?.name ?? "A player"
      });
    }

    session.completedParticipantIds = [...completedParticipantIds];
    return completed;
  }

  #applyRarityBias(entries, bias) {
    const rank = {
      common: 0,
      uncommon: 0.35,
      rare: 0.7,
      veryrare: 0.9,
      legendary: 1
    };

    return entries.map(entry => {
      const material = this.materialRegistry.get(entry.materialId);
      const rarity = String(material?.rarity ?? "common")
        .toLowerCase()
        .replace(/[^a-z]/g, "");
      const rarityScale = rank[rarity] ?? 0;
      const multiplier = Math.max(0.05, 1 + (Number(bias ?? 0) / 100) * rarityScale);

      return {
        ...entry,
        weight: Number(entry.weight ?? 0) * multiplier
      };
    });
  }

  async finalize(sessionId) {
    const session =
      this.sessions.get(sessionId);

    if (!session) {
      throw new Error(
        "Harvest session not found."
      );
    }

    if (
      session.status === "complete"
      && session.awardsFinalized === true
    ) {
      return session;
    }

    session.status = "finalizing";

    // Award each reserved claim exactly once. The awarded flag lives on the
    // authoritative session result so retrying Finalize after an interruption
    // cannot duplicate items already delivered.
    for (const result of session.results ?? []) {
      if (result.awarded === true) {
        continue;
      }

      const actor =
        result.actorUuid
          ? await fromUuid(result.actorUuid)
          : null;

      if (!actor) {
        session.status = "open";
        throw new Error(
          `Could not resolve harvesting actor for ${
            result.componentName
            ?? result.materialName
            ?? "a claimed component"
          }.`
        );
      }

      const material =
        this.materialRegistry.get(
          result.materialId
        );

      if (!material) {
        session.status = "open";
        throw new Error(
          `Could not resolve Craftworks material '${
            result.materialId
          }' while finalizing Harvest.`
        );
      }

      const resolved =
        await this.materialService.award(
          actor,
          result.materialId,
          Number(result.quantity ?? 1),
          {
            postChatCard: false,
            preferPartyRecipient: true
          }
        );

      result.recipientUuid =
        resolved.recipient.uuid;
      result.recipientName =
        resolved.recipient.name;
      result.itemUuid =
        resolved.item.uuid;
      result.awarded = true;
      result.awardedAt = Date.now();

      const stateKey = harvestParticipantKey(result.actorUuid, result.creatureTokenUuid);

      const state =
        session.participants?.[stateKey];

      if (state) {
        state.recipientUuid =
          resolved.recipient.uuid;
        state.recipientName =
          resolved.recipient.name;
      }

      await this.#writeHarvestRecord(
        result.creatureTokenUuid,
        actor.uuid,
        {
          status:
            state?.status ?? "claimed",
          skillId:
            result.skillId ?? null,
          total:
            result.rollTotal ?? null,
          naturalD20:
            state?.naturalD20 ?? null,
          claimsAllowed:
            state?.claimsAllowed ?? 1,
          claimsMade:
            state?.claimsMade ?? 1,
          claimedMaterialIds:
            state?.claimedMaterialIds
            ?? [result.materialId],
          claimedComponentIds:
            state?.claimedComponentIds
            ?? [result.componentId],
          claimedNames:
            state?.claimedNames
            ?? [result.materialName],
          materialId:
            result.materialId,
          componentId:
            result.componentId,
          claimedName:
            result.materialName,
          recipientUuid:
            resolved.recipient.uuid,
          recipientName:
            resolved.recipient.name,
          itemUuid:
            resolved.item.uuid,
          sourceItemUuid:
            material.uuid,
          awarded: true
        }
      );
    }

    const byRecipient =
      new Map();

    for (const result of session.results ?? []) {
      if (
        result.awarded !== true
        || !result.recipientUuid
      ) {
        continue;
      }

      if (
        !byRecipient.has(
          result.recipientUuid
        )
      ) {
        byRecipient.set(
          result.recipientUuid,
          {
            recipientUuid:
              result.recipientUuid,
            items: []
          }
        );
      }

      byRecipient
        .get(result.recipientUuid)
        .items.push({
          uuid:
            result.sourceItemUuid
            ?? result.itemUuid
            ?? null,
          name:
            result.materialName
            ?? result.componentName
            ?? "Harvested Component",
          img:
            result.materialImg
            ?? null,
          rarity:
            result.rarity
            ?? null,
          quantity: Number(result.quantity ?? 1)
        });
    }

    const postedRecipients =
      new Set(
        session.awardCardRecipientUuids
        ?? []
      );

    for (const group of byRecipient.values()) {
      if (
        postedRecipients.has(
          group.recipientUuid
        )
      ) {
        continue;
      }

      const recipient =
        await fromUuid(
          group.recipientUuid
        );

      if (!recipient) {
        continue;
      }

      const aggregated =
        new Map();

      for (const item of group.items) {
        const key =
          item.uuid
          ?? `${item.name}::${
            item.rarity ?? ""
          }`;

        if (!aggregated.has(key)) {
          aggregated.set(
            key,
            { ...item }
          );
          continue;
        }

        aggregated.get(key).quantity +=
          Number(item.quantity ?? 1);
      }

      await AwardChatCardService.post({
        recipient,
        items:
          [...aggregated.values()],
        title:
          "Harvested Items Received",
        subtitle:
          session.sceneName
            ? `Harvest from ${session.sceneName}`
            : "Harvest Complete"
      });

      postedRecipients.add(
        group.recipientUuid
      );

      session.awardCardRecipientUuids =
        [...postedRecipients];
    }

    session.status = "complete";
    session.completedAt = Date.now();
    session.awardsFinalized = true;
    session.awardCardsPosted = true;

    return session;
  }

}
