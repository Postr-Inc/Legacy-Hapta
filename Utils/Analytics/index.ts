import { Database } from "bun:sqlite";

// Open or create the database
const db = Database.open("./hapta_analytics.db");

// Create all tables needed for analytics
const createTables = async () => {
  db.run(`
    CREATE TABLE IF NOT EXISTS user_activity (
      activity_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      action_type TEXT NOT NULL,
      target_id TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS post_interactions (
      post_id TEXT PRIMARY KEY,
      total_likes INTEGER DEFAULT 0,
      total_comments INTEGER DEFAULT 0,
      total_reposts INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS daily_active_users (
      date DATE NOT NULL,
      active_user_count INTEGER DEFAULT 0,
      UNIQUE (date)
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS post_engagement_summary (
      post_id TEXT PRIMARY KEY,
      likes_count INTEGER DEFAULT 0,
      comments_count INTEGER DEFAULT 0,
      reposts_count INTEGER DEFAULT 0,
      last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS resource_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      cpu_percent REAL,
      memory_used_mb REAL,
      memory_total_mb REAL,
      event_type TEXT,
      details TEXT
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS request_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      path TEXT,
      method TEXT,
      duration_ms INTEGER,
      status_code INTEGER
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS user_follows (
      follower_id TEXT NOT NULL,
      followee_id TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (follower_id, followee_id)
    );
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS post_likes (
      user_id TEXT NOT NULL,
      post_id TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, post_id)
    );
  `);
};

createTables().then(() => {
  console.log("Tables created successfully.");
});

// Track user activity
const trackUserActivity = async (
  userId: string,
  actionType: string,
  targetId: string,
) => {
  const query = `
    INSERT INTO user_activity (user_id, action_type, target_id)
    VALUES (?, ?, ?)
  `;
  db.run(query, [userId, actionType, targetId]);

  // Update daily active users
  const today = new Date().toISOString().split("T")[0]; // YYYY-MM-DD
  const checkStmt = db.prepare(`
    SELECT 1 FROM daily_active_users WHERE date = ? LIMIT 1
  `);

  const exists = checkStmt.get(today);

  if (!exists) {
    const countStmt = db.prepare(`
      SELECT COUNT(DISTINCT user_id) as count
      FROM user_activity
      WHERE DATE(created_at) = DATE('now')
    `);
    const result = countStmt.get();

    const insertStmt = db.prepare(`
      INSERT INTO daily_active_users (date, active_user_count)
      VALUES (?, ?)
    `);
    insertStmt.run(today, result.count);
  }
};
// Log general resource metrics (CPU and Memory)
const logResourceMetrics = (
  cpuPercent: number,
  memoryUsedMB: number,
  memoryTotalMB: number,
  eventType = "periodic",
  details = "",
) => {
  const stmt = db.prepare(`
    INSERT INTO resource_metrics (cpu_percent, memory_used_mb, memory_total_mb, event_type, details)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(cpuPercent, memoryUsedMB, memoryTotalMB, eventType, details);
};

// Log request timing metrics
const logRequestMetrics = (
  path: string,
  method: string,
  durationMs: number,
  statusCode: number,
) => {
  const stmt = db.prepare(`
    INSERT INTO request_metrics (path, method, duration_ms, status_code)
    VALUES (?, ?, ?, ?)
  `);
  stmt.run(path, method, durationMs, statusCode);
};

// Update post interaction metrics (increment)
const updatePostInteraction = async (postId: string, actionType: string) => {
  let column = "";
  switch (actionType) {
    case "like":
      column = "total_likes";
      break;
    case "comment":
      column = "total_comments";
      break;
    case "repost":
      column = "total_reposts";
      break;
    default:
      return;
  }

  const query = `
    UPDATE post_interactions
    SET ${column} = ${column} + 1
    WHERE post_id = ?
  `;

  const result = await db.run(query, [postId]);

  if (result.changes === 0) {
    db.run(
      `
      INSERT INTO post_interactions (post_id, ${column})
      VALUES (?, 1)
    `,
      [postId],
    );
  }
};

// Decrement post interaction (e.g., unlike)
const decrementPostInteraction = async (postId: string, actionType: string) => {
  let column = "";
  switch (actionType) {
    case "like":
      column = "total_likes";
      break;
    case "comment":
      column = "total_comments";
      break;
    case "repost":
      column = "total_reposts";
      break;
    default:
      return;
  }

  const query = `
    UPDATE post_interactions
    SET ${column} = CASE WHEN ${column} > 0 THEN ${column} - 1 ELSE 0 END
    WHERE post_id = ?
  `;

  await db.run(query, [postId]);
};

// Follow a user
const followUser = (currentUserId: string, targetUserId: string) => {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO user_follows (follower_id, followee_id) VALUES (?, ?)
  `);
  stmt.run(currentUserId, targetUserId);

  trackUserActivity(currentUserId, "follow", targetUserId);
};

// Unfollow a user
const unfollowUser = (currentUserId: string, targetUserId: string) => {
  const stmt = db.prepare(`
    DELETE FROM user_follows WHERE follower_id = ? AND followee_id = ?
  `);
  stmt.run(currentUserId, targetUserId);

  trackUserActivity(currentUserId, "unfollow", targetUserId);
};

// Like a post
const likePost = (userId: string, postId: string) => {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO post_likes (user_id, post_id) VALUES (?, ?)
  `);
  stmt.run(userId, postId);

  updatePostInteraction(postId, "like");
  trackUserActivity(userId, "like", postId);
};

// Unlike a post
const unlikePost = (userId: string, postId: string) => {
  const stmt = db.prepare(`
    DELETE FROM post_likes WHERE user_id = ? AND post_id = ?
  `);
  stmt.run(userId, postId);

  decrementPostInteraction(postId, "like");
  trackUserActivity(userId, "unlike", postId);
};

// Fetch top post engagements
const getPostEngagements = () => {
  const posts = db.prepare(`
    SELECT post_id, total_likes, total_comments, total_reposts
    FROM post_interactions
    ORDER BY total_likes DESC, total_comments DESC, total_reposts DESC
    LIMIT 10;
  `);

  return posts.all();
};

// Fetch daily active users (last 7 days)
const getDailyActiveUsers = () => {
  const dailyStats = db.prepare(`
    SELECT date, active_user_count
    FROM daily_active_users
    ORDER BY date DESC
    LIMIT 7;
  `);

  return dailyStats.all();
};

// Fetch recent user activity (last 5)
const getUserActivity = (userId: string) => {
  const activities = db.prepare(
    `
    SELECT action_type, target_id, created_at
    FROM user_activity
    WHERE user_id = ?
    ORDER BY created_at DESC
    LIMIT 5;
  `,
    [userId],
  );

  return activities.all();
};
const getRecentResourceMetrics = () => {
  const stmt = db.prepare(`
    SELECT timestamp, cpu_percent, memory_used_mb, memory_total_mb, event_type, details
    FROM resource_metrics
    ORDER BY timestamp DESC
    LIMIT 50
  `);
  return stmt.all();
};

const getRecentRequestMetrics = () => {
  const stmt = db.prepare(`
    SELECT timestamp, path, method, duration_ms, status_code
    FROM request_metrics
    ORDER BY timestamp DESC
    LIMIT 50
  `);
  return stmt.all();
};

export {
  updatePostInteraction,
  decrementPostInteraction,
  trackUserActivity,
  getDailyActiveUsers,
  getPostEngagements,
  getUserActivity,
  followUser,
  unfollowUser,
  likePost,
  unlikePost,
  logRequestMetrics,
  logResourceMetrics,
  getRecentResourceMetrics,
  getRecentRequestMetrics,
};
