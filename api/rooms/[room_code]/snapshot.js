import { allowMethods, getQueryValue, sendJson, withError } from "../../_lib/http.js";
import { roomSnapshot } from "../../_lib/rooms.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["GET"])) return;
  sendJson(res, await roomSnapshot({
    roomCode: getQueryValue(req, "room_code"),
    playerToken: getQueryValue(req, "player_token")
  }));
});
