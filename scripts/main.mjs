import {craftworksOverview} from "./core/party-overview.mjs";
import { researchMaterials } from "./recipes/material-research.mjs";
import { unknownResearchRecipes, researchOneRecipe } from "./recipes/downtime-research.mjs";
import { registerDrakkenheimSourceCacheHooks, clearDrakkenheimSourceCache, getDrakkenheimHarvestableMaterialIds } from "./materials/drakkenheim-source-index.mjs";
import { CONFIGURE_SOURCES_CHANGED, refreshAfterConfigureSourcesChange } from "./core/configure-sources-refresh.mjs";
import { getCraftworksDiagnostics } from "./core/diagnostics.mjs";
import { initializeDeleriumChatRequests } from "./acquisition/delerium-chat-requests.mjs";
import { combinedCraftingInventory } from "./crafting/group-membership.mjs";
import { researchRecipeMatches } from "./recipes/recipe-filters.mjs";
import { getHiddenRecipeIds, pruneHiddenRecipeIds, setHiddenRecipeIds } from "./core/settings.mjs";
import { MODULE_ID } from "./constants.mjs";
import { log } from "./core/logger.mjs";
import {
  registerSettings,
  exposePartyActorSetting,
  ensureStandardContentEnabled
} from "./core/settings.mjs";
import { CONTENT_PACK_MANIFESTS } from "../data/packs/manifests.mjs";
import { RecipientResolver } from "./core/recipient-resolver.mjs";
import { createSystemAdapter } from "./core/adapter-registry.mjs";
import { MaterialRegistry } from "./materials/material-registry.mjs";
import { MaterialService } from "./materials/material-service.mjs";
import { AcquisitionSessionManager } from "./acquisition/session-manager.mjs";
import { HarvestService } from "./acquisition/harvest-service.mjs";
import { HarvestPrototypeApp } from "./ui/harvest-app.mjs";
import { HarvestPlayerApp } from "./ui/harvest-player-app.mjs";
import { SocketService } from "./socket/socket-service.mjs";
import { ContentPackMaterialInstaller } from "./dev/content-pack-material-installer.mjs";
import { GatherService } from "./acquisition/gather-service.mjs";
import { LootService } from "./acquisition/loot-service.mjs";
import { SpecialTreasureService } from "./acquisition/special-treasure-service.mjs";
import { HoardService } from "./acquisition/hoard-service.mjs";
import { GatherApp } from "./ui/gather-app.mjs";
import { GatherPlayerApp } from "./ui/gather-player-app.mjs";
import { DeleriumSearchService } from "./acquisition/delerium-search-service.mjs";
import { DeleriumSearchApp } from "./ui/delerium-search-app.mjs";
import { DeleriumSearchPlayerApp } from "./ui/delerium-search-player-app.mjs";
import { LootApp } from "./ui/loot-app.mjs";
import { HoardApp } from "./ui/hoard-app.mjs";
import { RecipeRegistry } from "./recipes/recipe-registry.mjs";
import { CustomRecipeService } from "./recipes/custom-recipe-service.mjs";
import { Dnd5eCompendiumItemResolver } from "./recipes/dnd5e-compendium-item-resolver.mjs";
import { SpellScrollGeneratorService } from "./scrolls/spell-scroll-generator-service.mjs";
import { LuckyFindsService } from "./acquisition/lucky-finds-service.mjs";
import { LuckyFindsApp } from "./ui/lucky-finds-app.mjs";
import { SpellScrollCatalogInstaller } from "./scrolls/spell-scroll-catalog-installer.mjs";
import { SpellScrollGeneratorApp } from "./ui/spell-scroll-generator-app.mjs";
import { SpellbookGeneratorService } from "./spellbooks/spellbook-generator-service.mjs";
import { SpellbookGeneratorApp } from "./ui/spellbook-generator-app.mjs";
import { PotionGeneratorService } from "./potions/potion-generator-service.mjs";
import { PotionGeneratorApp } from "./ui/potion-generator-app.mjs";
import { MagicItemGeneratorService } from "./items/magic-item-generator-service.mjs";
import { MagicItemGeneratorApp } from "./ui/magic-item-generator-app.mjs";
import { RecipeEvaluator } from "./recipes/recipe-evaluator.mjs";
import { RecipePlanner } from "./recipes/recipe-planner.mjs";
import { ToolInspector } from "./recipes/tool-inspector.mjs";
import { MorelordCoreAccessService } from "./core/morelord-core-access-service.mjs";
import { Dnd5eSourceFilterService } from "./core/dnd5e-source-filter-service.mjs";
import { ContentPackService } from "./core/content-pack-service.mjs";
import { ContentSyncService } from "./core/content-sync-service.mjs";
import { CraftingJobService } from "./crafting/crafting-job-service.mjs";
import { CraftingMaterialService } from "./crafting/crafting-material-service.mjs";
import { CrafterContextService } from "./crafting/crafter-context-service.mjs";
import { MarkedRecipeService } from "./crafting/marked-recipe-service.mjs";
import { MaterialDemandService } from "./crafting/material-demand-service.mjs";
import { CraftingRollService } from "./crafting/crafting-roll-service.mjs";
import { CraftingEnvironmentService } from "./crafting/crafting-environment-service.mjs";
import { isCharacterMemberOfGroup } from "./crafting/group-membership.mjs";
import { getMorelordCoreApi } from "./core/morelord-core-api.mjs";
import { startCraftworksPartyInventoryRelay } from "./core/party-inventory-relay.mjs";
import { CRAFTWORKS_DOCUMENTATION } from "./documentation/product-documentation.mjs";
import { handleCraftworksChatLinkClick } from "./ui/craftworks-chat-link.mjs";
import { CraftworksSettingsApp } from "./ui/craftworks-settings-app.mjs";
import { MaterialBrowserApp } from "./ui/material-browser-app.mjs";
import { RecipeBrowserApp } from "./ui/recipe-browser-app.mjs";
import { CustomRecipeApp } from "./ui/custom-recipe-app.mjs";
import { CraftworksApp } from "./ui/craftworks-app.mjs";
import { CraftApp } from "./ui/craft-app.mjs";
import { registerCraftworksSceneTool } from "./ui/morelord-tool.mjs";
import {
  getCraftworksMaterialId,
  isCraftworksItem,
  isCraftworksPurchasable
} from "./integrations/marketplace-contract.mjs";

// Core owns transport startup; Craftworks registers its channel handlers at ready.
const socket = new SocketService();

Hooks.once("init", () => {
  registerSettings();
  log("Initializing.");
});

Hooks.once("ready", () => {
  getMorelordCoreApi()?.ui?.documentation?.register(CRAFTWORKS_DOCUMENTATION);
  document.addEventListener("click", event => {
    handleCraftworksChatLinkClick(event);
  });
});

registerCraftworksSceneTool();

Hooks.once("ready", async () => {
  const { organizeCraftworksCompendiums } = await import("./compendium-organization.mjs");
  await organizeCraftworksCompendiums();
  exposePartyActorSetting();
  const sourceFilter = new Dnd5eSourceFilterService();
  const adapter = createSystemAdapter({ sourceFilter });
  startCraftworksPartyInventoryRelay(adapter);
  const coreAccess = new MorelordCoreAccessService();
  await coreAccess.refresh();
  const contentPacks = new ContentPackService({ coreAccess });
  contentPacks.validateManifests();

  const materials = new MaterialRegistry({ contentPacks, sourceFilter });

  const startupMaterialInstaller =
    new ContentPackMaterialInstaller({
      registry: materials,
      contentPacks
    });

  const contentSync =
    new ContentSyncService({
      materialInstaller:
        startupMaterialInstaller,
      materialRegistry:
        materials
    });

  // Only one connected GM should perform world-compendium writes. Other GMs
  // and players simply index the already-synchronized world packs.
  const activeGms =
    (globalThis.MorelordCore?.users?.list() ?? game.users)
      .filter(user =>
        user.active
        && user.isGM
      )
      .sort((a, b) =>
        a.id.localeCompare(b.id)
      );

  const isSyncCoordinator =
    game.user.isGM
    && (
      !activeGms.length
      || activeGms[0].id
        === game.user.id
    );

  const recipientResolver = new RecipientResolver();
  const materialService = new MaterialService({ registry: materials, adapter, recipientResolver });
  const dnd5eItemResolver = new Dnd5eCompendiumItemResolver({ sourceFilter });
  await dnd5eItemResolver.refresh();

  const spellScrollGenerator = new SpellScrollGeneratorService({
    coreAccess,
    sourceFilter,
    contentPacks,
    adapter,
    recipientResolver,
    dnd5eItemResolver
  });

  const spellScrollInstaller = new SpellScrollCatalogInstaller({
    spellScrollGenerator
  });

  const spellbookGenerator = new SpellbookGeneratorService({
    spellScrollGenerator,
    adapter,
    recipientResolver
  });

  const potionGenerator = new PotionGeneratorService({
    coreAccess,
    sourceFilter,
    adapter,
    recipientResolver
  });

  const customRecipes = new CustomRecipeService({ materialRegistry: materials });
  const magicItemGenerator = new MagicItemGeneratorService({ coreAccess, sourceFilter });
  const recipes = new RecipeRegistry({
    materialRegistry: materials,
    coreAccess,
    contentPacks,
    dnd5eItemResolver,
    customRecipes
  });
  contentSync.setRuntimeServices({
    dnd5eItemResolver,
    recipeRegistry: recipes,
    spellScrollInstaller
  });

  if (isSyncCoordinator) {
    await ensureStandardContentEnabled();
  }

  if (
    isSyncCoordinator
    && contentSync.needsSync()
  ) {
    try {
      await contentSync.sync({
          reason: "startup"
        });
    } catch (error) {
      console.warn(
        "Morelord Craftworks | Automatic content synchronization failed.",
        error
      );

      await materials.indexConfiguredPacks();
      await recipes.loadStandardSeed();
    }
  } else {
    await materials.indexConfiguredPacks();
    await recipes.loadStandardSeed();
  }

  if (game.user?.isGM) {
    const ids = [];
    for (const manifest of CONTENT_PACK_MANIFESTS) {
      for (const recipe of manifest.recipes ?? []) {
        if (recipe?.id) ids.push(recipe.id);
      }
    }
    try {
      for (const recipe of await customRecipes.all()) {
        if (recipe?.id) ids.push(recipe.id);
      }
    } catch (error) {
      console.warn(
        "Morelord Craftworks | Could not read custom recipes while pruning hidden recipe ids.",
        error
      );
    }
    await pruneHiddenRecipeIds(ids);
  }

  const recipeEvaluator = new RecipeEvaluator({ materialRegistry: materials });
  const recipePlanner = new RecipePlanner({
    recipeRegistry: recipes,
    evaluator: recipeEvaluator
  });
  const toolInspector = new ToolInspector();
  const craftingJobs = new CraftingJobService();
  const craftingRolls = new CraftingRollService();
  const craftingEnvironment = new CraftingEnvironmentService();
  const crafterContext = new CrafterContextService();
  const markedRecipes = new MarkedRecipeService();
  const craftingMaterials = new CraftingMaterialService({
    materialRegistry: materials,
    adapter,
    socket
  });
  const sessions = new AcquisitionSessionManager();
  const harvest = new HarvestService({
    adapter,
    materialRegistry: materials,
    materialService,
    sessions,
    contentPacks
  });
  const gather = new GatherService({
    adapter,
    materialRegistry: materials,
    materialService,
    sessions,
    contentPacks
  });
  const deleriumSearch = new DeleriumSearchService({
    adapter,
    recipientResolver,
    sessions,
    contentPacks,
    sourceFilter
  });
  const specialTreasure = new SpecialTreasureService({
    sourceFilter
  });
  const loot = new LootService({
    adapter,
    materialRegistry: materials,
    materialService,
    sessions,
    recipientResolver,
    specialTreasure,
    contentPacks,
    potionGenerator,
    spellScrollGenerator
  });

  const hoard = new HoardService({
    adapter,
    materialRegistry: materials,
    recipientResolver,
    specialTreasure,
    potionGenerator,
    spellScrollGenerator
  });
  let gmHarvestApp = null;
  const telemetry = globalThis.MorelordCore?.telemetry;
  telemetry?.windows(MODULE_ID, {
    "morelord-craftworks": "dashboard.opened", "morelord-craftworks-recipes": "recipes.opened",
    "morelord-craftworks-craft": "crafting.opened", "morelord-craftworks-harvest": "harvest.opened",
    "morelord-craftworks-gather": "gather.opened", "morelord-craftworks-loot": "loot.opened",
    "morelord-craftworks-hoard": "hoard.opened", "morelord-craftworks-delerium-search": "delerium.opened",
    "morelord-craftworks-potion-generator": "potions.opened", "morelord-craftworks-material-browser": "materials.opened"
  });
  telemetry?.observe(MODULE_ID, craftingJobs, { start: "crafting.start", recordAttempt: "crafting.check", completeWithoutCheck: "crafting.complete" });
  telemetry?.observe(MODULE_ID, harvest, { start: "harvest.start", claim: "harvest.claim" });
  telemetry?.observe(MODULE_ID, loot, { roll: "loot.roll", award: "loot.award" });
  telemetry?.observe(MODULE_ID, hoard, { roll: "hoard.roll", award: "hoard.award" });
  const playerHarvestApps = new Map();
  let gmGatherApp = null;
  const playerGatherApps = new Map();
  let gmDeleriumSearchApp = null;
  let playerDeleriumSearchApp = null;
  let gmLootApp = null;
  let gmHoardApp = null;
  let materialBrowserApp = null;
  let recipeBrowserApp = null;
  let customRecipeApp = null;
  let spellScrollGeneratorApp = null;
  let spellbookGeneratorApp = null;
  let potionGeneratorApp = null;
  let magicItemGeneratorApp = null;
  let craftworksApp = null;
  let craftApp = null;
  let refreshingSources = false;

  Hooks.on(CONFIGURE_SOURCES_CHANGED, () => {
    if (refreshingSources) return;
    refreshingSources = true;
    void refreshAfterConfigureSourcesChange({
      itemResolver: dnd5eItemResolver,
      materials,
      recipes,
      specialTreasure
    }).catch(error => {
      console.warn("Morelord Craftworks | Configure Sources refresh failed.", error);
    }).finally(() => {
      refreshingSources = false;
    });
  });

  const api = {
    getDiagnostics: () => getCraftworksDiagnostics(api),
    adapter,
    materials,
    materialService,
    recipientResolver,
    sessions,
    harvest,
    gather,
    deleriumSearch,
    luckyFinds: new LuckyFindsService({ contentPacks, itemResolver: dnd5eItemResolver }),
    openLuckyFinds: async (options = {}) => {
      const result = await api.luckyFinds.roll(options);
      await new LuckyFindsApp(api, result).render({ force: true });
      return result;
    },
    loot,
    hoard,
    specialTreasure,
    recipes,
    customRecipes,
    dnd5eItemResolver,
    sourceFilter,
    spellScrollGenerator,
    spellbookGenerator,
    potionGenerator,
    magicItemGenerator,
    coreAccess,
    contentPacks,
    contentSync,
    syncContent: options =>
      contentSync.sync({
        force: true,
        reason:
          options?.reason
          ?? "api"
      }),
    recipeEvaluator,
    researchMaterials: async actorUuid => {
      const result = await socket.executeAsGm("recipes.research-materials", {actorUuid});
      if (!result?.ok) throw Error(result?.error ?? "Research could not be completed. An active GM is required.");
      return result.recipes;
    },
    recipePlanner,
    toolInspector,
    craftingJobs,
    craftingRolls,
    craftingEnvironment,
    craftingMaterials,
    crafterContext,
    markedRecipes,
    socket,
    marketplaceIntegration: {
      isCraftworksItem,
      isPurchasable: isCraftworksPurchasable,
      getMaterialId: getCraftworksMaterialId
    },
    downtimeIntegration: Object.freeze({
      isRecipeResearchAvailable: () => game.settings.get(MODULE_ID, 'discoverRecipesThroughResearch') === true,
      getUnknownRecipes: async actorUuid => {
        const actor = await fromUuid(actorUuid);
        if (actor?.type !== 'character' || !actor.testUserPermission(game.user, 'OWNER')) throw Error('Choose a character you control.');
        return unknownResearchRecipes(api, actor).map(recipe => ({ id: recipe.id, name: recipe.name }));
      },
      researchOneRecipe: (actorUuid, projectId) => researchOneRecipe(api, actorUuid, projectId),
      isResearchAvailable: () => contentPacks.isEnabled("monsters-of-drakkenheim"),
      learnResearchRecipes: async recipeIds => {
        if (!game.user.isGM) throw new Error("Only a GM can reveal researched recipes.");
        const hidden = getHiddenRecipeIds();
        for (const id of recipeIds) hidden.delete(String(id));
        await setHiddenRecipeIds(hidden);
        if (recipeBrowserApp?.rendered) await recipeBrowserApp.render({ force: true });
      },
      getResearchComponents: async actorUuid => {
        const actor = await fromUuid(actorUuid);
        if (actor?.type !== "character") throw new Error("Choose a character to research recipes.");
        return combinedCraftingInventory(actor).items.filter(item =>
          Number(item.system?.quantity ?? 1) > 0
          && item.flags?.[MODULE_ID]?.tags?.includes("monster-component")
        ).map(item => ({ uuid: item.uuid, name: item.name, img: item.img,
          inventoryName: item.parent?.name ?? actor.name }));
      },
      getResearchRecipes: async (actorUuid, componentUuid) => {
        const components = await api.downtimeIntegration.getResearchComponents(actorUuid);
        if (!components.some(item => item.uuid === componentUuid)) {
          throw new Error("The monster component is no longer in this character's or party's inventory.");
        }
        const item = await fromUuid(componentUuid);
        return recipes.all().filter(recipe =>
          (recipe.packId === "monsters-of-drakkenheim" || recipe.source?.contentPackId === "monsters-of-drakkenheim")
          && researchRecipeMatches(recipe, item.flags?.[MODULE_ID], materials));
      },
      getRecipe: recipeId => recipes.get(recipeId, { includeDisabled: true }),
      listRecipes: () => recipes.all(),
      getFacilityOptions: () => foundry.utils.deepClone(
        craftingEnvironment.facilityOptions()
      ),
      evaluateEnvironment: (recipeOrId, context = {}) => {
        const recipe = typeof recipeOrId === "string"
          ? recipes.get(recipeOrId, { includeDisabled: true })
          : recipeOrId;
        if (!recipe) throw new Error("Craftworks recipe not found.");
        return craftingEnvironment.evaluate(recipe, context);
      },
      getProject: async ({ recipeId, crafterUuid, inventoryActorUuid = null }) => {
        const crafter = await fromUuid(crafterUuid);
        if (!crafter) return null;
        return craftingJobs.getProgress(recipeId, crafter, inventoryActorUuid);
      },
      listProjects: async ({ crafterUuid, activeOnly = false }) => {
        const crafter = await fromUuid(crafterUuid);
        return crafter ? craftingJobs.list(crafter, { activeOnly }) : [];
      },
      describeCommission: (recipeOrId, { provider = null, location = null } = {}) => {
        const recipe = typeof recipeOrId === "string"
          ? recipes.get(recipeOrId, { includeDisabled: true })
          : recipeOrId;
        if (!recipe) throw new Error("Craftworks recipe not found.");
        return foundry.utils.deepClone({
          recipeId: recipe.id,
          name: recipe.name,
          output: recipe.output,
          hoursRequired: recipe.craft?.hoursRequired ?? null,
          environment: recipe.craft?.environment ?? null,
          provider,
          location
        });
      }
    }),
    dev: {
      // Compatibility aliases. Production callers should use syncContent().
      installStandardMaterials: () =>
        contentSync.sync({
          force: true,
          reason: "legacy-install"
        }),
      syncContentPackMaterials: () =>
        contentSync.sync({
          force: true,
          reason: "legacy-sync"
        }),
      socketPing: targetUserId => socket.ping(targetUserId)
    },
    openHarvest: () => {
      if (!game.user.isGM) throw new Error("Only the GM can initiate harvesting.");
      gmHarvestApp = gmHarvestApp ?? new HarvestPrototypeApp(api);
      return gmHarvestApp.render({ force: true });
    },
    openCraftworks: async () => {
      if (craftworksApp?.rendered) {
        craftworksApp.bringToFront();
        return craftworksApp;
      }
      craftworksApp = new CraftworksApp(api);
      return craftworksApp.render({ force: true });
    },
    open: async () => {
      if (craftworksApp?.rendered) {
        craftworksApp.bringToFront();
        return craftworksApp;
      }
      craftworksApp = new CraftworksApp(api);
      return craftworksApp.render({ force: true });
    },
    openHarvestPrototype: () => {
      if (!game.user.isGM) throw new Error("Only the GM can initiate harvesting.");
      gmHarvestApp = gmHarvestApp ?? new HarvestPrototypeApp(api);
      return gmHarvestApp.render({ force: true });
    },
    openGather: async () => {
      if (!game.user.isGM) throw new Error("Only the GM can initiate gathering.");
      gmGatherApp = gmGatherApp ?? new GatherApp(api);
      return gmGatherApp.render({ force: true });
    },
    openDeleriumSearch: async () => {
      if (!game.user.isGM) throw new Error("Only the GM can initiate a delerium search.");
      if (!deleriumSearch.hasAccess) throw new Error("Enable the Drakkenheim Content Pack to search for delerium.");
      if (gmDeleriumSearchApp?.rendered) await gmDeleriumSearchApp.close();
      gmDeleriumSearchApp = new DeleriumSearchApp(api);
      return gmDeleriumSearchApp.render({ force: true });
    },
    openLoot: () => {
      if (!game.user.isGM) throw new Error("Only the GM can initiate Encounter Loot.");
      if (gmLootApp?.rendered) gmLootApp.close();
      gmLootApp = new LootApp(api);
      return gmLootApp.render({ force: true });
    },
    openHoard: ({ profileId = "0-4" } = {}) => {
      if (!game.user.isGM) throw new Error("Only the GM can generate a treasure hoard.");
      if (gmHoardApp?.rendered) gmHoardApp.close();
      gmHoardApp = new HoardApp(api, { profileId });
      return gmHoardApp.render({ force: true });
    },
    openMaterials: async ({ materialId = null } = {}) => {
      if (!materialBrowserApp) {
        materialBrowserApp = new MaterialBrowserApp(api);
      }

      if (materialId) {
        materialBrowserApp.focusMaterial(materialId);
      }

      if (materialBrowserApp.rendered) {
        await materialBrowserApp.render({ force: true });
        materialBrowserApp.bringToFront();
        return materialBrowserApp;
      }

      return materialBrowserApp.render({ force: true });
    },
    openRecipes: async ({ recipeIds = null, crafterActorUuid = null, recipeFocusNote = null } = {}) => {
      if (recipeBrowserApp?.rendered) await recipeBrowserApp.close();
      recipeBrowserApp = new RecipeBrowserApp(api, { recipeIds, crafterActorUuid, recipeFocusNote });
      return recipeBrowserApp.render({ force: true });
    },
    openCustomRecipes: async ({ drakkenheim = false } = {}) => {
      if (!game.user.isGM) throw new Error("Only a GM can manage custom recipes.");
      if (customRecipeApp?.rendered) await customRecipeApp.close();
      customRecipeApp = new CustomRecipeApp(api, { drakkenheim });
      return customRecipeApp.render({ force: true });
    },
    openCraft: async ({ recipeId = null, crafterActorUuid = null, inventoryActorUuid = null } = {}) => {
      if (recipeId && craftApp?.rendered) {
        await craftApp.close();
        craftApp = null;
      }
      if (craftApp?.rendered) {
        await craftApp.render({ force: true });
        craftApp.bringToFront();
        return craftApp;
      }

      craftApp = new CraftApp(api, { recipeId, crafterActorUuid, inventoryActorUuid });

      try {
        return await craftApp.render({ force: true });
      } catch (error) {
        console.error(
          "Morelord Craftworks | Craft window failed to render.",
          error
        );
        craftApp = null;
        throw error;
      }
    },
    openSpellScrollGenerator: async () => {
      if (!game.user.isGM) {
        throw new Error(
          "Only the GM can use the Spell Scroll Generator."
        );
      }

      if (spellScrollGeneratorApp?.rendered) {
        spellScrollGeneratorApp.bringToFront();
        return spellScrollGeneratorApp;
      }

      spellScrollGeneratorApp = new SpellScrollGeneratorApp(api);
      return spellScrollGeneratorApp.render({ force: true });
    },
    openSpellbookGenerator: async () => {
      if (!game.user.isGM) {
        throw new Error(
          "Only the GM can use the Spellbook Generator."
        );
      }

      if (spellbookGeneratorApp?.rendered) {
        spellbookGeneratorApp.bringToFront();
        return spellbookGeneratorApp;
      }

      spellbookGeneratorApp =
        new SpellbookGeneratorApp(api);

      return spellbookGeneratorApp.render({
        force: true
      });
    },
    openMagicItemGenerator: async () => {
      if (!game.user.isGM) throw new Error("Only the GM can use the Magic Item Generator.");
      if (magicItemGeneratorApp?.rendered) {
        magicItemGeneratorApp.bringToFront();
        return magicItemGeneratorApp;
      }
      magicItemGeneratorApp = new MagicItemGeneratorApp(api);
      return magicItemGeneratorApp.render({ force: true });
    },
    openPotionGenerator: async () => {
      if (!game.user.isGM) {
        throw new Error(
          "Only the GM can use the Potion Generator."
        );
      }

      if (potionGeneratorApp?.rendered) {
        potionGeneratorApp.bringToFront();
        return potionGeneratorApp;
      }

      potionGeneratorApp = new PotionGeneratorApp(api);
      return potionGeneratorApp.render({ force: true });
    }
  };

  CraftworksSettingsApp.craftworks = api;
  socket.on("recipes.research-materials", async ({actorUuid}, payload) => {
    try { return {ok: true, recipes: await researchMaterials(api, actorUuid, game.users.get(payload.senderUserId))}; }
    catch (error) { return {ok: false, error: error.message}; }
  });

  registerDrakkenheimSourceCacheHooks(() => {
    materialBrowserApp?.refreshSourceAvailability();
    if (game.user.isGM) void socket.emit("materials.sources-invalidated");
  });
  socket.on("materials.harvest-availability", () => getDrakkenheimHarvestableMaterialIds(api));
  socket.on("materials.sources-invalidated", (_data, payload) => {
    if (!game.users.get(payload?.senderUserId)?.isGM) return;
    clearDrakkenheimSourceCache();
    materialBrowserApp?.refreshSourceAvailability();
  });

  socket.on("debug.ping", async ({ message }) => {
    log(`Socket ping received: ${message}`);
    ui.notifications.info(`Morelord Craftworks: ${message}`);
  });

  socket.on("harvest.open", async ({ session, actorUuid }) => {
    log(`Handling harvest.open for session ${session?.id ?? "missing"}.`);

    if (!session?.id) {
      throw new Error("Received a Harvest session without a valid session id.");
    }

    const imported = game.user.isGM ? sessions.get(session.id) ?? session : sessions.import(session);
    log(`Imported Harvest session ${imported.id} with ${imported.creatures?.length ?? 0} creature(s).`);

    if (!actorUuid) throw new Error("Received a Harvest session without a character.");
    const existing = playerHarvestApps.get(actorUuid);
    if (existing?.rendered) await existing.close();
    const playerHarvestApp = new HarvestPlayerApp(api, imported, actorUuid);
    playerHarvestApps.set(actorUuid, playerHarvestApp);

    // Constructor hydration loads any existing authoritative results.
    // The first client render must still be forced so ApplicationV2 actually
    // opens a newly-created Harvest window.
    await playerHarvestApp.render({
      force: true
    });

    log(`Player Harvest window rendered for session ${imported.id}.`);
  });

  socket.on("harvest.attempt", async data => {
    if (!game.user.isGM) return;
    const state = await harvest.recordAttempt(data);
    log(
      `Harvest attempt resolved for ${data.creatureTokenUuid}: `
      + `${state.status}${state.choices ? ` (${state.choices.length} choice(s))` : ""}.`
    );
    if (game.users.get(data.userId)?.active && data.userId !== game.user.id) await socket.emit("harvest.state", {
      sessionId: data.sessionId,
      creatureTokenUuid: data.creatureTokenUuid,
      state
    }, { targetUserId: data.userId });
    await harvest.updatePlayerCompletions(data.sessionId);
    await playerHarvestApps.get(data.actorUuid)?.setState(data.creatureTokenUuid, state);
    gmHarvestApp?.setSession(sessions.get(data.sessionId));
  });

  socket.on(
    "harvest.batch-attempt",
    async ({
      sessionId,
      userId,
      actorUuid,
      skillId,
      total,
      naturalD20,
      attempts = []
    }) => {
      if (!game.user.isGM) return;

      const session =
        sessions.get(sessionId);

      if (!session) {
        throw new Error(
          "Harvest session not found."
        );
      }

      // Accept older clients' batch shape, but use only their first roll.
      const roll = actorUuid ? { actorUuid, skillId, total, naturalD20 } : attempts[0];
      if (!roll?.actorUuid) throw new Error("A harvesting character is required.");
      await harvest.recordBatchAttempt({ ...roll, sessionId, userId });

      const authoritative =
        sessions.get(sessionId);

      await harvest.updatePlayerCompletions(sessionId);

      // One session broadcast updates every creature result together. This
      // avoids a cascade of player rerenders during large Harvest batches.
      await socket.emit(
        "harvest.session",
        {
          session: authoritative
        }
      );

      for (const app of playerHarvestApps.values()) if (app.session?.id === sessionId) await app.setSession(authoritative, { preserveFocus: true });
      gmHarvestApp?.setSession(authoritative);
    }
  );

  socket.on("harvest.claim", async data => {
    if (!game.user.isGM) return;

    const resolved = await harvest.claim(data);
    const session = resolved.session;

    await harvest.updatePlayerCompletions(data.sessionId);

    // Broadcast the authoritative session to every connected Harvest client.
    // This mirrors the standalone Drakkenheim Harvesting model: once a claim
    // succeeds, all clients immediately receive the same claim state.
    await socket.emit("harvest.session", {
      session
    });

    for (const app of playerHarvestApps.values()) if (app.session?.id === session.id) await app.setSession(session, { preserveFocus: true });
    gmHarvestApp?.setSession(session);
  });

  socket.on("craft.consume-combined-materials", async (data, payload) => {
    if (!game.user.isGM) return { ok: false };
    try {
      const crafter = await fromUuid(data.crafterUuid);
      const user = game.users.get(payload.senderUserId);
      if (!crafter || crafter.type !== "character" || !user || !crafter.testUserPermission(user, "OWNER")) throw new Error("The requesting player does not own this crafter.");
      const recipe = recipes.get(data.recipeId);
      if (!recipe) throw new Error("Recipe unavailable.");
      const environment = craftingEnvironment.evaluate(recipe);
      if (!environment.passed) throw new Error(environment.reasons[0]);
      const inventory = combinedCraftingInventory(crafter);
      const signature = plan => JSON.stringify(plan.consumptions.map(entry => [entry.actorUuid, entry.itemId, entry.quantity]).sort());
      const plan = craftingMaterials.planOptions(recipe, inventory).find(candidate => signature(candidate) === signature(data.plan));
      if (!plan) throw new Error("The combined inventory no longer satisfies this material plan.");
      return { ok: true, consumedMaterials: await craftingMaterials.consume(inventory, plan, { crafter, recipe }) };
    } catch (error) { return { ok: false, error: error.message }; }
  });

  socket.on("craft.refund-combined-materials", async (data, payload) => {
    if (!game.user.isGM) return { ok: false };
    try {
      const crafter = await fromUuid(data.crafterUuid);
      const user = game.users.get(payload.senderUserId);
      if (!crafter || !user || !crafter.testUserPermission(user, "OWNER")) throw new Error("The requesting player does not own this crafter.");
      const job = new CraftingJobService().get(data.recipeId, crafter);
      if (!job || job.outputAwarded || !job.materialsConsumed) throw new Error("This project has no materials to return.");
      for (const entry of job.consumedMaterials ?? []) {
        const origin = entry.actorUuid ? await fromUuid(entry.actorUuid) : crafter;
        if (!origin || (origin.uuid !== crafter.uuid && !isCharacterMemberOfGroup(crafter, origin))) throw new Error("Material origin is not an inventory belonging to this crafter or party.");
      }
      await craftingMaterials.refund(crafter, job.consumedMaterials);
      await craftingJobs.clear(data.recipeId, crafter);
      return { ok: true };
    } catch (error) { return { ok: false, error: error.message }; }
  });

  socket.on("craft.consume-group-materials", async (data, payload) => {
    if (!game.user.isGM) return { ok: false, error: "A GM must authorize Group inventory changes." };
    try {
      const actor = await fromUuid(data.actorUuid);
      const crafter = await fromUuid(data.crafterUuid);
      const requestingUser = game.users.get(payload.senderUserId);
      if (!actor || actor.type !== "group" || !crafter || crafter.type !== "character") {
        throw new Error("The requested Group inventory or crafter is invalid.");
      }
      if (!requestingUser || !crafter.testUserPermission(requestingUser, "OWNER")) {
        throw new Error("The requesting player does not own this crafter.");
      }
      if (!isCharacterMemberOfGroup(crafter, actor)) {
        throw new Error("The crafter is not a member of this Group actor.");
      }
      const consumedMaterials = await craftingMaterials.consume(actor, data.plan, { crafter });
      return { ok: true, consumedMaterials };
    } catch (error) {
      return { ok: false, error: error.message ?? String(error) };
    }
  });

  socket.on("harvest.advance", async (data, payload) => {
    if (!game.user.isGM) return;
    const sender = game.users.get(payload.senderUserId);
    const actor = await fromUuid(data.actorUuid);
    if (!sender || (!sender.isGM && (sender.id !== data.userId || !actor?.testUserPermission(sender, "OWNER")))) {
      throw new Error("You cannot complete another character's Harvest.");
    }
    const session = harvest.advance(data);
    await socket.emit("harvest.session", { session });
    for (const app of playerHarvestApps.values()) if (app.session?.id === session.id) await app.setSession(session, { preserveFocus: true });
    await gmHarvestApp?.setSession(session);
    return { completed: (session.completedParticipantIds ?? []).includes(data.actorUuid) };
  });

  socket.on("harvest.release-claims", async ({ sessionId, userId, actorUuid }) => {
    if (!game.user.isGM) return;
    const session = await harvest.releaseClaims(sessionId, userId, actorUuid);
    await socket.emit("harvest.session", { session });
    for (const app of playerHarvestApps.values()) if (app.session?.id === session.id) await app.setSession(session, { preserveFocus: true });
    gmHarvestApp?.setSession(session);
    return { released: true };
  });

  socket.on("harvest.state", async ({ sessionId, creatureTokenUuid, state }) => {
    const playerHarvestApp = playerHarvestApps.get(state?.actorUuid);
    if (!playerHarvestApp || playerHarvestApp.session?.id !== sessionId) return;
    await playerHarvestApp.setState(creatureTokenUuid, state);
  });

  socket.on("harvest.session", async ({ session }) => {
    if (!session?.id) return;
    const imported = game.user.isGM ? sessions.get(session.id) ?? session : sessions.import(session);
    await Promise.all([...playerHarvestApps.values()]
      .filter(app => app.session?.id === session.id)
      .map(app => app.setSession(imported, { preserveFocus: true })));
  });


  socket.on("gather.open", async ({ session, actorUuid }) => {
    if (!actorUuid) throw new Error("Received a Gathering session without a character.");
    const imported = game.user.isGM ? sessions.get(session.id) ?? session : sessions.import(session);
    const existing = playerGatherApps.get(actorUuid);
    if (existing?.rendered) await existing.close();
    const playerGatherApp = new GatherPlayerApp(api, imported, actorUuid);
    playerGatherApps.set(actorUuid, playerGatherApp);
    await playerGatherApp.render({ force: true });
  });

  socket.on("delerium-search.open", async ({ session, actorUuid }) => {
    if (game.user.isGM) return { opened: false, reason: "gm-user" };
    if (!session?.id) throw new Error("Cannot open a Delerium Search without a session.");
    const imported = sessions.import(session);
    if (playerDeleriumSearchApp?.rendered) await playerDeleriumSearchApp.close();
    playerDeleriumSearchApp = new DeleriumSearchPlayerApp(api, imported, actorUuid ?? adapter.getActorForUser(game.user)?.uuid);
    await playerDeleriumSearchApp.render({ force: true });
    playerDeleriumSearchApp.bringToFront();
    return { opened: true, sessionId: imported.id };
  });

  socket.on("delerium-search.attempt", async data => {
    if (!game.user.isGM) return;
    const state = deleriumSearch.attempt(data);
    await socket.emit("delerium-search.state", { sessionId: data.sessionId, state }, { targetUserId: data.userId });
    gmDeleriumSearchApp?.setSession(sessions.get(data.sessionId));
  });

  socket.on("delerium-search.decline", async data => {
    if (!game.user.isGM) return;
    const state = deleriumSearch.decline(data);
    await socket.emit("delerium-search.state", { sessionId: data.sessionId, state }, { targetUserId: data.userId });
    gmDeleriumSearchApp?.setSession(sessions.get(data.sessionId));
  });

  socket.on("delerium-search.state", async ({ sessionId, state }) => {
    if (game.user.isGM || playerDeleriumSearchApp?.session?.id !== sessionId) return;
    await playerDeleriumSearchApp.setState(state);
  });

  socket.on("delerium-search.complete", async ({ session }) => {
    if (game.user.isGM) return;
    if (playerDeleriumSearchApp?.rendered) await playerDeleriumSearchApp.close();
    playerDeleriumSearchApp = null;
    if (session.randomEncounter) ui.notifications.warn("Two or more characters failed: the search triggers a Random Encounter.");
    ui.notifications.info(session.rewards?.length ? `The search located ${session.rewards.map(reward => reward.name).join(", ")}; the GM is resolving the awards.` : "The delerium search found nothing.");
  });

  socket.on("gather.attempt", async data => {
    if (!game.user.isGM) return;
    const state = await gather.attempt(data);
    if (game.users.get(data.userId)?.active && data.userId !== game.user.id) await socket.emit("gather.state", {
      sessionId: data.sessionId,
      state
    }, { targetUserId: data.userId });
    await playerGatherApps.get(data.actorUuid)?.setState(state);
    gmGatherApp?.setSession(sessions.get(data.sessionId));
  });

  socket.on("gather.decline", async data => {
    if (!game.user.isGM) return;
    const state = gather.decline(data);
    if (game.users.get(data.userId)?.active && data.userId !== game.user.id) await socket.emit("gather.state", {
      sessionId: data.sessionId,
      state
    }, { targetUserId: data.userId });
    await playerGatherApps.get(data.actorUuid)?.setState(state);
    gmGatherApp?.setSession(sessions.get(data.sessionId));
  });

  socket.on("gather.state", async ({ sessionId, state }) => {
    const playerGatherApp = playerGatherApps.get(state?.actorUuid);
    if (!playerGatherApp || playerGatherApp.session?.id !== sessionId) return;
    await playerGatherApp.setState(state);
  });

  socket.on("gather.complete", async ({ sessionId, cancelled = false }) => {
    for (const [key, app] of playerGatherApps) if (app.session?.id === sessionId) { if (app.rendered) await app.close(); playerGatherApps.delete(key); }
    ui.notifications.info(cancelled ? 'Gathering was cancelled by the GM.' : "Gathering has been completed by the GM.");
  });

  socket.on("loot.complete", async data => {
    if (game.user.isGM) return;
    if (data.found) {
      const parts = [];
      const materials = (data.materials ?? []).map(m => `${m.name} ×${m.quantity}`).join(", ");
      if (materials) parts.push(materials);
      if (data.potions?.length) parts.push(`${data.potions.length} potion${data.potions.length === 1 ? "" : "s"}`);
      if (data.spellScrolls?.length) parts.push(`${data.spellScrolls.length} spell scroll${data.spellScrolls.length === 1 ? "" : "s"}`);
      if (data.customItems?.length) parts.push(data.customItems.map(item => item.name).join(", "));
      if (data.coinTotalCopper > 0) parts.push(data.coinLabel);
      if (data.special?.itemName) parts.push(data.special.itemName);
      ui.notifications.info(`The party recovered ${parts.join("; ")}. Sent to ${data.actorName}.`);
    } else {
      ui.notifications.info("The party recovered no encounter loot.");
    }
  });

  socket.on("harvest.cancel", async ({ sessionId }) => {

    log(
      `Closing Harvest client window for cancelled session ${
        sessionId ?? "unknown"
      }.`
    );

    for (const app of playerHarvestApps.values()) if (app.rendered) await app.close();
    playerHarvestApps.clear();

    ui.notifications.info(
      "Harvesting was cancelled by the GM."
    );
  });

  socket.on("harvest.complete", async ({ sessionId }) => {

    log(`Closing Harvest client window for finalized session ${sessionId}.`);

    for (const app of playerHarvestApps.values()) if (app.rendered) await app.close();
    playerHarvestApps.clear();

    ui.notifications.info("Harvesting has been completed by the GM.");
  });

  const module = game.modules.get(MODULE_ID);
  if (module) module.api = api;
  api.materialDemand = new MaterialDemandService(api);
  api.partyOverview = context => craftworksOverview(api, context);
  gather.materialDemand = api.materialDemand;
  loot.materialDemand = api.materialDemand;
  hoard.materialDemand = api.materialDemand;
  const refreshCraftPlan = actor => {
    for (const app of foundry.applications.instances.values()) {
      if (!(app instanceof CraftApp) || !app.rendered) continue;
      const crafter = game.actors.get(app.crafterActorUuid?.split('.').at(-1));
      if (actor?.type === 'group' || api.materialDemand.usesInventory(crafter, actor)) void getMorelordCoreApi().ui.renderInBackground(app);
    }
  };
  Hooks.on('updateActor', actor => { craftingJobs.cache.clear(); refreshCraftPlan(actor); });
  for (const event of ['createItem', 'updateItem', 'deleteItem']) Hooks.on(event, item => {
    if (item.parent?.documentName === 'Actor') refreshCraftPlan(item.parent);
  });
  api.requestDeleriumSearch = initializeDeleriumChatRequests(api);
  globalThis.MorelordCraftworks = api;

  log("Ready. API available as game.modules.get('morelord-craftworks').api and MorelordCraftworks.");
});
