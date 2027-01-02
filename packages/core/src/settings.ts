import { db } from "./db.ts";
import { decrypt, encrypt } from "./crypto.ts";

export const SETTINGS = {
  googleClientId: { secret: false },
  googleClientSecret: { secret: true },
  anthropicApiKey: { secret: true },
  githubToken: { secret: true },
  dataforseoLogin: { secret: false },
  dataforseoPassword: { secret: true },
  pagespeedKey: { secret: true },
  serpapiKey: { secret: true },
  pexelsKey: { secret: true },
  pixabayKey: { secret: true },
  bingKey: { secret: true },
  changesPaused: { secret: false },
  autoPublish: { secret: false },
  autoPrepare: { secret: false },
  disabledAgents: { secret: false },
  nightlyHour: { secret: false },
  aiProviders: { secret: true },
  aiEmpty: { secret: false },
  deployServers: { secret: true },
  aiModel: { secret: false },
  aiMonthlyBudgetUsd: { secret: false },
} as const;
export type SettingKey = keyof typeof SETTINGS;

export async function getSetting(key: SettingKey): Promise<string | null> {
  const row = await db.setting.findUnique({ where: { key } });
  if (!row) return null;
  return row.secret ? decrypt(row.value) : row.value;
}

export async function setSetting(key: SettingKey, value: string): Promise<void> {
  if (!value) {
    await db.setting.deleteMany({ where: { key } });
    return;
  }
  const secret = SETTINGS[key].secret;
  const data = { value: secret ? encrypt(value) : value, secret };
  await db.setting.upsert({ where: { key }, create: { key, ...data }, update: data });
}
