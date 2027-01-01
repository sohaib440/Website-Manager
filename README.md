# RankPilot AI

One dashboard for all your websites. Every night it crawls each site, checks for SEO problems, collects Search Console, GA4 and AdSense data, asks Claude what to do next, and writes a report.

Connected AIs can prepare fixes as GitHub pull requests. Small text and link fixes can publish themselves after the tests on GitHub pass, and are undone if the website then has a problem. Everything else waits for approval. Both are set under System > Autonomy & Approval Policies.

## Start

Needs Node.js 22+ and Redis on port 6379. PostgreSQL is included and starts by itself.

    npm install
    npm run setup    # first time only: creates .env with a random encryption key
    npm run dev      # then open http://localhost:3100

The first visit asks you to create the administrator account. `LOGIN_REQUIRED=false` in `.env` turns login off (this computer only). Stop with Ctrl+C.
For daily use, `npm run build` once and then `npm start` is faster.

`npm run background` runs it without a window and starts it again after a crash (messages are in `.data/rankpilot.log`). `npm run stop` stops it, also when it was started another way. Settings > General Settings > Start with Windows does this at every sign-in, with a shortcut in the Startup folder.

The nightly run happens at 01:00 (Asia/Karachi) and only while RankPilot is running. If a website has not been checked for 24 hours, it is checked when RankPilot starts.

## What happens every day (see Today's Work)

- **Website**: every public page is crawled. Broken links, titles, descriptions, headings (H1 to H6), sitemaps, structured data and more are checked, and up to 3 fixes are prepared.
- **Pages in Google** (Analytics): every day RankPilot asks Search Console about each page (up to 600 a day): is it in the index, why not, when Google last read it, and whether the sitemaps have errors. Analytics also shows image, video and news search, special results and, with Google Analytics, where visitors come from and what they look at.
- **Keywords**: once a week RankPilot chooses the website's keywords from Search Console and Google's related searches and questions, without spending SerpApi searches. The best ones are tracked and checked first for content gaps. Keywords you remove are not added again. For every page there is one main keyword with its supporting keywords, whether the text has them, and other pages with the same main keyword. With Bing Webmaster Tools connected, each keyword also shows how often it is searched in Bing in a month (worldwide, asked again every 30 days).
- **SEO Overview**: charts of clicks, impressions, click rate and position, keywords per ranking group, countries, devices, content scores and problems, for any period.
- **Content check** (Website Structure page): an AI reads 20 pages a day in full and gives each a score, its one main search, proven mistakes and what is missing. A page is read again when its text changes, or after 60 days. The score is an opinion plus measured rules, not a number from Google. What it finds is also solved, the weakest page first: RankPilot chooses the main and related searches from real data (Search Console, Google's related searches and questions, Bing), rewrites the title, description, headings and wrong or weak texts, and adds sections for what is missing. Each change waits in Approvals with every text before and after.
- **Structure** (same page): a tree of the website by folders, by clicks from the home page or by topics, and all pages sorted into topics with a main page, missing pages, missing links and pages that compete. Planned again every 28 days or when 3 pages came or went. One fix for links is prepared each week. When no content gap is left, new pages come from this plan.
- **Competitors**: Google's top 10 for what the website offers (searched again every 28 days). Their menus and sitemaps are read daily for new pages, only where robots.txt allows it.
- **Services**: services that competitors have and the website does not become a question. Nothing is added without a yes. A working tool is built with the website's own code, then the whole website is built and opened in a test copy (in the system's temporary folder) before it reaches Approvals.
- **Better pages**: up to 2 pages a day, from search data, content gaps, the content check or the service pages. No more start while 3 wait for approval, and a page rests for 60 days.
- **New pages**: one draft a week, and at most 2 a week go live.

SerpApi use is about 70 to 100 searches a month for each website (250 are free).

## Connect services (Settings > SEO Tools; AIs such as Claude, GPT, Codex, DeepSeek, Gemini, Grok, Mistral, Qwen, Kimi and OpenRouter are under Settings > AI Model Settings)

- **Claude**: API key. The monthly limit stops new analysis once the estimated cost reaches it.
- **Google**: OAuth client ID and secret, then "Connect account". Read-only access. Steps are on the page.
- **GitHub**: fine-grained token for your website repositories only. Contents and Pull requests: read and write. Actions, Commit statuses and Deployments: read.
- **PageSpeed Insights** (free key): page speed of up to six pages on a phone and a computer, Core Web Vitals, accessibility and the files that slow a page down, weekly or with Test now, explained in plain words on the Performance page.
- **Bing Webmaster Tools** (free key): clicks and searches in Bing, links from other websites, and keyword ideas when DataForSEO is not connected. The website must be verified there (Import from Google Search Console).
- **DataForSEO** (paid): keyword research, competitors, live results, backlinks. Used only when you press Look up.

Then open Websites > Edit and choose the properties for each site.

## Structure

    apps/dashboard   Next.js interface
    apps/api         NestJS API and login
    apps/worker      Background jobs (BullMQ)
    packages/core    Crawler, audit rules, Google, GitHub, Claude, daily pipeline, Prisma schema

`npm test` runs the core tests and `npm run typecheck` checks types.

## Keep safe

- Back up `.env` and `.data/`. Without the `ENCRYPTION_KEY` in `.env`, saved keys cannot be read.
- Everything listens on this computer only. Before putting it on a server, add HTTPS and set `APP_URL`.
- The crawler reads HTML without running JavaScript. Pages rendered only in the browser are flagged.
