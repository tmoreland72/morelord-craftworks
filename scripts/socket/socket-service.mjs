import { MODULE_ID } from "../constants.mjs";
import { getMorelordCoreApi } from "../core/morelord-core-api.mjs";
import { warn } from "../core/logger.mjs";

/** Preserve Craftworks' message contract over Core's shared transport. */
export class SocketService {
  #channel = null;

  #getChannel() {
    if (!this.#channel) {
      const socket = getMorelordCoreApi()?.socket;
      if (!socket?.createChannel) throw new Error("Morelord Core socket transport is not ready.");
      this.#channel = socket.createChannel(MODULE_ID);
    }
    return this.#channel;
  }

  on(type, handler) {
    return this.#getChannel().on(type, async (data, execution) => {
      try { return await handler(data, { ...execution, data }); }
      catch (error) {
        warn(`Socket handler '${type}' failed.`, error);
        ui.notifications?.error?.(`Morelord Craftworks socket error: ${error.message ?? String(error)}`);
      }
    });
  }

  async emit(type, data = {}, { targetUserId = null } = {}) {
    try { return await this.#getChannel().emit(type, data, { targetUserId }); }
    catch (error) {
      warn(`Socketlib send '${type}' failed.`, error);
      ui.notifications?.error?.(`Morelord Craftworks socket send failed: ${error.message ?? String(error)}`);
    }
  }

  ping(targetUserId = null) {
    return this.emit("debug.ping", { message: `Ping from ${game.user.name}` }, { targetUserId });
  }

  async executeAsGm(type, data = {}, { gmUserId = null } = {}) {
    const channel = this.#getChannel();
    if (gmUserId) {
      const owner = game.users.get(gmUserId);
      if (!owner?.isGM || !owner.active) throw new Error("The GM who started this session must be connected.");
      return channel.executeAsUser(type, data, gmUserId);
    }
    return channel.executeAsGM(type, data);
  }
}
