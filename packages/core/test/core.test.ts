import { took } from "../src/activity-detail.ts";
import { aboutOf, actionOf, changesIn, joinRepeats, targetOf } from "../src/activity.ts";
import { culprits, fileName, pagesToTest } from "../src/pagespeed.ts";
import { addVisit, visitOf } from "../src/uptime.ts";
import { savingOf } from "../src/pagespeed.ts";
import { toAsk } from "../src/volume.ts";
import { mapKeywords } from "../src/keyword-map.ts";
import { oldestFirst, readInspection, readSitemap } from "../src/indexing.ts";
import { addRows } from "../src/analytics.ts";
import { bandOf, depthOf, rankSteps } from "../src/analytics.ts";
import { keywordCandidates, toTrack, validPlan } from "../src/keywords.ts";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { auditSite, headingProblems } from "../src/audit.ts";
import { freshPages, menuLinks, missingServices, rankCompetitors } from "../src/competitors.ts";
import { fixable, findChances, isServicePage, nextServicePage } from "../src/improve.ts";
import { basics, isUtility, nextToCheck, pageStart, provenProblems, scoreOf, type SitePage } from "../src/content.ts";
import { afterFixes, onPageChecks, pageParts, replaceInSource, titleEnd, validFixes, type PageParts } from "../src/onpage.ts";
import { buildPlan, linkGaps, planIsOld } from "../src/structure.ts";
import { bingDay, bingSiteFor, sumRows } from "../src/bing.ts";
import { clickPaths, crawlSite, parsePage, type CrawlResult } from "../src/crawler.ts";
import { decrypt, encrypt, hashPassword, verifyPassword } from "../src/crypto.ts";
import { addDays } from "../src/dates.ts";
import { applyEdits, holdsPage, isEditable, isSafe, slugsIn } from "../src/changes.ts";
import { daysDiffer } from "../src/google.ts";
import { iconLinks } from "../src/logo.ts";
import { parseRepoLink } from "../src/connect-repo.ts";
import { cleanEnv, forbiddenIn, headingProblem, pageLinks, onlyChange, typeErrors, unknownPackages } from "../src/toolsmith.ts";
import { closestPages, outline, pickKeywords, validGaps } from "../src/gaps.ts";
import { googlePlace } from "../src/serp.ts";
import sharp from "sharp";
import { withCredit } from "../src/ai.ts";
import { codeChanges, inOrder, outcomeOf, periods, seenOn, wordChanges } from "../src/results.ts";
import { canFix, groupSearches, settle, stillTrue, verdictOf, type Placed } from "../src/placement.ts";
import { lastPlanned } from "../src/queue.ts";
import { contactSheet, fromPixabay, isWide, shrink } from "../src/photos.ts";
import { contrastWithWhite, drawInfographic, parseColor, usableColor, wrap } from "../src/graphics.ts";
import { fillPage } from "../src/preview.ts";
import { checkDraft, cleanHtml, copiedFrom, draftHtml, tidy, type Draft } from "../src/articles.ts";
import { addedTooEarly, excerpt, fillTokens, isContentPath, onlyAdds, ownWords, publicFolder, syntaxProblem, toMarkdown } from "../src/place.ts";
import { findDrop } from "../src/analytics.ts";
import { shortWait, isBusy, mainProblem, isDropAdvice, isSetupAdvice, jobsOf, mergeRecommendations, readJson, sameAdvice } from "../src/ai.ts";
import { bareDomain } from "../src/google.ts";
import { countryOf, languageOf, siteNameOf } from "../src/profile.ts";
import { assertPublicHost, isPrivateAddress, normalizeDomain } from "../src/net.ts";

process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
const words = "useful text about cameras ".repeat(60);
const html = (head: string, body: string) => `<html><head><meta name="viewport" content="width=device-width">${head}</head><body>${body}</body></html>`;
const good = (t: string, body = "") => html(`<title>${t}</title><meta name="description" content="About ${t}">`, `<h1>${t}</h1><p>${words}</p>${body}`);
let port = 0;
const routes: Record<string, () => { status?: number; type?: string; body?: string; location?: string }> = {
  "/": () => ({ body: good("Home", '<a href="/a?utm_source=x#top">A</a><a href="/gone">G</a><a href="/old">O</a><a href="/private/x">P</a><a href="https://other.example/">E</a><a href="/file.pdf">F</a><a href="/dup1">1</a><a href="/dup2">2</a><a href="/hidden">h</a><img src="x.png"><img src="y.png" alt="">') }),
  "/a": () => ({ body: html("", '<p>short</p><script type="application/ld+json">{bad}</script>') }),
  "/old": () => ({ status: 301, location: "/a" }),
  "/dup1": () => ({ body: good("Same") }),
  "/dup2": () => ({ body: good("Same") }),
  "/hidden": () => ({ body: html('<meta name="robots" content="noindex">', "") }),
  "/orphan": () => ({ body: good("Orphan") }),
  "/err": () => ({ status: 500, body: "oops" }),
  "/robots.txt": () => ({ type: "text/plain", body: "User-agent: *\nDisallow: /private/" }),
  "/sitemap.xml": () => ({ type: "application/xml", body: `<urlset>${["/", "/orphan", "/err", "/hidden"].map((p) => `<url><loc>http://127.0.0.1:${port}${p}</loc></url>`).join("")}</urlset>` }),
};
const server = createServer((req, res) => {
  const r = routes[new URL(req.url!, "http://x").pathname]?.() ?? { status: 404, body: "not found" };
  res.writeHead(r.status ?? 200, { "content-type": r.type ?? "text/html", ...(r.location ? { location: r.location } : {}) }).end(r.body);
});
let crawl: CrawlResult;
before(async () => {
  process.env.ALLOW_PRIVATE_HOSTS = "true";
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
  crawl = await crawlSite(`127.0.0.1:${port}`, 100);
});
after(() => server.close());
const u = (p: string) => `http://127.0.0.1:${port}${p}`;

test("crawler follows internal links, sitemap and robots.txt", () => {
  assert.deepEqual(crawl.pages.map((p) => p.url).sort(), ["/", "/a", "/dup1", "/dup2", "/err", "/gone", "/hidden", "/old", "/orphan"].map(u));
  assert.equal(crawl.robotsSkipped, 1);
  assert.equal(crawl.truncated, false);
});

test("page limit is respected and reported", async () => {
  const c = await crawlSite(`127.0.0.1:${port}`, 3);
  assert.equal(c.pages.length, 3);
  assert.equal(c.truncated, true);
  assert.ok(!auditSite(c).some((f) => f.type === "orphan_page"), "no orphan claims from a partial crawl");
});

test("audit reports exactly the problems on the test site", () => {
  const got = auditSite(crawl).map((f) => `${f.type} ${f.url.replace(u(""), "")}`).sort();
  assert.deepEqual(got, [
    "broken_link /gone", "duplicate_description /dup1", "duplicate_description /dup2", "duplicate_title /dup1", "duplicate_title /dup2",
    "invalid_schema /a", "link_to_redirect /old", "missing_alt /", "missing_description /a", "missing_h1 /a", "missing_title /a",
    "no_https /", "noindex /hidden", "orphan_page /orphan", "server_error /err", "thin_content /a",
  ].sort());
});

test("website details are detected without asking", () => {
  const home = { ...crawl.pages.find((p) => p.url === u("/"))! };
  const name = (title: string | null, siteName: string | null = null) => siteNameOf({ ...home, title, siteName }, "www.tech-hub.com");
  assert.equal(name("Best CCTV in Lahore | Tech Hub"), "Tech Hub");
  assert.equal(name("Anything", "My Shop"), "My Shop");
  assert.equal(name("Welcome to our store"), null);
  assert.equal(name("| - |"), null);
  assert.equal(languageOf("en-US"), "English");
  assert.equal(languageOf("ur"), "Urdu");
  assert.equal(languageOf("???"), null);
  assert.equal(countryOf("shop.com.pk"), "Pakistan");
  assert.equal(countryOf("shop.com"), null);
  for (const s of ["sc-domain:x.com", "https://www.x.com/", "X.com"]) assert.equal(bareDomain(s), "x.com");
});

test("code edits are applied exactly or refused", () => {
  const files = new Map([["app/page.tsx", "<h2>Hi</h2>\r\n<p>a</p>\r\n<p>a</p>"]]);
  const go = (path: string, old_text: string, new_text: string) => applyEdits(files, [{ path, old_text, new_text }]).get(path);
  assert.equal(go("app/page.tsx", "<h2>Hi</h2>\n<p>a</p>", "<h1>Hi</h1>\n<p>a</p>"), "<h1>Hi</h1>\r\n<p>a</p>\r\n<p>a</p>");
  assert.equal(go("app/robots.txt", "", "x"), "x");
  assert.throws(() => go("app/page.tsx", "<p>a</p>", "b"), /exactly one place/);
  assert.throws(() => go("app/page.tsx", "", "b"), /already exists/);
  assert.throws(() => go("app/other.tsx", "a", "b"), /was not read/);
  assert.throws(() => go("app/page.tsx", "<h2>Hi</h2>", '<ins class="adsbygoogle">'), /AdSense/);
  assert.throws(() => applyEdits(files, []), /No safe change/);
  for (const p of [".env", "a/.env.local", ".github/workflows/x.yml", "package.json", "lib/auth.ts", "prisma/schema.prisma", "public/ads.txt", "../x.ts", "/etc/x.txt", "a.pem"]) assert.equal(isEditable(p), false, p);
  for (const p of ["app/page.tsx", "public/robots.txt", "index.php"]) assert.equal(isEditable(p), true, p);
});

test("only small known fixes publish themselves", () => {
  const e = { path: "a.html", old_text: "a", new_text: "b" };
  const c = { kind: "fix", issueType: "missing_alt", risk: "low", edits: [e] };
  assert.equal(isSafe(c), true);
  for (const x of [{ risk: "medium" }, { issueType: null }, { issueType: "missing_sitemap" }, { kind: "rollback" }, { edits: [] }, { edits: [{ ...e, old_text: "" }] }, { edits: [{ ...e, new_text: "x\n".repeat(90) }] }, { edits: [1, 2, 3, 4, 5, 6].map((n) => ({ ...e, path: `${n}.html` })) }]) assert.equal(isSafe({ ...c, ...x }), false, JSON.stringify(x).slice(0, 60));
});

test("answers from several AIs are read and combined", () => {
  assert.deepEqual(readJson('Sure:\n```json\n{"a":{"b":1}}\n```'), { a: { b: 1 } });
  assert.throws(() => readJson("   "));
  const r = (title: string, url: string | null, impact: "high" | "low") => ({ title, url, impact, category: "technical" as const, problem: "", evidence: "", action: "", risk: "low" as const });
  const m = mergeRecommendations([{ ai: "claude", recs: [r("A", "/a", "high"), r("B", "/b", "low")] }, { ai: "deepseek", recs: [r("other words", "/b", "low"), r("C", null, "high")] }]);
  assert.deepEqual(m.map((x) => [x.title, x.ai]), [["B", "Claude, DeepSeek"], ["A", "Claude"], ["C", "DeepSeek"]]);
});

test("only temporary problems switch to the backup model", () => {
  assert.ok(isBusy("Gemini error 503: high demand") && isBusy("Gemini error 429: quota") && isBusy("Gemini could not be reached: timeout"));
  assert.ok(!isBusy("Gemini error 401: bad key") && !isBusy("DeepSeek error 402: Insufficient Balance"));
});

test("a sudden search drop is dated, and normal changes are not reported", () => {
  const days = (v: number[]) => v.map((impressions, i) => ({ date: `d${i}`, clicks: 0, impressions, position: 1 }));
  assert.deepEqual(findDrop(days([...Array(10).fill(1000), ...Array(10).fill(20)])), { date: "d10", before: 1000, after: 20 });
  assert.equal(findDrop(days([...Array(10).fill(1000), ...Array(4).fill(20), ...Array(20).fill(1000)])), null);
  assert.equal(findDrop(days(Array(30).fill(0).map((_, i) => 1000 + (i % 7) * 90))), null);
  assert.equal(findDrop(days([...Array(10).fill(20), ...Array(10).fill(0)])), null);
});

test("an older choice of AI work still counts for the newer kinds of work", () => {
  const old = jobsOf({ growth: true, developer: false });
  assert.ok(old.writing && old.images && old.keywords && !old.developer);
  assert.equal(jobsOf({ growth: true, images: false }).images, false);
  assert.equal(jobsOf({ growth: false, writing: true }).writing, true);
});

test("repeated and setup advice is recognised", () => {
  assert.ok(sameAdvice("Add Main H1 Headings to Core Tool Pages", "Add H1 Headings to Core Tool Pages"));
  assert.ok(sameAdvice("Shorten Long Blog Post Title Tags", "Shorten long blog post titles"));
  assert.ok(!sameAdvice("Connect Google AdSense", "Connect Google Analytics"));
  assert.ok(!sameAdvice("Add H1 headings to tool pages", "Shorten titles on blog pages"));
  assert.ok(isSetupAdvice("Connect Google Search Console") && !isSetupAdvice("Link tool pages from the blog"));
  assert.ok(isDropAdvice("Investigate Severe Search Traffic and Impression Drop") && isDropAdvice("Address Traffic and Visibility Collapse on Core Blog Pages"));
  assert.ok(!isDropAdvice("Shorten Long Blog Post Title Tags") && !isDropAdvice("Improve Server Response Times on Blog Pages"));
});

test("new and corrected Search Console days are noticed", () => {
  const a = { date: "2026-12-26", clicks: 1, impressions: 10 }, b = { date: "2026-12-27", clicks: 0, impressions: 9 };
  assert.equal(daysDiffer([a, b], [b, a]), false);
  assert.equal(daysDiffer([a, b], [a]), true);
  assert.equal(daysDiffer([a, { ...b, impressions: 12 }], [a, b]), true);
});

test("the sharpest website icon is tried first", () => {
  const html = '<link rel="shortcut icon" href="/f.ico"><link rel="icon" sizes="32x32" href="a.png"><link rel="apple-touch-icon" href="//cdn.example.com/t.png"><link rel="icon" href="data:image/png;base64,AA"><link rel="stylesheet" href="x.css">';
  assert.deepEqual(iconLinks(html, "https://example.com/en/"), ["https://cdn.example.com/t.png", "https://example.com/en/a.png", "https://example.com/f.ico", "https://example.com/apple-touch-icon.png", "https://example.com/favicon.ico"]);
});

test("repository links are read in every common form", () => {
  for (const l of ["https://github.com/me/my.site", "https://github.com/me/my.site.git", "git@github.com:me/my.site.git", "github.com/me/my.site/", "me/my.site", "https://github.com/me/my.site/pulls?q=1"]) assert.deepEqual(parseRepoLink(l), { repo: "me/my.site", branch: null }, l);
  assert.deepEqual(parseRepoLink("https://github.com/me/site/tree/feature/new"), { repo: "me/site", branch: "feature/new" });
  for (const l of ["https://gitlab.com/me/site", "https://github.com/me", "https://evil.com/github.com/me/site", "hello", "me/.."]) assert.equal(parseRepoLink(l), null, l);
});

test("private network addresses are refused", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "169.254.169.254", "172.20.0.1", "::1", "fd00::1", "::ffff:127.0.0.1"]) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ["8.8.8.8", "2606:4700::1111"]) assert.ok(!isPrivateAddress(ip), ip);
  process.env.ALLOW_PRIVATE_HOSTS = "";
  await assert.rejects(assertPublicHost("localhost"));
  await assert.rejects(assertPublicHost("[::1]"));
  process.env.ALLOW_PRIVATE_HOSTS = "true";
});

test("domains, dates, encryption and passwords", async () => {
  assert.equal(normalizeDomain(" https://Example.com/path "), "example.com");
  assert.throws(() => normalizeDomain("nonsense"));
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  const e = encrypt("secret");
  assert.equal(decrypt(e), "secret");
  assert.notEqual(e, encrypt("secret"));
  const tampered = Buffer.from(e, "base64"); tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decrypt(tampered.toString("base64")));
  const h = await hashPassword("correct horse");
  assert.equal(await verifyPassword("correct horse", h), true);
  assert.equal(await verifyPassword("wrong", h), false);
});

test("content gaps use sensible searches and only real pages", () => {
  const seen = [{ key: "sales invoice", impressions: 50 }, { key: "the sales invoices", impressions: 40 }, { key: "invoice creator login", impressions: 90 }, { key: "solar quotation", impressions: 10 }, { key: "old topic", impressions: 99 }];
  assert.deepEqual(pickKeywords(["my keyword"], seen, ["old topic"], "Invoice Creator"), ["my keyword", "sales invoice", "solar quotation"]);
  assert.equal(pickKeywords([], seen, [], "x", 2).length, 2);
  const o = outline("<head><title> A  page </title></head><body><nav><h2>Menu</h2></nav><h1>Main</h1><h2>Part</h2><h2>Part</h2><p>some words</p></body>");
  assert.deepEqual([o.title, o.headings], ["A page", ["Main", "Part"]]);
  const mine = ["/invoice-templates/blue", "/invoice-templates", "/invoice-generator?t=1", "/invoice-generator?t=2", "/about"].map((p) => ({ url: "https://me.com" + p, title: p.includes("blue") ? "Blue invoice template" : null }));
  assert.equal(closestPages("blank invoice template", mine)[0].url, "https://me.com/invoice-templates");
  assert.equal(closestPages("blank invoice template", mine).length, 3);
  assert.deepEqual(closestPages("duns number", mine), []);
  const keywords = [{ keyword: "sales invoice", position: null, mine: "https://me.com/a", removed: null, questions: [], top: [{ position: 1, domain: "other.com", url: "https://other.com/x", title: "", used: "page" as const }] }];
  const gap = { keyword: "Sales invoice", topic: "t", kind: "improve-page" as const, page: "https://me.com/a", missing: ["m"], why: "w", seenOn: ["https://other.com/x", "https://invented.com"], priority: "high" as const };
  const own = new Set(["https://me.com/a"]);
  assert.deepEqual(validGaps([gap], keywords, own)[0].seenOn, ["https://other.com/x"]);
  assert.equal(validGaps([{ ...gap, page: "https://me.com/invented" }, { ...gap, seenOn: ["https://invented.com"] }, { ...gap, keyword: "other" }], keywords, own).length, 0);
  assert.deepEqual(googlePlace({ country: "Pakistan", language: "Urdu" }), { gl: "pk", hl: "ur", country: "Pakistan" });
  assert.deepEqual(googlePlace({ country: null, language: null }), { gl: "us", hl: "en", country: "United States" });
  assert.equal(googlePlace({ country: "United Kingdom", language: "English" }).gl, "uk");
});

test("written pages keep only safe text and real links", () => {
  const html = cleanHtml('<h2 class="x">A</h2><p onclick="x()">Hi <a href="/a">one</a> <a href="/a/">again</a> <a href="https://evil.com">two</a></p><script>bad()</script><div><p>in</p></div><img src=x onerror=y>loose', new Set(["/a"]));
  assert.equal(html, '<h3>A</h3><p>Hi <a href="/a">one</a> again two</p><p>in</p><p>loose</p>');
  assert.equal(copiedFrom("we say one two three four five six seven eight nine ten here", ["x one two three four five six seven eight nine ten y"]).length, 1);
  assert.equal(copiedFrom("completely different words in this text that nobody else has written before", ["x one two three four five six seven eight nine ten y"]).length, 0);
});
test("every search is compared with the page that should answer it", () => {
  const u = (p: string) => "https://me.com" + p, row = (query: string, page: string, impressions: number, position = 10) => ({ query, page: u(page), clicks: 0, impressions, position });
  const [a, b] = groupSearches([row("cctv price", "/cctv", 20), row("price cctv", "/cctv", 10, 40), row("cctv price", "/blog", 12), row("site:me.com", "/", 99), row("erp", "/erp/", 5)]);
  assert.deepEqual([a.keyword, a.impressions, a.pages.map((p) => p.path), a.pages[0].position], ["cctv price", 42, ["/cctv", "/blog"], 20]);
  const live = new Set(["/cctv", "/blog", "/erp", ""]), yes = (best: string | null) => ({ best, fits: true });
  assert.equal(verdictOf(a, yes("/cctv"), live), "split");
  assert.equal(verdictOf(a, yes("/blog"), live), "wrong");
  assert.equal(verdictOf({ ...a, keyword: "cctv near me" }, yes("/cctv"), live), "right");
  assert.equal(verdictOf(b, yes("/erp"), live), "right");
  assert.equal(verdictOf(b, yes(null), live), "none");
  assert.equal(verdictOf(b, yes("/blog"), new Set(["/blog"])), "gone");
  assert.equal(verdictOf(b, { best: null, fits: false }, live), "other");
  assert.equal(canFix({ verdict: "gone", best: "/blog" }), false);
  assert.deepEqual([settle("/a", "/b", false, true), settle("/a", "/b", true, true), settle("/a", "/b", false, false), settle("/a", null, false, true)], ["/a", "/b", "/b", null]);
  const old = { ...b, best: "/erp", fits: true, why: "", at: new Date().toISOString(), shown: "/erp" } as Placed;
  assert.ok(stillTrue(old, b, live));
  assert.ok(!stillTrue({ ...old, shown: "/cctv" }, b, live) && !stillTrue(old, b, new Set(["/cctv"])) && !stillTrue({ ...old, at: "2026-01-01" }, b, live) && !stillTrue(undefined, b, live));
});
test("an AI without credit gets no work, unless there is no other", () => {
  const ais = [{ id: "a", resting: true }, { id: "b", resting: false }];
  assert.deepEqual(withCredit(ais).map((x) => x.id), ["b"]);
  assert.equal(withCredit([ais[0]]).length, 1);
});
test("a missed night is noticed, also after a check in the afternoon", () => {
  const now = Date.parse("2027-01-02T05:00:00Z"), next = Date.parse("2027-01-02T20:00:00Z");
  assert.equal(lastPlanned(next, now).toISOString(), "2027-01-01T20:00:00.000Z");
  assert.ok(new Date("2027-01-01T12:48:00Z") < lastPlanned(next, now));
  assert.equal(lastPlanned(null, now).toISOString(), "2027-01-01T05:00:00.000Z");
});
test("Pixabay photos get their real size, and AI pictures are left out", () => {
  const hit = { id: 7, pageURL: "https://pixabay.com/photos/x-7/", tags: "desk, office", largeImageURL: "https://pixabay.com/get/a_1280.jpg", imageWidth: 4000, imageHeight: 2250, user: "Ann" };
  const [p, ...rest] = fromPixabay([hit, { ...hit, id: 8, isAiGenerated: true }, { ...hit, id: 9, imageWidth: 0 }]);
  assert.equal(rest.length, 0);
  assert.deepEqual([p.width, p.height, p.source.id, p.source.by], [1280, 720, "pixabay-7", "Ann"]);
  assert.ok(isWide(p));
  assert.equal(isWide(fromPixabay([{ ...hit, imageWidth: 3000, imageHeight: 4000 }])[0]), false);
});
const draft: Draft = { title: 'Invoice "basics" & more', h1: "Main", description: "It's `short`", intro: "<p>Pay ${me} `now` {x}</p>", sections: [{ heading: "Part <1>", html: '<ul><li>a <a href="/b">link</a></li><li><strong>b</strong></li></ul><table><tr><th>X</th><th>Y</th></tr><tr><td>1</td><td>2</td></tr></table>' }], faqs: [{ q: "Why?", a: "Because </script>" }], facts: [], examples: [], words: 9 };
test("a page fits into TypeScript, Markdown, HTML and JSX files", async () => {
  const url = "https://me.com/blog/basics", ts = fillTokens("export const p = [{ slug: \"{{RP_SLUG}}\", title: {{RP_TITLE_JSON}}, faqs: {{RP_FAQS_JSON:question,answer}}, content: `{{RP_BODY_TEMPLATE}}` }];", draft, url);
  assert.equal(await syntaxProblem("a.ts", ts), null);
  const p = new Function(ts.replace("export const p =", "return"))()[0];
  assert.deepEqual([p.slug, p.title, p.content, p.faqs[0].question], ["basics", draft.title, draftHtml(draft, false), "Why?"]);
  assert.equal(await syntaxProblem("a.tsx", fillTokens("export const P = () => <div>{{RP_FULL_JSX}}</div>;", draft, url)), null);
  const md = toMarkdown(draftHtml(draft));
  assert.match(md, /^## Part <1>$|^## Part \\<1>$|^## Part \\<1\\>$/m); assert.match(md, /- a \[link\]\(\/b\)/); assert.match(md, /\| X \| Y \|\n\| --- \| --- \|\n\| 1 \| 2 \|/);
  assert.ok(!fillTokens("{{RP_JSONLD}}", draft, url).includes("</script>"));
  assert.throws(() => fillTokens("{{RP_OTHER}}", draft, url));
  assert.ok(await syntaxProblem("a.ts", "const x = {"));
  assert.ok(await syntaxProblem("a.md", "{{RP_SLUG}}"));
});
test("placing a page can only add to the code", () => {
  assert.ok(onlyAdds("a,\n];", "a,\n  b,\n];")); assert.ok(!onlyAdds("a,\nb,", "a,"));
  assert.ok(isContentPath("src/data/posts/payments.ts") && isContentPath("content/blog/payment-terms.md")); assert.ok(!isContentPath("src/payment/api.ts") && !isContentPath("content/../.env") && !isContentPath("posts/.env"));
  const long = Array.from({ length: 2000 }, (_, i) => `line ${i} ................`).join("\n"), e = excerpt(long, ["line 900 "]);
  assert.ok(e.includes("line 0 ") && e.includes("line 1999 ") && e.includes("line 901 ") && !e.includes("line 500 "));
  const checks = checkDraft(draft, { keyword: "invoice basics", improve: false, pillar: false, copied: [] });
  assert.ok(checks.some((c) => !c.ok && /fewer/.test(c.text)));
});

test("the AI that edits the code cannot change the approved text", () => {
  const good = "a,\n{ slug: \"{{RP_SLUG}}\", title: {{RP_TITLE_JSON}}, description: {{RP_DESCRIPTION_JSON}}, date: \"{{RP_DATE}}\", author: \"Team\", faqs: {{RP_FAQS_JSON:q,a}}, content: `{{RP_BODY_TEMPLATE}}` },", check = (new_text: string, improve = false) => ownWords([{ path: "a.ts", old_text: "a,", new_text }], draft, improve);
  assert.equal(check(good), null);
  assert.equal(check("a,\n{{RP_BODY_TEMPLATE}}", true), null);
  for (const bad of [good.replace("{{RP_DATE}}", "2026-11-14"), good.replace("{{RP_FAQS_JSON:q,a}}", '[]'), good.replace("{{RP_DESCRIPTION_JSON}}", '"mine"'), good.replace("author: \"Team\",", '\nq: "Why is this?",\n'), good + `\nnote: "${"word ".repeat(30)}"`, "a,"]) assert.ok(check(bad), bad);
});

test("a draft loses its repeated sentences, headings and warnings", () => {
  const s = "A sales invoice is a document that a seller sends to a buyer.", w = "Tax and legal rules differ by place, so check them.";
  const d = tidy({ ...draft, intro: `<p>${s} ${w}</p>`, sections: [{ heading: "Types of it", html: `<h3>Types of it</h3><p>${s} It costs $4.50 today. ${w}</p><p>${w}</p><p>Use a <a href="/">Free Tool: Make PDFs, No Signup</a> now.</p>` }] }, new Map([["/", "Free Tool: Make PDFs, No Signup"]]));
  assert.equal(d.intro, `<p>${s} ${w}</p>`);
  assert.equal(d.sections[0].html, '<p>It costs $4.50 today. </p><p>Use a <a href="/">Free Tool</a> now.</p>');
});

test("only short AI limits are waited for", () => {
  assert.equal(shortWait("Gemini error 429: Quota exceeded. Please retry in 32.5s."), 34_000);
  assert.equal(shortWait("Gemini error 429: Quota exceeded. Please retry in 20m16.3s."), null);
  assert.equal(shortWait("Gemini error 503: busy, retry in 5s"), null);
});

test("infographics are safe, readable and in the website's colour", () => {
  assert.deepEqual(parseColor("#0af"), [0, 170, 255]); assert.deepEqual(parseColor("0 100% 50%")!.map(Math.round), [255, 0, 0]);
  const c = parseColor("oklch(0.627 0.258 29.23)")!; assert.ok(c[0] > 240 && c[1] < 40);
  assert.ok(contrastWithWhite(usableColor(["#ffffff", "#eee", "#ffd400"])) >= 4.5); assert.deepEqual(usableColor(["#fff", "var(--x)"]), [37, 99, 235]);
  assert.ok(wrap("a very long sentence that needs more lines than it may have here", 20, 100, false, 2)[1].endsWith("…"));
  const item = (t: string) => ({ icon: "truck", title: t, text: "<script>x</script> & more", values: ["1", "2"] }), base = { icon: "nope", heading: "", title: "T <b>", columns: ["A", "B"], alt: "", caption: "" };
  for (const kind of ["steps", "types", "checklist", "comparison", "document"] as const) { const p = drawInfographic({ ...base, kind, items: [item("One"), item("Two"), item("Three")] }, [0, 100, 200], "me.com")!; assert.ok(p.svg.endsWith("</svg>") && !/<script|<b>|NaN|undefined/.test(p.svg), kind); }
  assert.equal(drawInfographic({ ...base, kind: "comparison", columns: ["A"], items: [item("One")] }, [0, 0, 0], "x"), null);
});
test("pictures reach every kind of file, and the preview uses the website's own page", async () => {
  const d: Draft = { ...draft, images: [{ heading: null, name: "c.svg", alt: 'A {cover} "x"', caption: "", width: 10, height: 5, svg: "<svg/>" }, { heading: "Part <1>", name: "i.svg", alt: "Info", caption: "Cap", width: 10, height: 5, svg: "<svg/>" }] };
  assert.match(toMarkdown(draftHtml(d)), /!\[Info\]\(\/article-images\/i\.svg\)\n\n\*Cap\*/);
  assert.equal(await syntaxProblem("a.tsx", fillTokens("export const P = () => <div>{{RP_FULL_JSX}}</div>;", d, "https://me.com/a")), null);
  // The AI chose the HTML text for a React file: the picture would leave an open tag.
  for (const code of ["export const P = () => <div>{{RP_BODY_HTML}}</div>;", "export const P = () => <div>\n  <b>x</b>\n  {{RP_FULL_HTML}}\n</div>;", "export const P = { html: `{{RP_FULL_HTML}}` };"]) assert.equal(await syntaxProblem("a.tsx", fillTokens(code, d, "https://me.com/a", "a.tsx")), null);
  assert.ok(fillTokens("<main>{{RP_BODY_HTML}}</main>", d, "https://me.com/a", "a.html").includes('alt="Info"'));
  assert.equal(publicFolder(["public/logo.png", "apps/x/public/a.png"]), "public/"); assert.equal(publicFolder(["static/a.css"]), "static/"); assert.equal(publicFolder(["index.html"]), "");
  const page = `<html><head><title>Old</title><meta name="description" content="Old text"></head><body><header>Menu</header><main><nav><a>Old title</a></nav><h1>Old title</h1><p>Old text</p><span>6 min read</span><i>6<!-- --> min read</i><ol><li><button>First</button></li><li><button>Second</button></li></ol><div class="prose"><h2>First</h2><p>a</p><h2>Second</h2><p>b</p></div><section><details><summary>q1</summary><p>x</p></details><details><summary>q2</summary><p>y</p></details></section></main><script>bad()</script></body></html>`;
  const out = fillPage(page, d, false);
  assert.ok(out.includes("Menu") && out.includes('class="prose"') && out.includes("<h1>Main</h1>") && out.includes("<summary>Why?</summary>") && out.includes("data:image/svg+xml") && out.includes("<button>Part &lt;1&gt;</button>"));
  assert.ok(!/Old t|bad\(|q1|q2|>First|6 min|6<!/.test(out), out);
});

test("photos are cut to size, and candidates fit on one numbered sheet", async () => {
  const raw = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: "#468" } }).jpeg().toBuffer(), p = await shrink(raw, 16 / 9);
  assert.match(p.file, /^data:image\/webp;base64,/); assert.deepEqual([p.width, p.height], [1200, 675]);
  const small = await shrink(await sharp(raw).resize(960, 640).toBuffer(), 1200 / 630); assert.deepEqual([small.width, small.height], [960, 504]);
  const sheet = await sharp(await contactSheet([raw, raw, raw, raw, raw])).metadata(); assert.deepEqual([sheet.width, sheet.height], [1280, 428]);
  assert.ok(isWide({ width: 1500, height: 1000 }) && !isWide({ width: 1000, height: 1500 }) && !isWide({ width: 600, height: 400 }));
});

test("heading problems: several H1, skipped levels and empty headings", () => {
  const h = (level: number, text: string) => ({ level, text });
  assert.deepEqual(headingProblems([h(1, "A"), h(2, "B"), h(3, "C"), h(2, "D")]), []);
  assert.deepEqual(headingProblems([h(1, "A"), h(1, "B"), h(3, "C"), h(2, "")]).map((x) => x.type), ["multiple_h1", "heading_order", "empty_heading"]);
  assert.deepEqual(headingProblems([h(2, "Before"), h(1, "A"), h(2, "B")]), [], "going back up is allowed");
});

test("competitors: found by several searches first, never the owner or big platforms, at most ten", () => {
  const p = (position: number, url: string) => ({ position, url, title: url, snippet: "" });
  const top = rankCompetitors([
    { search: "a", pages: [p(1, "https://www.youtube.com/x"), p(2, "https://one.com/a"), p(3, "https://mine.com/"), p(4, "https://two.com/"), p(5, "https://two.com/b"), p(6, "https://app.mine.com/")] },
    { search: "b", pages: [p(1, "https://two.com/best"), ...Array.from({ length: 12 }, (_, i) => p(i + 2, `https://s${i}.com/`))] },
  ], "mine.com");
  assert.equal(top.length, 10);
  assert.deepEqual([top[0].domain, top[0].position, top[0].url, top[0].searches], ["two.com", 1, "https://two.com/best", ["a", "b"]]);
  assert.ok(!top.some((t) => /mine|youtube/.test(t.domain)));
});

test("competitor pages: the first look is a baseline, later only unknown pages are new", () => {
  const now = ["https://c.com/a", "https://c.com/a/", "https://c.com/new", "https://c.com/fr/new", "https://c.com/"];
  assert.deepEqual(freshPages(new Set(), now, true), []);
  assert.deepEqual(freshPages(new Set(["/a"]), now, false), ["https://c.com/new"]);
  assert.deepEqual(menuLinks('<a href="/tools/x">Receipt  maker</a><a href="/privacy">Privacy</a><a href="https://o.com/y">Other</a><a href="/tools/x#b">Again</a><a href="/buy">Buy now</a><a href="/crm"><b>Online CRM</b><p>Manage all your customers in one place</p></a>', "https://www.c.com/").map((l) => l.text), ["Receipt maker", "Online CRM"]);
});

test("missing services: needs a real source, no own page, and is asked only once", () => {
  const s = (name: string, seenOn: string[], ownPage: string | null = null) => ({ name, seenOn, ownPage, search: name, text: "", points: [], needs: "tool" as const });
  const given = new Set(["https://a.com/1", "https://b.com/2"]);
  assert.deepEqual(missingServices([s("Packing slip", ["https://a.com/1"]), s("Time tracking", ["https://a.com/1", "https://b.com/2"]), s("Invented", ["https://z.com/"]), s("Receipts", ["https://a.com/1"], "/receipts"), s("Expense app", ["https://a.com/1"])], given, ["expense app"]).map((x) => x.name), ["Time tracking", "Packing slip"]);
});

test("daily improvements: close searches, weak titles and the next service page", () => {
  const r = (query: string, page: string, clicks: number, impressions: number, position: number) => ({ query, page: `https://m.com${page}`, clicks, impressions, position });
  const rows = [r("near", "/near", 0, 30, 12), r("far", "/far", 0, 90, 60), r("weak title", "/weak", 0, 200, 3), r("gone", "/gone", 0, 500, 9), r("fine", "/fine", 40, 200, 2)];
  assert.deepEqual(findChances(rows, new Set(["/near", "/far", "/weak", "/fine"])).map((c) => [c.query, c.kind]), [["weak title", "title"], ["near", "content"]]);
  assert.deepEqual(["/tools/gst", "/blog/a", "/privacy-policy", "/", "/contact", "/services/seo"].map((p) => isServicePage(`https://m.com${p}`)), [true, false, false, false, false, true]);
  const pages = [{ url: "https://m.com/tools/a", title: "A", words: 900 }, { url: "https://m.com/tools/b", title: "B", words: 100 }, { url: "https://m.com/far", title: "Far", words: 800 }, { url: "https://m.com/blog/x", title: "X", words: 10 }];
  assert.equal(nextServicePage(pages, rows, new Set())?.url, "https://m.com/tools/b");
  assert.equal(nextServicePage(pages, rows, new Set(["/tools/b"]))?.url, "https://m.com/far");
});

test("finds the file that holds a page, not one that only links to it", () => {
  assert.deepEqual(slugsIn("https://m.com/blog/stripe-fees: 77 characters\nhttps://m.com/: x\nhttps://m.com/blog/stripe-fees"), ["stripe-fees"]);
  assert.equal(holdsPage('{ slug: "stripe-fees", title: "x" }', "stripe-fees"), 2);
  assert.equal(holdsPage('  "stripe-fees": { title: "x" }', "stripe-fees"), 2);
  assert.equal(holdsPage('{ url: "/blog/stripe-fees" }', "stripe-fees"), 1);
  assert.equal(holdsPage('{ label: "Fees", href: "/blog/stripe-fees" }', "stripe-fees"), 0);
  assert.equal(holdsPage('{ slug: "stripe-fees-uk" }', "stripe-fees"), 0);
});

test("tool builder: blocks network, secrets and new packages, and hides RankPilot's keys", () => {
  const e = (new_text: string, old_text = "") => [{ path: "src/a.tsx", old_text, new_text }];
  assert.match(forbiddenIn(e('await fetch("https://x.com")'))!, /network/);
  assert.match(forbiddenIn(e("const k = process.env.KEY"))!, /environment/);
  assert.equal(forbiddenIn(e("a();\nfetch(x);\nb();", "a();\nfetch(x);")), null, "code that was there before is fine");
  assert.deepEqual(unknownPackages('import a from "react";\nimport b from "left-pad/x";\nimport { c } from "@/lib/x";\nimport d from "./y";\nimport "@scope/new/z";\nconst x = { fromLabel: "From", from: "a", text: "sent from", b: "To" };\nimport {\n  q,\n} from "left-pad";', new Set(["react"])), ["left-pad", "@scope/new"]);
  process.env.SECRET_FOR_TEST = "x";
  assert.equal(cleanEnv().ENCRYPTION_KEY, undefined); assert.equal(cleanEnv().SECRET_FOR_TEST, undefined);
  assert.equal(typeErrors("src/a.ts(3,4): error TS2322: wrong\nFound 1 error").length, 1);
});

test("tool builder: shows one clear change after several corrections", () => {
  const before = "a\nb\nc\nd\ne\nf\ng", after = "a\nb\nB2\nc\nd\ne\nF\ng\nh\ni";
  let text = before;
  for (const x of onlyChange("f", before, after)) { assert.equal(text.split(x.old_text).length, 2); text = text.replace(x.old_text, x.new_text); }
  assert.equal(text, after);
  assert.deepEqual(onlyChange("f", "", "new"), [{ path: "f", old_text: "", new_text: "new" }]);
});

test("new sections belong at the end of a page, not before its text", () => {
  const post = (s: string, t: string) => `{ slug: "${s}", content: \`${t}\` },\n`, body = "<p>x</p>".repeat(40), one = post("a", body) + post("b", body) + post("c", body);
  assert.equal(addedTooEarly(one, one.replace(`slug: "b", content: \``, `slug: "b", content: \`<h2>New</h2>`), "b"), true);
  assert.equal(addedTooEarly(one, post("a", body) + post("b", `${body}<h2>New</h2>`) + post("c", body), "b"), false);
});

test("the text of a page is placed exactly once", () => {
  const d = { title: "T", h1: "H", description: "D", intro: "", sections: [{ heading: "Fees", html: "<p>x</p>" }], faqs: [], facts: [], examples: [], words: 1 } as Draft, e = (new_text: string) => [{ path: "a.ts", old_text: "x", new_text }];
  assert.equal(ownWords(e("x{{RP_BODY_TEMPLATE}}"), d, true), null);
  assert.match(ownWords(e("x{{RP_BODY_TEMPLATE}}<h3>More</h3>{{RP_BODY_TEMPLATE}}"), d, true)!, /more than once/);
  assert.match(ownWords(e("x<h2>Fees</h2>{{RP_BODY_TEMPLATE}}"), d, true)!, /by hand/);
});

test("tool builder: one main heading, also when the website makes it in the browser", () => {
  assert.equal(headingProblem("<h1>a</h1>", "<h1>b</h1>"), null);
  assert.match(headingProblem("<p>a</p>", "<h1>b</h1>")!, /no main heading/);
  assert.equal(headingProblem("<p>a</p>", "<p>b</p>"), null);
  assert.match(headingProblem("<h1>a</h1>", "<p>b</p>")!, /extra/);
  assert.deepEqual(pageLinks('<a class="x" href="/a#b">1</a><a href="/a">2</a><a href="https://o.com/">3</a><link href="/c.css">'), ["/a"]);
});

const sitePage = (path: string, more: Partial<SitePage> = {}): SitePage => ({ url: `https://a.com${path || "/"}`, path, title: `A clear title for ${path || "home"}`, description: "d".repeat(100), words: 500, data: { h1: ["x"], out: ["/a", "/b"] }, ...more });
test("content check: new pages first, then changed ones, then old checks", () => {
  const now = Date.UTC(2026, 11, 29), day = (n: number) => new Date(now - n * 864e5), done = (p: SitePage, n: number, words = p.words) => ({ path: p.path, title: p.title, words, checkedAt: day(n) });
  const [a, b, c, d, e] = ["/a", "/blog/b", "/c", "/d", "/privacy-policy"].map((p) => sitePage(p));
  assert.deepEqual(nextToCheck([a, b, c, d, e], [done(a, 5), done(c, 70), done(d, 5, 300)], new Map([["/blog/b", 9]]), 9, now).map((p) => p.path), ["/blog/b", "/d", "/c"]);
  assert.equal(isUtility("https://a.com/tools/contact-form-builder"), false);
  for (const p of ["/contact-us", "/en/privacy-policy", "/blog/tag/tax", "/blog/category/tax", "/about", "/my-documents"]) assert.equal(isUtility(`https://a.com${p}`), true);
  assert.equal(isUtility("https://a.com/blog/late-payment-terms"), false);
});
test("content check: a long page says that it goes on", () => {
  assert.equal(pageStart("short", 100), "short");
  assert.equal(pageStart("One is here. Two is here. Three is cut", 30), "One is here. Two is here.\n[The page goes on]");
});
test("content check: score and proven problems", () => {
  const good = basics(sitePage("/a")), parts = { answers: 10, depth: 10, clarity: 10, original: 10 };
  assert.equal(good.every((r) => r.ok), true);
  assert.equal(scoreOf(parts, good), 100);
  assert.equal(scoreOf({ answers: 0, depth: 0, clarity: 0, original: 0 }, basics(sitePage("/a", { title: null, description: null, words: 10, data: { imagesMissingAlt: 1, out: [] } }))), 0);
  assert.equal(basics(sitePage("/a", { data: { inBrowser: true } })).find((r) => /heading/.test(r.text))!.ok, true);
  const list = [{ text: "x", quote: "\u201cThe fee is always 5%\u201d" }, { text: "y", quote: "this is not on the page at all" }];
  assert.deepEqual(provenProblems(list, "Note: the  fee is always 5% in Spain."), [list[0]]);
});
test("structure: each real page is in one topic, and nothing planned exists already", () => {
  const pages = [{ path: "/tool", title: "Invoice Generator | A" }, { path: "/blog/a", title: "Late payment fees" }, { path: "/blog/b", title: "Other" }], miss = (title: string, keyword: string) => ({ topic: "invoices", title, keyword, kind: "article" as const, why: "w" });
  const r = buildPlan({ topics: [{ name: "Invoices", about: "", main: 0, pages: [{ n: 0, search: "invoice generator" }, { n: 9, search: "x" }] }, { name: "Payment", about: "", main: 2, pages: [{ n: 0, search: "again" }, { n: 1, search: "late fees" }] }], missing: [miss("Late payment fees", "late payment fee"), miss("Deposit invoices", "deposit invoice"), miss("Deposit invoice guide", "deposit invoices"), { ...miss("Lost", "lost"), topic: "Nowhere" }], clashes: [{ pages: [0, 1], search: "s", keep: 0, why: "" }, { pages: [0, 9], search: "s", keep: 0, why: "" }] }, pages);
  assert.deepEqual(r.topics.map((t) => [t.main, t.pages.map((p) => p.path), t.missing.map((m) => m.keyword)]), [["/tool", ["/tool"], ["deposit invoice"]], [null, ["/blog/a"], []]]);
  assert.deepEqual([r.left, r.clashes.length], [[2], 1]);
});
test("structure: links inside a topic, and when to plan again", () => {
  const t = { main: "/m", pages: ["/m", "/a", "/b", "/old"].map((path) => ({ path, keyword: "" })) };
  assert.deepEqual(linkGaps(t, new Map([["/m", ["/a"]], ["/a", ["/m"]], ["/b", []], ["/old", undefined]])), { up: ["/b"], down: ["/b"] });
  const at = Date.UTC(2026, 0, 30), ago = (n: number) => ({ paths: ["/a", "/b"], createdAt: new Date(at - n * 864e5) });
  assert.deepEqual([planIsOld(null, []), planIsOld(ago(2), ["/a", "/b"], at), planIsOld(ago(2), ["/a", "/c", "/d"], at), planIsOld(ago(29), ["/a", "/b"], at)], [true, false, true, true]);
});
test("bing: dates, websites and sums", () => {
  assert.equal(bingDay("/Date(1316156400000-0700)/"), "2011-09-16");
  assert.equal(bingDay(undefined), null);
  assert.equal(bingSiteFor("www.a.com", [{ Url: "http://a.com/", IsVerified: false }, { Url: "https://www.a.com/", IsVerified: true }, { Url: "https://b.com/", IsVerified: true }])!.Url, "https://www.a.com/");
  const d = (day: string) => `/Date(${Date.parse(day)})/`, row = (Query: string, day: string, Clicks: number, Impressions: number, AvgImpressionPosition: number) => ({ Query, Date: d(day), Clicks, Impressions, AvgImpressionPosition });
  assert.deepEqual(sumRows([row("x", "2026-12-01", 1, 10, 4), row("x", "2026-12-08", 1, 30, 8), row("old", "2026-01-01", 9, 9, 1)], "2026-11-20"), [{ key: "x", clicks: 2, impressions: 40, position: 7 }]);
});
test("crawler: links in menus are not links in the text", () => {
  const p = parsePage({ url: "https://a.com/x", status: 200, contentType: "text/html", ms: 1, body: '<nav><a href="/menu">m</a></nav><main><a href="/a">a</a></main><footer><a href="/f">f</a></footer>' });
  assert.deepEqual(p.mainLinks, ["https://a.com/a"]);
  assert.equal(p.links.length, 3);
});

const HTML = `<html><head><title>Late Fees | Shop Co</title><meta name="description" content="Old description"></head><body><header><nav>Menu entry that is long enough to count as text</nav></header><main><h1>Late fees</h1><p>You can charge a late fee of 5% &amp; more, it&#x27;s simple.</p><h2>Rules</h2><p>Always say <a href="/x">the rule</a> before the work starts, in writing please.</p></main></body></html>`;
test("on-page: a page in blocks, and which rewrites are allowed", () => {
  const p = pageParts(HTML), end = titleEnd(p.title, ["A | Shop Co", "B | Shop Co", "C | Shop Co"]);
  assert.equal(end, " | Shop Co");
  assert.deepEqual(p.blocks.map((b) => b.kind + ":" + b.text), ["h1:Late fees", "text:You can charge a late fee of 5% & more, it's simple.", "h2:Rules", "text:before the work starts, in writing please."]);
  const r = validFixes({ title: "How to Charge Late Fees", description: "short", fixes: [{ n: 1, text: "Say \"late fee\" and don't ask more than 8% of the open amount.", why: "w" }, { n: 3, text: "starts in the middle, so it stays the way it is now.", why: "" }, { n: 2, text: "<b>x</b>", why: "" }, { n: 9, text: "nothing there", why: "" }] }, p, end, new Set());
  assert.deepEqual(r.fixes.map((f) => [f.part, f.new]), [["title", "How to Charge Late Fees"], ["text", "Say \u201clate fee\u201d and don\u2019t ask more than 8% of the open amount."]]);
  assert.equal(r.doubtful.length, 1);
  const twin = validFixes({ title: "Charge Late Fees Politely", description: null, fixes: [{ n: 0, text: "Something else", why: "" }] }, { ...p, title: "Late fees" }, "", new Set());
  assert.deepEqual(twin.fixes.map((f) => f.part), ["title"]);
  assert.equal(validFixes({ title: "How to Charge Late Fees", description: null, fixes: [] }, p, end, new Set(["how to charge late fees"])).fixes.length, 0);
  const seo = { keyword: "charge late fees", secondary: [], terms: [] }, bad = (x: PageParts) => onPageChecks(x, seo).filter((c) => !c.ok).length;
  assert.ok(bad(afterFixes(p, r.fixes, end, "<h2>When to charge late fees</h2><p>Text</p>")) < bad(p));
});
test("on-page: a text is replaced only in the code of its own page", () => {
  const file = `[{ slug: "a", title: "Late fees", content: \`<p>You can &amp; it&apos;s\n  simple.</p>\` }, { slug: "b", title: "Late fees", content: \`<p>Twice here. Twice here.</p>\` }]`, files = new Map([["posts.ts", file]]);
  const go = (slug: string, part: "title" | "text", old: string) => replaceInSource(files, slug, { part, old, new: "New & better", why: "" })?.text ?? null;
  assert.equal(go("b", "title", "Late fees"), file.replace(/(slug: "b", title: ")Late fees/, "$1New & better"));
  assert.ok(go("a", "text", "You can & it's simple.")!.includes("<p>New &amp; better</p>"));
  assert.equal(go("b", "text", "Twice here."), null);
  assert.equal(go("b", "text", "You can & it's simple."), null);
  assert.equal(go("a", "title", "Late fee"), null);
});
test("improving: mistakes and weak pages come before pages where something is only missing", () => {
  const c = (id: string, score: number, problems: unknown[], missing: unknown[]) => ({ id, score, problems, missing });
  assert.deepEqual(fixable([c("ok", 90, [], []), c("missing", 70, [], ["x"]), c("wrong", 80, ["p"], []), c("weak", 60, [], [])]).map((x) => x.id), ["weak", "wrong", "missing"]);
});

test("crawler: the shortest way from the home page", () => {
  const p = (url: string, links: string[], redirectTo?: string) => ({ url, links, redirectTo }), way = clickPaths("/", [p("/", ["/a", "/old", "/gone"]), p("/a", ["/b", "/"]), p("/old", [], "/c"), p("/c", ["/b"]), p("/b", []), p("/alone", ["/a"])]);
  assert.deepEqual([...way], [["/", { clicks: 0, from: null }], ["/a", { clicks: 1, from: "/" }], ["/c", { clicks: 1, from: "/" }], ["/b", { clicks: 2, from: "/a" }]]);
});

test("ai: an AI without credit does not hide that another one is busy", () => {
  const none = "DeepSeek has no credit. Add credit", busy = "Gemini error 503: overloaded", limit = "Gemini reached its monthly limit of 5 tokens";
  assert.equal(mainProblem([none, busy, "Mistral has no credit. Add credit"]), busy);
  assert.equal(mainProblem([none, limit]), limit);
  assert.equal(mainProblem([none]), none);
  assert.equal(mainProblem([]), undefined);
});

test("keywords: only real searches and pages, and removed keywords stay removed", () => {
  const list = keywordCandidates([{ key: "ip camera", impressions: 5, position: 30 }, { key: "cctv lahore", impressions: 50, position: 8 }, { key: "next grid", impressions: 90, position: 1 }, { key: "site:x.com", impressions: 99, position: 1 }], ["CCTV Lahore", "What is CCTV?"], "NextGrid");
  assert.deepEqual(list.map((c) => [c.keyword, c.source]), [["cctv lahore", "search-console"], ["ip camera", "search-console"], ["what is cctv", "google"]]);
  const k = (keyword: string, page: string | null = null) => ({ keyword, wants: "buy" as const, page, why: "x" });
  const plan = validPlan({ keywords: [k("CCTV lahore", "/services/cctv/"), k("made up"), k("ip camera", "/gone"), k("ip camera")], ideas: [k("cctv repair"), k("cctv lahore")] }, list, new Set(["/services/cctv"]));
  assert.deepEqual(plan.map((p) => [p.keyword, p.page, p.source, p.impressions]), [["cctv lahore", "/services/cctv", "search-console", 50], ["ip camera", null, "search-console", 5], ["cctv repair", null, "idea", 0]]);
  assert.deepEqual(toTrack(plan, ["ip camera"], ["cctv repair"]), ["cctv lahore"]);
});

test("SEO overview: whole weeks, ranking groups and distance from the home page", () => {
  const { days, steps } = rankSteps("2026-11-28", "2026-12-27");
  assert.equal(days, 7); assert.equal(steps.length, 4);
  assert.deepEqual([steps[0], steps[3]], [{ from: "2026-11-30", to: "2026-12-06" }, { from: "2026-12-21", to: "2026-12-27" }]);
  assert.equal(rankSteps("2026-12-21", "2026-12-27").steps.length, 7);
  assert.deepEqual([1, 3.4, 3.6, 10.4, 10.6, 20, 21, 50, 51].map(bandOf), [0, 0, 1, 1, 2, 2, 3, 3, 4]);
  assert.deepEqual(depthOf([undefined, undefined]), []);
  assert.deepEqual(depthOf([0, 1, 1, 5, null]).map((d) => d.value), [1, 2, 0, 0, 1, 1]);
});

test("index check: reads Google's answer, and checks the oldest pages first", () => {
  const at = "2026-12-29T00:00:00.000Z", ask = (indexStatusResult: object) => readInspection("https://a.com/x", { inspectionResult: { indexStatusResult } }, at);
  assert.deepEqual([ask({ verdict: "PASS", coverageState: "Submitted and indexed", googleCanonical: "https://a.com/x/" })].map((p) => [p.state, p.canonical]), [["in", null]]);
  assert.deepEqual([ask({ verdict: "NEUTRAL", coverageState: "Duplicate", googleCanonical: "https://a.com/y" })].map((p) => [p.state, p.reason, p.canonical]), [["out", "Duplicate", "https://a.com/y"]]);
  assert.equal(ask({ verdict: "FAIL" }).state, "error"); assert.equal(readInspection("u", {}, at).state, "out");
  const old = ["a", "b"].map((url, i) => ({ ...ask({}), url, checkedAt: `2026-12-2${8 - i}` }));
  assert.deepEqual(oldestFirst(["a", "b", "c"], old, 2), ["c", "b"]);
  assert.deepEqual(readSitemap({ path: "s", errors: "2", contents: [{ submitted: "3" }, { submitted: "4" }] }), { url: "s", readAt: null, submittedAt: null, pending: false, errors: 2, warnings: 0, pages: 7 });
  assert.deepEqual(addRows([[{ key: "web", clicks: 1, impressions: 5 }], [{ key: "image", clicks: 0, impressions: 9 }, { key: "web", clicks: 2, impressions: 6 }]], "impressions"), [{ key: "web", clicks: 3, impressions: 11 }, { key: "image", clicks: 0, impressions: 9 }]);
});

test("keyword map: one main keyword for each page, supporting ones only once", () => {
  const p = (path: string, title: string, chosen: string | null, planned: { keyword: string; idea: boolean }[] = []) => ({ path, url: "https://a.com" + path, title, chosen, planned });
  const r = (query: string, path: string, impressions: number, position = 10) => ({ query, path, impressions, position });
  const map = mapKeywords([p("/templates", "Invoice templates", "invoice template", [{ keyword: "contractor invoice template", idea: true }]), p("/blank", "Blank invoice", null), p("/copy", "Templates for an invoice", "templates for invoices")],
    [r("invoice templates", "/templates", 4, 20), r("invoice template", "/templates", 6, 10), r("weekly invoice template", "/templates", 9), r("template weekly invoice", "/templates", 1), r("zhome fi", "/templates", 50), r("blank invoice", "/blank", 7), r("blank invoice", "/templates", 2)]);
  assert.deepEqual(map.map((x) => x.main?.keyword), ["invoice template", "blank invoice", "templates for invoices"]);
  assert.deepEqual([map[0].main?.impressions, map[0].main?.position], [10, 14]);
  assert.deepEqual(map[0].supporting.map((k) => [k.keyword, k.impressions, k.source]), [["contractor invoice template", 0, "idea"], ["weekly invoice template", 10, "google"]]);
  assert.deepEqual(map.map((x) => x.clash), [["/copy"], [], ["/templates"]]);
});

test("keyword volume: asks once a month for each keyword", () => {
  const now = Date.parse("2026-12-29T00:00:00Z");
  assert.deepEqual(toAsk(["Invoice  Template", "invoice template", "old", "new", ""], { old: [5, "2026-11-01T00:00:00Z"], new: [0, "2026-12-20T00:00:00Z"] }, now), ["invoice template", "old"]);
  assert.equal(toAsk(["a", "b", "c"], {}, now, 2).length, 2);
});

test("page speed: reads the saving from Google's text", () => {
  const s = (value: string | null, ms = 0, bytes = 0) => savingOf({ value, ms, bytes });
  assert.deepEqual(s("Est savings of 1,180 ms"), { ms: 1180, kib: 0 });
  assert.deepEqual(s("Est savings of 236 KiB"), { ms: 0, kib: 236 });
  assert.deepEqual(s("Est savings of 1.5 MiB", 0, 9), { ms: 0, kib: 1536 });
  assert.deepEqual(s(null, 300, 2048), { ms: 300, kib: 2 });
});

test("page speed: picks different kinds of pages and names the files", () => {
  const h = "https://a.com", open = ["/", "/blog/a", "/blog/b", "/blog/c", "/blog/category/x", "/blog/category/y", "/tools/t", "/about"].map((p) => h + p);
  assert.deepEqual(pagesToTest(h + "/", [h + "/blog/b", h + "/blog/a"], open).map((u) => u.slice(h.length)), ["/", "/blog/b", "/blog/a", "/blog/category/x", "/tools/t", "/about"]);
  assert.deepEqual(pagesToTest(h + "/", [], []), [h + "/"]);
  assert.equal(fileName(h + "/_next/image?url=%2Flogo.png&w=640&q=75", h + "/"), "logo.png");
  assert.equal(fileName("https://ads.com/x/tag.js", h + "/"), "tag.js from ads.com");
  const items = [{ url: h + "/logo.png", wastedBytes: 20480, subItems: { items: [{ reason: "This image file is larger than it needs to be (640x761) for its displayed dimensions (82x98). Use" }] } }, { url: h + "/b.png", wastedBytes: 40960 }];
  assert.deepEqual(culprits("image-delivery-insight", { items }, h + "/"), [{ name: "b.png", note: null, ms: 0, kib: 40 }, { name: "logo.png", note: "640x761 pixels, but shown at 82x98", ms: 0, kib: 20 }]);
  assert.deepEqual(culprits("cls-culprits-insight", { items: [{ type: "table", items: [{ node: { nodeLabel: "Header" } }] }] }, h + "/").map((x) => x.name), ["Header"]);
});

test("uptime: records when a website was down", () => {
  const t = (m: number) => new Date(Date.parse("2027-01-01T10:00:00Z") + m * 60_000), bad = visitOf(503), good = visitOf(200);
  assert.equal(visitOf(403).ok, true); assert.equal(visitOf(404).ok, false);
  let u = addVisit(null, good, t(0)); u = addVisit(u, bad, t(5)); u = addVisit(u, bad, t(10));
  assert.equal(u.down, true); assert.equal(u.since, t(5).toISOString());
  u = addVisit(u, good, t(15));
  assert.equal(u.down, false); assert.deepEqual(u.incidents.map((i) => [i.from, i.to]), [[t(5).toISOString(), t(15).toISOString()]]); assert.deepEqual(u.days["2027-01-01"], [2, 2]);
  u = addVisit(addVisit(u, bad, t(20)), good, t(600));
  assert.equal(u.incidents[0].to, t(20).toISOString(), "hours with this computer off are not counted");
});

test("the activity log uses plain words, joins repeats and never keeps a value", () => {
  assert.equal(actionOf("PUT servers/x")?.text, "Connected or edited the live server");
  assert.equal(actionOf("POST servers/x/deploy")?.text, "Started a deployment");
  assert.equal(actionOf("POST unknown"), null);
  assert.equal(targetOf("settings", { serpapiKey: "secret-value", autoPublish: "true", other: "x" }), "settings/serpapiKey,autoPublish?autoPublish=true");
  assert.equal(aboutOf("settings/serpapiKey,autoPublish?autoPublish=true"), "SerpApi, Publish safe fixes");
  assert.equal(targetOf("agents/run", { site: "x/../y", agent: "speed" }), "agents/run/all/speed");
  assert.equal(aboutOf("agents/run/all/speed"), "Performance Agent");
  const ai = targetOf("ai/providers/gemini", { key: "secret-value", model: "gemini-x", jobs: { growth: true, writing: false } });
  assert.ok(!ai.includes("secret-value"));
  assert.equal(aboutOf(ai), "Gemini");
  assert.deepEqual(changesIn(ai).map((x) => x[0]), ["Model", "Key", "Turned on", "Turned off"]);
  assert.equal(targetOf("servers/x", { host: "1.2.3.4", password: "secret-value", auto: false }), "servers/x?auto=false");
  assert.equal(targetOf("users", { email: "a@example.com", password: "secret-value" }), "users");
  assert.equal(took(200), "Less than a second"); assert.equal(took(127_000), "2 min 7 s");
  const e = (min: number, by: "person" | "agent" = "person", action = "Changed settings") => { const at = new Date(Date.UTC(2027, 0, 1, 12, min)); return { id: `${min}${by}${action}`, at, since: at, count: 1, times: [at], ms: null, by, who: "You", kind: "settings" as const, action, about: null, detail: null, siteId: null, site: null, href: null, state: "ok" as const }; };
  const r = joinRepeats([e(40), e(39, "agent"), e(38, "person", "Tested an AI"), e(30), e(29, "agent"), e(20), e(1)]);
  assert.deepEqual(r.map((x) => [x.by, x.action, x.count]), [["person", "Changed settings", 3], ["agent", "Changed settings", 1], ["person", "Tested an AI", 1], ["agent", "Changed settings", 1], ["person", "Changed settings", 1]]);
  assert.equal(r[0].since.getUTCMinutes(), 20);
  assert.deepEqual(joinRepeats([50, 30, 1].map((m) => ({ ...e(m, "agent"), state: "failed" as const, detail: "No credit" }))).map((x) => x.count), [3]);
});

test("the results page knows what changed, whether it is live, and what it did", () => {
  const e = [{ path: "page.tsx", old_text: '<h1 className="text-xl font-bold">Old invoice maker</h1>', new_text: '<h1 className="text-xl font-bold">Online Invoice Maker & Free Generator</h1>\n<p>Create an invoice in one minute.</p>' }];
  const w = wordChanges(e);
  assert.deepEqual(w, { before: ["Old invoice maker"], after: ["Online Invoice Maker & Free Generator", "Create an invoice in one minute."] });
  assert.equal(seenOn("<h1>Online Invoice Maker &amp; Free Generator</h1><p>Create an <b>invoice</b> in one minute.</p>", w.after), "yes");
  assert.equal(seenOn("<h1>Old invoice maker</h1>", w.after), "no");
  assert.equal(seenOn("<h1>x</h1>", []), "unknown");
  assert.deepEqual(inOrder(["unknown", "yes", "unknown", "no", "unknown"]), ["yes", "yes", "unknown", "no", "no"]);
  assert.deepEqual(codeChanges([{ path: "a.tsx", old_text: "<h3>\n{x.title}", new_text: "<h2>\n{x.title}" }]), { before: ["<h3>"], after: ["<h2>"] });
  assert.equal(periods("2026-12-28", "2026-12-31", "2026-01-01").after, null);
  assert.deepEqual(periods("2026-12-10", "2026-12-20", "2026-01-01"), { before: { from: "2026-11-30", to: "2026-12-09" }, after: { from: "2026-12-11", to: "2026-12-20" }, days: 10 });
  const n = (clicks: number, impressions: number, position: number) => ({ clicks, impressions, position });
  assert.deepEqual([outcomeOf(n(20, 900, 12), n(35, 950, 11)), outcomeOf(n(30, 900, 9), n(15, 800, 13)), outcomeOf(n(0, 5, 9), n(1, 8, 4)), outcomeOf(n(0, 300, 40), n(0, 310, 40.5)), outcomeOf(n(0, 300, 40), n(0, 500, 31))], ["better", "worse", "little", "same", "better"]);
});
