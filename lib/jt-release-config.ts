// Shared exclusively by Next's build configuration and server modules. Never export environment values.
type Settings = Readonly<Record<string, string | undefined>>;
const site = /^https:\/\/rosagiro\.com\.br\/?$/;

function trustedStoreDatabase(env: Settings) {
  try {
    const db = new URL(env.DATABASE_URL ?? "");
    const name = env.RG_JT_RELEASE_DB_NAME ?? "";
    if (!["postgresql:", "postgres:"].includes(db.protocol) || !db.username || !db.password ||
        db.hash || (db.port && db.port !== "5432") || db.hostname !== env.RG_JT_RELEASE_DB_HOST ||
        !/^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)+\.neon\.tech$/.test(db.hostname) ||
        !/^[a-zA-Z0-9_-]+$/.test(name) || /(?:^|[_-])(?:demo\d*|test|sandbox|preview)(?:[_-]|$)/i.test(name) ||
        db.pathname !== "/" + name) return false;
    const query = db.searchParams;
    for (const key of query.keys()) {
      if (!["sslmode", "channel_binding", "schema"].includes(key) || query.getAll(key).length !== 1) return false;
    }
    return ["require", "verify-full"].includes(query.get("sslmode") ?? "") &&
      (!query.has("schema") || query.get("schema") === "public") &&
      (!query.has("channel_binding") || query.get("channel_binding") === "require");
  } catch { return false; }
}

export function hasTrialSettings(env: Settings) {
  return Object.keys(env).some(key => Boolean(env[key]) &&
    (/^RG_JT_(?!RELEASE_)/.test(key) || /^(RG_STAGE7_|RG_STAGING_|RG_FREIGHT_|RG_CART_EARLY_|RG_TEST_|NEXT_PUBLIC_RG_(STAGE7_|QUICK_))/.test(key))) ||
    !!env.VERCEL_OIDC_TOKEN_FILE || !!env.NODE_TLS_REJECT_UNAUTHORIZED && env.NODE_TLS_REJECT_UNAUTHORIZED !== "1" ||
    !!env.ENABLE_SIMULATED_PAYMENTS && env.ENABLE_SIMULATED_PAYMENTS !== "false";
}

// Dispatch remains independently available after shutting off new quotes. It does not
// require the freight API, live gateway credentials, or an active quotation service.
export function canReleaseDispatch(env: Settings) {
  return env.RG_JT_RELEASE_DISPATCH === "1" && env.NODE_ENV === "production" && env.VERCEL === "1" &&
    env.VERCEL_ENV === "production" && env.VERCEL_TARGET_ENV === "production" &&
    /^prj_[a-zA-Z0-9]+$/.test(env.RG_JT_RELEASE_PROJECT_ID ?? "") &&
    env.VERCEL_PROJECT_ID === env.RG_JT_RELEASE_PROJECT_ID &&
    site.test(env.NEXT_PUBLIC_SITE_URL ?? "") && !hasTrialSettings(env) &&
    env.PAYMENT_MODE === "mercado_pago_live" && trustedStoreDatabase(env);
}

export function canReleaseCheckout(env: Settings) {
  return env.RG_JT_RELEASE_CHECKOUT === "1" && env.NEXT_PUBLIC_RG_FREIGHT_COPY === "combined-release" &&
    canReleaseDispatch(env) && env.RG_JT_RELEASE_ORIGIN === "https://rg-freight-v253.vercel.app" &&
    /^[A-F0-9]{64}$/.test(env.RG_JT_RELEASE_KEY ?? "") && !!env.SESSION_SECRET?.trim() &&
    !!env.MERCADO_PAGO_ACCESS_TOKEN?.trim() && !/^TEST[-_]/i.test(env.MERCADO_PAGO_ACCESS_TOKEN.trim()) &&
    !!env.MERCADO_PAGO_WEBHOOK_SECRET?.trim();
}

export function assertReleaseBuild(env: Settings) {
  const checkout = env.RG_JT_RELEASE_CHECKOUT === "1";
  const dispatch = env.RG_JT_RELEASE_DISPATCH === "1";
  const isProduction = env.VERCEL_ENV === "production" || env.VERCEL_TARGET_ENV === "production";
  if ((isProduction && hasTrialSettings(env)) ||
      [env.RG_JT_RELEASE_CHECKOUT, env.RG_JT_RELEASE_DISPATCH].some(flag => flag && flag !== "0" && flag !== "1") ||
      (env.NEXT_PUBLIC_RG_FREIGHT_COPY === "combined-release") !== checkout ||
      (checkout && !canReleaseCheckout(env)) || (dispatch && !canReleaseDispatch(env))) {
    throw Error("Inconsistent production freight settings. Refusing to build.");
  }
}
