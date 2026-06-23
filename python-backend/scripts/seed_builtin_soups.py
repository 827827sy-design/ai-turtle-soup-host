import asyncio
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.db.database import create_all_tables, engine  # noqa: E402
from app.services.builtin_seed import seed_builtin_soups  # noqa: E402


async def main() -> None:
    try:
        await create_all_tables()
        await seed_builtin_soups()
        print("builtin soups seeded")
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
