import {assert} from '../../../morelord-core/scripts/testing/in-game.js';
import {HarvestService} from '../acquisition/harvest-service.mjs';
import {GatherService} from '../acquisition/gather-service.mjs';
import {AcquisitionSessionManager} from '../acquisition/session-manager.mjs';
import {HarvestPrototypeApp} from '../ui/harvest-app.mjs';
import {HarvestPlayerApp} from '../ui/harvest-player-app.mjs';
import {GatherApp} from '../ui/gather-app.mjs';

const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));

export const acquisitionWorkflowsCheck = {id: 'craftworks.harvest-gather-and-search-management', async run() {
  assert(game.world.id === 'dev1' && game.user.isGM, 'Dev1 and GM required.');
  const api = game.modules.get('morelord-craftworks').api;
  const originalMessages = new Set(game.messages.map(message => message.id));
  const originalWindows = new Set(foundry.applications.instances.keys());
  const originalDefaults = game.settings.get('morelord-craftworks', 'harvestOverrides');
  const originalBonus = game.settings.get('morelord-craftworks', 'harvestNat20DoubleClaim');
  let actor, npc, scene;
  try {
    const offlinePlayer = game.users.find(user => !user.isGM && !user.active && !MorelordCore.users.isIgnored(user.id));
    assert(offlinePlayer, 'An offline player is required for GM fallback verification.');
    actor = await Actor.create({name: 'Acquisition workflow regression', type: 'character', ownership: {[offlinePlayer.id]: 3}});
    npc = await Actor.create({name: 'Harvest regression creature', type: 'npc'});
    scene = await Scene.create({name: 'Acquisition regression fixture', width: 1000, height: 1000});
    const tokens = await scene.createEmbeddedDocuments('Token', [0, 1].map(index => ({name: npc.name, actorId: npc.id, actorLink: true, x: index * 100, y: 0})));
    const sessions = new AcquisitionSessionManager();
    const materials = new Map([['fixture-part', {materialId: 'fixture-part', name: 'Fixture Part'}]]);
    const harvest = new HarvestService({sessions, materialRegistry: materials, materialService: {getRecipient: async () => actor}});
    const creatures = tokens.map(token => ({tokenUuid: token.uuid, name: token.name, dc: 10, harvestMode: 'drakkenheim', components: [{id: token.id, materialId: 'fixture-part', matched: true}]}));
    const participants = {[game.user.id]: [actor.uuid]};
    const args = {userId: game.user.id, actorUuid: actor.uuid, skillId: 'sur'};
    await game.settings.set('morelord-craftworks', 'harvestNat20DoubleClaim', true);
    for (const [total, naturalD20, quantity] of [[9, 9, 0], [19, 20, 1], [20, 10, 2]]) {
      for (const token of tokens) await token.unsetFlag('morelord-craftworks', 'harvestAttempts');
      const session = await harvest.start({creatureContexts: creatures.map(creature => ({...creature, harvestMode: 'kibbles'})), harvestActorsByUser: participants});
      const state = await harvest.recordAttempt({...args, sessionId: session.id, creatureTokenUuid: tokens[0].uuid, total, naturalD20});
      if (!quantity) { assert(state.status === 'failed', 'Below-DC standard check must fail.'); continue; }
      assert(state.claimsAllowed === 1 && state.choices[0].quantity === quantity, 'Standard bonus must be quantity at DC +10.');
    }
    for (const token of tokens) await token.unsetFlag('morelord-craftworks', 'harvestAttempts');
    const direct = await harvest.start({creatureContexts: creatures, harvestActorsByUser: participants, rollMode: 'session'});
    assert(Object.values(direct.participants).every(state => state.status === 'awaiting-claim' && state.total === null && state.choices[0].quantity === 1), 'Drakkenheim must offer components without a check or quantity bonus.');
    assert(!Object.keys(direct.harvestRolls).length, 'Drakkenheim must not record a harvesting roll.');
    const playerApp = new HarvestPlayerApp({...api, harvest}, direct, actor.uuid);
    try {
      await playerApp.render({force: true});
      assert(!playerApp.element.querySelector('[data-action="roll-harvest-checks"]'), 'Drakkenheim must not display a Harvest roll button.');
      assert(!playerApp.element.textContent.includes('Harvest DC'), 'Drakkenheim must not display a Harvest DC.');
      assert(playerApp.element.textContent.includes('No Harvest check is required'), 'Drakkenheim must show direct component selection.');
    } finally { await playerApp.close(); }

    const outcomes = await Promise.allSettled(tokens.map(token => harvest.claim({...args, sessionId: direct.id, creatureTokenUuid: token.uuid, materialId: 'fixture-part'})));
    assert(outcomes.filter(row => row.status === 'fulfilled').length === 1, 'Racing Drakkenheim claims must retain the one-creature limit.');
    for (const token of tokens) await token.unsetFlag('morelord-craftworks', 'harvestAttempts');
    const overridden = await harvest.start({creatureContexts: creatures, harvestActorsByUser: participants, harvestAllCreatures: true});
    for (const token of tokens) await harvest.claim({...args, sessionId: overridden.id, creatureTokenUuid: token.uuid, materialId: 'fixture-part'});
    assert(overridden.results.length === 2 && overridden.results.every(row => row.quantity === 1), 'Override permits all creatures without a check.');

    const gather = new GatherService({sessions, materialRegistry: {get: id => id === 'common-poisonous-reagent' ? {materialId: id, name: id} : null}});
    const quantities = [];
    for (const total of [19, 20]) {
      const session = sessions.create({type: 'gather', sceneId: scene.id, terrain: {id: 'grasslands', dc: 10}, gatherActorsByUser: participants, participants: {}, results: []});
      quantities.push((await gather.attempt({...args, sessionId: session.id, total})).result.quantity);
    }
    assert(quantities[1] === quantities[0] + 1, 'Gather DC +10 must add exactly one item.');

    const harvestApp = new HarvestPrototypeApp({...api,
      adapter: {getDeadCreatureTokens: () => tokens.map(document => ({actor: npc, document}))},
      harvest: {buildCreatureContext: async token => creatures.find(creature => creature.tokenUuid === token.document.uuid)}
    });
    harvestApp.preflightCreatures = creatures;
    harvestApp.selectedPreflightCreatureUuids = new Set(creatures.map(creature => creature.tokenUuid));
    await harvestApp.render({force: true});
    const skip = harvestApp.element.querySelector('[name="skipSkillChecks"]');
    const single = harvestApp.element.querySelector('[name="singleSkillCheck"]');
    skip.checked = true; skip.dispatchEvent(new Event('change'));
    assert(single.disabled, 'Skip Skill Checks must disable One Check for All Creatures.');
    skip.checked = false; skip.dispatchEvent(new Event('change'));
    single.checked = true; single.dispatchEvent(new Event('change'));
    assert(skip.disabled, 'One Check for All Creatures must disable Skip Skill Checks.');
    const until = async read => { for (let i = 0; i < 100; i++) {if (read()) return; await new Promise(resolve => setTimeout(resolve, 40));} throw Error('Workflow update timed out.'); };
    await until(() => JSON.parse(game.settings.get('morelord-craftworks', 'harvestOverrides')).singleSkillCheck);
    assert(new HarvestPrototypeApp(api).singleSkillCheck, 'The next Harvest must retain selected overrides.');
    await harvestApp.close();
    const progressActors = [...new Set([actor.uuid, ...MorelordCore.ui.participation.listCharacterActors().map(entry => entry.uuid)])].slice(0, 4);
    const gatherSession = sessions.create({type: 'gather', sceneId: scene.id, terrain: {name: 'Fixture', dc: 10}, gatherActorsByUser: {[game.user.id]: progressActors}, participants: {}, results: []});
    const gatherApp = new GatherApp({...api, gather: {...api.gather, getSceneGatherRecords: () => ({}), getProfiles: () => []}});
    gatherApp.session = gatherSession;
    await gatherApp.render({force: true});
    assert(gatherApp.element.querySelector('[data-gm-gather]')?.textContent.includes('Roll as GM'), 'Gather must offer offline GM recovery on its page.');
    assert(gatherApp.element.querySelector('[data-action="cancel-gather"]'), 'Gather must expose Cancel Gathering.');
    for (const theme of ['dark', 'light']) for (const width of [800, 460]) {
      document.body.classList.remove('theme-dark', 'theme-light'); document.body.classList.add(`theme-${theme}`);
      gatherApp.setPosition({width, left: 20, top: 20}); await tick();
      for (const row of gatherApp.element.querySelectorAll('.ml-roll-progress__row')) {
        const button = row.querySelector('button');
        assert(button.getBoundingClientRect().width < row.getBoundingClientRect().width * 0.75, 'Progress action must retain its natural width beside the character.');
      }
      await globalThis.captureAcquisition?.(gatherApp, `gather-${theme}-${width}`);
    }
    await gatherApp.close();

    const search = await api.requestDeleriumSearch('outer', [actor.uuid]);
    const manager = foundry.applications.instances.get(`morelord-craftworks-search-progress-${search.messageId}`);
    assert(manager?.rendered && manager.element.querySelector('[data-action="reopen"]'), 'Craftworks search must use the shared progress page.');
    for (const theme of ['dark', 'light']) for (const width of [800, 460]) {
      document.body.classList.remove('theme-dark', 'theme-light'); document.body.classList.add(`theme-${theme}`);
      manager.setPosition({left: 20, top: 20, width}); await tick();
      assert(manager.element.scrollWidth <= manager.element.clientWidth + 2, 'Search management page must fit narrow windows.');
      await globalThis.captureAcquisition?.(manager, `search-${theme}-${width}`);
    }
    manager.element.querySelector('[data-action="cancel"]').click();
    await until(() => game.messages.get(search.messageId).getFlag('morelord-craftworks', 'chatSearch').status === 'cancelled');
    await until(() => ![...foundry.applications.instances.values()].some(app => app.actorUuid === actor.uuid && app.session?.id === search.id && app.rendered));
    assert(game.messages.get(search.messageId).getFlag('morelord-craftworks', 'chatSearch').status === 'cancelled', 'Cancellation must be authoritative.');
    await until(() => !manager.rendered);

    const {createRequest, cancelRequest} = await import('../../../morelord-game-master/scripts/requests.mjs');
    const request = await createRequest({kind: 'delerium', zoneId: 'outer', actorIds: [actor.id], blind: true});
    const gmManager = foundry.applications.instances.get(`morelord-game-master-search-progress-${request.id}`);
    assert(gmManager?.rendered && gmManager.constructor === manager.constructor, 'Game Master must consume the same search progress page.');
    assert(request.blind === false && request.whisper.length, 'GM search management remains private.');
    await cancelRequest(request.id);
    await until(() => ![...foundry.applications.instances.values()].some(app => app.actorUuid === actor.uuid && app.session?.messageId === request.id && app.rendered));
  } finally {
    for (const [id, app] of foundry.applications.instances) if (!originalWindows.has(id)) await app.close();
    for (const message of [...game.messages]) if (!originalMessages.has(message.id) && (message.speaker?.actor === actor?.id || message.getFlag('morelord-craftworks', 'chatSearch')?.selectedCharacterUuids?.includes(actor?.uuid) || message.getFlag('morelord-game-master', 'request')?.actorIds?.includes(actor?.id))) await message.delete();
    await game.settings.set('morelord-craftworks', 'harvestOverrides', originalDefaults);
    await game.settings.set('morelord-craftworks', 'harvestNat20DoubleClaim', originalBonus);
    await scene?.delete(); await npc?.delete(); await actor?.delete();
  }
}};
