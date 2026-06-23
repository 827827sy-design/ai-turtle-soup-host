from app.services.soup_parser import ParsedSoup


def build_local_case_profile(parsed: ParsedSoup) -> dict:
    facts = parsed.facts or split_to_sentences(parsed.truth)[:24]
    return {
        "source": "local",
        "facts": facts,
        "scopeRules": [
            "所有普通问题默认按客观上帝视角裁判，只有玩家明确限定监控、口供、某人眼里等视角时才切换口径。",
            "必须裁判玩家整句话，不要只看最后半句；人物、时间、地点、数量、因果、否定和全称限定有一项与汤底相反，整体就不能答是。",
            "涉及“某人做了某事/某人用某方式移动/回来/回去/上去/下去”等行为命题时，必须先匹配事件锚点：人物、动作、方式、时间、起点、终点、视角；玩家未限定且同一人物存在多个候选事件、真假冲突时，回答是也不是，玩家可见回复只提示这个问法需要更精确，不要提示“哪一次”或暗示存在多次移动。",
            "若玩家给出的时间、起点、终点或具体行为足以绑定唯一事件，就只按该唯一事件裁判，直接答是或否，不要受其他时间点相似事件影响。",
            "涉及身份、本体、复制体、时间线、第一个、最早、先后等问题时，如果汤底存在多时间线或多版本人物，未给时间前提应答是也不是并提醒补充时间。",
            "普通问答只给最小必要裁判，不主动泄露玩家未问到的完整真相。",
        ],
        "judgementRules": [
            "无不匹配时回答是。",
            "玩家明确断言与汤底相反的事实时回答否。",
            "同一命题在不同口径下真假不同，回答是也不是。",
            "同一行为命题在多个候选事件下有真有假，且玩家没有限定具体事件，回答是也不是；若已限定唯一事件，按该事件回答是/否。",
            "玩家只命中部分事实但前提或因果不完整，回答部分正确。",
            "汤底没有足够证据裁判时回答无法判断。",
            "最终答案还原率达到或超过80%时判定通过。",
        ],
        "completionCriteria": [
            "最终答案应覆盖关键人物、核心事件、关键机制、误导解除和因果链。",
            "如果玩家只说出单个结论，不应直接判完全通过。",
        ],
        "hostPrompt": parsed.host_manual or "严格依据汤底主持，先判断口径，再给最小必要裁判。",
        "riskNotes": ["不要主动泄露汤底。", "不要把相似人物、别名、复制体或不同时间点静默合并。", "不要用模型常识补汤底没有写明的事实。"],
    }


def split_to_sentences(text: str) -> list[str]:
    rows = []
    current = []
    for char in str(text or ""):
        current.append(char)
        if char in "。！？!?\n":
            item = "".join(current).strip()
            current = []
            if item:
                rows.append(item)
    tail = "".join(current).strip()
    if tail:
        rows.append(tail)
    return [row for row in rows if len(row) >= 4]
