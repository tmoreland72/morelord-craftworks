import { assert } from '../../../morelord-core/scripts/testing/in-game.js';
import { Dnd5eAdapter } from '../adapters/dnd5e-adapter.mjs';
import { SocketService } from '../socket/socket-service.mjs';

export const sharedServicesCheck = {
  id: 'craftworks.shared-inventory-and-transport',
  async run() {
    if (!game.user.isGM) return { skip: true, reason: 'GM fixture required' };
    const actor = await Actor.create({ name: 'Core consolidation regression fixture', type: 'character' });
    let unsubscribe;
    try {
      const adapter = new Dnd5eAdapter();
      const source = new CONFIG.Item.documentClass({ name: 'Regression material', type: 'loot',
        flags: { 'morelord-craftworks': { materialId: 'core-regression-material' } }, system: { quantity: 1 } });
      const first = await adapter.addItemToActor(actor, source, 2);
      const second = await adapter.addItemToActor(actor, source, 3);
      assert(first.id === second.id && second.system.quantity === 5, 'Core stacks material awards and adapter returns the owned Item');
      const socket = new SocketService();
      unsubscribe = socket.on('regression.core-consolidation', (data, context) => ({ value: data.value, sender: context.senderUserId }));
      const response = await socket.executeAsGm('regression.core-consolidation', { value: 42 }, { gmUserId: game.user.id });
      assert(response.value === 42 && response.sender === game.user.id, 'Core preserves explicit session GM and sender context');
    } finally { unsubscribe?.(); await actor.delete(); }
  }
};
