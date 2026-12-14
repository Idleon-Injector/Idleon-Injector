// The Game update watch keeps each version of the game's code as a workflow artifact named game-code-v<version>-<id>
// (never committed), so the next update has the old code to compare with. Artifacts expire after 90 days; the watch
// keeps the current code again once its copy is gone, so the code of the version before an update is always there.
//
//   node scripts/game-update/kept-code.mjs <code name> <folder>   (in the workflow; GH_TOKEN, GITHUB_REPOSITORY set)
//
// Writes keep=true to GITHUB_OUTPUT when no artifact holds this code yet. When ISSUE is set (the watch opened an issue),
// downloads the newest other kept code into the folder and writes old=<its file>.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Whether this code still needs keeping, and the newest other kept code (the version before), or null.
export function pickKept(artifacts, code) {
    const kept = artifacts
        .filter((a) => a.name.startsWith("game-code-") && !a.expired)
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
        ".artifacts[] | {name, expired, created_at, run: .workflow_run.id}"
    )
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    const { keep, previous } = pickKept(artifacts, code);
    const out = [`keep=${keep}`];
    if (process.env.ISSUE && previous) {
        gh("run", "download", String(previous.run), "-R", repo, "-n", previous.name, "-D", dir);
        out.push(`old=${path.join(dir, `${previous.name}.js`)}`);
    }
    console.log(`${code}: ${keep ? "not kept yet" : "kept"}; code before it: ${previous?.name ?? "none kept"}`);
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${out.join("\n")}\n`);
}
