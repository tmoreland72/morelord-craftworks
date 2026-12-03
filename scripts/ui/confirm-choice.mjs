import { getMorelordCoreApi } from "../core/morelord-core-api.mjs";
import { confirm } from "../../../morelord-core/scripts/ui/confirm-dialog.js";
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function confirmContent(message) {
  return `<p>${escapeHtml(message)}</p>`;
}

export async function confirmChoice(options = {}) {
  const coreConfirm = getMorelordCoreApi()?.ui?.confirm ?? confirm;
  return await coreConfirm({ danger: false, ...options }) === true;
}
