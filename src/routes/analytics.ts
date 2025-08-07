import { Hono } from "hono";
import { Database } from "bun:sqlite";
import { HttpCodes } from "../../Utils/Enums/HttpCodes";
import {
  getDailyActiveUsers,
  getPostEngagements,
  getRecentRequestMetrics,
  getRecentResourceMetrics,
  getUserActivity,
} from "../../Utils/Analytics";

const analytics = new Hono();

analytics.get("/analytics", async (c) => {
  try {
    // Fetching Post Engagement Data
    const postEngagements = getPostEngagements();

    // Fetching Daily Active User Data
    const dailyActiveUsers = getDailyActiveUsers();

    const resourceMetrics = getRecentResourceMetrics();
    const requestMetrics = getRecentRequestMetrics();
    return c.json({
      postEngagements,
      dailyActiveUsers,
      resourceMetrics,
      requestMetrics,
    });
  } catch (e) {
    console.error(e);
    return c.json({ error: true }, { status: HttpCodes.BAD_REQUEST });
  }
});

export default analytics;
