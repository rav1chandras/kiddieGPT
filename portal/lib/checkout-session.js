async function createCheckoutSession(stripe, payload, onMissingCustomer, options = {}) {
  try {
    return await stripe.checkout.sessions.create(payload, options);
  } catch (error) {
    // Only a confirmed missing customer permits checkout with a fresh identity.
    const missingCustomer = payload.customer && error.code === "resource_missing" &&
      (error.param === "customer" || /^No such customer:/.test(error.message || ""));
    if (!missingCustomer) throw error;
    await onMissingCustomer(payload.customer);
    const retry = { ...payload, customer_email: payload.metadata.parentEmail || undefined };
    delete retry.customer;
    return stripe.checkout.sessions.create(retry, options.idempotencyKey ? { ...options, idempotencyKey: options.idempotencyKey + "_customer_retry" } : options);
  }
}

function checkoutReturnUrl(value, origin, fallback) {
  if (value === undefined || value === null || value === "") return origin + fallback;
  if (typeof value !== "string") throw new Error("Invalid checkout return URL.");
  const url = new URL(value);
  if (url.origin !== origin || url.username || url.password || !["http:", "https:"].includes(url.protocol)) {
    throw new Error("Invalid checkout return URL.");
  }
  return value;
}

module.exports = { createCheckoutSession, checkoutReturnUrl };
