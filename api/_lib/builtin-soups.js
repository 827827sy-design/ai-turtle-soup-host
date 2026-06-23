import fs from "node:fs/promises";
import path from "node:path";

import { buildLocalCaseProfile } from "./case-profile.js";
import { hasSupabase } from "./env.js";
import { parseSoupDocument } from "./soup-parser.js";
import { select, selectOne, upsert } from "./supabase.js";

export const BUILTINS = [
  {
    slug: "night-knock",
    title: "深夜的敲门声",
    difficulty: "入门短汤",
    mystery_type: "honkaku",
    tags: ["入门", "悬崖", "门", "因果"],
    summary: "山顶小屋、反复敲门和山下尸体构成的经典因果型入门汤。",
    txt: "night-knock.txt",
    profile: "night-knock.profile.json"
  },
  {
    slug: "nanny",
    title: "保姆",
    difficulty: "入门短汤",
    mystery_type: "honkaku",
    tags: ["家庭", "幻觉", "小偷", "误认"],
    summary: "围绕父亲、保姆和邻居提醒展开的双重误认型短汤。",
    txt: "nanny.txt",
    profile: "nanny.profile.json"
  },
  {
    slug: "surrender",
    title: "自首",
    difficulty: "入门短汤",
    mystery_type: "honkaku",
    tags: ["后备箱", "亲情", "生日", "自首"],
    summary: "刚出狱的男子因家中后备箱里的悲剧回到监狱自首。",
    txt: "surrender.txt",
    profile: "surrender.profile.json"
  },
  {
    slug: "double-fish",
    title: "双鱼",
    difficulty: "高难长汤",
    mystery_type: "henkaku",
    tags: ["时间线", "复制体", "科幻", "身份诡计"],
    summary: "围绕双鱼玉佩、山村禁忌、深渊、花园和多重身份展开的长线推理汤。",
    txt: "double-fish.txt",
    profile: "double-fish.profile.json"
  },
  {
    slug: "testimony",
    title: "口供",
    difficulty: "高难长汤",
    mystery_type: "honkaku",
    tags: ["口供", "监控", "楼层诡计", "合谋"],
    summary: "围绕电梯监控、楼层错位、嫌疑人口供和阳台坠楼展开的推理汤。",
    txt: "testimony.txt",
    profile: "testimony.profile.json"
  },
  {
    slug: "replay",
    title: "重映",
    difficulty: "中等短汤",
    mystery_type: "henkaku",
    tags: ["变格", "眼球", "梦境", "伪装"],
    summary: "围绕眼球药引、临死画面重映和第四晚伪装者展开的变格短汤。",
    txt: "replay.txt",
    profile: "replay.profile.json"
  },
  {
    slug: "hotel",
    title: "旅馆",
    difficulty: "中等短汤",
    mystery_type: "honkaku",
    tags: ["濒死", "幻觉", "急救", "感官错位"],
    summary: "围绕旅馆房间、急救现场和濒死感官错位展开的现实系短汤。",
    txt: "hotel.txt",
    profile: "hotel.profile.json"
  },
  {
    slug: "who-is-undercover",
    title: "谁是卧底",
    difficulty: "机制短汤",
    mystery_type: "henkaku",
    tags: ["机制汤", "文字规则", "卧底", "监听"],
    summary: "通过提问中的触发字判断是/否，找出“暖意是卧底”的文字机制汤。",
    txt: "who-is-undercover.txt",
    profile: "who-is-undercover.profile.json",
    is_active: false
  }
];

export function mysteryTypeMeta(code) {
  if (code === "henkaku") {
    return {
      code: "henkaku",
      label: "变格",
      explanation: "变格汤允许超自然、科幻、梦境、非现实身份或特殊世界观规则；玩家需要先盘出并接受这些特殊规则，再继续推理。"
    };
  }
  return {
    code: "honkaku",
    label: "本格",
    explanation: "本格汤的谜底遵守现实逻辑或题内明确给出的普通规则，玩家主要靠线索、因果和物理常识还原真相。"
  };
}

export function toSoupListItem(soup) {
  return {
    id: soup.slug || soup.id,
    slug: soup.slug,
    title: soup.title,
    difficulty: soup.difficulty || "",
    mystery_type: soup.mystery_type || "honkaku",
    mysteryType: mysteryTypeMeta(soup.mystery_type),
    summary: soup.summary || "",
    tags: soup.tags || []
  };
}

export function toSoupDetail(soup) {
  return {
    ...toSoupListItem(soup),
    id: soup.id,
    surface: soup.surface || "",
    facts: soup.facts || [],
    hints: soup.hints || [],
    profile: soup.profile || {}
  };
}

export async function listBuiltinSoups() {
  const visibleBuiltins = BUILTINS.filter((item) => item.is_active !== false);
  if (hasSupabase()) {
    try {
      const rows = await select("soups", {
        select: "id,slug,title,difficulty,mystery_type,summary,tags",
        source_type: "eq.builtin",
        is_active: "eq.true",
        order: "created_at.asc"
      });
      if (rows?.length) {
        const dbBySlug = new Map(rows.map((row) => [row.slug, toSoupListItem(row)]));
        const merged = visibleBuiltins.map((item) => dbBySlug.get(item.slug) || toSoupListItem(item));
        const builtinSlugs = new Set(BUILTINS.map((item) => item.slug));
        for (const row of rows) {
          if (!builtinSlugs.has(row.slug)) {
            merged.push(toSoupListItem(row));
          }
        }
        return merged;
      }
    } catch (error) {
      // Keep the landing screen usable before Supabase has been seeded.
    }
  }
  return visibleBuiltins.map((item) => toSoupListItem(item));
}

export async function getSoupByIdOrSlug(idOrSlug) {
  if (!idOrSlug) {
    return null;
  }
  let soup = await selectOne("soups", {
    select: "*",
    slug: `eq.${idOrSlug}`,
    is_active: "eq.true"
  });
  if (!soup && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idOrSlug)) {
    soup = await selectOne("soups", {
      select: "*",
      id: `eq.${idOrSlug}`,
      is_active: "eq.true"
    });
  }
  if (soup) {
    return soup;
  }
  const builtin = BUILTINS.find((item) => item.slug === idOrSlug && item.is_active !== false);
  return builtin ? getOrCreateBuiltinSoup(builtin.slug) : null;
}

export async function getOrCreateBuiltinSoup(slug) {
  const meta = BUILTINS.find((item) => item.slug === slug);
  if (meta?.is_active === false) {
    const error = new Error("这道内置汤暂未开放。");
    error.statusCode = 404;
    throw error;
  }
  const existing = hasSupabase()
    ? await selectOne("soups", { select: "*", slug: `eq.${slug}`, is_active: "eq.true" })
    : null;
  if (existing) {
    return existing;
  }
  const payload = await buildBuiltinSoupPayload(slug);
  return upsert("soups", payload, "slug");
}

export async function buildBuiltinSoupPayload(slug) {
  const meta = BUILTINS.find((item) => item.slug === slug);
  if (!meta) {
    const error = new Error("没有找到这道内置海龟汤。");
    error.statusCode = 404;
    throw error;
  }
  const soupsDir = path.join(process.cwd(), "soups");
  const sourceText = await fs.readFile(path.join(soupsDir, meta.txt), "utf8");
  const parsed = parseSoupDocument(sourceText);
  const profilePath = path.join(soupsDir, meta.profile);
  let profile = null;
  try {
    profile = JSON.parse(await fs.readFile(profilePath, "utf8"));
    profile.source = "prebuilt";
  } catch (error) {
    profile = buildLocalCaseProfile(parsed);
  }

  return {
    slug: meta.slug,
    title: meta.title,
    source_type: "builtin",
    difficulty: meta.difficulty,
    mystery_type: meta.mystery_type,
    summary: meta.summary,
    tags: meta.tags,
    surface: parsed.surface,
    truth: parsed.truth,
    facts: parsed.facts,
    misleads: parsed.misleads,
    hints: parsed.hints,
    host_manual: parsed.hostManual,
    profile,
    is_active: meta.is_active !== false
  };
}
