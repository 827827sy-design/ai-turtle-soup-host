import { env, hasAiKey, hasSupabase } from "./_lib/env.js";
import { allowMethods, sendJson, withError } from "./_lib/http.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["GET"])) return;
  sendJson(res, {
    ok: true,
    app: env.appName,
    env: env.appEnv,
    has_ai_key: hasAiKey(),
    has_supabase: hasSupabase()
  });
});
