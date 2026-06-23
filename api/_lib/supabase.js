import { env, requireSupabase } from "./env.js";

function buildUrl(path, query = {}) {
  const base = `${env.supabaseUrl.replace(/\/$/, "")}/rest/v1/${path.replace(/^\//, "")}`;
  const url = new URL(base);
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });
  return url;
}

export async function supabaseFetch(path, options = {}) {
  requireSupabase();
  const {
    method = "GET",
    query = {},
    body,
    prefer = method === "POST" || method === "PATCH" ? "return=representation" : ""
  } = options;
  const headers = {
    apikey: env.supabaseServiceRoleKey,
    authorization: `Bearer ${env.supabaseServiceRoleKey}`,
    "content-type": "application/json"
  };
  if (prefer) {
    headers.prefer = prefer;
  }

  const response = await fetch(buildUrl(path, query), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch (error) {
      data = text;
    }
  }
  if (!response.ok) {
    const message = typeof data === "object" && data ? (data.message || data.details || JSON.stringify(data)) : text;
    const error = new Error(`Supabase 请求失败：${response.status} ${message || response.statusText}`);
    error.statusCode = response.status >= 500 ? 502 : response.status;
    throw error;
  }
  return data;
}

export function select(table, query = {}) {
  return supabaseFetch(table, { query });
}

export async function selectOne(table, query = {}) {
  const rows = await select(table, { select: "*", limit: 1, ...query });
  return Array.isArray(rows) ? rows[0] || null : null;
}

export async function insert(table, body) {
  const rows = await supabaseFetch(table, { method: "POST", body });
  return Array.isArray(rows) ? rows[0] || null : rows;
}

export async function upsert(table, body, onConflict) {
  const rows = await supabaseFetch(table, {
    method: "POST",
    query: onConflict ? { on_conflict: onConflict } : {},
    body,
    prefer: "resolution=merge-duplicates,return=representation"
  });
  return Array.isArray(rows) ? rows[0] || null : rows;
}

export async function update(table, query, body) {
  const rows = await supabaseFetch(table, { method: "PATCH", query, body });
  return Array.isArray(rows) ? rows[0] || null : rows;
}
