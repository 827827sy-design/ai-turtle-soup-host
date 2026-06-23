import crypto from "node:crypto";

import { askHost } from "./ai-host.js";
import { buildLocalCaseProfile } from "./case-profile.js";
import { env } from "./env.js";
import { getOrCreateBuiltinSoup, getSoupByIdOrSlug, mysteryTypeMeta, toSoupDetail } from "./builtin-soups.js";
import { parseSoupDocument, slugifyTitle } from "./soup-parser.js";
import { insert, select, selectOne, update } from "./supabase.js";

export async function uploadSoup({ sourceText, difficulty = "", mysteryType = "honkaku", tags = [], slug = "" }) {
  const parsed = parseSoupDocument(sourceText);
  const finalSlug = await ensureUniqueSlug(slug || slugifyTitle(parsed.title));
  return insert("soups", {
    slug: finalSlug,
    title: parsed.title,
    source_type: "upload",
    difficulty,
    mystery_type: mysteryType,
    tags,
    surface: parsed.surface,
    truth: parsed.truth,
    facts: parsed.facts,
    misleads: parsed.misleads,
    hints: parsed.hints,
    host_manual: parsed.hostManual,
    profile: buildLocalCaseProfile(parsed),
    is_active: true
  });
}

export async function startBuiltin({ id }) {
  const soup = await getOrCreateBuiltinSoup(id);
  return createLegacyGameResponse(soup, "builtin");
}

export async function startUploaded({ sourceText }) {
  const soup = await uploadSoup({ sourceText, difficulty: "", mysteryType: "honkaku", tags: [] });
  return createLegacyGameResponse(soup, "upload");
}

export async function createRoom({ soupId, displayName }) {
  const soup = await getSoupByIdOrSlug(soupId);
  if (!soup) {
    const error = new Error("没有找到这道汤。");
    error.statusCode = 404;
    throw error;
  }
  const game = await insert("games", {
    soup_id: soup.id,
    status: "playing",
    completion_rate: 0,
    can_reveal: false
  });
  const room = await insert("rooms", {
    code: await generateRoomCode(),
    game_id: game.id,
    status: "playing"
  });
  const player = await insert("room_players", {
    room_id: room.id,
    player_token: crypto.randomBytes(24).toString("base64url"),
    display_name: cleanName(displayName, "房主"),
    role: "owner",
    is_online: true
  });
  await update("rooms", { id: `eq.${room.id}` }, { owner_player_id: player.id });
  return toRoomResponse(room, player, game);
}

export async function joinRoom({ roomCode, displayName }) {
  const room = await getRoomByCode(roomCode);
  const player = await insert("room_players", {
    room_id: room.id,
    player_token: crypto.randomBytes(24).toString("base64url"),
    display_name: cleanName(displayName, "玩家"),
    role: "player",
    is_online: true
  });
  return toRoomResponse(room, player, { id: room.game_id });
}

export async function roomSnapshot({ roomCode, playerToken }) {
  const room = await getRoomByCode(roomCode);
  await requirePlayer(room.id, playerToken);
  const game = await selectOne("games", { select: "*", id: `eq.${room.game_id}` });
  const soup = await selectOne("soups", { select: "*", id: `eq.${game.soup_id}` });
  const players = await select("room_players", { select: "*", room_id: `eq.${room.id}`, order: "created_at.asc" });
  const playerMap = new Map(players.map((player) => [player.id, player]));
  const messages = await select("messages", { select: "*", room_id: `eq.${room.id}`, order: "seq.asc", limit: 300 });
  return {
    room_id: room.id,
    room_code: room.code,
    status: room.status,
    current_job_id: room.current_job_id || null,
    soup: toSoupDetail(soup),
    players: players.map(toPlayerState),
    messages: messages.map((message) => toMessageState(message, playerMap.get(message.player_id)))
  };
}

export async function roomChat({ roomCode, playerToken, content }) {
  const room = await getRoomByCode(roomCode);
  const player = await requirePlayer(room.id, playerToken);
  const text = String(content || "").trim();
  if (!text) {
    const error = new Error("请输入聊天内容。");
    error.statusCode = 400;
    throw error;
  }
  const message = await addMessage({
    roomId: room.id,
    gameId: room.game_id,
    playerId: player.id,
    role: "player",
    action: "chat",
    decision: null,
    content: text,
    debugBasis: "",
    meta: { kind: "chat" }
  });
  return toMessageState(message, player);
}

export async function renameRoomPlayer({ roomCode, playerToken, displayName }) {
  const room = await getRoomByCode(roomCode);
  const player = await requirePlayer(room.id, playerToken);
  const nextName = cleanName(displayName, "");
  if (!nextName) {
    const error = new Error("昵称不能为空。");
    error.statusCode = 400;
    throw error;
  }
  const updated = await update("room_players", { id: `eq.${player.id}` }, {
    display_name: nextName.slice(0, 40)
  });
  return toPlayerState(updated || { ...player, display_name: nextName });
}

export async function createAskJobAndProcess({ roomCode, playerToken, question, action = "ask", runtimeAi = {} }) {
  const room = await getRoomByCode(roomCode);
  const player = await requirePlayer(room.id, playerToken);
  const text = String(question || "").trim();
  if (!text) {
    const error = new Error("请输入你要问主持人的问题。");
    error.statusCode = 400;
    throw error;
  }
  const job = await insert("ask_jobs", {
    room_id: room.id,
    game_id: room.game_id,
    player_id: player.id,
    question: text,
    action,
    status: "queued",
    result: {},
    error: ""
  });
  await addMessage({
    roomId: room.id,
    gameId: room.game_id,
    playerId: player.id,
    role: "player",
    action,
    decision: null,
    content: text,
    debugBasis: "",
    meta: { jobId: job.id, preSaved: true }
  });
  await processAskJob(job.id, runtimeAi);
  const finalJob = await selectOne("ask_jobs", { select: "*", id: `eq.${job.id}` });
  return { job_id: job.id, jobId: job.id, status: finalJob?.status || "done" };
}

export async function getJob(jobId) {
  const job = await selectOne("ask_jobs", { select: "*", id: `eq.${jobId}` });
  if (!job) {
    const error = new Error("没有找到这个主持任务。");
    error.statusCode = 404;
    throw error;
  }
  return {
    job_id: job.id,
    jobId: job.id,
    status: job.status,
    result: job.result || {},
    error: job.error || ""
  };
}

export async function createLegacyAskJob({ sessionId, question, action, runtimeAi = {} }) {
  const [roomCode, playerToken] = parseLegacySessionId(sessionId);
  const job = await createAskJobAndProcess({ roomCode, playerToken, question, action, runtimeAi });
  return { jobId: job.job_id, status: job.status };
}

export async function getLegacyAskJob(jobId) {
  const job = await getJob(jobId);
  return {
    jobId: job.job_id,
    status: job.status,
    result: job.status === "done" ? legacyResultPayload(job.result || {}) : {},
    error: job.error || ""
  };
}

export async function listDebugLogs(limit = 80) {
  const rows = await select("ai_call_logs", {
    select: "*",
    order: "created_at.desc",
    limit: Math.max(1, Math.min(300, Number(limit) || 80))
  });
  return {
    entries: rows.map((item) => ({
      id: item.id,
      at: item.created_at,
      type: "ask",
      action: item.request_payload?.messages?.at?.(-1)?.content || "",
      model: item.model,
      status: item.status,
      latencyMs: item.latency_ms,
      error: item.error || "",
      requestPayload: item.request_payload || {},
      responsePayload: item.response_payload || {}
    })),
    note: "Vercel/Supabase 云端调试后台：展示问答裁判、模型原始输出和耗时。"
  };
}

async function processAskJob(jobId, runtimeAi = {}) {
  const job = await selectOne("ask_jobs", { select: "*", id: `eq.${jobId}` });
  if (!job || !["queued", "running"].includes(job.status)) {
    return;
  }
  const room = await selectOne("rooms", { select: "*", id: `eq.${job.room_id}` });
  const game = await selectOne("games", { select: "*", id: `eq.${job.game_id}` });
  const soup = await selectOne("soups", { select: "*", id: `eq.${game.soup_id}` });
  await update("ask_jobs", { id: `eq.${job.id}` }, { status: "running" });
  await update("rooms", { id: `eq.${room.id}` }, { current_job_id: job.id });

  try {
    let result;
    if (job.action === "reveal") {
      const reply = `汤底：\n${soup.truth}`;
      result = {
        decision: "reveal",
        reply,
        debugBasis: "玩家选择放弃并揭晓汤底。",
        questionCard: {},
        questionScope: {},
        progressDelta: 0,
        completionRate: 100,
        canReveal: true
      };
    } else {
      const history = await select("messages", {
        select: "*",
        room_id: `eq.${room.id}`,
        action: "neq.chat",
        order: "seq.asc",
        limit: 80
      });
      result = buildMechanismResult(soup, job.question, job.action)
        || (job.action === "hint" ? buildPresetHintResult(soup, history) : null);
      if (!result) {
        const aiResult = await askHost({ soup, history, question: job.question, action: job.action, runtimeAi });
        result = aiResult.decision;
        await insert("ai_call_logs", {
          job_id: job.id,
          room_id: room.id,
          game_id: game.id,
          model: runtimeAi.model || env.deepseekModel,
          status: "ok",
          latency_ms: aiResult.latencyMs,
          request_payload: aiResult.requestPayload,
          response_payload: aiResult.responsePayload,
          error: ""
        });
      }
    }

    await addMessage({
      roomId: room.id,
      gameId: game.id,
      playerId: null,
      role: "host",
      action: job.action,
      decision: result.decision,
      content: result.reply,
      debugBasis: result.debugBasis || result.debug_basis || "",
      meta: {
        jobId: job.id,
        questionCard: result.questionCard || result.question_card || {},
        questionScope: result.questionScope || result.question_scope || {},
        completionRate: result.completionRate ?? result.completion_rate ?? 0
      }
    });

    const completionRate = result.completionRate ?? result.completion_rate ?? 0;
    await update("games", { id: `eq.${game.id}` }, {
      completion_rate: Math.max(Number(game.completion_rate || 0), Number(completionRate || 0)),
      can_reveal: Boolean(result.canReveal ?? result.can_reveal ?? false) || Boolean(game.can_reveal)
    });
    await update("ask_jobs", { id: `eq.${job.id}` }, { status: "done", result, error: "" });
  } catch (error) {
    const message = String(error.message || error).slice(0, 1000);
    await update("ask_jobs", { id: `eq.${job.id}` }, { status: "error", error: message });
    await insert("ai_call_logs", {
      job_id: job.id,
      room_id: room.id,
      game_id: game.id,
      model: runtimeAi.model || env.deepseekModel,
      status: "error",
      latency_ms: 0,
      request_payload: {},
      response_payload: {},
      error: message
    });
  } finally {
    await update("rooms", { id: `eq.${room.id}` }, { current_job_id: null });
  }
}

async function addMessage({ roomId, gameId, playerId, role, action, decision, content, debugBasis, meta }) {
  const rows = await select("messages", {
    select: "seq",
    room_id: `eq.${roomId}`,
    order: "seq.desc",
    limit: 1
  });
  const seq = Number(rows?.[0]?.seq || 0) + 1;
  return insert("messages", {
    room_id: roomId,
    game_id: gameId,
    player_id: playerId,
    seq,
    role,
    action,
    decision,
    content,
    debug_basis: debugBasis || "",
    meta: meta || {}
  });
}

function buildMechanismResult(soup, question, action) {
  const mechanism = soup?.profile?.mechanism;
  if (!mechanism || mechanism.type !== "containsAnyCharacter") return null;
  if (action === "hint") return null;

  const text = String(question || "").trim();
  const triggerChars = Array.isArray(mechanism.triggerChars)
    ? mechanism.triggerChars.map((item) => String(item || "")).filter(Boolean)
    : [];

  if (action === "ask") {
    const hitChars = triggerChars.filter((item) => text.includes(item));
    const isYes = hitChars.length > 0;
    return {
      decision: isYes ? "yes" : "no",
      reply: String(mechanism[isYes ? "yesReply" : "noReply"] || (isYes ? "是。" : "不是。")),
      debugBasis: isYes
        ? `机制汤字符判定：玩家问题命中触发字 ${formatZhList(hitChars)}，按本汤机制回答是。`
        : `机制汤字符判定：玩家问题未命中触发字 ${formatZhList(triggerChars)}，按本汤机制回答不是。`,
      questionCard: {
        type: "mechanism",
        rawQuestion: text,
        rule: "containsAnyCharacter",
        triggerChars,
        hitChars
      },
      questionScope: {
        mode: "mechanism",
        ordinaryQuestionUsesStoryFacts: false
      },
      progressDelta: 0,
      completionRate: 0,
      canReveal: false
    };
  }

  if (action === "final") {
    const targetName = String(mechanism.targetName || "").trim();
    const normalized = text.replace(/\s+/g, "");
    const negativeTokens = targetName
      ? [`不是${targetName}`, `${targetName}不是`, `非${targetName}`, `没有${targetName}`]
      : [];
    const negativeHit = negativeTokens.some((item) => normalized.includes(item));
    const isCorrect = Boolean(targetName && normalized.includes(targetName) && !negativeHit);
    return {
      decision: isCorrect ? "final_correct" : "final_wrong",
      reply: String(mechanism[isCorrect ? "finalCorrectReply" : "finalWrongReply"] || (isCorrect ? "抓捕成功。" : "抓捕失败。")),
      debugBasis: isCorrect
        ? `机制汤最终抓捕：玩家明确指认 ${targetName}，与本局卧底一致。`
        : `机制汤最终抓捕：玩家没有明确正确指认 ${targetName}。`,
      questionCard: {
        type: "mechanismFinal",
        rawAnswer: text,
        targetName,
        negativeHit
      },
      questionScope: {
        mode: "final",
        ordinaryQuestionUsesStoryFacts: false
      },
      progressDelta: isCorrect ? 100 : 0,
      completionRate: isCorrect ? 100 : 0,
      canReveal: isCorrect
    };
  }

  return null;
}

function formatZhList(items) {
  const cleanItems = items.map((item) => String(item || "")).filter(Boolean);
  return cleanItems.length ? cleanItems.join("、") : "无";
}

function buildPresetHintResult(soup, history) {
  const presetHints = (Array.isArray(soup.hints) ? soup.hints : [])
    .map((item) => String(item || "").trim())
    .filter(Boolean);
  if (!presetHints.length) return null;

  const priorHints = new Set(history
    .filter((item) => item.role === "host" && item.decision === "hint")
    .map((item) => normalizeHintText(item.content))
    .filter(Boolean));

  const index = presetHints.findIndex((hint) => !priorHints.has(normalizeHintText(hint)));
  if (index < 0) return null;

  return {
    decision: "hint",
    reply: presetHints[index],
    debugBasis: `使用本汤预置提示第 ${index + 1} 条，已避开本局给过的提示。`,
    questionCard: {},
    questionScope: {},
    progressDelta: 1,
    completionRate: 0,
    canReveal: false
  };
}

function normalizeHintText(text) {
  return String(text || "").replace(/\s+/g, "");
}

async function getRoomByCode(roomCode) {
  const room = await selectOne("rooms", { select: "*", code: `eq.${normalizeRoomCode(roomCode)}` });
  if (!room) {
    const error = new Error("房间不存在。");
    error.statusCode = 404;
    throw error;
  }
  return room;
}

async function requirePlayer(roomId, playerToken) {
  if (!playerToken) {
    const error = new Error("缺少玩家凭证。");
    error.statusCode = 401;
    throw error;
  }
  const player = await selectOne("room_players", {
    select: "*",
    room_id: `eq.${roomId}`,
    player_token: `eq.${playerToken}`
  });
  if (!player) {
    const error = new Error("玩家凭证无效。");
    error.statusCode = 401;
    throw error;
  }
  return player;
}

async function ensureUniqueSlug(slug) {
  const base = (slug || "soup").slice(0, 70);
  let candidate = base;
  let index = 2;
  while (await selectOne("soups", { select: "id", slug: `eq.${candidate}` })) {
    candidate = `${base}-${index}`;
    index += 1;
  }
  return candidate;
}

async function generateRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  while (true) {
    const code = Array.from({ length: 6 }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");
    if (!(await selectOne("rooms", { select: "id", code: `eq.${code}` }))) {
      return code;
    }
  }
}

async function createLegacyGameResponse(soup, source) {
  const room = await createRoom({ soupId: soup.id, displayName: "玩家" });
  return {
    sessionId: buildLegacySessionId(room.room_code, room.player_token),
    title: soup.title,
    surface: soup.surface,
    difficulty: soup.difficulty,
    mysteryType: mysteryTypeMeta(soup.mystery_type),
    factsCount: (soup.facts || []).length,
    hintsCount: (soup.hints || []).length,
    hasHostManual: Boolean(soup.host_manual),
    caseProfileReady: Boolean(soup.profile),
    caseProfileSource: soup.profile?.source || "none",
    source,
    roomCode: room.room_code,
    gameId: room.game_id
  };
}

function toRoomResponse(room, player, game) {
  return {
    room_id: room.id,
    room_code: room.code,
    player_id: player.id,
    player_token: player.player_token,
    role: player.role,
    status: room.status,
    game_id: game.id
  };
}

function toPlayerState(player) {
  return {
    id: player.id,
    display_name: player.display_name,
    role: player.role,
    is_online: Boolean(player.is_online)
  };
}

function toMessageState(message, player) {
  return {
    id: message.id,
    seq: message.seq,
    role: message.role,
    action: message.action,
    decision: message.decision,
    content: message.content,
    player_id: message.player_id,
    display_name: player?.display_name || null,
    created_at: message.created_at,
    meta: message.meta || {}
  };
}

function cleanName(value, fallback) {
  return String(value || "").trim().slice(0, 40) || fallback;
}

function normalizeRoomCode(value) {
  return String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

function buildLegacySessionId(roomCode, playerToken) {
  return `${roomCode}:${playerToken}`;
}

function parseLegacySessionId(sessionId) {
  if (!String(sessionId || "").includes(":")) {
    const error = new Error("会话格式不正确，请重新开局。");
    error.statusCode = 400;
    throw error;
  }
  const [roomCode, playerToken] = String(sessionId).split(/:(.*)/s);
  return [normalizeRoomCode(roomCode), playerToken || ""];
}

function legacyResultPayload(result) {
  return {
    decision: result.decision || "unknown",
    reply: result.reply || "",
    debugBasis: result.debugBasis || result.debug_basis || "",
    questionCard: result.questionCard || result.question_card || {},
    questionScope: result.questionScope || result.question_scope || {},
    progressDelta: result.progressDelta ?? result.progress_delta ?? 0,
    completionRate: result.completionRate ?? result.completion_rate ?? 0,
    canReveal: result.canReveal ?? result.can_reveal ?? false,
    demoMode: false
  };
}
