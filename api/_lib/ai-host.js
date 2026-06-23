import { env } from "./env.js";

const VALID_DECISIONS = new Set([
  "yes", "no", "both", "irrelevant", "partial", "close", "unknown",
  "hint", "final_correct", "final_partial", "final_wrong", "reveal", "blocked"
]);

export class AiUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.statusCode = 502;
  }
}

export async function askHost({ soup, history, question, action, runtimeAi = {} }) {
  const apiKey = runtimeAi.apiKey || env.deepseekApiKey;
  const model = runtimeAi.model || env.deepseekModel;
  if (!apiKey) {
    throw new AiUnavailableError("DeepSeek API Key 未配置，无法裁判。");
  }
  let lastError = null;
  let totalLatencyMs = 0;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const payload = buildDeepSeekPayload(soup, history, question, action, model);
    if (attempt) {
      payload.messages[payload.messages.length - 1].content += "\n\n【格式重试】上一次没有返回可解析 JSON。这次必须只返回一个 JSON 对象，不要空回复，不要 Markdown，不要解释。";
    }
    const started = Date.now();
    const response = await fetch(`${env.deepseekBaseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json"
      },
      body: JSON.stringify(payload)
    });
    const text = await response.text();
    totalLatencyMs += Date.now() - started;
    if (!response.ok) {
      throw new AiUnavailableError(`DeepSeek API 调用失败：${response.status} ${text.slice(0, 300)}`);
    }
    let data = {};
    try {
      data = JSON.parse(text);
    } catch (error) {
      throw new AiUnavailableError(`DeepSeek 返回非 JSON：${text.slice(0, 300)}`);
    }
    const content = data.choices?.[0]?.message?.content || "";
    try {
      return {
        decision: normalizeAiResult(content),
        requestPayload: safeRequestPayload(payload),
        responsePayload: {
          id: data.id,
          model: data.model,
          usage: data.usage,
          content,
          finish_reason: data.choices?.[0]?.finish_reason,
          format_retry_count: attempt
        },
        latencyMs: totalLatencyMs
      };
    } catch (error) {
      lastError = new AiUnavailableError(`${error.message || error}；原始返回：${String(content).slice(0, 300)}`);
    }
  }
  throw lastError || new AiUnavailableError("DeepSeek 没有返回可用裁判结果。");
}

function buildDeepSeekPayload(soup, history, question, action, model) {
  const actionBlock = buildActionSpecificPromptBlock(soup, history, action);
  return {
    model,
    thinking: { type: "disabled" },
    temperature: env.aiTemperature,
    max_tokens: 2200,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: buildHostPrompt(soup) },
      ...history.slice(-18).map((item) => ({
        role: item.role === "host" ? "assistant" : "user",
        content: item.content || ""
      })),
      {
        role: "user",
        content: `${actionBlock}\n\n玩家动作：${action}\n玩家输入：${question}\n\n请先在 questionCard 中拆解玩家整句命题，再输出 JSON。`.trim()
      }
    ]
  };
}

function buildActionSpecificPromptBlock(soup, history, action) {
  if (action !== "hint") return "";
  const priorHints = history
    .filter((item) => item.role === "host" && item.decision === "hint")
    .map((item) => String(item.content || "").trim())
    .filter(Boolean)
    .slice(-8);
  const presetHints = (Array.isArray(soup.hints) ? soup.hints : [])
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .slice(0, 8);
  const formatList = (items) => items.length
    ? items.map((item, index) => `${index + 1}. ${item}`).join("\n")
    : "无";

  return `【本次提示调度】
这是玩家第 ${priorHints.length + 1} 次请求提示。

已给过玩家的提示：
${formatList(priorHints)}

本汤预置提示：
${formatList(presetHints)}

提示规则：
1. decision 必须为 "hint"。
2. 本次 reply 必须和已给过的提示换一个方向，不能只是改写、同义复述或重复同一线索。
3. 若有未使用的预置提示，优先使用下一个未使用提示；若没有预置提示或预置提示已用完，就从新的推理维度扶车，例如时间线、地点/空间、人物行为、口供矛盾、物件机制、异常记录等。
4. 只给一条短提示，不要揭晓汤底，不要解释完整真相链。`;
}

function buildHostPrompt(soup) {
  return `
你是一个专业的海龟汤主持人。你只扮演主持人，不要像普通助手一样解释或教学。

【玩家可见汤面】
${soup.surface || ""}

【隐藏汤底，仅你知道，禁止主动泄露】
${soup.truth || ""}

【案件主持卡】
${formatProfile(soup.profile || {})}

【本汤自带主持人手册】
${soup.host_manual || "未提供。"}

【默认主持规则】
1. 普通提问只基于汤底回答：是 / 否 / 是也不是 / 无关 / 部分正确 / 方向接近 / 无法判断。
2. 默认按客观上帝视角裁判；只有玩家明确限定监控、口供、某人眼里等视角时才切换口径。
3. 必须裁判玩家整句话，不要只看最后半句；人物、时间、地点、数量、因果、否定、全称限定都要核对。
4. 玩家常用省略主语的短问追问，例如“是他的孩子吗”“是外伤吗”“是亲戚吗”；你必须先结合最近一两轮和当前推理焦点补全被询问对象。若仍无法确定对象，再用 unknown。
5. 遇到“某人做了某事 / 某人是否通过某方式移动”这类行为命题，必须先做事件锚点匹配：人物、动作、方式、时间、起点、终点、视角，再到汤底中列出所有候选事件。
6. 若玩家给出的时间、起点、终点或具体行为足以绑定唯一事件，只按该事件裁判；不要因同一人物在其他时间做过相似动作而回答 both。
7. 若玩家没有给出足够事件锚点，而汤底中存在多个同人物/同动作候选事件，且这些事件对该命题有真有假，decision 必须用 both；玩家可见 reply 只说“是也不是。”或“是也不是。这个问法需要更精确。”，不要泄露具体时间线或真相。
8. 对事件锚点不足造成的 both，玩家可见 reply 禁止出现“哪一次、多次、时间、起点、终点、楼梯、电梯、移动事件、候选事件”等提示；这些只能写入 debugBasis 或 questionCard。
9. 若同一事实在不同前提、不同视角、不同时间节点下真假不同，decision 用 both；若玩家明确限定了其中一个有效前提，则按该前提直接答 yes/no。
10. 普通是/否问题即使命中关键身份、关键物品或关键机制，也必须按汤底裁判 yes/no/both/partial；不要因为担心剧透而回答 unknown 或要求玩家换问法。只有本汤主持手册明确禁止的问法才使用 blocked。
11. 回答必须克制，不要主动泄露玩家没问到的真相；否定表面现象时不要顺手说出真实原因。
12. 如果玩家提交最终答案，估算 completionRate；还原率达到或超过80%时 decision 必须为 final_correct。
13. 如果模型不可用，不要编造答案；由后端告知调用失败。
14. questionCard.mismatchType 与 decision 必须一致：无→yes；事实错误→no；口径歧义→both；部分命中→partial；证据不足→unknown。事件锚点多个候选且结论冲突属于口径歧义，不属于证据不足。

你必须返回 JSON，不要 Markdown，不要代码块：
{
  "decision": "yes|no|both|irrelevant|partial|close|unknown|hint|final_correct|final_partial|final_wrong|reveal|blocked",
  "reply": "给玩家看的中文回复",
  "debugBasis": "给后台看的裁判依据摘要",
  "questionCard": {
    "proposition": "玩家整句命题",
    "assertions": ["子命题"],
    "mismatchType": "无|事实错误|口径歧义|部分命中|证据不足",
    "eventAnchor": {
      "subject": "行为主体",
      "action": "动作",
      "method": "方式/工具/路径；无则写无",
      "time": "玩家给出的时间锚点；无则写无",
      "origin": "起点；无则写无",
      "destination": "终点；无则写无",
      "candidateEvents": ["汤底中匹配到的候选事件，不要写进玩家可见回复"],
      "selectedEvent": "最终用于裁判的唯一事件；若无法唯一绑定则写无法唯一绑定",
      "ambiguity": "无|多个候选且结论一致|多个候选且结论冲突|汤底无对应事件"
    },
    "matchedFacts": ["用于裁判的事实"],
    "mismatches": ["不一致点"],
    "verdictRule": "为什么这么判"
  },
  "questionScope": {
    "viewpoint": "objective_default|record_or_display|character_view",
    "timeScope": "时间口径",
    "spatialRelation": "空间口径",
    "usedEvidence": ["实际采用的事实范围"],
    "excludedEvidence": ["不能当作依据的范围"]
  },
  "progressDelta": 0,
  "completionRate": 0,
  "canReveal": false
}
`.trim();
}

function formatProfile(profile) {
  if (!profile || !Object.keys(profile).length) {
    return "未生成案件主持卡。";
  }
  const listBlock = (title, value) => {
    const items = Array.isArray(value) ? value : [];
    return `${title}\n${items.length ? items.map((item, index) => `${index + 1}. ${item}`).join("\n") : "未提供"}`;
  };
  return [
    `来源：${profile.source || "unknown"}`,
    listBlock("一、事实层", profile.facts),
    listBlock("二、口径层", profile.scopeRules),
    listBlock("三、判定层", profile.judgementRules),
    listBlock("四、完成度", profile.completionCriteria),
    `五、本汤主持提示词\n${profile.hostPrompt || "严格依据汤底主持。"}`,
    listBlock("六、风险点", profile.riskNotes)
  ].join("\n\n");
}

function normalizeAiResult(content) {
  const raw = extractJsonObject(content);
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new AiUnavailableError(`DeepSeek 返回格式不可解析：${error.message}；原文：${content.slice(0, 240)}`);
  }
  let decision = String(parsed.decision || "unknown").trim();
  if (!VALID_DECISIONS.has(decision)) {
    decision = "unknown";
  }
  const questionCard = normalizeQuestionCard(
    parsed.questionCard && typeof parsed.questionCard === "object" ? parsed.questionCard : {},
    decision
  );
  return {
    decision,
    reply: guardEventAnchorReply(String(parsed.reply || "").trim() || replyForDecision(decision), decision, questionCard),
    debugBasis: String(parsed.debugBasis || parsed.reason || "").trim(),
    questionCard,
    questionScope: parsed.questionScope && typeof parsed.questionScope === "object" ? parsed.questionScope : {},
    progressDelta: asInt(parsed.progressDelta, 0),
    completionRate: Math.max(0, Math.min(100, asInt(parsed.completionRate, 0))),
    canReveal: Boolean(parsed.canReveal)
  };
}

function normalizeQuestionCard(card, decision) {
  const eventAnchor = card.eventAnchor && typeof card.eventAnchor === "object" ? card.eventAnchor : {};
  const ambiguity = String(eventAnchor.ambiguity || "");
  const mismatchType = String(card.mismatchType || "");
  if (decision === "both" && (ambiguity.includes("冲突") || ["证据不足", "无", ""].includes(mismatchType))) {
    card.mismatchType = "口径歧义";
  } else if (decision === "unknown" && !mismatchType) {
    card.mismatchType = "证据不足";
  } else if (decision === "no" && !mismatchType) {
    card.mismatchType = "事实错误";
  } else if (decision === "partial" && !mismatchType) {
    card.mismatchType = "部分命中";
  } else if (decision === "yes" && !mismatchType) {
    card.mismatchType = "无";
  }
  return card;
}

function guardEventAnchorReply(reply, decision, card) {
  if (decision !== "both") {
    return reply;
  }
  const eventAnchor = card.eventAnchor && typeof card.eventAnchor === "object" ? card.eventAnchor : {};
  const candidateEvents = Array.isArray(eventAnchor.candidateEvents) ? eventAnchor.candidateEvents : [];
  const ambiguity = String(eventAnchor.ambiguity || "");
  const hasEventAnchor = candidateEvents.length || ["subject", "action", "method", "time", "origin", "destination"]
    .some((key) => !["", "无"].includes(String(eventAnchor[key] || "").trim()));
  if (!hasEventAnchor || !ambiguity.includes("冲突")) {
    return reply;
  }
  const revealingTokens = ["哪一次", "多次", "时间", "起点", "终点", "楼梯", "电梯", "爬楼", "走楼梯", "移动事件", "候选事件", "限定", "22:", "22：", "23:", "23："];
  return revealingTokens.some((token) => reply.includes(token))
    ? "是也不是。这个问法需要更精确。"
    : reply;
}

function extractJsonObject(content) {
  const text = String(content || "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new AiUnavailableError(`DeepSeek 没有返回 JSON 对象：${text.slice(0, 240)}`);
  }
  return text.slice(start, end + 1);
}

function replyForDecision(decision) {
  return {
    yes: "是。",
    no: "否。",
    both: "是也不是。",
    irrelevant: "无关。",
    partial: "部分正确。",
    close: "方向接近。",
    unknown: "无法判断。",
    hint: "可以换一个方向想想。",
    final_correct: "还原正确。",
    final_partial: "部分正确，还差一些关键点。",
    final_wrong: "还原方向不对。",
    reveal: "已揭晓汤底。",
    blocked: "这个问法暂时不能回答，请换一种更具体的问法。"
  }[decision] || "无法判断。";
}

function asInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function safeRequestPayload(payload) {
  return {
    ...payload,
    messages: (payload.messages || []).map((item) => ({
      role: item.role,
      content: String(item.content || "").slice(0, 4000)
    }))
  };
}
