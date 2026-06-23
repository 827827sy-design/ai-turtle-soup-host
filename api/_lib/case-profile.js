export function buildLocalCaseProfile(parsed) {
  const facts = parsed.facts?.length ? parsed.facts : splitToSentences(parsed.truth).slice(0, 24);
  return {
    source: "cloud-generated",
    facts,
    scopeRules: [
      "所有普通问题默认按客观上帝视角裁判，除非玩家明确限定监控、口供、某人眼里、表面记录等视角。",
      "必须裁判玩家整句话，不要只看最后半句；人物、时间、地点、数量、因果、否定、全称限定任一关键前提错误，整体不能答是。",
      "涉及某人做某事、移动、回来、上去、下去、使用某工具等行为命题时，先匹配事件锚点：人物、动作、方式、时间、起点、终点、视角。",
      "若玩家给出的时间、起点、终点或具体行为足以绑定唯一事件，只按该事件裁判；不要被同一人物其他时间的相似事件影响。",
      "若同一事实在不同前提、不同视角、不同时间节点下真假不同，decision 用 both；玩家可见回复只说“是也不是，这个问法需要更精确。”，不要泄露关键机制。",
      "普通问答只给最小必要裁判，不主动解释完整真相。"
    ],
    judgementRules: [
      "事实完全匹配时回答是。",
      "玩家明确断言与汤底相反的事实时回答否。",
      "同一命题在不同口径下真假不同，回答是也不是。",
      "玩家只命中部分事实但前提或因果不完整，回答部分正确。",
      "汤底没有足够证据裁判时回答无法判断。",
      "最终答案还原率达到或超过80%时判定通过。"
    ],
    completionCriteria: [
      "最终答案应覆盖关键人物、核心事件、关键机制、误导解除和因果链。",
      "如果玩家只说出单个结论，不应直接判完全通过。"
    ],
    hostPrompt: parsed.hostManual || "严格依据汤底主持，先拆解玩家整句命题，再给最小必要裁判。",
    riskNotes: [
      "不要主动泄露汤底。",
      "不要把相似人物、别名、复制体或不同时间点默认合并。",
      "不要用模型常识补充汤底没有写明的事实。"
    ]
  };
}

export function splitToSentences(text) {
  const rows = [];
  let current = "";
  for (const char of String(text || "")) {
    current += char;
    if ("。！？!?\n".includes(char)) {
      const item = current.trim();
      current = "";
      if (item.length >= 4) {
        rows.push(item);
      }
    }
  }
  const tail = current.trim();
  if (tail.length >= 4) {
    rows.push(tail);
  }
  return rows;
}
