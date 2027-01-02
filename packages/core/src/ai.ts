import { z } from "zod";
import { AnalysisError, AnalysisSchema, ANALYST, askClaude, DEFAULT_MODEL, ProfileSchema, PROFILER, type Answer, type Usage } from "./claude.ts";
import { db } from "./db.ts";
import { api, errorText, sleep } from "./net.ts";
import { getSetting, setSetting } from "./settings.ts";

interface Provider { label: string; by: string; keyUrl: string; base?: string; style?: "responses" | "chat"; shares?: string; prefer: RegExp[]; keyCheck?: string; note?: string; /** Tried in this order when the chosen model is overloaded or its free daily limit is used up. */ backup?: string[] }
/** Every AI that can work as an agent. Models are listed live from each company, and `prefer` only picks the first choice. */
export const PROVIDERS: Record<string, Provider> = {
  claude: { label: "Claude", by: "Anthropic", keyUrl: "https://platform.claude.com/settings/keys", prefer: [] },
  openai: { label: "GPT", by: "OpenAI", keyUrl: "https://platform.openai.com/api-keys", base: "https://api.openai.com/v1", style: "responses", prefer: [/^gpt-6\.3-astra$/, /^gpt-[\d.]+(-(astra|sol|terra))?$/] },
  codex: { label: "Codex", by: "OpenAI", keyUrl: "https://platform.openai.com/api-keys", base: "https://api.openai.com/v1", style: "responses", shares: "openai", prefer: [/^gpt-6\.2-sol$/, /codex/, /^gpt-[\d.]+(-(sol|astra))?$/], note: "OpenAI's coding agent. Uses the same key as GPT, with the model OpenAI recommends for coding." },
  deepseek: { label: "DeepSeek", by: "DeepSeek", keyUrl: "https://platform.deepseek.com/api_keys", base: "https://api.deepseek.com", style: "chat", prefer: [/pro$/, /^deepseek/] },
  gemini: { label: "Gemini", by: "Google", keyUrl: "https://aistudio.google.com/apikey", base: "https://generativelanguage.googleapis.com/v1beta/openai", style: "chat", backup: ["gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"], prefer: [/^gemini-3\.8-flash$/, /^gemini-[\d.]+-flash$/, /^gemini/] },
  grok: { label: "Grok", by: "xAI", keyUrl: "https://console.x.ai", base: "https://api.grok.com/v1", style: "responses", prefer: [/^grok-4\.7$/, /^grok-[\d.]+$/, /^grok/] },
  mistral: { label: "Mistral", by: "Mistral AI", keyUrl: "https://console.mistral.ai", base: "https://api.mistral.ai/v1", style: "chat", prefer: [/^mistral-large-latest$/, /^mistral/] },
  qwen: { label: "Qwen", by: "Alibaba", keyUrl: "https://modelstudio.console.alibabacloud.com/model/settings/api-key", base: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", style: "chat", prefer: [/^qwen4-max$/, /^qwen[\d.]+-max$/, /^qwen/], note: "Needs a key from the Singapore (international) region." },
  kimi: { label: "Kimi", by: "Moonshot AI", keyUrl: "https://platform.kimi.ai/console/api-keys", base: "https://api.moonshot.ai/v1", style: "chat", prefer: [/^kimi-k3\.1-pro$/, /pro$/, /^kimi/] },
  openrouter: { label: "OpenRouter", by: "OpenRouter", keyUrl: "https://openrouter.ai/settings/keys", base: "https://openrouter.ai/api/v1", style: "chat", keyCheck: "/key", prefer: [/^openai\/gpt-6\.3-astra$/, /^deepseek\/.*pro$/, /./], note: "One key for hundreds of other models, including Llama and more." },
};
/** The kinds of work an AI can be given. Each one is a checkbox on its card. */
export const JOBS = {
  growth: { label: "Suggest improvements", text: "Studies your data and advises what to do next" },
  keywords: { label: "Choose keywords", text: "Picks the searches each website should be found for" },
  competitors: { label: "Study competitors", text: "Compares your pages with the top Google results" },
  content: { label: "Check pages and structure", text: "Reads your pages, scores them and plans the website" },
  writing: { label: "Write pages and articles", text: "Writes new pages and better text for old ones" },
  images: { label: "Photos and infographics", text: "Chooses fitting photos and plans the infographics" },
  developer: { label: "Fix code and build tools", text: "Prepares changes to your website's code" },
} as const;
export type Job = keyof typeof JOBS;
export const JOB_IDS = Object.keys(JOBS) as Job[];
interface Config extends Partial<Record<Job, boolean>> { key?: string; model?: string; limit: number }
/** Keywords, competitors, checking, writing and images used to belong to "Suggest improvements", so an older choice still counts for them. */
export const jobsOf = (c: Partial<Record<Job, boolean>>) => Object.fromEntries(JOB_IDS.map((j) => [j, c[j] ?? (j === "developer" ? false : c.growth ?? false)])) as Record<Job, boolean>;
export const DEFAULT_LIMIT = 2_000_000;

const load = async (): Promise<Record<string, Config>> => JSON.parse((await getSetting("aiProviders")) ?? "{}");
const save = (c: Record<string, Config>) => setSetting("aiProviders", JSON.stringify(c));
/** AIs without credit, with the time they said so. They get no work for a day, and then one new chance. */
const empty = async (): Promise<Record<string, number>> => JSON.parse((await getSetting("aiEmpty")) ?? "{}");
async function markEmpty(id: string, is: boolean) {
  const e = await empty(); if (!is && !(id in e)) return;
  if (is) e[id] = Date.now(); else delete e[id];
  await setSetting("aiEmpty", JSON.stringify(e));
}
const fresh = (id: string): Config => ({ growth: id !== "codex", developer: id !== "openai", limit: DEFAULT_LIMIT });
const keyFor = async (id: string, c: Record<string, Config>) => (id === "claude" ? await getSetting("anthropicApiKey") : c[PROVIDERS[id].shares ?? id]?.key) || null;

async function tokensThisMonth(): Promise<Map<string, number>> {
  const now = new Date();
  const rows = await db.agentRun.groupBy({ by: ["ai"], where: { ai: { not: null }, startedAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) } }, _sum: { inputTokens: true, outputTokens: true } });
  return new Map(rows.map((r) => [r.ai!, (r._sum.inputTokens ?? 0) + (r._sum.outputTokens ?? 0)]));
}

export async function listProviders() {
  const [c, used, none] = await Promise.all([load(), tokensThisMonth(), empty()]);
  return Promise.all(Object.entries(PROVIDERS).map(async ([id, p]) => {
    const cfg = c[id] ?? fresh(id);
    const connected = !!(await keyFor(id, c)) && (id === "claude" || !!c[id]);
    return { id, label: p.label, by: p.by, keyUrl: p.keyUrl, note: p.note ?? null, shares: p.shares ?? null, connected, noCredit: id in none, resting: Date.now() - (none[id] ?? 0) < 23 * 3600_000, model: id === "claude" ? (await getSetting("aiModel")) ?? DEFAULT_MODEL : cfg.model ?? null, jobs: jobsOf(cfg), limit: cfg.limit, used: used.get(id) ?? 0 };
  }));
}
/** The connected AIs that may do a job. */
export const aisFor = async (job: Job) => withCredit((await listProviders()).filter((p) => p.connected && p.jobs[job]));
/** When all of them are empty they stay in the list, so the owner reads the real reason. */
export const withCredit = <T extends { resting: boolean }>(list: T[]): T[] => { const able = list.filter((p) => !p.resting); return able.length ? able : list; };
export const aiLabel = (id: string | null) => (id && PROVIDERS[id]?.label) || null;

const NOT_TEXT = /embed|voxtral|image|audio|tts|whisper|realtime|moderation|transcri|video|dall-e|sora|imagen|veo|lyria|banana|ocr|guard|speech|live|rerank|robotics|computer-use|:batch|:tee/i;
async function modelsWith(id: string, key: string): Promise<string[]> {
  const p = PROVIDERS[id], headers = { authorization: `Bearer ${key}` };
  if (p.keyCheck) await api(p.label, p.base + p.keyCheck, { headers }, 1, 20_000);
  const r = await api<{ data?: { id: string; created?: number }[] }>(p.label, `${p.base}/models`, { headers }, 1, 20_000);
  return (r.data ?? []).sort((a, b) => (b.created ?? 0) - (a.created ?? 0)).map((m) => m.id.replace(/^models\//, "")).filter((m) => !NOT_TEXT.test(m));
}
export async function providerModels(id: string): Promise<string[]> {
  const key = await keyFor(id, await load());
  if (!key) throw new Error("Connect this AI first");
  return modelsWith(id, key);
}

export async function saveProvider(id: string, input: { key?: string; model?: string; limit?: number; jobs?: Partial<Record<Job, boolean>> }) {
  const c = await load();
  // The choices are saved in full, so changing one never changes another.
  const { key, jobs, ...other } = input, rest = { ...other, ...(jobs && { ...jobsOf(c[id] ?? fresh(id)), ...jobs }) };
  if (id === "claude") { c.claude = { ...(c.claude ?? fresh(id)), ...rest }; return save(c); }
  const owner = PROVIDERS[id].shares ?? id;
  if (key) c[owner] = { ...(c[owner] ?? fresh(owner)), key };
  if (!c[owner]?.key) throw new Error("Enter the API key first");
  c[id] = { ...(c[id] ?? fresh(id)), ...rest };
  // One OpenAI key gives two workers: GPT analyses and Codex writes code.
  if (key && owner === "openai") { c.openai ??= { ...fresh("openai"), key }; c.codex ??= fresh("codex"); }
  const missing = Object.keys(c).filter((x) => x !== "claude" && (PROVIDERS[x].shares ?? x) === owner && !c[x].model);
  if (key || missing.length) {
    const models = await modelsWith(owner, c[owner].key!);
    for (const x of missing) {
      c[x].model = PROVIDERS[x].prefer.map((re) => models.find((m) => re.test(m))).find(Boolean) ?? models[0];
      if (!c[x].model) throw new Error(`${PROVIDERS[x].label} did not offer any text model for this key`);
    }
  }
  await save(c);
}
export async function removeProvider(id: string) {
  const c = await load();
  for (const x of Object.keys(c)) if (x === id || PROVIDERS[x]?.shares === id) delete c[x];
  await save(c);
}

/** Models sometimes wrap JSON in text or code fences. */
export function readJson(text: string): unknown {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("no JSON");
  return JSON.parse(text.slice(a, b + 1));
}

interface Raw {
  status?: string; output?: { type: string; content?: { type: string; text?: string }[] }[];
  choices?: { finish_reason?: string; message?: { content?: string | null } }[];
  usage?: { input_tokens?: number; output_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
}
async function call(p: Provider, key: string, model: string, system: string, content: string, retries: number, timeoutMs: number, image?: string) {
  const responses = p.style === "responses";
  const url = p.base + (responses ? "/responses" : "/chat/completions");
  const must = responses ? { model, instructions: system, input: image ? [{ role: "user", content: [{ type: "input_text", text: content }, { type: "input_image", image_url: image }] }] : content, store: false } : { model, messages: [{ role: "system", content: system }, { role: "user", content: image ? [{ type: "text", text: content }, { type: "image_url", image_url: { url: image } }] : content }] };
  const extras: Record<string, unknown> = responses ? { text: { format: { type: "json_object" } }, max_output_tokens: 32_000 } : { response_format: { type: "json_object" }, max_tokens: 16_000 };
  const post = (body: object) => api<Raw>(p.label, url, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) }, retries, timeoutMs);
  let r: Raw;
  try { r = await post({ ...must, ...extras }); }
  catch (e) {
    // Some models do not accept these two optional settings. The answer is checked either way.
    if (!/error (400|422)/.test(errorText(e)) || !/response_format|json_object|text\.format|max_(output_|completion_)?tokens/i.test(errorText(e))) throw e;
    r = await post(must);
  }
  const text = responses ? (r.output ?? []).flatMap((o) => o.content ?? []).filter((x) => x.type === "output_text").map((x) => x.text ?? "").join("") : r.choices?.[0]?.message?.content ?? "";
  const stop = responses ? r.status : r.choices?.[0]?.finish_reason;
  return { text, stop, complete: responses ? stop === "completed" : stop === "stop", input: r.usage?.input_tokens ?? r.usage?.prompt_tokens ?? 0, output: r.usage?.output_tokens ?? r.usage?.completion_tokens ?? 0 };
}

/** The company's servers are overloaded, a limit was hit, or no answer came in time. Another model may still work. */
export const isBusy = (message: string) => / error (429|5\d\d):|could not be reached/.test(message);

/** Milliseconds to wait when an AI says its limit ends within about a minute. */
export const shortWait = (problem: string) => { const s = / error 429:/.test(problem) ? /(?:retry|try again) in (\d+(?:\.\d+)?)s/i.exec(problem)?.[1] : undefined; return s && Number(s) <= 65 ? Number(s) * 1000 + 1500 : null; };
/** Models that hit a limit rest for a while, so the next question does not wait for them again. */
const resting = new Map<string, number>();

/** Asks one AI and returns an answer that matches the schema, or explains why there is none. */
export async function askAI<T extends z.ZodType>(id: string, schema: T, system: string, content: string, effort: "low" | "medium", quick = false, image?: string): Promise<Answer<z.infer<T>>> {
  if (id === "claude") return askClaude(schema, system, content, effort, image);
  const p = PROVIDERS[id], c = await load(), key = await keyFor(id, c), cfg = c[id];
  if (!key || !cfg?.model) return { skipped: `${p.label} is not connected` };
  const used = (await tokensThisMonth()).get(id) ?? 0;
  if (used >= cfg.limit) return { skipped: `${p.label} reached its monthly limit of ${cfg.limit.toLocaleString("en-US")} tokens` };
  const full = `${system}\n\nReply with one JSON object only, no other text. It must match this JSON Schema:\n${JSON.stringify(z.toJSONSchema(schema))}`;
  const usage: Usage = { ai: id, model: cfg.model, inputTokens: 0, outputTokens: 0, costUsd: 0 };
  for (let attempt = 0; attempt < 2; attempt++) {
    const all = [...new Set([cfg.model, ...(p.backup ?? [])])], awake = all.filter((m) => (resting.get(m) ?? 0) < Date.now()), models = awake.length ? awake : all.slice(-1);
    let r: Awaited<ReturnType<typeof call>> | undefined;
    for (const [i, model] of models.entries()) {
      const last = i === models.length - 1;
      usage.model = model;
      const ask = () => call(p, key, model, full, content, quick || !last ? 0 : 1, quick ? 25_000 : last ? 290_000 : 120_000, image);
      try {
        // A limit per minute is over soon, so waiting is better than failing.
        r = await ask().catch(async (e) => { const wait = last && !quick ? shortWait(errorText(e)) : null; if (wait === null) throw e; await sleep(wait); return ask(); });
        break;
      } catch (e) {
        const problem = errorText(e);
        if (/ error 402:/.test(problem)) await markEmpty(id, true);
        if (/ error 402:/.test(problem)) return { skipped: `${p.label} has no credit. Add credit to your ${p.by} account, then click Test in AI Model Settings` };
        // A backup model that this account may not use is simply passed over.
        if (last || !(isBusy(problem) || (i > 0 && / error (400|403|404):/.test(problem)))) throw new AnalysisError(problem, usage);
        resting.set(model, Date.now() + (/ error 429:/.test(problem) ? 15 : 2) * 60_000);
      }
    }
    if (!r) throw new AnalysisError(`${p.label} did not answer`, usage);
    await markEmpty(id, false);
    usage.inputTokens += r.input; usage.outputTokens += r.output;
    if (!r.complete) throw new AnalysisError(`${p.label} returned no usable answer (${r.stop ?? "unknown reason"})`, usage);
    try { return { value: schema.parse(readJson(r.text)), usage }; } catch { /* ask once more */ }
  }
  throw new AnalysisError(`${p.label}'s answer did not match the expected format`, usage);
}

export const analyzeWebsite = (ai: string, data: unknown) => askAI(ai, AnalysisSchema, ANALYST, `<website_data>\n${JSON.stringify(data)}\n</website_data>\n\nAnalyze this website.`, "medium");

/** Any connected AI can do this small job, so the next one is asked if the first cannot. */
export async function profileWebsite(data: unknown): Promise<Answer<z.infer<typeof ProfileSchema>>> {
  let last: Answer<z.infer<typeof ProfileSchema>> = { skipped: "No AI is connected in AI Model Settings" }, error: unknown;
  for (const p of (await listProviders()).filter((x) => x.connected && !x.resting).slice(0, 3)) {
    try { last = await askAI(p.id, ProfileSchema, PROFILER, `<website_pages>\n${JSON.stringify(data)}\n</website_pages>\n\nDescribe this website.`, "low"); error = undefined; if ("value" in last) return last; } catch (e) { error = e; }
  }
  if (error) throw error;
  return last;
}
export async function testProvider(id: string): Promise<string> {
  const r = await askAI(id, z.object({ ok: z.boolean() }), "You are a connection test.", 'Reply with {"ok": true}', "low", true);
  if ("skipped" in r) throw new Error(r.skipped);
  return r.usage.model;
}

type Rec = z.infer<typeof AnalysisSchema>["recommendations"][number];
const FILLER = new Set(["a", "an", "the", "to", "for", "on", "of", "in", "and", "your", "with", "all", "main"]);
const wordsOf = (t: string) => new Set(t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter((w) => w && !FILLER.has(w)).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w)));
/** Two titles that say the same thing in slightly different words. */
export function sameAdvice(a: string, b: string): boolean {
  const x = wordsOf(a), y = wordsOf(b), both = [...x].filter((w) => y.has(w)).length;
  return both > 0 && both / (x.size + y.size - both) >= 0.6;
}
/** The dashboard already shows which services are missing, so this is not advice about the website. */
export const isSetupAdvice = (title: string) => /\b(connect|link|integrate|set ?up|enable)\b.*\b(search console|analytics|ga4|adsense|pagespeed)\b/i.test(title);

/** A fall in visitors has to be looked into in Search Console. No code change can answer it. */
export const isDropAdvice = (title: string) => /\b(traffic|visibility|impressions?|clicks|rankings?)\b/i.test(title) && /\b(investigate|drop|loss|lost|collapse|decline|fall)\b/i.test(title);

/** Combines what several AIs suggest. The same page and kind of work counts as one suggestion, and agreement moves it up. */
export function mergeRecommendations(answers: { ai: string; recs: Rec[] }[], max = 10): (Rec & { ai: string })[] {
  const out: (Rec & { ais: string[] })[] = [];
  for (const { ai, recs } of answers) for (const r of recs) {
    const same = out.find((o) => o.category === r.category && !o.ais.includes(ai) && (sameAdvice(o.title, r.title) || (r.url ? o.url === r.url : !o.url && o.title.trim().toLowerCase() === r.title.trim().toLowerCase())));
    if (same) same.ais.push(ai); else out.push({ ...r, ais: [ai] });
  }
  const weight = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => b.ais.length - a.ais.length || weight[a.impact] - weight[b.impact]).slice(0, max).map(({ ais, ...r }) => ({ ...r, ai: ais.map((x) => aiLabel(x)).join(", ") }));
}

/** A busy AI is worth another try, and an AI without credit must not hide it. */
export const mainProblem = (problems: string[]) => problems.find(isBusy) ?? problems.find((p) => !/ has no credit\.| is not connected$/.test(p)) ?? problems[0];

/** Asks the connected AIs for a job one after the other until one answers. A busy AI gets a second chance. */
export async function askAny<T extends z.ZodType>(job: Job, schema: T, system: string, content: string, effort: "low" | "medium" = "medium", image?: string): Promise<{ value: z.infer<T>; usage: Usage }> {
  let problem = "No AI is connected for this job in AI Model Settings";
  for (let round = 0; round < 2; round++) {
    const problems: string[] = [];
    for (const p of await aisFor(job)) {
      try { const r = await askAI(p.id, schema, system, content, effort, false, image); if ("value" in r) return r; problems.push(r.skipped); } catch (e) { problems.push(errorText(e)); }
    }
    problem = mainProblem(problems) ?? problem;
    if (!isBusy(problem) || round) break;
    await sleep(20_000);
  }
  throw new Error(problem);
}
