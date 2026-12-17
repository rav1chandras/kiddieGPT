const crypto = require("node:crypto");

function bucketKey(secret, value) {
  return crypto.createHmac("sha256", secret).update(value).digest("hex");
}

async function consume(pool, keys, windowMs) {
  let retryAfterMs = 0;
  // Each bucket is atomic across workers; never reset a counter in application state.
  for (const [key, limit] of keys) {
    const { rows } = await pool.query(`
      INSERT INTO auth_rate_limits (bucket, hits, expires_at)
      VALUES ($1, 1, clock_timestamp() + $2 * interval '1 millisecond')
      ON CONFLICT (bucket) DO UPDATE SET
        hits = CASE WHEN auth_rate_limits.expires_at <= clock_timestamp()
          THEN 1 ELSE LEAST(auth_rate_limits.hits + 1, $3 + 1) END,
        expires_at = CASE WHEN auth_rate_limits.expires_at <= clock_timestamp()
          THEN clock_timestamp() + $2 * interval '1 millisecond' ELSE auth_rate_limits.expires_at END
      RETURNING hits, EXTRACT(EPOCH FROM (expires_at - clock_timestamp())) * 1000 AS remaining
    `, [key, windowMs, limit]);
    if (Number(rows[0].hits) > limit) retryAfterMs = Math.max(retryAfterMs, Number(rows[0].remaining));
  }
  await pool.query("DELETE FROM auth_rate_limits WHERE expires_at <= clock_timestamp()");
  return retryAfterMs;
}

module.exports = { bucketKey, consume };
