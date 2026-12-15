import { GATHER_SKILLS_DND5E, MODULE_ID } from "../constants.mjs";
import { SETTINGS, getSetting } from "../core/settings.mjs";
import { getGatherProfiles, getGatherDC, getGatherProfile } from "./gather-profiles.mjs";
import { randomInt, weightedPick } from "./random-choice.mjs";

const GATHER_FLAG = "gatheredActors";

export class GatherService {
  constructor({ adapter, materialRegistry, materialService, sessions, contentPacks = null }) {
    this.adapter = adapter;
    this.materialRegistry = materialRegistry;
    this.materialService = materialService;
    this.sessions = sessions;
    this.contentPacks = contentPacks;
    this.attempts = new Map();
    this.finalizations = new Map();
  }

  getProfiles() {
    return getGatherProfiles({
      activePackIds: this.#activeGatherPackIds()
    }).map(profile => ({
      id: profile.id,
      name: profile.name,
      dc: getGatherDC(profile)
    }));
  }

  getSkillOptions() {
    return GATHER_SKILLS_DND5E;
  }

  getSceneGatherRecords(sceneId = canvas.scene?.id) {
    const scene = game.scenes.get(sceneId);
    return foundry.utils.deepClone(scene?.getFlag(MODULE_ID, GATHER_FLAG) ?? {});
  }

  getGatherRecord(sceneId, actorUuid) {
    if (!sceneId || !actorUuid) return null;
    return this.getSceneGatherRecords(sceneId)[actorUuid] ?? null;
  }

  hasGathered(sceneId, actorUuid) {
    return Boolean(this.getGatherRecord(sceneId, actorUuid));
  }

  async resetScene(sceneId = canvas.scene?.id) {
    const scene = game.scenes.get(sceneId);
    if (!scene) throw new Error("The current scene could not be resolved.");
    await scene.unsetFlag(MODULE_ID, GATHER_FLAG);
    return true;
  }

  start(profileId, { gatherActorsByUser = {} } = {}) {
    const profile = getGatherProfile(profileId, {
      activePackIds: this.#activeGatherPackIds()
    });
    if (!profile) {
      throw new Error(
        "Choose a gathering terrain supplied by an active Craftworks Content Pack."
      );
    }

    const scene = canvas.scene;
    if (!scene) throw new Error("Gathering requires an active scene.");

    return this.sessions.create({
      type: "gather",
      sceneId: scene.id,
      sceneUuid: scene.uuid,
      sceneName: scene.name,
      terrain: {
        id: profile.id,
        name: profile.name,
        dc: getGatherDC(profile)
      },
      gatherActorsByUser: foundry.utils.deepClone(gatherActorsByUser),
      participants: {},
      results: []
    });
  }

  decline({ sessionId, userId, actorUuid = null }) {
    const session = this.#requireOpen(sessionId);
    if (this.attempts.has(`${sessionId}:${actorUuid}`)) throw new Error('This gathering check is still resolving.');
    const permittedActors = session.gatherActorsByUser?.[userId] ?? [];
    if (!(Array.isArray(permittedActors) ? permittedActors : [permittedActors]).includes(actorUuid)) {
      throw new Error("This character is not part of the Gathering session.");
    }
    if (session.participants[actorUuid]?.status) {
      throw new Error("This gathering opportunity is already resolved for that player.");
    }

    const state = {
      userId,
      actorUuid,
      status: "declined"
    };
    session.participants[actorUuid] = state;
    return state;
  }

  attempt(data) {
    const key = `${data.sessionId}:${data.actorUuid}`;
    if (this.attempts.has(key)) return this.attempts.get(key);
    const pending = this.#attempt(data).finally(() => this.attempts.delete(key));
    this.attempts.set(key, pending);
    return pending;
  }

  async #attempt({ sessionId, userId, actorUuid, skillId, total }) {
    const session = this.#requireOpen(sessionId);
    const permittedActors = session.gatherActorsByUser?.[userId] ?? [];
    if (!(Array.isArray(permittedActors) ? permittedActors : [permittedActors]).includes(actorUuid)) {
      throw new Error("This character is not part of the Gathering session.");
    }
    if (session.participants[actorUuid]?.status) {
      throw new Error("This gathering opportunity is already resolved for that player.");
    }

    const numericTotal = Number(total);
    const success = Number.isFinite(numericTotal) && numericTotal >= session.terrain.dc;

    if (!success) {
      const failed = {
        userId,
        actorUuid,
        skillId,
        total: numericTotal,
        status: "failed"
      };
      session.participants[actorUuid] = failed;
      await this.#recordGatherAttempt(session, failed);
      return failed;
    }

    const profile = getGatherProfile(session.terrain.id, {
      activePackIds: this.#activeGatherPackIds()
    });

    if (!profile) {
      throw new Error(
        "The Content Pack that supplied this gathering terrain is no longer active."
      );
    }

    const candidates = (profile.results ?? [])
      .filter(result => this.materialRegistry.get(result.materialId));

    const rareBias = Number(getSetting(SETTINGS.GATHER_RARE_BIAS) ?? 0);
    const biased = this.#applyRarityBias(candidates, rareBias);
    const gatherer = await fromUuid(actorUuid);
    const result = weightedPick(this.materialDemand?.prioritize(biased, gatherer ? [gatherer] : []) ?? biased);
    if (!result) {
      throw new Error("No installed Craftworks materials are available for this terrain.");
    }

    const baseQuantity = randomInt(result.min, result.max);
    const quantityMultiplier = Math.max(
      0.25,
      Number(getSetting(SETTINGS.GATHER_QUANTITY_MULTIPLIER) ?? 1)
    );
    const quantity = Math.max(1, Math.round(baseQuantity * quantityMultiplier))
      + (numericTotal >= Number(session.terrain.dc) + 10 ? 1 : 0);
    const actor = await fromUuid(actorUuid);
    if (!actor) throw new Error("The gathering character could not be resolved.");

    const material = this.materialRegistry.get(result.materialId);

    const state = {
      userId,
      actorUuid,
      skillId,
      total: numericTotal,
      status: "succeeded",
      result: {
        materialId: result.materialId,
        name: material?.name ?? result.materialId,
        img: material?.img ?? "",
        quantity,
        actorUuid,
        sourceItemUuid: material?.uuid ?? null
      }
    };

    session.participants[actorUuid] = state;
    session.results.push(state.result);
    await this.#recordGatherAttempt(session, state);
    return state;
  }

  finalize(sessionId) {
    if (this.finalizations.has(sessionId)) return this.finalizations.get(sessionId);
    const pending = this.#finalize(sessionId).finally(() => this.finalizations.delete(sessionId));
    this.finalizations.set(sessionId, pending);
    return pending;
  }

  async #finalize(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error("Gathering session not found.");
    if (session.status === 'cancelled') throw Error('This gathering session was cancelled.');
    if (session.status === 'complete' && session.summaryPosted) return session;
    session.status = 'finalizing';
    try {
      await Promise.all([...this.attempts].filter(([key]) => key.startsWith(`${sessionId}:`)).map(([, pending]) => pending));
      for (const result of session.results) {
        if (result.awarded) continue;
        const actor = await fromUuid(result.actorUuid);
        if (!actor) throw new Error('The gathering character could not be resolved.');
        const {item, recipient} = await this.materialService.award(actor, result.materialId, result.quantity, {postChatCard: false, preferPartyRecipient: true});
        Object.assign(result, {awarded: true, itemUuid: item.uuid, recipientUuid: recipient.uuid, recipientName: recipient.name});
      }
      if (!session.summaryPosted) {
        const escape = value => foundry.utils.escapeHTML(String(value ?? ''));
        const items = new Map();
        for (const result of session.results) {
          const key = `${result.recipientUuid}:${result.materialId}`;
          const row = items.get(key) ?? {uuid: result.sourceItemUuid ?? result.itemUuid, name: `${result.name} — ${result.recipientName}`, img: result.img, quantity: 0};
          row.quantity += result.quantity;
          items.set(key, row);
        }
        const actors = [...new Set(Object.values(session.gatherActorsByUser).flat())];
        const results = await Promise.all(actors.map(async uuid => {
          const actor = await fromUuid(uuid), state = session.participants[uuid];
          const status = state ? `${state.status}${Number.isFinite(state.total) ? ` · ${state.total} vs DC ${session.terrain.dc}` : ''}` : 'Not rolled';
          return `<div><dt>${escape(actor?.name ?? uuid)}</dt><dd>${escape(status)}</dd></div>`;
        }));
        const content = globalThis.MorelordCore.ui.itemCard({title: 'Gathering Results', icon: 'fa-solid fa-seedling', subtitle: session.terrain.name, items: [...items.values()]})
          + `<section class="ml-chat-card"><dl class="ml-data-list">${results.join('')}</dl></section>`;
        if (![...(game.messages ?? [])].some(message => message.getFlag?.(MODULE_ID, 'gatherSessionId') === session.id)) {
          await ChatMessage.create({content, speaker: ChatMessage.getSpeaker(), flags: {[MODULE_ID]: {gatherSessionId: session.id}}});
        }
        session.summaryPosted = true;
      }
      session.status = 'complete';
      session.completedAt = Date.now();
      return session;
    } catch (error) { session.status = 'open'; throw error; }
  }

  async #recordGatherAttempt(session, state) {
    const scene = game.scenes.get(session.sceneId);
    if (!scene) throw new Error("The gathering scene could not be resolved.");

    const records = this.getSceneGatherRecords(session.sceneId);
    records[state.actorUuid] = {
      actorUuid: state.actorUuid,
      userId: state.userId,
      terrain: session.terrain.id,
      terrainName: session.terrain.name,
      status: state.status,
      total: state.total,
      gatheredAt: Date.now()
    };

    await scene.setFlag(MODULE_ID, GATHER_FLAG, records);
  }

  #activeGatherPackIds() {
    return this.contentPacks
      ?.enabled({ capability: "gathering" })
      .map(pack => pack.id)
      ?? null;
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

  #requireOpen(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error("Gathering session not found.");
    if (session.status !== "open") throw new Error("This gathering session is no longer open.");
    return session;
  }
}
