import {MODULE_ID, MODULE_TITLE} from '../constants.mjs';

export async function postResearchRecipes(actor, recipes) {
  if (!recipes.length) return null;
  const escape = value => foundry.utils.escapeHTML(String(value ?? ''));
  const links = recipes.map(recipe => `<li><a href="#" data-ml-craftworks-research-recipe="${escape(recipe.id)}" data-actor-uuid="${escape(actor.uuid)}">${escape(recipe.name)}</a></li>`).join('');
  return ChatMessage.create({
    speaker: ChatMessage.getSpeaker({actor}),
    whisper: MorelordCore.users.list().filter(user => user.isGM || actor.testUserPermission(user, 'OWNER')).map(user => user.id),
    content: MorelordCore.ui.itemCard({title: 'Recipes Learned', icon: 'fa-solid fa-book-open', recipientName: actor.name,
      bodyHTML: `<ul>${links}</ul>`, footer: MODULE_TITLE}),
    flags: {[MODULE_ID]: {research: {actorUuid: actor.uuid, recipeIds: recipes.map(recipe => recipe.id)}}}
  });
}
