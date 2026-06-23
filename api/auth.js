import { allowMethods, sendJson, withError } from "./_lib/http.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["POST"])) return;
  sendJson(res, { ok: true, disabled: true });
});
