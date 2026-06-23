import { toSoupDetail } from "../_lib/builtin-soups.js";
import { allowMethods, readJson, sendJson, withError } from "../_lib/http.js";
import { uploadSoup } from "../_lib/rooms.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["POST"])) return;
  const payload = await readJson(req);
  const soup = await uploadSoup({
    sourceText: payload.source_text || payload.sourceText || "",
    difficulty: payload.difficulty || "",
    mysteryType: payload.mystery_type || payload.mysteryType || "honkaku",
    tags: Array.isArray(payload.tags) ? payload.tags : [],
    slug: payload.slug || ""
  });
  sendJson(res, toSoupDetail(soup));
});
