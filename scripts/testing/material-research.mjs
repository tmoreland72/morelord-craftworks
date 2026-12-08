import {assert} from '../../../morelord-core/scripts/testing/in-game.js';
import {activeMaterialAcquisition, materialAcquisition} from '../materials/material-sources.mjs';
import {getHiddenRecipeIds, setHiddenRecipeIds} from '../core/settings.mjs';
import {researchMaterials} from '../recipes/material-research.mjs';
import {isResearchSupply} from '../../data/material-research.mjs';
export const materialResearchCheck = {id: 'craftworks.material-research', async run() {
  assert(game.world.id === 'dev1' && game.user.isGM, 'Dev1 GM required.');
  const api = game.modules.get('morelord-craftworks').api, ID = 'morelord-craftworks';
  const acquisition = activeMaterialAcquisition(api);
  const material = api.materials.all().find(row => row.packId !== 'monsters-of-drakkenheim' && Object.values(materialAcquisition(row, acquisition)).some(Boolean));
  const supply = api.materials.all().find(isResearchSupply);
  const player = MorelordCore.users.list().find(user => !user.isGM);
  assert(material && supply && player, 'Active acquired material, purchased supply, and player are required.');
  const hidden = getHiddenRecipeIds(), enabled = game.settings.get(ID, 'discoverRecipesThroughResearch'), ids = [];
  const fixtures = []; let browser;
  const executeAsGm = api.socket.executeAsGm;
  api.socket.executeAsGm = (type, data, options) => executeAsGm.call(api.socket, type, data, {...options, gmUserId: game.user.id});
  try {
    await game.settings.set(ID, 'discoverRecipesThroughResearch', true);
    const actor = await Actor.create({name: 'Research regression character', type: 'character', ownership: {[player.id]: 3}}); fixtures.push(actor);
    const party = await Actor.create({name: 'Research regression party', type: 'group', system: {members: [{actor: actor.id}]}}); fixtures.push(party);
    const item = {name: material.name, type: 'loot', system: {quantity: 1}, flags: {[ID]: {...material}}};
    await actor.createEmbeddedDocuments('Item', [item]);
    await party.createEmbeddedDocuments('Item', [item]);
    const base = api.recipes.all().find(recipe => recipe.packId === material.packId) ?? api.recipes.all()[0];
    const requirement = (row, quantity) => ({type: 'match', match: {materialId: row.materialId}, quantity, sameMaterial: true});
    for (const [suffix, requirements] of [['discover', [requirement(material, 2), requirement(supply, 1)]], ['short', [requirement(material, 3)]], ['purchased', [requirement(supply, 1)]]]) {
      const id = `research-regression-${suffix}-${foundry.utils.randomID()}`; ids.push(id);
      api.recipes._recipes.set(id, {...structuredClone(base), id, name: `Research regression ${suffix}`, requirementGroups: [{id: 'fixture', requirements}]});
    }
    await setHiddenRecipeIds(new Set([...hidden, ...ids]));
    const before = JSON.stringify([actor.items.map(item => item.toObject()), party.items.map(item => item.toObject())]);
    const result = await api.researchMaterials(actor.uuid);
    const cards = [...game.messages].filter(message => message.getFlag(ID, 'research')?.actorUuid === actor.uuid);
    assert(cards.length === 1 && result.every(recipe => cards[0].content.includes(foundry.utils.escapeHTML(recipe.name))), 'One chat card lists every newly learned recipe.');
    assert(cards[0].whisper.includes(player.id) && cards[0].whisper.includes(game.user.id), 'The character owner and GM receive the private card.');
    assert(result.some(recipe => recipe.id === ids[0]) && !result.some(recipe => ids.slice(1).includes(recipe.id)), 'Combined inventories discover only the recipe with sufficient acquired ingredients.');
    assert(actor.getFlag(ID, 'researchedRecipeIds').includes(ids[0]), 'Discovery persists on the character.');
    assert(getHiddenRecipeIds().has(ids[0]), 'Discovery does not reveal the recipe globally.');
    assert(before === JSON.stringify([actor.items.map(item => item.toObject()), party.items.map(item => item.toObject())]), 'Research consumes no materials.');
    assert(!(await api.researchMaterials(actor.uuid)).some(recipe => recipe.id === ids[0]), 'Repeated Research does not learn the same recipe twice.');
    assert([...game.messages].filter(message => message.getFlag(ID, 'research')?.actorUuid === actor.uuid).length === 1, 'Repeated Research creates no duplicate discovery card.');
    const stranger = MorelordCore.users.list().find(user => !user.isGM && user.id !== player.id);
    if (stranger) { let rejected = false; try {await researchMaterials(api, actor.uuid, stranger);} catch {rejected = true;} assert(rejected, 'A different player cannot research for this character.'); }
    await game.settings.set(ID, 'discoverRecipesThroughResearch', false);
    let disabled = false; try {await api.researchMaterials(actor.uuid);} catch {disabled = true;} assert(disabled, 'The GM setting disables Research at authority.');
    await game.settings.set(ID, 'discoverRecipesThroughResearch', true);
    browser = await api.openRecipes({crafterActorUuid: actor.uuid});
    assert(browser.element.querySelector('[data-action="research-materials"]'), 'Research button renders in Recipes.');
    return {combinedInventory: true, quantities: true, noConsumption: true, persistentKnowledge: true, setting: true};
  } finally {
    api.socket.executeAsGm = executeAsGm;
    for (const message of [...game.messages]) if (fixtures.some(actor => actor.uuid === message.getFlag(ID, 'research')?.actorUuid)) await message.delete();
    await browser?.close(); for (const id of ids) api.recipes._recipes.delete(id);
    await setHiddenRecipeIds(hidden); await game.settings.set(ID, 'discoverRecipesThroughResearch', enabled);
    for (const fixture of fixtures.reverse()) await fixture.delete();
  }
}};

let playerFixture;
export async function preparePlayerResearchCheck() {
  assert(game.world.id === 'dev1' && game.user.isGM, 'Dev1 GM required.');
  const api = game.modules.get('morelord-craftworks').api, ID = 'morelord-craftworks';
  const acquisition = activeMaterialAcquisition(api), hidden = getHiddenRecipeIds();
  const material = api.materials.all().find(row => row.packId !== 'monsters-of-drakkenheim' && Object.values(materialAcquisition(row, acquisition)).some(Boolean));
  const supply = api.materials.all().find(isResearchSupply), player = MorelordCore.users.list().find(user => !user.isGM && !user.active);
  assert(material && supply && player, 'A disconnected test player and enabled material catalog are required.');
  playerFixture = {hidden, enabled: game.settings.get(ID, 'discoverRecipesThroughResearch'), fixtures: [], api};
  try {
    const actor = await Actor.create({name: 'Player Research regression', type: 'character', ownership: {[player.id]: 3}}); playerFixture.fixtures.push(actor);
    const group = await Actor.create({name: 'Player Research regression party', type: 'group', system: {members: [{actor: actor.id}]}}); playerFixture.fixtures.push(group);
    const item = {name: material.name, type: 'loot', system: {quantity: 1}, flags: {[ID]: {...material}}};
    await actor.createEmbeddedDocuments('Item', [item]); await group.createEmbeddedDocuments('Item', [item]);
    const id = `player-research-regression-${foundry.utils.randomID()}`;
    const recipe = {...structuredClone(api.recipes.all()[0]), id, name: 'Player Research regression recipe', requirementGroups: [{id: 'fixture', requirements: [{match: {materialId: material.materialId}, quantity: 2}, {match: {materialId: supply.materialId}, quantity: 1}]}]};
    playerFixture.recipeId = id; api.recipes._recipes.set(id, recipe);
    await setHiddenRecipeIds(new Set([...hidden, id])); await game.settings.set(ID, 'discoverRecipesThroughResearch', true);
    return {actorUuid: actor.uuid, recipe, playerName: player.name, gmUserId: game.user.id};
  } catch (error) { await cleanupPlayerResearchCheck(); throw error; }
}

export async function cleanupPlayerResearchCheck() {
  if (!playerFixture) return;
  const {api, fixtures, recipeId, hidden, enabled} = playerFixture; playerFixture = null;
  for (const message of [...game.messages]) if (fixtures.some(actor => actor.uuid === message.getFlag('morelord-craftworks', 'research')?.actorUuid)) await message.delete();
  if (recipeId) api.recipes._recipes.delete(recipeId);
  await setHiddenRecipeIds(hidden); await game.settings.set('morelord-craftworks', 'discoverRecipesThroughResearch', enabled);
  for (const fixture of fixtures.reverse()) await fixture.delete();
}

export async function verifyPlayerResearchCheck({actorUuid, recipe, gmUserId}) {
  assert(game.world.id === 'dev1' && !game.user.isGM, 'Dev1 player required.');
  const api = game.modules.get('morelord-craftworks').api;
  api.recipes._recipes.set(recipe.id, recipe);
  const executeAsGm = api.socket.executeAsGm;
  api.socket.executeAsGm = (type, data, options) => executeAsGm.call(api.socket, type, data, {...options, gmUserId});
  let app, chat;
  try {
    const actor = await fromUuid(actorUuid);
    assert(actor.isOwner, 'The player owns the fixture character.');
    app = await api.openRecipes({crafterActorUuid: actorUuid});
    const button = app.element.querySelector('[data-action="research-materials"]');
    assert(button && !button.disabled, 'The player-facing Research button is enabled.');
    button.click();
    const deadline = Date.now() + 120000;
    while ((!app.researchResults || app.researchBusy) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
    assert(app.researchResults?.some(entry => entry.id === recipe.id), 'The actual player click learns the recipe through the active GM.');
    assert(actor.getFlag('morelord-craftworks', 'researchedRecipeIds')?.includes(recipe.id), 'Character knowledge reaches the player client.');
    const message = [...game.messages].find(message => message.getFlag('morelord-craftworks', 'research')?.actorUuid === actorUuid);
    assert(message?.isContentVisible && message.content.includes(recipe.name), 'The player sees the named discovery card.');
    chat = await MorelordCore.ui.openChatMessage(message);
    const link = chat.element.querySelector(`[data-ml-craftworks-research-recipe="${recipe.id}"]`);
    assert(link, 'The learned recipe is linked in the rendered card.');
    for (const width of [480,360]) {chat.setPosition({width}); await new Promise(resolve=>requestAnimationFrame(resolve)); const content=chat.element.querySelector('.window-content'); assert(content.scrollWidth <= content.clientWidth + 1, 'The discovery card fits normal and narrow chat windows.');}
    link.click();
    const linkDeadline = Date.now() + 10000;
    while (![...foundry.applications.instances.values()].some(window => window.rendered && window.recipeIds?.has(recipe.id)) && Date.now() < linkDeadline) await new Promise(resolve => setTimeout(resolve,100));
    const focused = [...foundry.applications.instances.values()].find(window => window.rendered && window.recipeIds?.has(recipe.id));
    assert(focused, 'Clicking the card opens the learned recipe in Recipes.');
    await focused.close();
    const overview = await MorelordCore.party.overview();
    assert(overview.actors.every(actor => actor.isOwner), 'Party Overview includes only owned characters for a player.');
    assert(overview.history.some(entry => entry.name === recipe.name), 'The player sees their discovery in history.');
    return {playerButton: true, gmAuthority: true, learnedKnowledge: true, permittedOverview: true};
  } finally { api.socket.executeAsGm = executeAsGm; await chat?.close(); await app?.close(); api.recipes._recipes.delete(recipe.id); }
}
