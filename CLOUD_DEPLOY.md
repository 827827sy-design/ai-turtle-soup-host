# 云端部署说明

这套云端版用于 `Vercel + Supabase`。本地 Python/MySQL 版本仍然保留，部署到 Vercel 时会使用根目录新增的 `api/` Serverless 接口。

## 1. 创建 Supabase 数据库

1. 打开 Supabase，新建一个 Project。
2. 进入 SQL Editor。
3. 复制并执行 `supabase/schema.sql`。
4. 在 Project Settings -> API 里复制：
   - `Project URL`
   - `anon public key`
   - `service_role key`

注意：`service_role key` 只能放在 Vercel 环境变量里，不能写进前端代码，也不要发给玩家。

## 2. 配置 Vercel 环境变量

在 Vercel Project -> Settings -> Environment Variables 填入：

```env
DEEPSEEK_API_KEY=你的 DeepSeek Key
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash
AI_TEMPERATURE=0.1
SUPABASE_URL=你的 Supabase Project URL
SUPABASE_ANON_KEY=你的 Supabase anon public key
SUPABASE_SERVICE_ROLE_KEY=你的 Supabase service_role key
```

## 3. 同步内置汤

这一步是可选的。现在云端接口已经支持“懒加载写库”：如果 Supabase 里还没有《深夜的敲门声》《双鱼》《口供》，玩家第一次开对应固有汤时，后端会自动从项目的 `soups/` 文件写入数据库。

如果你想提前同步，也可以在本机运行：

```bash
npm run cloud:seed
```

如果在本机运行，可以先复制 `.env.vercel.example` 为 `.env.vercel`，把 Supabase 和 DeepSeek 变量填进去；脚本会自动读取 `.env.vercel`。

脚本位于 `scripts/seed-supabase-builtins.mjs`，会把 `soups/` 里的《深夜的敲门声》《保姆》《自首》《双鱼》《口供》写入 Supabase。

## 4. 部署到 Vercel

推荐先把项目推到 GitHub，再在 Vercel 里 Import Project。部署成功后，Vercel 会提供一个 `https://xxx.vercel.app` 地址，朋友直接打开这个网址即可使用。

## 5. Cloudflare 的作用

Cloudflare 主要用于绑定自己的域名和 CDN。MVP 阶段可以先不用 Cloudflare；等 Vercel 地址能稳定访问后，再把你的域名 DNS CNAME 到 Vercel。

## 当前云端限制

- Vercel Serverless 不适合长时间后台任务，所以云端提问接口会同步调用 DeepSeek。前端已保留“主持人思考中”的等待态。
- 多人同步优先走 Supabase Realtime；如果浏览器连接失败，会自动降级为 4 秒轮询。
- 免费额度足够 MVP 测试，但如果多人频繁游玩，DeepSeek 调用费用仍然单独计算。
