import { allowMethods, readJson, sendJson, withError } from "./_lib/http.js";
import { createLegacyAskJob } from "./_lib/rooms.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["POST"])) return;
  const payload = await readJson(req);
  sendJson(res, await createLegacyAskJob({
    sessionId: payload.sessionId || payload.session_id || "",
    question: payload.question || "",
    action: payload.action || "ask"
  }));
});
