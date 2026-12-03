import { MODULE_TITLE } from "../constants.mjs";

import { ScrollPreservingApplicationMixin } from "./scroll-preserving-application-mixin.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class GatherPlayerApp extends ScrollPreservingApplicationMixin(
  HandlebarsApplicationMixin(ApplicationV2)
) {
  constructor(craftworks, session, actorUuid, options = {}) {
    const actorName = game.actors.find(actor => actor.uuid === actorUuid)?.name;
    super({
      ...options,
      id: `morelord-craftworks-gather-player-${actorUuid?.split(".").pop() ?? game.user.id}`,
      window: { ...options.window, title: actorName ? `${MODULE_TITLE} — Gathering — ${actorName}` : `${MODULE_TITLE} — Gathering` }
    });
    this.craftworks = craftworks;
    this.session = session;
    this.actorUuid = actorUuid;
    this.participantUserId = game.user.isGM
      ? Object.entries(session.gatherActorsByUser ?? {}).find(([, actors]) => (Array.isArray(actors) ? actors : [actors]).includes(actorUuid))?.[0] ?? game.user.id
      : game.user.id;
    this.gatherState = session.participants?.[actorUuid] ?? null;
  }

  #sendToGm(type, data) {
    return this.craftworks.socket.executeAsGm(type, data, { gmUserId: this.session.gmUserId });
  }

  static DEFAULT_OPTIONS = {
    id: "morelord-craftworks-gather-player",
    classes: ["ml-window", "ml-craftworks-module", "ml-craftworks-window"],
    position: { width: 680, height: "auto" },
    window: { title: `${MODULE_TITLE} — Gathering`, resizable: true }
  };

  static PARTS = {
    content: { template: "modules/morelord-craftworks/templates/gather-player.hbs" }
  };

  setState(state) {
    this.gatherState = state;
    return this.render();
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = await fromUuid(this.actorUuid);
    const priorGather = actor
      ? this.craftworks.gather.getGatherRecord(this.session.sceneId, actor.uuid)
      : null;

    return foundry.utils.mergeObject(context, {
      session: this.session,
      actor: actor ? { name: actor.name, img: actor.img, uuid: actor.uuid } : null,
      skills: this.craftworks.gather.getSkillOptions().map(skill => this.#describeSkill(actor, skill)),
      state: this.gatherState,
      alreadyGathered: Boolean(priorGather),
      priorGather
    }, { inplace: false });
  }

  #describeSkill(actor, skill) {
    const value = Number(actor?.system?.skills?.[skill.id]?.total ?? actor?.system?.skills?.[skill.id]?.mod ?? 0);
    return { ...skill, modifier: value, modifierLabel: value >= 0 ? `+${value}` : String(value) };
  }

  async _onRender(context, options) {
    await super._onRender(context, options);

    this.element.querySelectorAll("[data-action='roll']")
      .forEach(button => button.addEventListener("click", event => this.#roll(event)));

    this.element.querySelector("[data-action='decline']")
      ?.addEventListener("click", event => this.#decline(event));

    this.element.querySelector("[data-action='close']")
      ?.addEventListener("click", () => this.close());
  }

  async #roll(event) {
    const button = event.currentTarget;
    const actor = await fromUuid(this.actorUuid);
    if (!actor) return ui.notifications.error("Select a token you own or configure a user character first.");

    button.disabled = true;
    try {
      const skillId = button.dataset.skill;
      const roll = await this.craftworks.adapter.rollSkill(actor, skillId, {
        dc: this.session.terrain.dc,
        create: false,
        flavor: `Gather in ${this.session.terrain.name} — DC ${this.session.terrain.dc}`
      });

      if (roll?.cancelled) {
        button.disabled = false;
        return;
      }

      await this.#sendToGm("gather.attempt", {
        sessionId: this.session.id,
        userId: this.participantUserId,
        actorUuid: actor.uuid,
        skillId,
        total: roll.total
      });
    } catch (err) {
      ui.notifications.error(err.message);
      button.disabled = false;
    }
  }

  async #decline(event) {
    event.currentTarget.disabled = true;
    const actor = await fromUuid(this.actorUuid);
    await this.#sendToGm("gather.decline", {
      sessionId: this.session.id,
      userId: this.participantUserId,
      actorUuid: actor?.uuid ?? null
    });
  }
}
