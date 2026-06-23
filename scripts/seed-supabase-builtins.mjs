import fs from "node:fs";

for (const file of [".env.vercel", ".env.local", ".env"]) {
  loadEnvFile(file);
}

const { buildBuiltinSoupPayload, BUILTINS } = await import("../api/_lib/builtin-soups.js");
const { env, hasSupabase } = await import("../api/_lib/env.js");

if (!hasSupabase()) {
  console.error("请先设置 SUPABASE_URL 和 SUPABASE_SERVICE_ROLE_KEY。");
  process.exit(1);
}

async function upsertSoup(payload) {
  const url = new URL(`${env.supabaseUrl.replace(/\/$/, "")}/rest/v1/soups`);
  url.searchParams.set("on_conflict", "slug");
  const response = await fetch(url, {
    method: "POST",
    headers: {
      apikey: env.supabaseServiceRoleKey,
      authorization: `Bearer ${env.supabaseServiceRoleKey}`,
      "content-type": "application/json",
      prefer: "resolution=merge-duplicates,return=representation"
    },
    body: JSON.stringify(payload)
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${response.status} ${text}`);
  }
  return JSON.parse(text)[0];
}

for (const item of BUILTINS) {
  const payload = await buildBuiltinSoupPayload(item.slug);
  const soup = await upsertSoup(payload);
  console.log(`seeded: ${soup.slug} - ${soup.title}`);
}

function loadEnvFile(file) {
  if (!fs.existsSync(file)) {
    return;
  }
  const rows = fs.readFileSync(file, "utf8").split(/\r?\n/);
  for (const row of rows) {
    const line = row.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) {
      continue;
    }
    const index = line.indexOf("=");
    const key = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim().replace(/^["']|["']$/g, "");
    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}
