import * as cheerio from "cheerio";
import { draftHtml, escapeHtml, faqHtml, type Draft } from "./articles.ts";
import { today } from "./dates.ts";
import { db } from "./db.ts";
import { closestPages, pathOf } from "./gaps.ts";
import { fetchBytes, fetchPage, type PageResponse } from "./net.ts";

const open = async (url: string): Promise<PageResponse> => { let p = await fetchPage(url); for (let i = 0; p.location && i < 5; i++) p = await fetchPage(p.location); return p; };
export const dataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
const norm = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase();

/** Puts the draft into a page of the website: same frame, styles, menus and side columns, with the new text. */
export function fillPage(html: string, d: Draft, improve: boolean): string {
  const $ = cheerio.load(html), root = $("main").length ? $("main").first() : $("body");
  $("script, noscript, iframe, object, embed, meta[http-equiv], base, link[rel=modulepreload], ins.adsbygoogle").remove();
  // Pages that fade in with JavaScript would stay invisible without it.
  $("[style*='opacity:0'], [style*='opacity: 0']").removeAttr("style");
  // The element that holds the running text is the one with the most text blocks directly inside it.
  let box = root, best = 0;
  root.find("*").addBack().each((_, e) => { const n = $(e).children("p, h2, h3, ul, ol, table, figure, blockquote").length; if (n > best && !$(e).closest("aside, nav, footer").length) { best = n; box = $(e) as typeof box; } });
  const pictures = (h: string) => h.replace(/src="([^"]+)"/g, (all, src: string) => { const i = d.images?.find((x) => src.endsWith(`/${x.name}`)); return i ? `src="${i.svg.startsWith("data:") ? i.svg : dataUri(i.svg)}"` : all; });
  if (improve) {
    const fixes = new Map((d.seo?.fixes ?? []).filter((f) => !d.seo!.missed?.includes(f.old)).map((f) => [f.old, f.new]));
    root.find("*").contents().each((_, n) => { const to = n.type === "text" ? fixes.get(n.data.replace(/\s+/g, " ").trim()) : undefined; if (to) $(n).replaceWith(`<span style="outline:2px dashed #d6a72a;outline-offset:3px;border-radius:2px">${escapeHtml(to)}</span>`); });
    if (d.sections.length) root.append(`<div style="max-width:56rem;margin:2.5rem auto;padding:0 1rem"><div class="${box.attr("class") ?? ""}" style="outline:3px dashed #d6a72a;outline-offset:14px;border-radius:4px">${pictures(draftHtml(d))}</div></div>`);
    return $.html();
  }
  const oldTitle = $("h1").first().text(), oldText = $("meta[name=description]").attr("content") ?? "", oldHeads = new Set(root.find("h2").map((_, e) => norm($(e).text())).get().filter(Boolean));
  const title = d.h1 || d.title, date = new Date(`${today()}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  $("title").text(d.title);
  $("meta[name=description]").attr("content", d.description);
  const faqs = root.find("details").filter((_, e) => !$(e).closest("nav, aside").length && !!$(e).find("summary").text().trim());
  const ownFaq = faqs.length > 1 && d.faqs.length > 0 && !box.find("details").length;
  root.find("*").addBack().each((_, e) => {
    const x = $(e);
    if (x.children().length || x.closest(box).length) return;
    const t = norm(x.text());
    if (!t) return;
    if (t === norm(oldTitle)) x.text(title);
    else if (oldText && t === norm(oldText)) x.text(d.description);
  });
  $("h1").first().text(title);
  root.find("time").each((i, e) => { const x = $(e); if (x.closest("aside").length) return; if (/updated|reviewed/i.test(x.text())) x.remove(); else { x.attr("datetime", today()); x.text(/^[^:]{2,20}:/.test(x.text().trim()) ? `${x.text().trim().split(":")[0]}: ${date}` : date); } });
  const minutes = String(Math.max(1, Math.round(d.words / 220)));
  root.find("*").contents().each((_, n) => { if (n.type === "text" && /\b\d+\s*min(ute)?s?\s*read/i.test(n.data)) n.data = n.data.replace(/\d+(?=\s*min)/i, minutes); else if (n.type === "text" && /^\s*min(ute)?s?\s*read/i.test(n.data)) { let p = n.prev; while (p?.type === "comment") p = p.prev; if (p?.type === "text" && /^\s*\d+\s*$/.test(p.data)) p.data = minutes; } });
  // Belongs to the page the design was taken from, not to this one.
  root.find("*").each((_, e) => { const x = $(e); if (!x.closest(box).length && !x.children().length && /^(applicable )?(jurisdiction|region)\s*:/i.test(x.text().trim())) x.remove(); });
  // A table of contents is a list whose lines are the old headings.
  const heads = [...d.sections.map((s) => s.heading), ...(d.faqs.length ? ["Frequently asked questions"] : [])];
  root.find("ul, ol").each((_, e) => {
    const x = $(e), li = x.children("li"), hits = li.filter((_, l) => oldHeads.has(norm($(l).text()))).length;
    if (li.length < 2 || hits < li.length * 0.6) return;
    const model = li.first().clone();
    x.empty();
    for (const h of heads) { const l = model.clone(); let deep = l; while (deep.children().length === 1) deep = deep.children().first() as typeof deep; deep.text(h); x.append(l); }
  });
  if (ownFaq) {
    const model = faqs.first().clone(), at = faqs.first().parent();
    faqs.slice(1).remove();
    for (const f of d.faqs) { const x = model.clone(); x.find("summary").first().text(f.q); x.children().not("summary").remove(); x.append(`<p>${escapeHtml(f.a)}</p>`); at.append(x); }
    faqs.first().remove();
  }
  box.html(pictures(draftHtml(d, false) + (ownFaq || !d.faqs.length ? "" : `\n${faqHtml(d)}`)));
  return $.html();
}

/** Styles and fonts are copied into the page. A browser refuses fonts from another website otherwise. */
async function withStyles(html: string, pageUrl: string): Promise<string> {
  const $ = cheerio.load(html), origin = new URL(pageUrl).origin;
  const preload = new Set($("link[rel=preload][as=font]").map((_, e) => { try { return new URL($(e).attr("href")!, pageUrl).href; } catch { return ""; } }).get());
  let fonts = 0;
  await Promise.all($("link[rel~=stylesheet][href]").toArray().slice(0, 15).map(async (e) => {
    const href = new URL($(e).attr("href")!, pageUrl).href, media = $(e).attr("media"), sheet = await open(href).catch(() => null);
    if (sheet?.status !== 200 || !/css/.test(sheet.contentType)) return;
    let css = sheet.body.replace(/url\(\s*(["']?)(?!data:|#)([^"')]+)\1\s*\)/g, (all, _q, u: string) => { try { return `url("${new URL(u, href).href}")`; } catch { return all; } });
    const urls = [...new Set([...css.matchAll(/url\("([^"]+\.woff2?[^"]*)"\)/g)].map((m) => m[1]))].filter((u) => u.startsWith(origin)).sort((a, b) => Number(preload.has(b)) - Number(preload.has(a)));
    await Promise.all(urls.filter((u) => preload.has(u) || !preload.size).slice(0, 8).map(async (u) => { if (fonts++ >= 10) return; const f = await fetchBytes(u, "font/*", /font|octet-stream|woff/, 400_000).catch(() => null); if (f) css = css.replaceAll(`url("${u}")`, `url(data:font/woff2;base64,${f.data.toString("base64")})`); }));
    $(e).replaceWith(`<style${media ? ` media="${escapeHtml(media)}"` : ""}>${css.replace(/<\/style/gi, "<\\/style")}</style>`);
  }));
  $("link[rel=preload], link[rel=manifest]").remove();
  $("head").prepend(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src * data:; style-src * 'unsafe-inline'; font-src * data:; media-src *"><base href="${origin}/" target="_blank">`);
  return $.html();
}

const cache = new Map<string, { until: number; page: Promise<PageResponse> }>();
const template = (url: string) => { const hit = cache.get(url); if (hit && hit.until > Date.now()) return hit.page; const page = open(url); if (cache.size > 30) cache.clear(); cache.set(url, { until: Date.now() + 600_000, page }); page.catch(() => cache.delete(url)); return page; };

/** The draft as visitors will see it, built from the closest page that is already online. */
export async function previewArticle(id: string): Promise<{ html: string; basedOn: string }> {
  const a = await db.article.findUniqueOrThrow({ where: { id } }), d = a.draft as unknown as Draft | null;
  if (!d || !a.url) throw new Error("This page is not written yet");
  if (a.kind === "improve") { const p = await template(a.url); if (p.status !== 200) throw new Error("Your page could not be opened"); return { html: await withStyles(fillPage(p.body, d, true), p.url), basedOn: pathOf(p.url) || "/" }; }
  const crawl = await db.crawlRun.findFirst({ where: { websiteId: a.websiteId, status: "completed" }, orderBy: { createdAt: "desc" }, include: { pages: { where: { status: 200 }, take: 1000, orderBy: { url: "asc" }, select: { url: true, title: true, words: true } } } });
  const folder = pathOf(a.url).split("/").slice(0, -1).join("/"), all = (crawl?.pages ?? []).filter((p) => (p.words ?? 0) > 200), same = all.filter((p) => pathOf(p.url).split("/").slice(0, -1).join("/") === folder && pathOf(p.url).split("/").length > 1);
  const pool = same.length ? same : all, near = closestPages(a.keyword ?? a.topic, pool, 4), tries = [...near, ...pool.filter((p) => !near.some((n) => n.url === p.url))].slice(0, 10);
  if (!tries.length) throw new Error("There is no similar page on this website to take the design from. Run a check of the website first");
  const pages = (await Promise.all(tries.map((p) => template(p.url).catch(() => null)))).filter((p) => p?.status === 200) as PageResponse[];
  // The prepared code says which category the page gets. A page from that category shows the right labels.
  const change = a.changeId ? await db.codeChange.findUnique({ where: { id: a.changeId }, select: { edits: true } }) : null;
  const category = /\bcategory["']?\s*:\s*["']([\w-]+)["']/.exec(((change?.edits ?? []) as unknown as { path: string; new_text: string }[]).filter((e) => !/\.(svg|webp)$/.test(e.path)).map((e) => e.new_text).join("\n"))?.[1];
  // A page that has questions too shows how this website designs them.
  const score = (x: PageResponse) => { const $ = cheerio.load(x.body), main = $("main").length ? $("main") : $("body"); return (category && main.find("a[href]").toArray().some((e) => $(e).attr("href")!.replace(/\/$/, "").endsWith(`/${category}`)) ? 2 : 0) + (main.find("details").length ? 1 : 0); };
  const p = pages.map((x) => ({ x, n: score(x) })).sort((a, b) => b.n - a.n)[0]?.x;
  if (!p) throw new Error("Your website could not be opened to show the design");
  return { html: await withStyles(fillPage(p.body, d, false), p.url), basedOn: pathOf(p.url) };
}
