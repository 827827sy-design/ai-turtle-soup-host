import { env, getRuntimeAiConfig, hasRuntimeAiKey, hasSupabase } from "./_lib/env.js";
import { listBuiltinSoups, toSoupDetail } from "./_lib/builtin-soups.js";
import { allowMethods, readJson, sendJson, withError } from "./_lib/http.js";
import {
  createAskJobAndProcess,
  createLegacyAskJob,
  createRoom,
  getJob,
  getLegacyAskJob,
  joinRoom,
  listDebugLogs,
  roomChat,
  roomSnapshot,
  startBuiltin,
  startUploaded,
  uploadSoup
} from "./_lib/rooms.js";

export default withError(async function handler(req, res) {
  const path = getApiPath(req);
  const method = req.method || "GET";

  if (method === "GET" && path === "/config") {
    return sendJson(res, {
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
  }

  if (method === "GET" && path === "/health") {
    return sendJson(res, {
      ok: true,
      app: env.appName,
      env: env.appEnv,
      has_ai_key: hasRuntimeAiKey(req),
      has_supabase: hasSupabase()
    });
  }

  if (method === "POST" && path === "/auth") {
    return sendJson(res, { ok: true, disabled: true });
  }

  if (method === "GET" && path === "/builtin-soups") {
    return sendJson(res, { soups: await listBuiltinSoups() });
  }

  if (method === "POST" && path === "/soups/upload") {
    const payload = await readJson(req);
    const soup = await uploadSoup({
      sourceText: payload.source_text || payload.sourceText || "",
      difficulty: payload.difficulty || "",
      mysteryType: payload.mystery_type || payload.mysteryType || "honkaku",
      tags: Array.isArray(payload.tags) ? payload.tags : [],
      slug: payload.slug || ""
    });
    return sendJson(res, toSoupDetail(soup));
  }

  if (method === "POST" && path === "/start-builtin") {
    const payload = await readJson(req);
    return sendJson(res, await startBuiltin({ id: payload.id || payload.slug || "" }));
  }

  if (method === "POST" && path === "/start") {
    const payload = await readJson(req);
    return sendJson(res, await startUploaded({ sourceText: payload.sourceText || payload.source_text || "" }));
  }

  if (method === "POST" && path === "/rooms") {
    const payload = await readJson(req);
    return sendJson(res, await createRoom({
      soupId: payload.soup_id || payload.soupId || "",
      displayName: payload.display_name || payload.displayName || "房主"
    }));
  }

  const joinMatch = path.match(/^\/rooms\/([^/]+)\/join$/);
  if (method === "POST" && joinMatch) {
    const payload = await readJson(req);
    return sendJson(res, await joinRoom({
      roomCode: decodeURIComponent(joinMatch[1]),
      displayName: payload.display_name || payload.displayName || "玩家"
    }));
  }

  const snapshotMatch = path.match(/^\/rooms\/([^/]+)\/snapshot$/);
  if (method === "GET" && snapshotMatch) {
    const url = new URL(req.url || "", "https://example.local");
    return sendJson(res, await roomSnapshot({
      roomCode: decodeURIComponent(snapshotMatch[1]),
      playerToken: url.searchParams.get("player_token") || ""
    }));
  }

  const chatMatch = path.match(/^\/rooms\/([^/]+)\/chat$/);
  if (method === "POST" && chatMatch) {
    const payload = await readJson(req);
    return sendJson(res, await roomChat({
      roomCode: decodeURIComponent(chatMatch[1]),
      playerToken: payload.player_token || payload.playerToken || "",
      content: payload.content || ""
    }));
  }

  const askRoomMatch = path.match(/^\/rooms\/([^/]+)\/ask$/);
  if (method === "POST" && askRoomMatch) {
    const payload = await readJson(req);
    return sendJson(res, await createAskJobAndProcess({
      roomCode: decodeURIComponent(askRoomMatch[1]),
      playerToken: payload.player_token || payload.playerToken || "",
      question: payload.question || "",
      action: payload.action || "ask",
      runtimeAi: getRuntimeAiConfig(req, env.deepseekAskModel)
    }));
  }

  const jobMatch = path.match(/^\/jobs\/([^/]+)$/);
  if (method === "GET" && jobMatch) {
    return sendJson(res, await getJob(decodeURIComponent(jobMatch[1])));
  }

  if (method === "POST" && path === "/ask-jobs") {
    const payload = await readJson(req);
    return sendJson(res, await createLegacyAskJob({
      sessionId: payload.sessionId || payload.session_id || "",
      question: payload.question || "",
      action: payload.action || "ask",
      runtimeAi: getRuntimeAiConfig(req, env.deepseekAskModel)
    }));
  }

  const legacyJobMatch = path.match(/^\/ask-jobs\/([^/]+)$/);
  if (method === "GET" && legacyJobMatch) {
    return sendJson(res, await getLegacyAskJob(decodeURIComponent(legacyJobMatch[1])));
  }

  if (method === "GET" && path === "/debug/logs") {
    const url = new URL(req.url || "", "https://example.local");
    return sendJson(res, await listDebugLogs(url.searchParams.get("limit") || "80"));
  }

  if (!allowMethods(req, res, ["GET", "POST"])) return;
  const error = new Error(`接口不存在：${path}`);
  error.statusCode = 404;
  throw error;
});

function getApiPath(req) {
  const url = new URL(req.url || "", "https://example.local");
  let path = url.pathname || "/";
  if (path === "/api") {
    return "/";
  }
  if (path.startsWith("/api/")) {
    path = path.slice(4);
  }
  return path || "/";
}
