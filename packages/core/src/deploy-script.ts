/** The commands RankPilot runs on a website's own server. They are plain text here, so they can be read and tested without a server. */

/** Makes a value safe inside a shell command, whatever it contains. */
export const quote = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`;
/** A full folder path without tricks. The top folders of a server can never be a website. */
export const isFolder = (p: string) => /^\/[\w.@-]+(\/[\w.@-]+)+$/.test(p) && !p.split("/").some((x) => x === ".." || x === ".");

export interface Target { path: string; branch: string; repo: string; url: string; /** Typed by the owner when the website does not run under pm2. */ command: string }

/** Programs installed with nvm are not found in a connection without a screen, so they are added first. */
const START = `export GIT_TERMINAL_PROMPT=0 LC_ALL=C
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
export PATH="$PATH:/usr/local/bin:$HOME/.local/bin:$HOME/.npm-global/bin:$HOME/.local/share/pnpm"
apps() { command -v pm2 >/dev/null 2>&1 || return 0; pm2 jlist 2>/dev/null | APP_DIR="$P" node -e 'let t="";process.stdin.on("data",d=>t+=d).on("end",()=>{try{const d=process.env.APP_DIR;for(const a of JSON.parse(t.slice(t.indexOf("[{"))))if(a.pm2_env&&(a.pm2_env.pm_cwd===d||String(a.pm2_env.pm_exec_path).startsWith(d+"/")))console.log(a.name)}catch{}})' | sort -u; }
`;
const vars = (t: Target) => `P=${quote(t.path)}\nB=${quote(t.branch)}\nREPO=${quote(t.repo)}\nURL=${quote(t.url)}\nCMD=${quote(t.command)}\n`;
// Everything is one function, so the shell has read it in full before any program could swallow the rest of it.
const wrap = (t: Target, body: string) => `${vars(t)}${START}main() {\n${body}\n}\nmain </dev/null 2>&1\n`;

/** Only looks. Prints one "name=value" per line. */
export const checkScript = (t: Target) => wrap(t, `
cd "$P" 2>/dev/null || { echo "folder=no"; return 0; }
echo "folder=yes"; [ -w "$P" ] && [ -w "$(dirname "$P")" ] && echo "write=yes"
[ -f package.json ] && grep -q '"next"' package.json && echo "next=yes"
echo "node=$(node -v 2>/dev/null)"
if [ -d .git ]; then
  W=$(git rev-parse HEAD 2>&1) && { echo "git=yes"; echo "commit=$W"; echo "branch=$(git symbolic-ref --short -q HEAD)"; echo "date=$(git log -1 --format=%cI)"; } || echo "giterror=$(echo "$W" | head -1)"
  case "$(git remote get-url origin 2>/dev/null | sed 's/\\.git$//' | tr A-Z a-z)" in *[/:]"$(echo "$REPO" | tr A-Z a-z)") echo "repo=yes";; esac
  echo "edited=$(git status --porcelain --untracked-files=no 2>/dev/null | cut -c4- | grep -vE '^(package-lock\\.json|next-env\\.d\\.ts)$' | head -5 | tr '\\n' ' ')"
fi
echo "apps=$(apps | tr '\\n' ' ')"
echo "freemb=$(df -Pm "$P" | awk 'NR==2{print $4}')"`);

/**
 * Builds the new version in a folder next to the website, and only then swaps it in.
 * If the website does not open afterwards, the old version is put back.
 */
export const deployScript = (t: Target) => wrap(t, `
trap '' HUP PIPE
say() { echo "@step $*"; }
fail() { echo "@fail $*"; exit 1; }
cd "$P" || fail "The folder $P does not exist on the server"
[ -d .git ] || fail "The folder $P is not a copy of the GitHub repository"
W="$(dirname "$P")/.rankpilot-$(basename "$P")"; OLDV="$W-old"; LOCK="$P/.git/rankpilot.lock"
find "$LOCK" -maxdepth 0 -mmin +60 -exec rmdir {} \\; 2>/dev/null
mkdir "$LOCK" 2>/dev/null || fail "Another deployment is running on the server"
trap 'rm -rf "$W"; rmdir "$LOCK" 2>/dev/null' EXIT
say "Getting the newest code from GitHub"
git checkout -q -- package-lock.json next-env.d.ts 2>/dev/null; git checkout -q -- package-lock.json 2>/dev/null
EDITED=$(git status --porcelain --untracked-files=no | cut -c4- | head -5 | tr '\\n' ' ')
[ -z "$EDITED" ] || fail "Files were changed by hand on the server and would be lost: $EDITED"
CUR=$(git symbolic-ref --short -q HEAD); [ "$CUR" = "$B" ] || fail "The server uses the branch \${CUR:-none}, but RankPilot works on $B. Choose the same branch for both"
OLD=$(git rev-parse HEAD)
git fetch -q origin "+refs/heads/$B:refs/remotes/origin/$B" || fail "The server could not get the code from GitHub"
NEW=$(git rev-parse "refs/remotes/origin/$B"); echo "@from $OLD"; echo "@to $NEW"
[ "$OLD" = "$NEW" ] && { echo "@same"; exit 0; }
git merge-base --is-ancestor "$OLD" "$NEW" || fail "The server has changes that are not on GitHub. Push them to $B first"
SERVICES=""; [ -n "$CMD" ] || { SERVICES=$(apps); [ -n "$SERVICES" ] || fail "No pm2 app runs from $P. Enter the command that restarts the website"; }
restart() { if [ -n "$CMD" ]; then bash -c "$CMD"; else printf '%s\\n' "$SERVICES" | while IFS= read -r a; do pm2 restart "$a" >/dev/null || exit 1; done; fi; }
code() { curl -s -L -o /dev/null -w '%{http_code}' --max-time 20 "$URL"; }
say "Copying the code to a separate folder"
rm -rf "$W" "$OLDV"; git clone -q --shared --no-checkout "$P" "$W" && git -C "$W" checkout -q --detach "$NEW" || fail "The new code could not be copied"
for f in .env .env.local .env.production .env.production.local; do [ -f "$P/$f" ] && [ ! -e "$W/$f" ] && cp -p "$P/$f" "$W/$f"; done
DEPS=no; LOCKS="package.json package-lock.json pnpm-lock.yaml yarn.lock"
if [ -d node_modules ] && git diff --quiet "$OLD" "$NEW" -- $LOCKS; then cp -al node_modules "$W/node_modules" 2>/dev/null || { rm -rf "$W/node_modules"; cp -a node_modules "$W/node_modules"; }
else DEPS=yes; say "Installing packages"; ( cd "$W" && unset NODE_ENV && if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; elif [ -f yarn.lock ]; then yarn install --frozen-lockfile; elif [ -f package-lock.json ]; then npm ci --include=dev --no-audit --no-fund; else npm install --include=dev --no-audit --no-fund; fi ) >"$W.log" 2>&1 || { tail -n 25 "$W.log"; rm -f "$W.log"; fail "The packages could not be installed. The website was not touched"; }; fi
say "Building the website. The old version stays online"
( cd "$W" && unset NODE_ENV && nice -n 10 npm run build ) >"$W.log" 2>&1 || { tail -n 25 "$W.log"; rm -f "$W.log"; fail "The new version could not be built. The website was not touched"; }
rm -f "$W.log"
[ -f "$W/.next/BUILD_ID" ] || fail "The build made no Next.js website. The website was not touched"
[ ! -d "$W/.next/standalone" ] || fail "This website uses the standalone mode of Next.js, which is not supported yet. The website was not touched"
BEFORE=$(code)
say "Switching to the new version"
mkdir -p "$OLDV"
back() { git reset -q --keep "$OLD"; if [ -d "$OLDV/.next" ]; then rm -rf .next; mv "$OLDV/.next" .next; fi; if [ -d "$OLDV/node_modules" ]; then rm -rf node_modules; mv "$OLDV/node_modules" node_modules; fi; rm -rf "$OLDV"; }
git merge -q --ff-only "$NEW" || fail "The new code could not be put in place. The website was not touched"
OK=yes
if [ -d .next ]; then mv .next "$OLDV/.next" || OK=no; fi
[ $OK = yes ] && { mv "$W/.next" .next || OK=no; }
if [ $OK = yes ] && [ $DEPS = yes ]; then { [ ! -d node_modules ] || mv node_modules "$OLDV/node_modules"; } && mv "$W/node_modules" node_modules || OK=no; fi
[ $OK = yes ] || { back; fail "The new version could not be put in place. The old one is back"; }
say "Restarting the website"
if restart; then
  say "Checking that the website opens"
  for i in 1 2 3 4 5 6 7 8; do sleep \${PAUSE:-4}; NOW=$(code); [ "$NOW" = 200 ] && break; done
  if [ "$NOW" = 200 ] || { [ "$BEFORE" != 200 ] && [ "$NOW" = "$BEFORE" ]; }; then rm -rf "$OLDV"; echo "@done"; exit 0; fi
  WHY="The website answered with $NOW after the change"
else WHY="The website could not be restarted"; fi
say "Putting the old version back"
back; restart; sleep \${PAUSE:-4}
fail "$WHY. The old version is back, and the website answers with $(code)"`);

export interface DeployResult { ok: boolean; same: boolean; from: string | null; to: string | null; problem: string | null; log: string[] }
/** Reads what the script printed. Without a clear end the connection was lost, which is not a success. */
export function readDeploy(text: string): DeployResult {
  const lines = text.split(/\r?\n/), after = (k: string) => lines.find((l) => l.startsWith(`@${k} `))?.slice(k.length + 2) ?? null;
  const same = lines.includes("@same"), ok = same || lines.includes("@done");
  return { ok, same, from: after("from"), to: after("to"), problem: ok ? null : after("fail") ?? "The connection to the server was lost before the end. Press Deploy now to try again", log: lines.filter((l) => l.trim() && !/^@(from|to|same|done|fail)\b/.test(l)).map((l) => l.replace(/^@step /, "").slice(0, 400)).slice(-60) };
}
export const readCheck = (text: string) => Object.fromEntries(text.split(/\r?\n/).flatMap((l) => { const m = /^(\w+)=(.*)$/.exec(l); return m ? [[m[1], m[2].trim()]] : []; })) as Record<string, string>;
