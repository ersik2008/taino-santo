import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const services = {
  web: {
    file: "apps/web/.env.local",
    required: ["APP_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "TELEGRAM_BOT_USERNAME", "TELEGRAM_BOT_TOKEN", "TELEGRAM_WEBHOOK_SECRET", "TELEGRAM_QUEUE_SECRET"],
    urls: ["APP_URL", "NEXT_PUBLIC_SUPABASE_URL"]
  },
  bot: {
    file: "apps/telegram-bot/.env",
    required: ["APP_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "TELEGRAM_BOT_TOKEN", "TELEGRAM_WEBHOOK_SECRET", "TELEGRAM_QUEUE_SECRET"],
    urls: ["APP_URL", "SUPABASE_URL"]
  }
};

const target = process.argv[2];
if (target && !Object.hasOwn(services, target)) {
  console.error("Usage: npm run check:env -- [web|bot]");
  process.exit(1);
}

for (const [name, service] of Object.entries(services)) {
  if (target && name !== target) continue;
  const file = fileURLToPath(new URL("../" + service.file, import.meta.url));
  const saved = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  const env = { ...saved, ...process.env };
  const issues = [];
  for (const variable of service.required) {
    if (!env[variable]?.trim()) issues.push(variable + " is missing");
  }
  for (const variable of service.urls) {
    if (!env[variable]?.trim()) continue;
    try {
      const url = new URL(env[variable]);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
          url.pathname !== "/" || url.search || url.hash) throw Error();
    } catch { issues.push(variable + " must be an HTTP(S) origin without a path"); }
  }
  if (name === "web" && env.TELEGRAM_BOT_USERNAME && !/^[A-Za-z0-9_]{5,32}$/.test(env.TELEGRAM_BOT_USERNAME)) {
    issues.push("TELEGRAM_BOT_USERNAME must be the bot username without @");
  }
  if (name === "bot") {
    if (env.TELEGRAM_POLLING && !["true", "false"].includes(env.TELEGRAM_POLLING)) {
      issues.push("TELEGRAM_POLLING must be true or false");
    }
    if (env.PORT && (!/^\d+$/.test(env.PORT) || Number(env.PORT) < 1 || Number(env.PORT) > 65535)) {
      issues.push("PORT must be an integer from 1 to 65535");
    }
    if (env.TELEGRAM_BOT_TOKEN && !/^\d+:[A-Za-z0-9_-]+$/.test(env.TELEGRAM_BOT_TOKEN)) {
      issues.push("TELEGRAM_BOT_TOKEN has an invalid format");
    }
    if (env.TELEGRAM_WEBHOOK_SECRET && !/^[A-Za-z0-9_-]{1,256}$/.test(env.TELEGRAM_WEBHOOK_SECRET)) {
      issues.push("TELEGRAM_WEBHOOK_SECRET must contain 1–256 letters, digits, underscores or hyphens");
    }
    if (env.TELEGRAM_WEBHOOK_SECRET && env.TELEGRAM_WEBHOOK_SECRET === env.TELEGRAM_QUEUE_SECRET) {
      issues.push("TELEGRAM_QUEUE_SECRET must differ from TELEGRAM_WEBHOOK_SECRET");
    }
  }
  console.log(`${name} (${service.file})`);
  if (issues.length) {
    issues.forEach(issue => console.error("  " + issue));
    process.exitCode = 1;
  } else console.log("  OK");
}
