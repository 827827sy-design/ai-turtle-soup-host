# Python Backend

这是 AI 海龟汤主持人的 FastAPI 后端，负责题库、房间、消息、WebSocket、AI 主持任务和调试日志。

## 技术栈

- FastAPI
- SQLAlchemy Async
- MySQL
- WebSocket
- DeepSeek Chat API

## 配置

复制示例配置：

```powershell
Copy-Item .env.example .env
```

`.env` 主要填写 MySQL 信息。DeepSeek API Key 可以留空，运行后在前端页面的“设置 API Key”窗口里填写。

```env
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_USER=root
MYSQL_PASSWORD=
MYSQL_DATABASE=turtle_soup_ai

DEEPSEEK_API_KEY=
DEEPSEEK_IMPORT_MODEL=deepseek-v4-pro
DEEPSEEK_ASK_MODEL=deepseek-v4-flash
```

## 安装依赖

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

## 初始化数据库

```powershell
mysql -u root -p < scripts/init_mysql.sql
python .\scripts\seed_builtin_soups.py
```

## 启动

```powershell
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

打开：

```text
http://127.0.0.1:8000/
```

## API Key 运行时机制

前端会通过请求头传递使用者自己的配置：

```text
x-deepseek-api-key: sk-...
x-deepseek-model: deepseek-v4-flash
```

后端优先使用请求头里的 Key 和模型；如果请求头没有 Key，才会尝试使用 `.env` 里的 `DEEPSEEK_API_KEY`。
