import { setDisabled } from "../../../morelord-core/scripts/ui/disabled-reason.js";
import { combinedCraftingInventory } from "../crafting/group-membership.mjs";
import { MODULE_TITLE } from "../constants.mjs";
import { materialTagsSatisfy } from "../materials/material-match-utils.mjs";
import { getHarvestSessionDC } from "../acquisition/harvest-rules.mjs";
import { harvestParticipantKey } from "../acquisition/harvest-participants.mjs";

import { ScrollPreservingApplicationMixin } from "./scroll-preserving-application-mixin.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class HarvestPlayerApp extends ScrollPreservingApplicationMixin(
  HandlebarsApplicationMixin(ApplicationV2)
) {
  constructor(craftworks, session, actorUuid, options = {}) {
    const actorName = game.actors.find(actor => actor.uuid === actorUuid)?.name;
    super({
      ...options,
      id: `morelord-craftworks-harvest-player-${actorUuid?.split(".").pop() ?? game.user.id}`,
      window: {
        ...options.window,
        title: actorName ? `${MODULE_TITLE} — Harvest — ${actorName}` : `${MODULE_TITLE} — Harvest`
      }
    });
    this.craftworks = craftworks;
    this.session = session;
    this.actorUuid = actorUuid;
    this.participantUserId = game.user.isGM
      ? Object.entries(session.harvestActorsByUser ?? {}).find(([, actors]) => (Array.isArray(actors) ? actors : [actors]).includes(actorUuid))?.[0] ?? game.user.id
      : game.user.id;
    this.states = {};
    this.focusedCreatureTokenUuid = null;
    this.collapsedCreatures = new Set();
    this.selectedHarvestSkill = session.harvestRolls?.[actorUuid]?.skillId ?? "";
    this.recipeMatchesByMaterial = new Map();

    // Hydrate authoritative results when reopening an existing session.
    this.harvestRoll = session.harvestRolls?.[actorUuid] ?? null;
    this.rolling = false;
    this.pendingCreatureRolls = {};
    this.navigating = false;
    for (const creature of session?.creatures ?? []) {
      const state =
        session.participants?.[
          harvestParticipantKey(this.actorUuid, creature.tokenUuid)
        ]
        ?? null;

      if (!state) continue;

      this.states[creature.tokenUuid] =
        foundry.utils.deepClone(state);

    }
  }

  #sendToGm(type, data) {
    return this.craftworks.socket.executeAsGm(type, data, { gmUserId: this.session.gmUserId });
  }

  static DEFAULT_OPTIONS = {
    id: "morelord-craftworks-harvest-player",
    classes: ["ml-window", "ml-craftworks-module", "ml-craftworks-window", "ml-craftworks", "ml-craftworks-harvest-modern"],
    position: {
      width: 960,
      height: 800
    },
    window: {
      title: `${MODULE_TITLE} — Harvest`,
      resizable: true
    }
  };

  static PARTS = {
    content: {
      template: "modules/morelord-craftworks/templates/harvest-player.hbs"
    }
  };

  async setSession(session, { preserveFocus = false } = {}) {
    this.session = session;
    this.harvestRoll ??= session.harvestRolls?.[this.actorUuid] ?? null;

    // Keep local per-creature state synchronized with the authoritative
    // session sent by the GM.
    for (const creature of session?.creatures ?? []) {
      const state =
        session.participants?.[
          harvestParticipantKey(this.actorUuid, creature.tokenUuid)
        ]
        ?? null;

      if (!state) continue;

      this.states[creature.tokenUuid] =
        foundry.utils.deepClone(state);

      // A creature must remain expanded while the player still has something
      // to do. Only collapse it after that player's claim sequence is complete.
      if (state.status === "awaiting-claim") {
        this.collapsedCreatures.delete(
          creature.tokenUuid
        );
      }
    }

    if (!preserveFocus) {
      this.focusedCreatureTokenUuid = null;
    }

    await this.render();

    return this;
  }

  async setState(creatureTokenUuid, state) {
    this.states[creatureTokenUuid] =
      foundry.utils.deepClone(state);

    this.focusedCreatureTokenUuid =
      creatureTokenUuid;

    // Successful checks must leave the creature open so the player can claim.
    if (state?.status === "awaiting-claim") {
      this.collapsedCreatures.delete(
        creatureTokenUuid
      );
    }

    await this.render();
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = await this.#getHarvestActor();

    // Every Harvest window is bound to one participating character. Recipe
    // highlights must use that character's own Craft list rather than the
    // client's global Crafter selection, which may belong to another window.
    const markedRecipes = actor
      ? this.craftworks.markedRecipes
          .list(actor)
          .map(recipeId =>
            this.craftworks.recipes.get(recipeId, {
              includeDisabled: true
            })
          )
          .filter(Boolean)
      : [];

    const quantities = new Map();
    for (const item of combinedCraftingInventory(actor)?.items ?? []) {
      const materialId = item.flags?.["morelord-craftworks"]?.materialId;
      if (!materialId) continue;
      quantities.set(materialId, (quantities.get(materialId) ?? 0) + Math.max(0, Number(item.system?.quantity ?? 1)));
    }
    this.recipeMatchesByMaterial = new Map();
    const recipeUsageFor = material => {
      const recipes = markedRecipes
        .map(recipe => ({ recipe, required: this.#recipeMaterialRequired(recipe, material) * (this.craftworks.markedRecipes.quantity?.(actor, recipe.id) ?? 1) }))
        .filter(({ required }) => required > 0)
        .map(({ recipe, required }) => ({
          available: quantities.get(material.materialId) ?? 0,
          required,
          id: recipe.id,
          name: recipe.name,
          category: recipe.category ?? null,
          tool: recipe.craft?.tool ?? null
        }));

      if (material?.materialId) {
        this.recipeMatchesByMaterial.set(material.materialId, recipes);
      }

      return {
        matchingRecipes: recipes,
        visibleRecipes: recipes.slice(0, 4),
        hasMoreRecipes: recipes.length > 4,
        recipeCount: recipes.length
      };
    };

    const creatures = [];
    for (const creature of this.session.creatures) {
      const priorHarvest = null;
      const state = this.states[creature.tokenUuid] ?? null;


      const choiceComponentIds = new Set(
        (state?.choices ?? [])
          .map(choice => choice.componentId)
          .filter(Boolean)
      );

      const choiceMaterialIds = new Set(
        (state?.choices ?? [])
          .map(choice => choice.materialId)
          .filter(Boolean)
      );

      const claimsByComponentId = new Map();
      for (const result of (this.session.results ?? []).filter(result => result.creatureTokenUuid === creature.tokenUuid)) {
        const claims = claimsByComponentId.get(result.componentId) ?? [];
        claims.push(result);
        claimsByComponentId.set(result.componentId, claims);
      }

      const currentUserClaimsByComponentId = new Map(
        (this.session.results ?? [])
          .filter(result =>
            result.creatureTokenUuid === creature.tokenUuid
            && result.actorUuid === this.actorUuid
          )
          .map(result => [result.componentId, result])
      );

      const components = (creature.components ?? [])
        .filter(component => component.matched && component.materialId)
        .map(component => {
          const globalClaims =
            (creature.harvestMode === "drakkenheim"
              ? claimsByComponentId
              : currentUserClaimsByComponentId
            ).get(component.id)
            ?? [];
          const visibleClaims = claimsByComponentId.get(component.id) ?? [];
          const globalClaim = Array.isArray(globalClaims) ? globalClaims[0] : globalClaims;

          const inChoices =
            choiceComponentIds.has(component.id)
            || (
              !choiceComponentIds.size
              && choiceMaterialIds.has(component.materialId)
            );

          const material =
            this.craftworks.materials.get(component.materialId)
            ?? component;

          const recipeUsage = recipeUsageFor(material);

          return {
            ...component,
            quantity: state?.choices?.find(choice => choice.componentId === component.id || (!choice.componentId && choice.materialId === component.materialId))?.quantity ?? component.quantity ?? 1,
            itemUuid: material?.uuid ?? null,
            componentName: component.componentName ?? component.name,
            category:
              component.category
              ?? (creature.harvestMode === "drakkenheim"
                ? "Drakkenheim Component"
                : "Harvest Material"),
            neededForCrafting: recipeUsage.recipeCount > 0,
            ...recipeUsage,
            claimable:
              (state?.status === "awaiting-claim" || (creature.harvestMode === "drakkenheim" && state?.status === "claimed"))
              && inChoices
              && !globalClaim,
            claimed:
              Boolean(globalClaim),
            claimedByCurrentUser:
              globalClaim?.actorUuid === this.actorUuid,
            claimantName:
              globalClaim?.actorName
              ?? globalClaim?.userName
              ?? null,
            claimantNames: visibleClaims.map(claim => claim.actorName ?? claim.userName ?? "Unknown").join(", "),
            hasVisibleClaims: visibleClaims.length > 0,
            multipleClaims: visibleClaims.length > 1,
            claimRoll:
              globalClaim?.rollTotal
              ?? null
          };
        });

      creatures.push({
        ...creature,
        actorName: creature.name,
        rarity: creature.harvestRarity ?? null,
        state,
        alreadyHarvested: Boolean(priorHarvest) && !state,
        isCollapsed: this.collapsedCreatures.has(creature.tokenUuid),
        requiresSkillCheck: Boolean(
          actor
          && creature.harvestMode !== "drakkenheim"
          && !priorHarvest
          && !state?.status
        ),
        displayComponents: components
      });
    }

    const currentIndex = this.session.participantProgress?.[this.actorUuid] ?? 0;
    const currentCreature = creatures[currentIndex] ?? null;
    const completed = (this.session.completedParticipantIds ?? []).includes(this.actorUuid);
    const sessionCheck = this.session.rollMode === "session" && !this.session.skipSkillChecks;
    const sessionDC = getHarvestSessionDC(this.session);
    const recordedRoll = this.session.harvestRolls?.[this.actorUuid];
    const awaitingSessionCheck = sessionCheck && !recordedRoll && !completed && currentCreature?.requiresSkillCheck;
    const sessionCheckFailed = sessionCheck && !creatures.some(creature => creature.harvestMode === "drakkenheim") && recordedRoll && recordedRoll.total < sessionDC && !completed;
    const availableSkillCheckCount = awaitingSessionCheck || (!sessionCheck && !completed && currentCreature?.requiresSkillCheck) ? 1 : 0;

    const skillOptions =
      this.craftworks.harvest
        .getSkillOptions()
        .map(skill => {
          const value = Number(actor?.system?.skills?.[skill.id]?.total ?? actor?.system?.skills?.[skill.id]?.mod ?? 0);
          return {
            ...skill,
            modifier: value,
            modifierLabel: value >= 0 ? `+${value}` : String(value),
            selected: skill.id === this.selectedHarvestSkill
          };
        });

    const selectedSkill = skillOptions.find(skill => skill.selected) ?? null;


    return foundry.utils.mergeObject(context, {
      session: this.session,
      awaitingSessionCheck,
      sessionCheckFailed,
      sessionDC,
      actor: actor ? { name: actor.name, img: actor.img, uuid: actor.uuid } : null,
      skills: skillOptions,
      selectedHarvestSkill: this.selectedHarvestSkill,
      hasHarvestRoll: Boolean(this.harvestRoll),
      selectedHarvestSkillLabel: selectedSkill ? `${selectedSkill.label} ${selectedSkill.modifierLabel}` : "",
      availableSkillCheckCount,
      canRollHarvestChecks: Boolean(
        actor
        && this.selectedHarvestSkill
        && availableSkillCheckCount > 0 && !this.rolling
      ),
      creatures,
      currentCreature,
      creatureNumber: currentIndex + 1,
      isLastCreature: currentIndex >= creatures.length - 1,
      completed,
      canGoPrevious: !this.rolling && !this.navigating && currentIndex > 0,
      canGoNext: !this.rolling && !this.navigating && currentIndex < creatures.length - 1,
      claimedItems: (this.session.results ?? [])
        .filter(result => result.actorUuid === this.actorUuid)
        .map(result => {
          const material =
            this.craftworks.materials.get(result.materialId)
            ?? null;

          const recipeUsage = material
            ? recipeUsageFor(material)
            : {
                matchingRecipes: [],
                visibleRecipes: [],
                hasMoreRecipes: false,
                recipeCount: 0
              };

          return {
            ...result,
            displayName:
              result.componentName
              ?? result.materialName
              ?? "Claimed Component",
            displayImg:
              result.materialImg
              ?? "",
            displayRarity:
              result.rarity
              ?? "Unspecified",
            displayClaimant:
              result.actorName
              ?? result.userName
              ?? "Unknown",
            displayRoll:
              result.rollTotal
              ?? "—",
            linkUuid:
              result.sourceItemUuid
              ?? result.itemUuid
              ?? null,
            neededForCrafting: recipeUsage.recipeCount > 0,
            ...recipeUsage
          };
        })
        .sort((a, b) =>
          Number(a.claimedAt ?? 0)
          - Number(b.claimedAt ?? 0)
        ),
      summary: {
        creatures: creatures.length,
        completed: creatures.filter(c => c.alreadyHarvested || c.state?.status === "claimed" || c.state?.status === "failed").length,
        drakkenheim: creatures.filter(c => c.harvestMode === "drakkenheim").length,
        claimed: (this.session.results ?? []).filter(result => result.actorUuid === this.actorUuid).length
      }
    }, { inplace: false });
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    const checkButton = this.element.querySelector("[data-action='roll-harvest-checks']");
    setDisabled(checkButton, this.rolling ? "Harvest check in progress" : !this.selectedHarvestSkill ? "Choose a Harvest skill before rolling" : "");

    this.element
      .querySelector(
        "[data-action='select-harvest-skill']"
      )
      ?.addEventListener(
        "change",
        event => {
          this.selectedHarvestSkill =
            String(
              event.currentTarget.value
              ?? ""
            );

          const rollButton =
            this.element.querySelector(
              "[data-action='roll-harvest-checks']"
            );

          if (rollButton) {
            const available =
              Number(
                rollButton.dataset
                  .availableCount
                ?? 0
              );

            rollButton.disabled =
              !this.selectedHarvestSkill
              || available <= 0 || this.rolling;
            setDisabled(rollButton, this.rolling ? "Harvest check in progress" : !this.selectedHarvestSkill ? "Choose a Harvest skill before rolling" : available <= 0 ? "Harvest check already resolved" : "");
            const label = rollButton.querySelector("[data-roll-skill-label]");
            const option = event.currentTarget.selectedOptions?.[0];
            if (label) label.textContent = this.harvestRoll ? "Resolve Recorded Roll" : option?.dataset.skillLabel
              ? `Roll ${option.dataset.skillLabel} Check`
              : "Roll Harvest Check";
          }
        }
      );

    this.element
      .querySelector(
        "[data-action='roll-harvest-checks']"
      )
      ?.addEventListener(
        "click",
        event =>
          this.#rollHarvestChecks(event)
      );

    this.element.querySelectorAll("[data-action='claim']")
      .forEach(button => button.addEventListener("click", event => this.#claim(event)));

    this.element.querySelectorAll("[data-action='toggle-creature']")
      .forEach(button => button.addEventListener("click", async event => {
        event.preventDefault();

        const id = button.dataset.creature;
        if (!id) return;

        if (this.collapsedCreatures.has(id)) {
          this.collapsedCreatures.delete(id);
        } else {
          this.collapsedCreatures.add(id);
        }

        await this.render();
      }));

    this.element.querySelectorAll("[data-action='open-claimed-item']")
      .forEach(button => button.addEventListener("click", async event => {
        event.preventDefault();

        const uuid = button.dataset.uuid;
        if (!uuid) return;

        try {
          const item = await fromUuid(uuid);
          if (item?.sheet) {
            item.sheet.render(true);
          }
        } catch {
          // Some clients may not have permission to open another actor's
          // embedded item. The row remains useful without the link.
        }
      }));

    this.element.querySelectorAll("[data-action='show-matching-recipes']")
      .forEach(button => button.addEventListener("click", async event => {
        event.preventDefault();
        event.stopPropagation();
        await this.#showMatchingRecipes(button.dataset.material);
      }));

    this.element.querySelectorAll("[data-action='close']")
      .forEach(button => button.addEventListener("click", async event => {
        event.preventDefault();
        event.stopPropagation();
        await this.close();
      }));
    this.element.querySelector("[data-action='cancel-claims']")?.addEventListener("click", () => this.#releaseClaims({ close: true }));
    this.element.querySelector("[data-action='reset-claims']")?.addEventListener("click", () => this.#releaseClaims({ reset: true }));
    const index = this.session.participantProgress?.[this.actorUuid] ?? 0;
    for (const [action, boundary, reason] of [["previous", index <= 0, "First creature"], ["next", index >= this.session.creatures.length - 1, "Last creature"]]) {
      setDisabled(this.element.querySelector(`[data-action='${action}-creature']`), this.rolling ? "Harvest check in progress" : this.navigating ? "Changing creature" : boundary ? reason : "");
    }
    for (const action of ["next", "previous", "skip", "done"]) {
      this.element.querySelector(`[data-action='${action}-creature']`)
        ?.addEventListener("click", () => this.#advance(action));
    }

  }

  async #advance(action) {
    if (this.navigating || this.rolling) return;
    this.navigating = true;
    try {
      const index = this.session.participantProgress?.[this.actorUuid] ?? 0;
      const result = await this.#sendToGm("harvest.advance", {
        sessionId: this.session.id, userId: this.participantUserId, actorUuid: this.actorUuid,
        creatureTokenUuid: this.session.creatures[index]?.tokenUuid, action
      });
      if (["skip", "done"].includes(action) && result?.completed) await this.close();
    } catch (error) { ui.notifications.error(error.message); }
    finally { this.navigating = false; if (this.rendered) await this.render(); }
  }

  async #releaseClaims({ close = false, reset = false } = {}) {
    try {
      await this.#sendToGm("harvest.release-claims", {
        sessionId: this.session.id,
        userId: this.participantUserId,
        actorUuid: this.actorUuid
      });
      if (close) return this.close();
      if (reset) {
        this.collapsedCreatures.clear();
        this.focusedCreatureTokenUuid = null;
        await this.render();
        this.element.querySelector(".ml-craftworks-harvest-creatures")?.scrollTo({ top: 0 });
      }
    } catch (error) { ui.notifications.error(error.message); }
  }

  async #showMatchingRecipes(materialId) {
    const recipes = this.recipeMatchesByMaterial.get(materialId) ?? [];
    if (!recipes.length) return;

    const escape = value => String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
    const content = `
      <div class="ml-craftworks ml-craftworks-harvest-recipe-dialog">
        <p>This harvested material is used by these marked recipes:</p>
        <div class="ml-craftworks-harvest-recipe-dialog-list">
          ${recipes.map(recipe => `
            <div class="ml-craftworks-harvest-recipe-dialog-row">
              <strong>${escape(recipe.name)} <span title="In personal and party inventory / required">${recipe.available}/${recipe.required}</span></strong>
              <span>${escape([recipe.category, recipe.tool].filter(Boolean).join(" · "))}</span>
            </div>
          `).join("")}
        </div>
      </div>
    `;

    await foundry.applications.api.DialogV2.prompt({ classes: ["ml-window", "ml-craftworks-module"],
      window: { title: "Matching Crafting Recipes" },
      content: `<div><div class="ml-app ml-app-shell ml-dialog-shell">${content}</div></div>`,
      ok: { label: "Close" }
    });
  }

  #recipeMaterialRequired(recipe, material) {
    // Complete groups are OR paths; requirements within a group are AND.
    // Show the least quantity needed along a path that uses this component.
    const quantities = (recipe?.requirementGroups ?? []).map(group =>
      (group.requirements ?? []).reduce((total, requirement) => {
        const options = requirement.type === "alternatives" ? requirement.alternatives ?? [] : [requirement];
        const matches = options.filter(option => this.#materialMatches(option.match, material));
        return total + (matches.length ? Math.min(...matches.map(option => Math.max(1, Number(option.quantity ?? 1)))) : 0);
      }, 0)
    ).filter(quantity => quantity > 0);
    return quantities.length ? Math.min(...quantities) : 0;
  }

  #materialMatches(match, material) {
    if (!match || !material) return false;

    // Non-material recipe requirements (notably spell scrolls) do not carry
    // any material selector. Treating an empty selector as a match caused
    // those recipes to appear on every harvested component.
    const hasMaterialSelector = Boolean(
      match.materialId
      || match.itemName
      || match.rarity
      || match.category
      || match.stage
      || match.tags?.length
    );
    if (!hasMaterialSelector || match.itemType === "spellScroll") return false;

    if (
      match.materialId
      && String(material.materialId ?? "") !== String(match.materialId)
    ) {
      return false;
    }

    if (
      match.itemName
      && String(material.name ?? "").trim().toLowerCase()
        !== String(match.itemName).trim().toLowerCase()
    ) {
      return false;
    }

    if (
      match.rarity
      && String(material.rarity ?? "").toLowerCase()
        !== String(match.rarity).toLowerCase()
    ) {
      return false;
    }

    if (
      match.category
      && String(material.category ?? "").toLowerCase()
        !== String(match.category).toLowerCase()
    ) {
      return false;
    }

    if (
      match.stage
      && String(material.stage ?? "").toLowerCase()
        !== String(match.stage).toLowerCase()
    ) {
      return false;
    }

    if (match.tags?.length) {
      if (!materialTagsSatisfy(match.tags, material.tags ?? [])) {
        return false;
      }
    }

    return true;
  }

  async #rollHarvestChecks(event) {
    if (this.rolling) return;
    const button = event.currentTarget;
    const skillId = this.selectedHarvestSkill;
    if (!skillId) return ui.notifications.warn("Choose a Harvest skill before rolling.");
    const actor = await this.#getHarvestActor();
    if (!actor) return ui.notifications.error("No harvesting character is available.");
    if (this.rolling) return;
    this.rolling = true;
    button.disabled = true;
    try {
      if (this.session.rollMode === "creature") {
        const index = this.session.participantProgress?.[actor.uuid] ?? 0;
        const creature = this.session.creatures[index];
        if (!creature || this.states[creature.tokenUuid]?.status) return;
        let roll = this.pendingCreatureRolls[creature.tokenUuid];
        if (!roll) {
          roll = await this.craftworks.adapter.rollSkill(actor, skillId, { flavor: `Harvest — ${creature.name}`, configure: true });
          if (!roll || roll.cancelled) return;
          this.pendingCreatureRolls[creature.tokenUuid] = { skillId, total: roll.total, naturalD20: roll.naturalD20 };
        }
        await this.#sendToGm("harvest.attempt", {
          sessionId: this.session.id, userId: this.participantUserId, actorUuid: actor.uuid,
          creatureTokenUuid: creature.tokenUuid, ...this.pendingCreatureRolls[creature.tokenUuid]
        });
        return;
      }
      const creatures = [];
      for (const creature of this.session.creatures ?? []) {
        if (this.states[creature.tokenUuid]?.status) continue;
        if (await this.craftworks.harvest.hasHarvested(creature.tokenUuid, actor.uuid)) continue;
        creatures.push(creature);
      }
      if (!creatures.length) return ui.notifications.info("All Harvest checks for this character are already resolved.");
      this.harvestRoll ??= this.session.harvestRolls?.[actor.uuid]
        ?? Object.values(this.states).find(state => state.total != null && Number.isFinite(Number(state.total)))
        ?? null;
      if (!this.harvestRoll) {
        button.innerHTML = '<i class="fa-solid fa-dice-d20 fa-spin"></i> Rolling Harvest Check';
        const roll = await this.craftworks.adapter.rollSkill(actor, skillId, {
          flavor: "Harvest — one roll for all selected creatures", configure: true
        });
        if (!roll || roll.cancelled) return;
        this.harvestRoll = { skillId, total: roll.total, naturalD20: roll.naturalD20 };
      }
      button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Resolving Harvest';
      await this.#sendToGm("harvest.batch-attempt", {
        sessionId: this.session.id, userId: this.participantUserId,
        actorUuid: actor.uuid, ...this.harvestRoll
      });
      for (const creature of creatures) this.collapsedCreatures.delete(creature.tokenUuid);
    } catch (error) {
      ui.notifications.error(error.message);
    } finally {
      this.rolling = false;
      await this.render({ force: true });
    }
  }

  async #getHarvestActor() {
    if (this.actorUuid) {
      const actor = await fromUuid(this.actorUuid);
      if (actor) return actor;
    }
    return this.craftworks.adapter.getActorForUser(game.user);
  }

  async #claim(event) {
    const button = event.currentTarget;
    button.disabled = true;

    try {
      const creature = this.session.creatures.find(entry => entry.tokenUuid === button.dataset.creature);
      const previous = creature?.harvestMode === "drakkenheim" ? this.session.results.find(result => result.actorUuid === this.actorUuid
        && (this.session.harvestAllCreatures ? result.creatureTokenUuid === creature.tokenUuid : this.session.creatures.find(entry => entry.tokenUuid === result.creatureTokenUuid)?.harvestMode === "drakkenheim")) : null;
      if (previous && !await MorelordCore.ui.confirm({title: "Replace Claimed Component", content: "Replace your currently claimed component with this component?", yesLabel: "Replace", noLabel: "Keep Current"})) return;
      await this.#sendToGm("harvest.claim", {
      sessionId: this.session.id,
      creatureTokenUuid: button.dataset.creature,
      userId: this.participantUserId,
      actorUuid: this.actorUuid,
      materialId: button.dataset.material,
      componentId: button.dataset.component || null,
      replaceResultId: previous?.id ?? null
    }); } catch (error) { ui.notifications.error(error.message); }
    finally { if (this.rendered) await this.render(); }
  }
}
