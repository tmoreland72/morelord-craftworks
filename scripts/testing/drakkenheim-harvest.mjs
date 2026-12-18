import {assert} from '../../../morelord-core/scripts/testing/in-game.js';

export const drakkenheimHarvestCheck = {id: 'craftworks.drakkenheim-direct-harvest-navigation-and-replacement', async run() {
  assert(game.world.id === 'dev1' && game.user.isGM, 'Dev1 GM required.');
  const api = game.modules.get('morelord-craftworks').api;
  const materials = api.materials.all().slice(0, 2);
  assert(materials.length === 2, 'Two installed materials required.');
  const until = async (read, message) => {for (let i=0;i<150;i++){if(read())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error(message);};
  const originalWindows = new Set(foundry.applications.instances.keys());
  let actor, scene, session, app;
  try {
    actor = await Actor.create({name: 'Drakkenheim harvest regression', type: 'character'});
    scene = await Scene.create({name: 'Drakkenheim harvest regression', width: 1000, height: 1000});
    const tokens = await scene.createEmbeddedDocuments('Token', [0,1].map(index=>({name: `Harvest creature ${index+1}`, x:index*100,y:0})));
    session = await api.harvest.start({creatureContexts: tokens.map(token=>({tokenUuid: token.uuid, name: token.name, dc:1000, harvestMode:'drakkenheim', components:materials.map((material,index)=>({...material,id:`${token.id}-${index}`,matched:true,componentName:material.name}))})),harvestActorsByUser:{[game.user.id]:[actor.uuid]},rollMode:'session'});
    await api.socket.emit('harvest.open',{session,actorUuid:actor.uuid},{targetUserId:game.user.id});
    await until(()=>{app=foundry.applications.instances.get(`morelord-craftworks-harvest-player-${actor.id}`);return app?.rendered;},'Player window did not open.');
    const button = action => app.element.querySelector(`[data-action="${action}"]`);
    const navigate = async (action,index)=>{button(action).click();await until(()=>!app.navigating && session.participantProgress?.[actor.uuid]===index && app.element.querySelector('[data-creature-token]')?.dataset.creatureToken===tokens[index].uuid,'Navigation did not resolve.');};
    assert(!button('roll-harvest-checks') && !app.element.textContent.includes('Harvest DC'),'Drakkenheim must require no check or DC.');
    assert(button('previous-creature').disabled && !button('next-creature').disabled,'First creature navigation boundaries must be correct.');
    assert(!button('pass-creature') && !app.element.textContent.includes('Skip Creature'),'Skip Creature must be removed.');
    const before = JSON.stringify(session.participants);
    await navigate('next-creature',1);
    assert(button('next-creature').disabled && !button('previous-creature').disabled,'Last creature must permit Previous Creature.');
    await navigate('previous-creature',0);
    assert(JSON.stringify(session.participants)===before && !session.results.length,'Browsing must not consume attempts or claims.');
    const claim = index=>app.element.querySelector(`[data-action="claim"][data-component="${tokens[session.participantProgress?.[actor.uuid]??0].id}-${index}"]`);
    claim(0).click();
    await until(()=>session.results.length===1 && !claim(1)?.disabled,'First claim must leave other components clickable.');
    const original=session.results[0];
    claim(1).click();
    await until(()=>document.querySelector('.ml-confirm-dialog button[data-action="no"]'),'Replacement confirmation must open.');
    document.querySelector('.ml-confirm-dialog button[data-action="no"]').click();
    await until(()=>!document.querySelector('.ml-confirm-dialog') && !claim(1)?.disabled,'Cancel must close the confirmation.');
    assert(session.results[0]===original,'Cancelling replacement must retain the original reservation.');
    claim(1).click();
    await until(()=>document.querySelector('.ml-confirm-dialog button[data-action="yes"]'),'Replacement confirmation must reopen.');
    document.querySelector('.ml-confirm-dialog button[data-action="yes"]').click();
    await until(()=>session.results.length===1 && session.results[0].componentId===`${tokens[0].id}-1`,'Confirmed replacement must swap the reservation.');
    await until(()=>!document.querySelector('.ml-confirm-dialog'),'Confirmed dialog must finish closing.');
    assert(session.results[0].quantity===1 && session.results[0].rollTotal===null,'Replacement must grant no roll bonus.');
    await navigate('next-creature',1);
    assert(!claim(0).disabled,'Another creature must offer replacement claims.');
    claim(0).click();
    await until(()=>document.querySelector('.ml-confirm-dialog button[data-action="yes"]'),'Cross-creature replacement must confirm.');
    document.querySelector('.ml-confirm-dialog button[data-action="yes"]').click();
    await until(()=>session.results.length===1 && session.results[0].creatureTokenUuid===tokens[1].uuid,'Cross-creature replacement must preserve the one-component limit.');
    await navigate('previous-creature',0);
    assert(!claim(1).disabled,'Released components must be claimable again.');
    for(const width of [1100,700]){app.setPosition({width,left:20,top:20});await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));await globalThis.captureHarvestCorrection?.(app.id,width);}
    await navigate('next-creature',1);
    button('done-creature').click();
    await until(()=>!app.rendered && session.completedParticipantIds?.includes(actor.uuid),'Done must finish without awarding inventory.');
    assert(session.results.length===1 && actor.items.size===0,'Finishing must retain one reservation for GM finalization.');
  } catch(error) {
    throw new Error(`${error.message}; notifications: ${document.querySelector('#notifications')?.textContent}; results: ${JSON.stringify(session?.results?.map(result=>({id:result.id,component:result.componentId,creature:result.creatureTokenUuid})))}; states: ${JSON.stringify(session?.participants)}`);
  } finally {
    for(const dialog of [...foundry.applications.instances.values()])if(!originalWindows.has(dialog.id) && dialog.element?.classList.contains('ml-confirm-dialog'))await dialog.close();
    await app?.close();if(session)api.sessions.delete(session.id);await scene?.delete();await actor?.delete();
  }
}};
