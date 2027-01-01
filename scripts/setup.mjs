// Creates .env with a random encryption key. Safe to run again: an existing .env is kept.
import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const file = new URL("../.env", import.meta.url);
if (existsSync(file)) console.log(".env already exists; nothing changed.");
else {
  const pw = randomBytes(18).toString("base64url");
  writeFileSync(file, `# Local database, started automatically by "npm run dev".
# To use your own PostgreSQL server, change DATABASE_URL and set EMBEDDED_DB=false.
EMBEDDED_DB=true
DATABASE_URL=postgresql://rankpilot:${pw}@127.0.0.1:5544/rankpilot
REDIS_URL=redis://127.0.0.1:6379/5

# Protects saved API keys and Google tokens. If you lose it, they must be entered again.
ENCRYPTION_KEY=${randomBytes(32).toString("base64")}

APP_URL=http://localhost:3100
DASHBOARD_PORT=3100
API_PORT=4100
TIMEZONE=Asia/Karachi
NIGHTLY_CRON="0 1 * * *"
`, { mode: 0o600 });
  console.log("Created .env");
}
