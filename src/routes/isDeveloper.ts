import { Hono } from "hono";
import { isTokenValid } from "../middleware";
import { _AuthHandler, rqHandler } from "..";
import { ErrorCodes } from "../../Utils/Enums/Errors";
import { decode } from "hono/jwt";
const developer = new Hono();

developer.get("/isDeveloper", async (c) => {
  const token = c.req.header("Authorization") as string;

  if (!isTokenValid(token, _AuthHandler)) {
    c.status(400);
    return c.text("Unauthorized");
  }

  const id = decode(token).payload.id as string;

  const user = await rqHandler.crudManager.get(
    { collection: "users", id, cacheKey: `isDeveloper-${id}` },
    token,
  );

  if (!user._payload.isDeveloper) {
    c.status(400);
    return c.text("Not a developer");
  } else {
    c.status(200);
    return c.text("true");
  }
});

export default developer;
