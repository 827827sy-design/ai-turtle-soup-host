import crypto from "node:crypto";

const SECTION_LABELS = [
  "标题", "题目", "名称", "汤面", "谜面", "玩家可见", "开局",
  "汤底", "答案", "真相", "完整真相", "关键事实", "核心事实", "必须猜到",
  "误导点", "误导方向", "常见误区", "提示", "提示信息", "线索",
  "主持人手册", "主持手册", "主持规则", "扶车技巧", "玩法", "主持人玩法和扶车技巧"
];

export function parseSoupDocument(sourceText) {
  const text = normalizeText(sourceText);
  const title = findSingleLine(text, ["标题", "题目", "名称"]) || "未命名海龟汤";
  const surface = findSection(text, ["汤面", "谜面", "玩家可见", "开局"]);
  const truth = findSection(text, ["汤底", "答案", "真相", "完整真相"]);
  if (!surface || !truth) {
    const error = new Error("没有识别到完整的汤面和汤底，请确认文本包含“汤面：”和“汤底：”。");
    error.statusCode = 400;
    throw error;
  }
  return {
    title: title.trim(),
    surface: surface.trim(),
    truth: truth.trim(),
    facts: toList(findSection(text, ["关键事实", "核心事实", "必须猜到"])),
    misleads: toList(findSection(text, ["误导点", "误导方向", "常见误区"])),
    hints: parseHints(findSection(text, ["提示", "提示信息", "线索"])),
    hostManual: findSection(text, ["主持人手册", "主持手册", "主持规则", "扶车技巧", "玩法", "主持人玩法和扶车技巧"]).trim()
  };
}

export function normalizeText(value) {
  return String(value || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
}

function findSingleLine(text, labels) {
  for (const label of labels) {
    const match = text.match(new RegExp(`^\\s*${escapeRegExp(label)}\\s*[:：]\\s*(.+)$`, "m"));
    if (match) {
      return match[1].trim();
    }
  }
  return "";
}

function findSection(text, labels) {
  const allLabels = [...new Set(SECTION_LABELS)].sort((a, b) => b.length - a.length);
  for (const label of labels) {
    const boundary = allLabels.filter((item) => item !== label).map(escapeRegExp).join("|");
    const pattern = new RegExp(`^\\s*${escapeRegExp(label)}\\s*[:：]\\s*\\n?([\\s\\S]*?)(?=^\\s*(?:${boundary})\\s*[:：]|(?![\\s\\S]))`, "m");
    const match = text.match(pattern);
    if (match) {
      return match[1].trim();
    }
  }
  return "";
}

function toList(text) {
  const cleaned = normalizeText(text);
  if (!cleaned) {
    return [];
  }
  return cleaned
    .split(/\n+/)
    .map((row) => row.replace(/^\s*(?:[-*•]|\d+[.、]|[一二三四五六七八九十]+[、.])\s*/, "").trim())
    .filter(Boolean);
}

function parseHints(text) {
  const cleaned = normalizeText(text);
  if (!cleaned) {
    return [];
  }
  const typed = [];
  for (const label of ["轻提示", "中提示", "强提示"]) {
    const match = cleaned.match(new RegExp(`${label}\\s*[:：]\\s*(.+)`));
    if (match) {
      typed.push(`${label}：${match[1].trim()}`);
    }
  }
  return typed.length ? typed : toList(cleaned);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function slugifyTitle(title) {
  const ascii = String(title || "")
    .normalize("NFKD")
    .replace(/[^\w]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 70);
  return ascii || `soup-${crypto.randomUUID().slice(0, 8)}`;
}
