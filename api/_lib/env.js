function normalizeSupabaseUrl(value) {
  return String(value || "").trim().replace(/\/rest\/v1\/?$/i, "");
}

export const env = {
  appName: process.env.APP_NAME || "AI 海龟汤主持人",
  appEnv: process.env.VERCEL ? "vercel" : (process.env.APP_ENV || "local"),
  deepseekApiKey: process.env.DEEPSEEK_API_KEY || "",
  deepseekBaseUrl: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com",
  deepseekModel: process.env.DEEPSEEK_MODEL || "deepseek-v4-flash",
  deepseekImportModel: process.env.DEEPSEEK_IMPORT_MODEL || "deepseek-v4-pro",
  deepseekAskModel: process.env.DEEPSEEK_ASK_MODEL || "deepseek-v4-flash",
  aiTemperature: Number(process.env.AI_TEMPERATURE || 0.1),
  supabaseUrl: normalizeSupabaseUrl(process.env.SUPABASE_URL),
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || "",
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || ""
};

export function hasAiKey() {
  return Boolean(env.deepseekApiKey);
}

export function getRuntimeAiConfig(req, defaultModel = env.deepseekAskModel) {
  const apiKey = String(req?.headers?.["x-deepseek-api-key"] || "").trim();
  const model = String(req?.headers?.["x-deepseek-model"] || defaultModel || env.deepseekModel).trim();
  return {
    apiKey,
    model: model && model.length <= 80 ? model : defaultModel
  };
}

export function hasRuntimeAiKey(req) {
  return Boolean(String(req?.headers?.["x-deepseek-api-key"] || "").trim() || env.deepseekApiKey);
}

export function hasSupabase() {
  return Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
}

export function requireSupabase() {
  if (!hasSupabase()) {
    const error = new Error("Supabase 环境变量未配置，请先填写 SUPABASE_URL 和 SUPABASE_SERVICE_ROLE_KEY");
    error.statusCode = 500;
    throw error;
  }
}
