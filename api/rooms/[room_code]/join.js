import { allowMethods, getQueryValue, readJson, sendJson, withError } from "../../_lib/http.js";
import { joinRoom } from "../../_lib/rooms.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["POST"])) return;
  const payload = await readJson(req);
  sendJson(res, await joinRoom({
    roomCode: getQueryValue(req, "room_code"),
    displayName: payload.display_name || payload.displayName || "玩家"
  }));
});
