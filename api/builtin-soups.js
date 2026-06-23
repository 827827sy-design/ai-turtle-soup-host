import { listBuiltinSoups } from "./_lib/builtin-soups.js";
import { allowMethods, sendJson, withError } from "./_lib/http.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["GET"])) return;
  sendJson(res, { soups: await listBuiltinSoups() });
});
