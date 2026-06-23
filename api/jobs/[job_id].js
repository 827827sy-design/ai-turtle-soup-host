import { allowMethods, getQueryValue, sendJson, withError } from "../_lib/http.js";
import { getJob } from "../_lib/rooms.js";

export default withError(async function handler(req, res) {
  if (!allowMethods(req, res, ["GET"])) return;
  sendJson(res, await getJob(getQueryValue(req, "job_id")));
});
