# AI 海龟汤主持人

一个面向海龟汤推理游戏的 AI 主持人 Web 应用。玩家可以上传汤面和汤底，由 AI 扮演主持人，根据隐藏汤底进行“是 / 否 / 是也不是 / 部分正确 / 无关 / 无法判断”等裁判；支持单人推理、多人房间、玩家聊天、@主持人提问、提示、揭晓和模型调试后台。

这个仓库是作品集项目，重点展示 AI 应用设计、多人房间、WebSocket 同步、移动端阅读体验和后端调试能力。

## 功能亮点

- AI 主持人：基于汤底、主持人手册和默认主持规则进行逻辑裁判。
- 汤本上传：支持解析汤面、汤底、关键事实、提示和主持人手册。
- 模型路由：导入/梳理汤本建议使用 `deepseek-v4-pro`，正式问答默认使用 `deepseek-v4-flash`。
- API Key 窗口：使用者在页面内填写自己的 DeepSeek API Key，Key 只保存在当前浏览器，不提交到仓库。
- 多人房间：支持创建房间、加入房间、改名、普通聊天和正式提问。
- 实时同步：通过 WebSocket 同步房间事件和主持人回复。
- 调试后台：查看模型调用记录、耗时、判断依据和错误信息。
- 移动端适配：提供阅读模式和悬浮提问入口，方便玩家反复推敲汤面。

## 技术栈

- Frontend: HTML / CSS / JavaScript
- Backend: Python / FastAPI
- Realtime: WebSocket
- Database: MySQL
- AI: DeepSeek Chat API
- Cloud Adapter: Vercel Serverless API / Supabase 适配层

## 本地运行

1. 初始化 MySQL 数据库。

```sql
CREATE DATABASE IF NOT EXISTS turtle_soup_ai
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_unicode_ci;
```

也可以执行：

```powershell
mysql -u root -p < python-backend/scripts/init_mysql.sql
```

2. 安装 Python 依赖。

```powershell
cd python-backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

3. 配置数据库连接。

```powershell
Copy-Item .env.example .env
```

编辑 `python-backend/.env`，只需要填写 MySQL 信息即可。DeepSeek API Key 可以不写在 `.env`，运行后在网页里填写。

4. 导入内置汤库。

```powershell
python .\scripts\seed_builtin_soups.py
```

5. 启动服务。

```powershell
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

打开：

```text
http://127.0.0.1:8000/
```

## API Key 使用方式

页面左侧配置卡点击“设置 API Key”，填写使用者自己的 DeepSeek API Key。

- API Key 保存在浏览器 `localStorage`。
- 请求时通过 `x-deepseek-api-key` 请求头发给后端。
- 导入/梳理汤本请求会带 `x-deepseek-model: deepseek-v4-pro`。
- 主持问答请求会带 `x-deepseek-model: deepseek-v4-flash`。
- 仓库不会提交 `.env`，也不应该提交任何真实 API Key。

## 汤本格式

推荐文本结构：

```text
标题：你的海龟汤标题

汤面：
玩家开局可以看到的谜面。

汤底：
完整真相，只给 AI 主持人知道。

关键事实：
1. 玩家需要还原的事实。
2. 玩家需要还原的事实。

提示：
轻提示：给一个方向。
中提示：指出矛盾。
强提示：接近答案但不直接揭底。

主持人手册：
这道汤的特殊裁判规则。
```

## 主要目录

```text
public/             前端页面、样式和交互逻辑
python-backend/     FastAPI 后端、MySQL 模型和 AI 主持逻辑
soups/              内置示例汤本和主持卡
api/                Vercel/Supabase 部署适配层
scripts/            云端数据初始化脚本
```

## 作品集说明

本项目用于展示完整 AI 产品原型能力。仓库中的示例汤仅用于功能演示；如果用于正式发布，请确认题目版权或替换为原创内容。
