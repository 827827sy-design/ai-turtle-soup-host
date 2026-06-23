import asyncio
import json
import sys
from pathlib import Path

from sqlalchemy import select

ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = ROOT.parent
sys.path.insert(0, str(ROOT))

from app.db.database import AsyncSessionLocal, create_all_tables, engine  # noqa: E402
from app.models.entities import Soup  # noqa: E402
from app.services.case_profile import build_local_case_profile  # noqa: E402
from app.services.soup_parser import parse_soup_document  # noqa: E402

BUILTINS = [
    {
        "slug": "night-knock",
        "title": "深夜的敲门声",
        "difficulty": "入门短汤",
        "mystery_type": "honkaku",
        "tags": ["入门", "悬崖", "门", "因果"],
        "summary": "山顶小屋、反复敲门和山下尸体构成的经典因果型入门汤。",
        "txt": "night-knock.txt",
        "profile": "night-knock.profile.json",
    },
    {
        "slug": "nanny",
        "title": "保姆",
        "difficulty": "入门短汤",
        "mystery_type": "honkaku",
        "tags": ["家庭", "幻觉", "小偷", "误认"],
        "summary": "围绕父亲、保姆和邻居提醒展开的双重误认型短汤。",
        "txt": "nanny.txt",
        "profile": "nanny.profile.json",
    },
    {
        "slug": "surrender",
        "title": "自首",
        "difficulty": "入门短汤",
        "mystery_type": "honkaku",
        "tags": ["后备箱", "亲情", "生日", "自首"],
        "summary": "刚出狱的男子因家中后备箱里的悲剧回到监狱自首。",
        "txt": "surrender.txt",
        "profile": "surrender.profile.json",
    },
    {
        "slug": "double-fish",
        "title": "双鱼",
        "difficulty": "高难长汤",
        "mystery_type": "henkaku",
        "tags": ["时间线", "复制体", "科幻", "身份诡计"],
        "summary": "围绕双鱼玉佩、山村禁忌、深渊、花园和多重身份展开的长线推理汤。",
        "txt": "double-fish.txt",
        "profile": "double-fish.profile.json",
    },
    {
        "slug": "testimony",
        "title": "口供",
        "difficulty": "高难长汤",
        "mystery_type": "honkaku",
        "tags": ["口供", "监控", "楼层诡计", "合谋"],
        "summary": "围绕电梯监控、楼层错位、嫌疑人口供和阳台坠楼展开的推理汤。",
        "txt": "testimony.txt",
        "profile": "testimony.profile.json",
    },
    {
        "slug": "replay",
        "title": "重映",
        "difficulty": "中等短汤",
        "mystery_type": "henkaku",
        "tags": ["变格", "眼球", "梦境", "伪装"],
        "summary": "围绕眼球药引、临死画面重映和第四晚伪装者展开的变格短汤。",
        "txt": "replay.txt",
        "profile": "replay.profile.json",
    },
    {
        "slug": "hotel",
        "title": "旅馆",
        "difficulty": "中等短汤",
        "mystery_type": "honkaku",
        "tags": ["濒死", "幻觉", "急救", "感官错位"],
        "summary": "围绕旅馆房间、急救现场和濒死感官错位展开的现实系短汤。",
        "txt": "hotel.txt",
        "profile": "hotel.profile.json",
    },
    {
        "slug": "who-is-undercover",
        "title": "谁是卧底",
        "difficulty": "机制短汤",
        "mystery_type": "henkaku",
        "tags": ["机制汤", "文字规则", "卧底", "监听"],
        "summary": "通过提问中的触发字判断是/否，找出“暖意是卧底”的文字机制汤。",
        "txt": "who-is-undercover.txt",
        "profile": "who-is-undercover.profile.json",
        "is_active": False,
    },
]


async def main() -> None:
    try:
        await create_all_tables()
        soups_dir = PROJECT_ROOT / "soups"
        async with AsyncSessionLocal() as db:
            for item in BUILTINS:
                source_text = (soups_dir / item["txt"]).read_text(encoding="utf-8")
                parsed = parse_soup_document(source_text)
                profile_path = soups_dir / item["profile"]
                if profile_path.exists():
                    profile = json.loads(profile_path.read_text(encoding="utf-8"))
                    profile["source"] = "prebuilt"
                else:
                    profile = build_local_case_profile(parsed)
                soup = await db.scalar(select(Soup).where(Soup.slug == item["slug"]))
                if not soup:
                    soup = Soup(slug=item["slug"], surface=parsed.surface, truth=parsed.truth)
                    db.add(soup)
                soup.title = item["title"]
                soup.source_type = "builtin"
                soup.difficulty = item["difficulty"]
                soup.mystery_type = item["mystery_type"]
                soup.summary = item["summary"]
                soup.tags = item["tags"]
                soup.surface = parsed.surface
                soup.truth = parsed.truth
                soup.facts = parsed.facts
                soup.misleads = parsed.misleads
                soup.hints = parsed.hints
                soup.host_manual = parsed.host_manual
                soup.profile = profile
                soup.is_active = 1 if item.get("is_active", True) else 0
                print(f"seeded: {item['slug']} - {item['title']}")
            await db.commit()
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
