import json
import time
from dataclasses import dataclass
from typing import Any

import httpx

from app.core.config import Settings
from app.models.entities import Message, Soup
from app.schemas.api import HostDecision


VALID_DECISIONS = {
    "yes", "no", "both", "irrelevant", "partial", "close", "unknown",
    "hint", "final_correct", "final_partial", "final_wrong", "reveal", "blocked",
}


@dataclass
class AiCallResult:
    decision: HostDecision
    request_payload: dict[str, Any]
    response_payload: dict[str, Any]
    latency_ms: int


class AiUnavailableError(RuntimeError):
    pass


async def ask_host(*, settings: Settings, soup: Soup, history: list[Message], question: str, action: str) -> AiCallResult:
    if not settings.has_ai_key:
        raise AiUnavailableError("DeepSeek API Key 未配置，无法裁判。")
    last_error: AiUnavailableError | None = None
    total_latency_ms = 0
    for attempt in range(2):
        payload = build_deepseek_payload(settings, soup, history, question, action)
        if attempt:
            payload["messages"][-1]["content"] += (
                "\n\n【格式重试】上一次没有返回可解析 JSON。"
                "这次必须只返回一个 JSON 对象，不要空回复，不要 Markdown，不要解释。"
            )
        started = time.perf_counter()
        async with httpx.AsyncClient(timeout=httpx.Timeout(45.0, connect=10.0)) as client:
            response = await client.post(
                f"{settings.deepseek_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {settings.deepseek_api_key}", "Content-Type": "application/json"},
                json=payload,
            )
        total_latency_ms += int((time.perf_counter() - started) * 1000)
        if response.status_code >= 400:
            raise AiUnavailableError(f"DeepSeek API 调用失败：{response.status_code} {response.text[:300]}")
        try:
            data = response.json()
        except ValueError as exc:
            raise AiUnavailableError(f"DeepSeek 返回非 JSON：{response.text[:300]}") from exc
        content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
        try:
            decision = normalize_ai_result(content)
        except AiUnavailableError as exc:
            last_error = AiUnavailableError(f"{exc}；原始返回：{str(content)[:300]}")
            continue
        return AiCallResult(
            decision=decision,
            request_payload=safe_request_payload(payload),
            response_payload={
                "id": data.get("id"),
                "model": data.get("model"),
                "usage": data.get("usage"),
                "content": content,
                "finish_reason": data.get("choices", [{}])[0].get("finish_reason"),
                "format_retry_count": attempt,
            },
            latency_ms=total_latency_ms,
        )
    raise last_error or AiUnavailableError("DeepSeek 没有返回可用裁判结果。")


def build_deepseek_payload(settings: Settings, soup: Soup, history: list[Message], question: str, action: str) -> dict[str, Any]:
    action_block = build_action_specific_prompt_block(soup, history, action)
    messages = [
        {"role": "system", "content": build_host_prompt(soup)},
        *[
            {"role": "assistant" if item.role == "host" else "user", "content": item.content}
            for item in history[-18:]
            if item.role in {"player", "host"}
        ],
        {"role": "user", "content": f"{action_block}\n\n玩家动作：{action}\n玩家输入：{question}\n\n请先在 questionCard 中拆解玩家整句命题，再输出 JSON。".strip()},
    ]
    return {
        "model": settings.deepseek_model,
        "thinking": {"type": "disabled"},
        "temperature": settings.ai_temperature,
        "max_tokens": 2200,
        "response_format": {"type": "json_object"},
        "messages": messages,
    }


def build_action_specific_prompt_block(soup: Soup, history: list[Message], action: str) -> str:
    if action != "hint":
        return ""

    prior_hints = [
        str(item.content or "").strip()
        for item in history
        if item.role == "host" and item.decision == "hint" and str(item.content or "").strip()
    ][-8:]
    preset_hints = [str(item).strip() for item in (soup.hints or []) if str(item).strip()][:8]

    def format_list(items: list[str]) -> str:
        return "\n".join(f"{index + 1}. {item}" for index, item in enumerate(items)) if items else "无"

    return f"""
【本次提示调度】
这是玩家第 {len(prior_hints) + 1} 次请求提示。

已给过玩家的提示：
{format_list(prior_hints)}

本汤预置提示：
{format_list(preset_hints)}

提示规则：
1. decision 必须为 "hint"。
2. 本次 reply 必须和已给过的提示换一个方向，不能只是改写、同义复述或重复同一线索。
3. 若有未使用的预置提示，优先使用下一个未使用提示；若没有预置提示或预置提示已用完，就从新的推理维度扶车，例如时间线、地点/空间、人物行为、口供矛盾、物件机制、异常记录等。
4. 只给一条短提示，不要揭晓汤底，不要解释完整真相链。
""".strip()


def build_host_prompt(soup: Soup) -> str:
    return f"""
你是一个专业的海龟汤主持人。你只扮演主持人，不要像普通助手一样解释或教学。

【玩家可见汤面】
{soup.surface}

【隐藏汤底，仅你知道，禁止主动泄露】
{soup.truth}

【案件主持卡】
{format_profile(soup.profile or {})}

【本汤自带主持人手册】
{soup.host_manual or "未提供。"}

【默认主持规则】
1. 普通提问只基于汤底回答：是 / 否 / 是也不是 / 无关 / 部分正确 / 方向接近 / 无法判断。
2. 默认按客观上帝视角裁判；只有玩家明确限定监控、口供、某人眼里等视角时才切换口径。
3. 必须裁判玩家整句话，不要只看最后半句；人物、时间、地点、数量、因果、否定、全称限定都要核对。
4. 玩家常用省略主语的短问追问，例如“是他的孩子吗”“是外伤吗”“是亲戚吗”；你必须先结合最近一两轮和当前推理焦点补全被询问对象。若仍无法确定对象，再用 unknown。
5. 遇到“某人做了某事/某人是否通过某方式移动”这类行为命题，必须先做事件锚点匹配：抽取人物、动作、方式、时间、起点、终点、视角，再到汤底中列出所有候选事件。
6. 若玩家给出的时间、起点、终点或具体行为足以绑定唯一事件，就只按该事件裁判，是就 yes，否就 no；不要因为同一人物在其他时间做过相似动作而回答 both。
7. 若玩家没有给出足够事件锚点，而汤底中存在多个同人物/同动作候选事件，且这些候选事件对该命题有的为真、有的为假，decision 必须用 both，reply 只说“是也不是。”或“是也不是。这个问法需要更精确。”，不要泄露具体时间线或真相。
8. 对事件锚点不足造成的 both，玩家可见 reply 禁止出现“哪一次、多次、时间、起点、终点、楼梯、电梯、移动事件、候选事件”等提示；这些只能写入 debugBasis 或 questionCard。
9. 若同一事实在不同前提、不同视角、不同时间节点下真假不同，decision 用 both；若玩家明确限定了其中一个有效前提，则按该前提直接答 yes/no。
10. 回答必须克制，不要主动揭露玩家没问到的真相；否定表面现象时不要顺手说出真实原因。
11. 若提交最终答案，估算 completionRate；还原率达到或超过80%时 decision 必须为 final_correct。
12. 如果模型不可用，不要编造答案；由后端告知调用失败。
13. questionCard.mismatchType 与 decision 必须一致：无→yes；事实错误→no；口径歧义→both；部分命中→partial；证据不足→unknown。事件锚点多个候选且结论冲突属于口径歧义，不属于证据不足。

你必须返回 JSON，不要 Markdown，不要代码块：
{{
  "decision": "yes|no|both|irrelevant|partial|close|unknown|hint|final_correct|final_partial|final_wrong|reveal|blocked",
  "reply": "给玩家看的中文回复",
  "debugBasis": "给后台看的一句话依据，不要泄露玩家没问到的关键真相",
  "questionCard": {{
    "proposition": "玩家整句命题",
    "assertions": ["子命题"],
    "mismatchType": "无|事实错误|口径歧义|部分命中|证据不足",
    "eventAnchor": {{
      "subject": "行为主体",
      "action": "动作",
      "method": "方式/工具/路径；无则写无",
      "time": "玩家给出的时间锚点；无则写无",
      "origin": "起点；无则写无",
      "destination": "终点；无则写无",
      "candidateEvents": ["汤底中匹配到的候选事件，不要写进玩家可见回复"],
      "selectedEvent": "最终用于裁判的唯一事件；若无法唯一绑定则写无法唯一绑定",
      "ambiguity": "无|多个候选且结论一致|多个候选且结论冲突|汤底无对应事件"
    }},
    "matchedFacts": ["用于裁判的事实"],
    "mismatches": ["不一致点"],
    "verdictRule": "为什么这么判"
  }},
  "questionScope": {{
    "viewpoint": "objective_default|record_or_display|character_view",
    "timeScope": "时间口径",
    "spatialRelation": "空间口径",
    "usedEvidence": ["实际采用的事实范围"],
    "excludedEvidence": ["不能当作依据的范围"]
  }},
  "progressDelta": 0,
  "completionRate": 0,
  "canReveal": false
}}
""".strip()


def format_profile(profile: dict[str, Any]) -> str:
    if not profile:
        return "未生成案件主持卡。"

    def list_block(title: str, value: Any) -> str:
        items = value if isinstance(value, list) else []
        if not items:
            return f"{title}\n未提供"
        return f"{title}\n" + "\n".join(f"{index + 1}. {item}" for index, item in enumerate(items))

    return "\n\n".join([
        f"来源：{profile.get('source', 'unknown')}",
        list_block("一、事实层", profile.get("facts")),
        list_block("二、口径层", profile.get("scopeRules")),
        list_block("三、判定层", profile.get("judgementRules")),
        list_block("四、完成度", profile.get("completionCriteria")),
        f"五、本汤主持提示词\n{profile.get('hostPrompt') or '严格依据汤底主持。'}",
        list_block("六、风险点", profile.get("riskNotes")),
    ])


def normalize_ai_result(content: str) -> HostDecision:
    raw = extract_json_object(content)
    try:
        parsed = json.loads(raw)
    except ValueError as exc:
        raise AiUnavailableError(f"DeepSeek 返回格式不可解析：{str(exc)}；原文：{content[:240]}") from exc
    decision = str(parsed.get("decision") or "unknown").strip()
    if decision not in VALID_DECISIONS:
        decision = "unknown"
    reply = str(parsed.get("reply") or "").strip() or reply_for_decision(decision)
    question_card = parsed.get("questionCard") if isinstance(parsed.get("questionCard"), dict) else {}
    question_card = normalize_question_card(question_card, decision)
    reply = guard_event_anchor_reply(reply, decision, question_card)
    return HostDecision(
        decision=decision,
        reply=reply,
        debug_basis=str(parsed.get("debugBasis") or parsed.get("reason") or "").strip(),
        question_card=question_card,
        question_scope=parsed.get("questionScope") if isinstance(parsed.get("questionScope"), dict) else {},
        progress_delta=as_int(parsed.get("progressDelta"), 0),
        completion_rate=max(0, min(100, as_int(parsed.get("completionRate"), 0))),
        can_reveal=bool(parsed.get("canReveal", False)),
    )


def normalize_question_card(card: dict[str, Any], decision: str) -> dict[str, Any]:
    event_anchor = card.get("eventAnchor") if isinstance(card.get("eventAnchor"), dict) else {}
    ambiguity = str(event_anchor.get("ambiguity") or "")
    mismatch_type = str(card.get("mismatchType") or "")

    if decision == "both" and ("冲突" in ambiguity or mismatch_type in {"证据不足", "无", ""}):
        card["mismatchType"] = "口径歧义"
    elif decision == "unknown" and not mismatch_type:
        card["mismatchType"] = "证据不足"
    elif decision == "no" and not mismatch_type:
        card["mismatchType"] = "事实错误"
    elif decision == "partial" and not mismatch_type:
        card["mismatchType"] = "部分命中"
    elif decision == "yes" and not mismatch_type:
        card["mismatchType"] = "无"

    return card


def guard_event_anchor_reply(reply: str, decision: str, card: dict[str, Any]) -> str:
    if decision != "both":
        return reply

    event_anchor = card.get("eventAnchor") if isinstance(card.get("eventAnchor"), dict) else {}
    candidate_events = event_anchor.get("candidateEvents") if isinstance(event_anchor.get("candidateEvents"), list) else []
    ambiguity = str(event_anchor.get("ambiguity") or "")
    has_event_anchor = bool(candidate_events) or any(
        str(event_anchor.get(key) or "").strip() not in {"", "无"}
        for key in ("subject", "action", "method", "time", "origin", "destination")
    )
    if not has_event_anchor or "冲突" not in ambiguity:
        return reply

    revealing_tokens = (
        "哪一次", "多次", "时间", "起点", "终点", "楼梯", "电梯", "爬楼", "走楼梯",
        "移动事件", "候选事件", "限定", "22:", "22：", "23:", "23：",
    )
    if any(token in reply for token in revealing_tokens):
        return "是也不是。这个问法需要更精确。"
    return reply


def extract_json_object(content: str) -> str:
    text = str(content or "").strip()
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end <= start:
        raise AiUnavailableError(f"DeepSeek 没有返回 JSON 对象：{text[:240]}")
    return text[start : end + 1]


def reply_for_decision(decision: str) -> str:
    return {
        "yes": "是。", "no": "否。", "both": "是也不是。", "irrelevant": "无关。",
        "partial": "部分正确。", "close": "方向接近。", "unknown": "无法判断。",
        "hint": "可以换一个方向想想。", "final_correct": "还原正确。",
        "final_partial": "部分正确，还差一些关键点。", "final_wrong": "还原方向不对。",
        "blocked": "这个问法暂时不能回答，请换一种更具体的问法。",
    }.get(decision, "无法判断。")


def as_int(value: Any, fallback: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return fallback


def safe_request_payload(payload: dict[str, Any]) -> dict[str, Any]:
    safe = dict(payload)
    safe["messages"] = [{"role": item.get("role"), "content": str(item.get("content", ""))[:4000]} for item in payload.get("messages", [])]
    return safe
