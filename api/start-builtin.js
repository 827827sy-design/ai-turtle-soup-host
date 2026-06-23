import { allowMethods, readJson, sendJson, withError } from "./_lib/http.js";
import { startBuiltin } from "./_lib/rooms.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["POST"])) return;
  const payload = await readJson(req);
  sendJson(res, await startBuiltin({ id: payload.id || payload.slug || "" }));
});
