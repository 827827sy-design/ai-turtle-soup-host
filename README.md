# AI 海龟汤主持人

一个面向海龟汤推理游戏的 AI 主持人 Web 应用。玩家可以选择内置汤或上传自己的汤本，由 AI 扮演主持人，根据隐藏汤底进行“是 / 否 / 是也不是 / 部分正确 / 无关 / 无法判断”等裁判。

这个仓库是作品集项目，重点展示 AI 应用设计、多人房间、WebSocket 同步、移动端阅读体验、模型调试后台和产品化打包能力。

## 开箱即用

普通使用者不需要配置数据库，也不需要懂后端。

1. 安装 Python 3.11 或更高版本。
2. 下载本项目 ZIP 并解压。
3. 双击 `打开海龟汤.bat`。
4. 第一次启动会自动创建本地 Python 环境并安装依赖。
5. 浏览器打开后，点击“设置 API Key”，填写自己的 DeepSeek API Key。

启动后访问：

```text
http://127.0.0.1:8000/
```

数据默认保存在：

```text
python-backend/data/turtle-soup.local.db
```

这是本地 SQLite 数据库文件，程序会自动创建，使用者不用手动配置。

## exe 版

Windows 用户可以使用打包好的 exe 文件夹版本。双击 `海龟汤主持人.exe` 后，窗口会显示本地访问地址，通常是：

```text
http://127.0.0.1:8000/
```

为了避免不同电脑上的浏览器自动拉起异常，exe 版默认不会主动打开浏览器。启动成功后，手动把地址复制到浏览器即可。

## 功能亮点

- AI 主持人：基于汤底、主持人手册和默认主持规则进行逻辑裁判。
- 汤本上传：支持解析汤面、汤底、关键事实、提示和主持人手册。
- 模型路由：导入/梳理汤本建议使用 `deepseek-v4-pro`，正式问答默认使用 `deepseek-v4-flash`。
- API Key 窗口：使用者在页面内填写自己的 DeepSeek API Key，Key 只保存在当前浏览器。
- 本地汤库：内置示例汤会在首次启动时自动导入 SQLite。
- 多人房间：支持创建房间、加入房间、改名、普通聊天和正式提问。
- 实时同步：通过 WebSocket 同步房间事件和主持人回复。
- 调试后台：查看模型调用记录、耗时、判断依据和错误信息。
- 移动端适配：提供阅读模式和悬浮提问入口，方便玩家反复推敲汤面。

## 技术栈

- Frontend: HTML / CSS / JavaScript
- Backend: Python / FastAPI
- Realtime: WebSocket
- Database: SQLite
- ORM: SQLAlchemy Async
- AI: DeepSeek Chat API

## 开发运行

如果你想手动启动后端：

```powershell
cd python-backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

也可以在项目根目录执行：

```powershell
npm start
```

Windows 下也可以直接双击项目根目录的 `Start-TurtleSoup.bat` 或 `打开海龟汤.bat`。

## API Key 使用方式

页面左侧配置卡点击“设置 API Key”，填写使用者自己的 DeepSeek API Key。

- API Key 保存在浏览器 `localStorage`。
- 请求时通过 `x-deepseek-api-key` 请求头发给本地后端。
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
python-backend/     FastAPI 后端、SQLite 数据和 AI 主持逻辑
soups/              内置示例汤本和主持卡
assets/             桌面快捷方式图标等资源
```

## 作品集说明

本项目用于展示完整 AI 产品原型能力。仓库中的示例汤仅用于功能演示；如果用于正式发布，请确认题目版权或替换为原创内容。
