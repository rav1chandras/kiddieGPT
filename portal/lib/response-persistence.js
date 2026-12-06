const { AsyncLocalStorage } = require("node:async_hooks");

const pendingWrites = new AsyncLocalStorage();

function trackWrite(write) {
  pendingWrites.getStore()?.push(write);
  // The rejection is reported when the request flushes; prevent an unhandled
  // rejection if the database fails before the route reaches res.end().
  write.catch(() => {});
}

async function flushRequestWrites() {
  const writes = pendingWrites.getStore();
  if (!writes) return;
  for (let i = 0; i < writes.length; i++) await writes[i];
}

function persistBeforeResponse({ flush, drain }) {
  return (req, res, next) => pendingWrites.run([], () => {
    const end = res.end;
    res.end = function (...args) {
      res.end = end;
      flush().then(async () => {
        if (req.method !== "GET") {
          // Notification delivery is retryable and must not turn an already
          // committed profile or billing update into a reported write failure.
          try { await drain(); }
          catch (error) { console.error("Email outbox drain failed:", error.message); }
        }
        end.apply(res, args);
      }, error => {
        console.error("Response persistence failed:", error.message);
        if (res.headersSent) return res.destroy();
        const body = JSON.stringify({ error: "Account changes could not be saved. Please try again." });
        res.statusCode = 503;
        res.removeHeader("Content-Encoding");
        res.removeHeader("Location");
        res.setHeader("Retry-After", "2");
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Length", Buffer.byteLength(body));
        end.call(res, req.method === "HEAD" ? undefined : body);
      });
      return res;
    };
    next();
  });
}

module.exports = { trackWrite, flushRequestWrites, persistBeforeResponse };
