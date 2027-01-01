import { api } from "./net.ts";
import { getSetting } from "./settings.ts";

/** Requests that change something are never repeated automatically. */
export async function gh<T>(path: string, method = "GET", body?: unknown, as?: string): Promise<T> {
  const token = as ?? (await getSetting("githubToken"));
  if (!token) throw new Error("Connect GitHub in Settings > SEO Tools first");
  return api<T>("GitHub", `https://api.github.com${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "RankPilot" } }, method === "GET" ? 2 : 0);
}

export async function listRepos() {
  const r = await gh<{ full_name: string; default_branch: string; homepage: string | null }[]>("/user/repos?per_page=100&sort=pushed");
  return r.map((x) => ({ name: x.full_name, branch: x.default_branch, homepage: x.homepage }));
}

/** Branches with their last change, newest first. RankPilot's own fix branches are left out. */
export async function listBranches(repo: string) {
  const [owner, name] = repo.split("/");
  const r = await gh<{ data?: { repository: { defaultBranchRef: { name: string } | null; refs: { nodes: { name: string; target: { committedDate?: string; messageHeadline?: string } }[] } } | null }; errors?: { message: string }[] }>("/graphql", "POST", {
    query: `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { defaultBranchRef { name } refs(refPrefix: "refs/heads/", first: 100, orderBy: { field: TAG_COMMIT_DATE, direction: DESC }) { nodes { name target { ... on Commit { committedDate messageHeadline } } } } } }`, variables: { owner, name },
  });
  if (!r.data?.repository) throw new Error(`GitHub: ${r.errors?.[0]?.message ?? "the repository could not be read"}`);
  const { refs, defaultBranchRef } = r.data.repository;
  return refs.nodes.filter((b) => b.target.committedDate && !b.name.startsWith("rankpilot/"))
    .map((b) => ({ name: b.name, date: b.target.committedDate!, message: b.target.messageHeadline ?? "", isDefault: b.name === defaultBranchRef?.name }))
    .sort((a, b) => b.date.localeCompare(a.date) || Number(b.isDefault) - Number(a.isDefault)).map((b, i) => ({ ...b, latest: i === 0 }));
}

/** Confirms the repository can be read and works out its framework. */
export async function inspectRepo(repo: string, branch?: string | null) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Repository must look like owner/name");
  const info = await gh<{ default_branch: string }>(`/repos/${repo}`);
  const ref = branch || info.default_branch;
  const files = (await gh<{ name: string }[]>(`/repos/${repo}/contents?ref=${encodeURIComponent(ref)}`)).map((f) => f.name);
  const read = async (f: string) => {
    const r = await gh<{ content: string }>(`/repos/${repo}/contents/${f}?ref=${encodeURIComponent(ref)}`);
    return JSON.parse(Buffer.from(r.content, "base64").toString("utf8"));
  };
  let framework = "Unknown";
  if (files.includes("package.json")) {
    const p = await read("package.json");
    const deps = { ...p.dependencies, ...p.devDependencies };
    framework = [["next", "Next.js"], ["nuxt", "Nuxt"], ["astro", "Astro"], ["gatsby", "Gatsby"], ["@remix-run/react", "Remix"], ["@sveltejs/kit", "SvelteKit"], ["@angular/core", "Angular"], ["react", "React"], ["vue", "Vue"], ["express", "Express"]].find(([d]) => deps[d])?.[1] ?? "Node.js";
  }
  if (files.includes("composer.json")) framework = (await read("composer.json")).require?.["laravel/framework"] ? "Laravel" : "PHP";
  else if (files.includes("manage.py")) framework = "Django";
  else if (framework === "Unknown" && files.includes("index.php")) framework = "PHP";
  else if (framework === "Unknown" && files.includes("index.html")) framework = "Static HTML";
  return { branch: ref, framework };
}
