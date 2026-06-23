import re
import uuid
from dataclasses import dataclass, field


SECTION_LABELS = [
    "标题", "题目", "名称", "汤面", "谜面", "玩家可见", "开局",
    "汤底", "答案", "真相", "完整真相", "关键事实", "核心事实", "必须猜到",
    "误导点", "误导方向", "常见误区", "提示", "提示信息", "线索",
    "主持人手册", "主持手册", "主持规则", "扶车技巧", "玩法", "主持人玩法和扶车技巧",
]


@dataclass
class ParsedSoup:
    title: str
    surface: str
    truth: str
    facts: list[str] = field(default_factory=list)
    misleads: list[str] = field(default_factory=list)
    hints: list[str] = field(default_factory=list)
    host_manual: str = ""


def parse_soup_document(source_text: str) -> ParsedSoup:
    text = normalize_text(source_text)
    title = find_single_line(text, ["标题", "题目", "名称"]) or "未命名海龟汤"
    surface = find_section(text, ["汤面", "谜面", "玩家可见", "开局"])
    truth = find_section(text, ["汤底", "答案", "真相", "完整真相"])
    if not surface or not truth:
        raise ValueError("没有识别到完整的汤面和汤底，请确认文本包含“汤面：”和“汤底：”。")
    return ParsedSoup(
        title=title.strip(),
        surface=surface.strip(),
        truth=truth.strip(),
        facts=to_list(find_section(text, ["关键事实", "核心事实", "必须猜到"])),
        misleads=to_list(find_section(text, ["误导点", "误导方向", "常见误区"])),
        hints=parse_hints(find_section(text, ["提示", "提示信息", "线索"])),
        host_manual=find_section(text, ["主持人手册", "主持手册", "主持规则", "扶车技巧", "玩法", "主持人玩法和扶车技巧"]).strip(),
    )


def normalize_text(value: str) -> str:
    return str(value or "").replace("\r\n", "\n").replace("\r", "\n").strip()


def find_single_line(text: str, labels: list[str]) -> str:
    for label in labels:
        match = re.search(rf"^\s*{re.escape(label)}\s*[:：]\s*(.+)$", text, re.M)
        if match:
            return match.group(1).strip()
    return ""


def find_section(text: str, labels: list[str]) -> str:
    all_labels = sorted(set(SECTION_LABELS), key=len, reverse=True)
    for label in labels:
        other_labels = [item for item in all_labels if item != label]
        boundary = "|".join(re.escape(item) for item in other_labels)
        pattern = rf"^\s*{re.escape(label)}\s*[:：]\s*\n?([\s\S]*?)(?=^\s*(?:{boundary})\s*[:：]|\Z)"
        match = re.search(pattern, text, re.M)
        if match:
            return match.group(1).strip()
    return ""


def to_list(text: str) -> list[str]:
    cleaned = normalize_text(text)
    if not cleaned:
        return []
    result = []
    for row in re.split(r"\n+", cleaned):
        item = re.sub(r"^\s*(?:[-*•]|\d+[.、)]|[一二三四五六七八九十]+[、.])\s*", "", row).strip()
        if item:
            result.append(item)
    return result


def parse_hints(text: str) -> list[str]:
    cleaned = normalize_text(text)
    if not cleaned:
        return []
    typed = []
    for label in ["轻提示", "中提示", "强提示"]:
        match = re.search(rf"{label}\s*[:：]\s*(.+)", cleaned)
        if match:
            typed.append(f"{label}：{match.group(1).strip()}")
    return typed or to_list(cleaned)


def slugify_title(title: str) -> str:
    ascii_part = re.sub(r"[^a-zA-Z0-9]+", "-", title).strip("-").lower()
    return ascii_part or f"soup-{uuid.uuid4().hex[:8]}"
