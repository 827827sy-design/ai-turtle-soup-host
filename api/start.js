import { allowMethods, readJson, sendJson, withError } from "./_lib/http.js";
import { startUploaded } from "./_lib/rooms.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["POST"])) return;
  const payload = await readJson(req);
  sendJson(res, await startUploaded({ sourceText: payload.sourceText || payload.source_text || "" }));
});
