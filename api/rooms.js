import { allowMethods, readJson, sendJson, withError } from "./_lib/http.js";
import { createRoom } from "./_lib/rooms.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["POST"])) return;
  const payload = await readJson(req);
  sendJson(res, await createRoom({
    soupId: payload.soup_id || payload.soupId || "",
    displayName: payload.display_name || payload.displayName || "房主"
  }));
});
