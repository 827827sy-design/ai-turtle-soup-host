import { env, hasRuntimeAiKey } from "./_lib/env.js";
import { allowMethods, sendJson, withError } from "./_lib/http.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["GET"])) return;
  sendJson(res, {
    model: env.deepseekModel,
    importModel: env.deepseekImportModel,
    askModel: env.deepseekAskModel,
    baseUrl: env.deepseekBaseUrl,
    hasApiKey: hasRuntimeAiKey(req),
    accessRequired: false,
    authenticated: true,
    cloud: true,
    supabase: {
      url: env.supabaseUrl,
      anonKey: env.supabaseAnonKey
    }
  });
});
