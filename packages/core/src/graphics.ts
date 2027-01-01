import { z } from "zod";
import { ICONS } from "./icons.ts";
import { fetchPage } from "./net.ts";
import type { PhotoSource } from "./photos.ts";

const ICON_RULE = `Different for every item. One of: ${Object.keys(ICONS).join(", ")}`;
export const GraphicsSchema = z.object({
  infographics: z.array(z.object({
    heading: z.string().describe("The section it belongs to, copied exactly"),
    kind: z.enum(["steps", "types", "checklist", "comparison", "document"]).describe("steps: only for actions that happen one after another. types: kinds, options, examples or reasons without an order. checklist: things to include or do. comparison: 2 or 3 things side by side. document: the labelled parts of a form, letter, invoice, label or page"),
    title: z.string().describe("At most 60 characters"),
    icon: z.string().describe(`The icon for the whole infographic. ${ICON_RULE}`),
    columns: z.array(z.string()).describe("comparison only: the 2 or 3 things compared. Otherwise empty"),
    items: z.array(z.object({ icon: z.string().describe(ICON_RULE), title: z.string().describe("At most 40 characters. In a comparison: what is compared, such as Sent by"), text: z.string().describe("At most 90 characters. Empty in a comparison"), values: z.array(z.string()).describe("comparison only: one short value for each column, at most 45 characters. Otherwise empty") })),
    alt: z.string().describe("Describes what the image shows, for people who cannot see it. At most 150 characters"),
    caption: z.string().describe("One short sentence"),
  })),
});
export type Graphics = z.infer<typeof GraphicsSchema>;
type Infographic = Graphics["infographics"][number];
export interface DraftImage {
  /** Heading of its section. Null for the photo at the top. */
  heading: string | null; name: string; alt: string; caption: string; width: number; height: number;
  /** The file itself: SVG code for an infographic, a data address for a photo. */
  svg: string; source?: PhotoSource;
}

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FONT = "'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif", INK = "#14181f", SOFT = "#4a5361", LINE = "#dfe3e8";
/** A little wider than most fonts, so text never leaves its box. */
const charWidth = (c: string) => (/[\u1100-\uffdc]/.test(c) ? 1.02 : /[ilj.,:;'|!()I ]/.test(c) ? 0.31 : /[mwMW@%]/.test(c) ? 0.92 : /[A-Z0-9$€£&]/.test(c) ? 0.66 : 0.55);
export const textWidth = (t: string, size: number, bold = false) => [...t].reduce((a, c) => a + charWidth(c), 0) * size * (bold ? 1.07 : 1);
export function wrap(text: string, size: number, width: number, bold = false, max = 4): string[] {
  const lines: string[] = [];
  let line = "";
  const words = text.replace(/\s+/g, " ").trim().split(" ").flatMap((w) => (textWidth(w, size, bold) <= width ? [w] : w.match(new RegExp(`.{1,${Math.max(1, Math.floor(width / size / 1.1))}}`, "gu")) ?? [w]));
  for (const w of words) { const next = line ? `${line} ${w}` : w; if (textWidth(next, size, bold) <= width || !line) line = next; else { lines.push(line); line = w; } }
  if (line) lines.push(line);
  if (lines.length > max) { lines.length = max; let last = lines[max - 1]; while (last && textWidth(`${last}…`, size, bold) > width) last = last.slice(0, -1); lines[max - 1] = `${last.replace(/[\s,.;:]+$/, "")}…`; }
  return lines;
}
interface Put { size: number; width: number; bold?: boolean; color?: string; max?: number; anchor?: "start" | "middle" }
/** Draws wrapped text with its top at y, and says how high it is. */
function put(x: number, y: number, t: string, o: Put) {
  const lh = Math.round(o.size * 1.32), lines = t.trim() ? wrap(t, o.size, o.width, o.bold, o.max) : [];
  return { h: lines.length * lh, svg: lines.map((l, i) => `<text x="${x}" y="${Math.round(y + o.size + i * lh)}" font-size="${o.size}"${o.bold ? ' font-weight="700"' : ""} fill="${o.color ?? INK}"${o.anchor === "middle" ? ' text-anchor="middle"' : ""}>${esc(l)}</text>`).join("") };
}

type Rgb = [number, number, number];
const hex = (c: Rgb) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
const mix = (c: Rgb, to: number, k: number): Rgb => c.map((v) => v + (to - v) * k) as Rgb;
const lum = (c: Rgb) => { const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrastWithWhite = (c: Rgb) => 1.05 / (lum(c) + 0.05);
export function parseColor(v: string): Rgb | null {
  const t = v.trim().toLowerCase(), n = (t.match(/-?[\d.]+%?/g) ?? []).map((x) => parseFloat(x));
  const h = /^#([0-9a-f]{3}|[0-9a-f]{6})\b/.exec(t)?.[1];
  if (h) { const f = h.length === 3 ? [...h].map((c) => c + c).join("") : h; return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)) as Rgb; }
  if (n.length < 3) return null;
  if (t.startsWith("rgb")) return [n[0], n[1], n[2]];
  if (t.startsWith("oklch")) {
    const L = /%/.test(t.split(/[\s/]+/)[0]) ? n[0] / 100 : n[0], a = n[1] * Math.cos((n[2] * Math.PI) / 180), b = n[1] * Math.sin((n[2] * Math.PI) / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((x) => 255 * (x <= 0.0031308 ? 12.92 * Math.max(0, x) : 1.055 * Math.min(1, x) ** (1 / 2.4) - 0.055)) as Rgb;
  }
  if (t.startsWith("hsl") || /^[\d.]+(deg)?\s+[\d.]+%\s+[\d.]+%/.test(t)) {
    const [H, S, L] = [n[0], n[1] / 100, n[2] / 100], f = (k: number) => { const q = (k + H / 30) % 12; return 255 * (L - S * Math.min(L, 1 - L) * Math.max(-1, Math.min(q - 3, 9 - q, 1))); };
    return [f(0), f(8), f(4)];
  }
  return null;
}
const DEFAULT: Rgb = [37, 99, 235];
/** The website's main colour, dark enough for white text on it. Greys and near-white are not a brand colour. */
export function usableColor(values: string[]): Rgb {
  for (const v of values) { const c = parseColor(v); if (!c || c.some(Number.isNaN) || Math.max(...c) - Math.min(...c) < 45) continue; let d = c; for (let i = 0; i < 20 && contrastWithWhite(d) < 4.6; i++) d = mix(d, 0, 0.08); return d; }
  return DEFAULT;
}
/** A second colour close to the brand colour, for gradients. */
export function partner(c: Rgb): Rgb {
  const [r, g, b] = c.map((v) => v / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min || 1e-6, l = (max + min) / 2, sat = d / (1 - Math.abs(2 * l - 1) || 1);
  const h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  return usableColor([`hsl(${(h + 28) % 360} ${Math.min(85, sat * 100)}% ${Math.min(48, Math.max(36, l * 100))}%)`]);
}
export async function brandColor(origin: string): Promise<Rgb> {
  try {
    let page = await fetchPage(`${origin}/`);
    for (let i = 0; page.location && i < 4; i++) page = await fetchPage(page.location);
    const sheets = [...page.body.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((l) => /rel=["']?stylesheet/i.test(l)).flatMap((l) => /href=["']([^"']+)/i.exec(l)?.[1] ?? []).slice(0, 4);
    const css = [page.body, ...await Promise.all(sheets.map((s) => fetchPage(new URL(s.replace(/&amp;/g, "&"), page.url).href).then((r) => r.body, () => "")))].join("\n");
    const named = [...css.matchAll(/--(?:color-)?(?:primary|brand|accent|theme|main)(?:-color|-500|-600)?\s*:\s*([^;}]+)/gi)].map((m) => m[1]);
    return usableColor([...named, ...(/<meta[^>]+name=["']theme-color["'][^>]+content=["']([^"']+)/i.exec(page.body)?.slice(1) ?? [])]);
  } catch { return DEFAULT; }
}

const shell = (w: number, h: number, title: string, body: string, bg = "#ffffff") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" font-family="${FONT}"><title>${esc(title)}</title><rect width="${w}" height="${h}" fill="${bg}"/>${body}</svg>`;
const icon = (name: string, x: number, y: number, size: number, color: string, width = 2) => `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] ?? ICONS["circle-check"]}</svg>`;
/** Gradients and the soft shadow that all pictures share. */
const defs = (brand: Rgb) => { const p = partner(brand); return `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hex(brand)}"/><stop offset="1" stop-color="${hex(p)}"/></linearGradient><linearGradient id="d" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hex(mix(brand, 0, 0.62))}"/><stop offset=".6" stop-color="${hex(mix(brand, 0, 0.22))}"/><stop offset="1" stop-color="${hex(mix(p, 0, 0.08))}"/></linearGradient><filter id="s" x="-10%" y="-20%" width="120%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="9" flood-color="${hex(mix(brand, 0, 0.6))}" flood-opacity=".13"/></filter></defs>`; };
const card = (x: number, y: number, w: number, h: number, r = 18) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="#fff" filter="url(#s)"/>`;
const tile = (x: number, y: number, size: number, name: string) => `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size * 0.28}" fill="url(#g)"/>${icon(name, x + size * 0.24, y + size * 0.24, size * 0.52, "#fff")}`;
const num = (x: number, y: number, n: number, r = 24, fill = "url(#g)", color = "#fff") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/><text x="${x}" y="${y + r * 0.36}" text-anchor="middle" font-size="${r}" font-weight="700" fill="${color}">${n}</text>`;

export function drawInfographic(g: Infographic, brand: Rgb, site: string): { svg: string; width: number; height: number } | null {
  const W = 800, P = 40, c = hex(brand), soft = hex(mix(brand, 255, 0.88)), items = g.items.filter((i) => i.title.trim()).slice(0, 8);
  const head = put(P + 100, 0, g.title, { size: 34, bold: true, width: W - 2 * P - 110, max: 2, color: "#fff" }), top = Math.max(72, head.h), H = top + 72;
  let body = `${defs(brand)}<rect width="${W}" height="${H}" fill="url(#d)"/><circle cx="742" cy="${H - 6}" r="104" fill="#fff" opacity=".07"/><circle cx="664" cy="6" r="62" fill="#fff" opacity=".06"/><rect x="${P}" y="${36 + (top - 72) / 2}" width="72" height="72" rx="20" fill="#fff" opacity=".16"/>${icon(g.icon, P + 17, 53 + (top - 72) / 2, 38, "#fff")}${put(P + 96, 36 + (top - head.h) / 2 - 2, g.title, { size: 34, bold: true, width: W - 2 * P - 110, max: 2, color: "#fff" }).svg}`;
  let y = H + 32;
  if (g.kind === "comparison") {
    const cols = g.columns.map((x) => x.trim()).filter(Boolean).slice(0, 3), rows = items.filter((i) => i.values.length >= cols.length).slice(0, 7);
    if (cols.length < 2 || rows.length < 2) return null;
    const first = 196, gap = 10, cw = (W - 2 * P - first - gap * (cols.length - 1)) / cols.length, size = cols.length === 3 ? 19 : 21, at = (i: number) => P + first + i * (cw + gap), start = y;
    const heads = cols.map((x, i) => put(at(i) + cw / 2, y + 18, x, { size: size + 2, bold: true, width: cw - 24, color: "#fff", max: 3, anchor: "middle" })), hh = Math.max(...heads.map((h) => h.h)) + 34;
    y += hh;
    const lines: string[] = [];
    rows.forEach((r, n) => {
      const cells = [put(P + 58, 0, r.title, { size: 20, bold: true, width: first - 70, max: 3 }), ...cols.map((_, i) => put(0, 0, r.values[i], { size, width: cw - 28, max: 5 }))], h = Math.max(44, ...cells.map((x) => x.h)) + 32, mid = (k: number) => y + (h - cells[k].h) / 2 - 3;
      if (n) lines.push(`<path d="M${P} ${y}H${W - P}" stroke="${LINE}" stroke-width="1.5"/>`);
      lines.push(`<rect x="${P}" y="${y + h / 2 - 22}" width="44" height="44" rx="13" fill="${soft}"/>${icon(r.icon, P + 10, y + h / 2 - 12, 24, c)}`, put(P + 58, mid(0), r.title, { size: 20, bold: true, width: first - 70, max: 3 }).svg, ...cols.map((_, i) => put(at(i) + cw / 2, mid(i + 1), r.values[i], { size, width: cw - 28, color: SOFT, max: 5, anchor: "middle" }).svg));
      y += h;
    });
    body += cols.map((_, i) => `${card(at(i), start, cw, y - start)}<path d="M${at(i)} ${start + hh}V${start + 18}a18 18 0 0 1 18-18h${cw - 36}a18 18 0 0 1 18 18V${start + hh}z" fill="${i % 2 ? hex(partner(brand)) : c}"/>`).join("") + heads.map((h) => h.svg).join("") + lines.join("");
    y += 14;
  } else if (g.kind === "document") {
    if (items.length < 3) return null;
    const start = y, X = 396, legend: string[] = [], dots: string[] = [];
    items.forEach((it, i) => { const a = put(X + 62, y + 2, it.title, { size: 23, bold: true, width: W - P - X - 62, max: 2 }), b = put(X + 62, y + 4 + a.h, it.text, { size: 19, width: W - P - X - 62, color: SOFT, max: 3 }); legend.push(num(X + 23, y + 23, i + 1, 22) + a.svg + b.svg); y += Math.max(50, a.h + b.h) + 22; });
    const dh = Math.max(430, y - start - 10), step = (dh - 128) / items.length;
    y = Math.max(y, start + dh + 14);
    items.forEach((_, i) => { const ly = start + 112 + i * step, wide = [150, 190, 120, 200, 176, 160, 140, 184][i % 8]; dots.push(`<rect x="${P + 70}" y="${ly}" width="${wide}" height="13" rx="6" fill="#c3cbd6"/>${step > 46 ? `<rect x="${P + 70}" y="${ly + 22}" width="${wide * 0.66}" height="9" rx="4" fill="#e3e7ec"/>` : ""}${num(P + 38, ly + 10, i + 1, 17)}`); });
    body += `${card(P, start, 316, dh)}<path d="M${P} ${start + 84}V${start + 18}a18 18 0 0 1 18-18h280a18 18 0 0 1 18 18V${start + 84}z" fill="url(#g)"/><rect x="${P + 22}" y="${start + 21}" width="42" height="42" rx="12" fill="#fff" opacity=".22"/>${icon(g.icon, P + 31, start + 30, 24, "#fff")}<rect x="${P + 80}" y="${start + 28}" width="120" height="12" rx="6" fill="#fff"/><rect x="${P + 80}" y="${start + 48}" width="78" height="8" rx="4" fill="#fff" opacity=".6"/>${dots.join("")}${legend.join("")}`;
  } else {
    if (items.length < 2) return null;
    const steps = g.kind === "steps", X = steps ? P + 76 : P, mids: number[] = [], cards: string[] = [];
    items.forEach((it, i) => {
      const tx = X + 108, w = W - P - tx - (g.kind === "checklist" ? 78 : 26), a = put(tx, 0, it.title, { size: 25, bold: true, width: w, max: 2 }), b = put(tx, 0, it.text, { size: 21, width: w, color: SOFT, max: 3 }), h = Math.max(104, a.h + b.h + 46), ty = y + (h - a.h - b.h - (b.h ? 4 : 0)) / 2 - 2;
      cards.push(card(X, y, W - P - X, h), tile(X + 22, y + h / 2 - 32, 64, it.icon), put(tx, ty, it.title, { size: 25, bold: true, width: w, max: 2 }).svg, put(tx, ty + a.h + 4, it.text, { size: 21, width: w, color: SOFT, max: 3 }).svg);
      if (g.kind === "checklist") cards.push(`<circle cx="${W - P - 40}" cy="${y + h / 2}" r="17" fill="${soft}"/><path d="M${W - P - 47} ${y + h / 2 + 1}l5 5 10-11" fill="none" stroke="${c}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`);
      mids.push(y + h / 2);
      y += h + 18;
    });
    if (steps) body += `<path d="M${P + 28} ${mids[0]}V${mids.at(-1)}" stroke="${hex(mix(brand, 255, 0.65))}" stroke-width="4" stroke-dasharray="2 11" stroke-linecap="round"/>${mids.map((m, i) => `<circle cx="${P + 28}" cy="${m}" r="34" fill="${hex(mix(brand, 255, 0.95))}"/>${num(P + 28, m, i + 1, 27)}`).join("")}`;
    body += cards.join("");
  }
  const height = Math.round(y + 58);
  body += `<rect y="${height - 44}" width="${W}" height="44" fill="${soft}"/>${icon("globe", P, height - 32, 20, c)}<text x="${P + 30}" y="${height - 16}" font-size="17" font-weight="600" fill="${hex(mix(brand, 0, 0.35))}">${esc(site)}</text>`;
  return { svg: shell(W, height, g.title, body, hex(mix(brand, 255, 0.95))), width: W, height };
}

/** The drawing puts text from left to right, so languages such as Arabic and Urdu would look wrong. */
export const isRightToLeft = (t: string) => /[\u0590-\u08ff]/.test(t);
