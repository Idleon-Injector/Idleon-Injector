// The Game update watch keeps each version of the game's code as a workflow artifact named game-code-v<version>-<id>
// (never committed), so the next update has the old code to compare with. Artifacts expire after 90 days; the watch
// keeps the current code again once its copy is gone, so the code of the version before an update is always there.
//
//   node scripts/game-update/kept-code.mjs <code name> <folder>   (in the workflow; GH_TOKEN, GITHUB_REPOSITORY set)
//
// Writes keep=true to GITHUB_OUTPUT when no artifact holds this code yet and the run checks the live game (no SOURCE) on
// the default branch: a manual run on another URL or branch would keep a wrong base for the next report. When ISSUE is
// set (the watch opened an issue), downloads the newest other kept code into the folder and writes old=<its file>.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Whether this code still needs keeping, and the newest other kept code, or null: the version before, or for a hotfix
// the first code of the same version. Only copies from runs on this repo's default branch count, so a pull request
// (a fork's too) or a manual run on another branch can't plant the code a report compares with.
export function pickKept(artifacts, code, branch) {
    const kept = artifacts
        .filter((a) => a.name.startsWith("game-code-") && !a.expired && a.ownRepo && a.branch === branch)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return { keep: !kept.some((a) => a.name === code), previous: kept.find((a) => a.name !== code) ?? null };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const [code, dir] = process.argv.slice(2);
    const repo = process.env.GITHUB_REPOSITORY;
    const gh = (...args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 26 });
    // ponytail: reads every artifact of the repo (a few hundred today); filter by name on the server if that grows.
    const artifacts = gh(
        "api",
        "--paginate",
        `repos/${repo}/actions/artifacts?per_page=100`,
        "--jq",
        ".artifacts[] | {name, expired, created_at, run: .workflow_run.id, branch: .workflow_run.head_branch, ownRepo: (.workflow_run.head_repository_id == .workflow_run.repository_id)}"
    )
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    const branch = gh("api", `repos/${repo}`, "--jq", ".default_branch").trim();
    const { keep, previous } = pickKept(artifacts, code, branch);
    const live = !process.env.SOURCE && process.env.GITHUB_REF_NAME === branch;
    console.log(`${code}: ${keep ? "not kept yet" : "kept"}; code before it: ${previous?.name ?? "none kept"}`);
    // Written first, so a failed download doesn't also stop this code being kept.
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `keep=${keep && live}\n`);
    if (process.env.ISSUE && previous) {
        gh("run", "download", String(previous.run), "-R", repo, "-n", previous.name, "-D", dir);
        fs.appendFileSync(process.env.GITHUB_OUTPUT, `old=${path.join(dir, `${previous.name}.js`)}\n`);
    }
}
