import os
import sys
from pathlib import Path


def get_resource_root() -> Path:
    env_value = os.environ.get("TURTLE_SOUP_RESOURCE_ROOT", "").strip()
    if env_value:
        return Path(env_value).resolve()
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).parent)).resolve()
    return Path(__file__).resolve().parents[3]


def get_data_root() -> Path:
    env_value = os.environ.get("TURTLE_SOUP_DATA_ROOT", "").strip()
    if env_value:
        return Path(env_value).resolve()
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parents[2]
