import os
import socket
import sys
import threading
import time
from pathlib import Path
from urllib.request import urlopen

import uvicorn


def is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def resource_root() -> Path:
    if is_frozen():
        return Path(getattr(sys, "_MEIPASS")).resolve()
    return Path(__file__).resolve().parents[1]


def data_root() -> Path:
    if is_frozen():
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent


def choose_port(preferred: int = 8000) -> int:
    for port in [preferred, 8010, 8020, 8030, 8040]:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            sock.settimeout(0.2)
            if sock.connect_ex(("127.0.0.1", port)) != 0:
                return port

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def wait_until_ready(url: str, timeout_seconds: int = 45) -> bool:
    deadline = time.time() + timeout_seconds
    while time.time() < deadline:
        try:
            with urlopen(url, timeout=2) as response:
                return response.status == 200
        except Exception:
            time.sleep(0.5)
    return False


def main() -> None:
    os.environ.setdefault("TURTLE_SOUP_RESOURCE_ROOT", str(resource_root()))
    os.environ.setdefault("TURTLE_SOUP_DATA_ROOT", str(data_root()))

    from app.main import app as fastapi_app

    port = choose_port()
    app_url = f"http://127.0.0.1:{port}/"
    health_url = f"http://127.0.0.1:{port}/api/health"

    print("AI 海龟汤主持人正在启动...")
    print(f"本地地址: {app_url}")
    print("启动完成后，请把上面的地址复制到浏览器打开。")
    print("关闭这个窗口即可停止服务。")

    server_thread = threading.Thread(
        target=lambda: uvicorn.run(
            fastapi_app,
            host="127.0.0.1",
            port=port,
            log_level="warning",
            access_log=False,
        ),
        daemon=True,
    )
    server_thread.start()

    if wait_until_ready(health_url):
        print(f"启动完成，请手动访问: {app_url}")
    else:
        print("启动超时，请检查当前目录是否有完整文件。")

    try:
        while server_thread.is_alive():
            time.sleep(1)
    except KeyboardInterrupt:
        print("正在退出...")


if __name__ == "__main__":
    main()
