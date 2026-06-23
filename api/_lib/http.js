export function sendJson(res, data, status = 200) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(data));
}

export function sendError(res, status, message, extra = {}) {
  sendJson(res, { error: message, detail: message, ...extra }, status);
}

export function allowMethods(req, res, methods) {
  if (methods.includes(req.method)) {
    return true;
  }
  res.setHeader("allow", methods.join(", "));
  sendError(res, 405, "Method not allowed");
  return false;
}

export async function readJson(req) {
  if (req.body && typeof req.body === "object") {
    return req.body;
  }
  if (typeof req.body === "string") {
    const text = req.body.trim();
    if (!text) {
      return {};
    }
    try {
      return JSON.parse(text);
    } catch (error) {
      const err = new Error("请求体不是有效 JSON");
      err.statusCode = 400;
      throw err;
    }
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) {
    return {};
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    const err = new Error("请求体不是有效 JSON");
    err.statusCode = 400;
    throw err;
  }
}

export function getQueryValue(req, key, fallback = "") {
  const value = req.query?.[key];
  if (Array.isArray(value)) {
    return value[0] || fallback;
  }
  return value || fallback;
}

export function withError(handler) {
  return async function wrapped(req, res) {
    try {
      await handler(req, res);
    } catch (error) {
      const status = Number(error.statusCode || error.status || 500);
      const message = status >= 500 ? `服务器请求失败：${error.message}` : error.message;
      sendError(res, status, message);
    }
  };
}
