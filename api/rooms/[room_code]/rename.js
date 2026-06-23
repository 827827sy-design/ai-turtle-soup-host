import { allowMethods, getQueryValue, readJson, sendJson, withError } from "../../_lib/http.js";
import { renameRoomPlayer } from "../../_lib/rooms.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["POST"])) return;
  const payload = await readJson(req);
  sendJson(res, await renameRoomPlayer({
    roomCode: getQueryValue(req, "room_code"),
    playerToken: payload.player_token || payload.playerToken || "",
    displayName: payload.display_name || payload.displayName || ""
  }));
});
