const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Pool } = require("pg");
const { randomUUID } = require("node:crypto");
const { bucketKey, consume } = require("../lib/auth-rate-limit");

test("limiter keys conceal account identifiers and stay consistent across workers", () => {
  assert.equal(bucketKey("secret", "account:a@example.test"), bucketKey("secret", "account:a@example.test"));
  assert.match(bucketKey("secret", "account:a@example.test"), /^[a-f0-9]{64}$/);
  assert.notEqual(bucketKey("secret", "a"), bucketKey("other", "a"));
});

test("Postgres auth counters enforce concurrent cross-worker limits and expiry", { skip: !process.env.AUTH_TEST_DATABASE_URL }, async () => {
  const url = process.env.AUTH_TEST_DATABASE_URL;
  assert.match(url, /@(localhost|127\.0\.0\.1):/);
  const pools = [new Pool({ connectionString: url }), new Pool({ connectionString: url })];
  const key = randomUUID();
  try {
    await pools[0].query("CREATE TABLE IF NOT EXISTS auth_rate_limits (bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires_at TIMESTAMPTZ NOT NULL)");
    const results = await Promise.all(Array.from({ length: 35 }, (_, i) => consume(pools[i % 2], [[key, 25]], 300000)));
    assert.equal(results.filter(x => x === 0).length, 25);
    assert.equal(results.filter(x => x > 0).length, 10);
    await pools[0].end();
    pools[0] = new Pool({ connectionString: url });
    assert.ok(await consume(pools[0], [[key, 25]], 300000) > 0, "restarts cannot reset limits");
    await pools[1].query("UPDATE auth_rate_limits SET expires_at=now()-interval '1 second' WHERE bucket=$1", [key]);
    assert.equal(await consume(pools[0], [[key, 25]], 300000), 0);
    const sends = randomUUID();
    for (let i = 0; i < 6; i++) assert.equal(await consume(pools[i % 2], [[sends, 6]], 300000), 0);
    assert.ok(await consume(pools[1], [[sends, 6]], 300000) > 0);
    await pools[0].query("DELETE FROM auth_rate_limits WHERE bucket=ANY($1)", [[key, sends]]);
  } finally { await Promise.all(pools.map(p => p.end())); }
});
