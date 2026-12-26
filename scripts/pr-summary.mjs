/**
 * The PR summary comment, made in two stages so a fork's code never runs next to a write token.
 *
 *   node scripts/pr-summary.mjs collect [--base REF] [--out DIR] [--shots]
 *       Stage 1 (the summary job in check.yml: the PR's code, a read-only token). Compares HEAD with its merge base
 *       with REF (default HEAD^1, which is master in a pull_request merge commit) and writes DIR/summary.json: the
 *       pages, hooks and game names the PR touches. --shots also screenshots the touched pages into DIR/shots and
 *       adds the layout rules they break (DESIGN.md's Page standards, page-shots/layout.mjs and boxes.mjs). A PR that
 *       changes a shared piece of the menu has every page measured, since the break can be on any. PR_NUMBER and
 *       HEAD_SHA name the PR.
 *   node scripts/pr-summary.mjs gate DIR
 *       Stage 1, after the artifacts are uploaded: fails when a touched page breaks a layout rule, naming each break.
 *   node scripts/pr-summary.mjs post DIR
 *       Stage 2 (pr-summary.yml: master's code, can comment). DIR/summary.json is untrusted: it is size-capped,
 *       validated and matched against the workflow run that made it. The kind and rules come from the API, not from
 *       the artifact. Posts the comment, or updates the one it posted before.
 */

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { collectNames } from "./game-names.mjs";
import { checkPr, githubApi, readCorePaths } from "./pr-rules.mjs";
import { errorsOf } from "./page-shots/report.mjs";
import { parseReleaseLine } from "./release-notes.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export const MARKER = "<!-- pr-summary -->";
export const LIMITS = { bytes: 64 * 1024, pages: 100, hooks: 200, names: 300, layout: 50, line: 300 };
const CHANGES = ["new", "changed", "removed"];
const ID = /^(?=.{1,300}$)[\w.$-]+(?:, ?[\w.$-]+)*$/;
const MEMBER = /^[\w$]{0,80}$/;
const NAME = /^[a-z]+:[\w.$]{1,120}$/;
const HOOKS = "src/cheats/hooks/";

// `git diff --name-status -z` -> [{ path, status, previousPath }], with the API's status words.
export function parseNameStatus(z) {
    const words = { A: "added", M: "modified", D: "removed", R: "renamed", C: "copied", T: "changed" };
    const parts = z.split("\0").filter(Boolean);
    const files = [];
    for (let i = 0; i < parts.length; ) {
        const letter = parts[i++][0];
        const [previousPath, file] = "RC".includes(letter) ? [parts[i++], parts[i++]] : [undefined, parts[i++]];
        files.push({ path: file, status: words[letter] ?? "modified", previousPath });
    }
    return files;
}

// src/ui/pages/<world>/<page>/... -> "src/ui/pages/<world>/<page>".
export const pageFolder = (p) => p?.match(/^(src\/ui\/pages\/[^/]+\/[^/]+)\//)?.[1] ?? null;

// A shared piece of the menu: a component or a style no page owns.
export const isSharedUi = (p) => /^src\/ui\/(?!pages\/|vendor\/|config\/|assets\/).+\.(js|css)$/.test(p ?? "");

// The text of each define<Kind>( call, up to the next one. ponytail: an id that isn't a string literal isn't seen.
const calls = (text, fn) => text.split(new RegExp(`\\b${fn}\\(`)).slice(1);
// A hook's id can list several cheats: "w4.labpx, w2.sigilspeed". A hooked property can be an index: property: 2.
const idOf = (chunk) => chunk.match(/\bid\s*:\s*["'`]([^"'`\n]+)["'`]/)?.[1];
const memberOf = (chunk) =>
    chunk
        .match(/\b(?:method|property)\s*:\s*(?:["'`]([\w$]+)["'`]|(\d+)\b)/)
        ?.slice(1)
        .find(Boolean);

export const pageIds = (text) =>
    calls(text, "definePage")
        .map(idOf)
        .filter((id) => ID.test(id ?? ""));

// The defineHook calls in a file, keyed by id and the game method or property they hook.
export function hookEntries(text) {
    const seen = new Map();
    return calls(text ?? "", "defineHook")
        .map((chunk) => ({ id: idOf(chunk), on: memberOf(chunk) ?? "", chunk }))
        .filter((h) => ID.test(h.id ?? ""))
        .map((h) => {
            const key = `${h.id} ${h.on}`;
            seen.set(key, (seen.get(key) ?? 0) + 1);
            return { ...h, key: `${key} ${seen.get(key)}` };
        });
}

// The hooks a file adds, changes or removes between two versions (null: the file doesn't exist there).
export function hookChanges(before, after) {
    const old = new Map(hookEntries(before).map((h) => [h.key, h]));
    const changes = [];
    for (const h of hookEntries(after)) {
        const was = old.get(h.key);
        old.delete(h.key);
        if (!was || was.chunk !== h.chunk) changes.push({ id: h.id, on: h.on, change: was ? "changed" : "new" });
    }
    for (const h of old.values()) changes.push({ id: h.id, on: h.on, change: "removed" });
    return changes;
}

/**
 * What stage 1 hands to stage 2. head(p)/base(p): a file's text in the PR or on master, null when missing;
 * pageTexts(folder): the PR's .js texts in a page folder; names*: collectNames() maps of each side.
 */
export function summaryData({ pr, headSha, files, head, base, pageTexts, namesHead, namesBase }) {
    const folders = [
        ...new Set(files.flatMap((f) => [pageFolder(f.path), pageFolder(f.previousPath)]).filter(Boolean)),
    ];
    const pages = [...new Set(folders.flatMap((folder) => pageTexts(folder).flatMap(pageIds)))].sort();
    const hooks = files
        .filter((f) => (f.path.startsWith(HOOKS) || f.previousPath?.startsWith(HOOKS)) && f.path.endsWith(".js"))
        .flatMap((f) => hookChanges(base(f.previousPath ?? f.path), head(f.path)));
    const names = [...namesHead.keys()].filter((n) => !namesBase.has(n)).sort();
    return {
        data: {
            pr,
            headSha,
            pages: pages.slice(0, LIMITS.pages),
            hooks: hooks.slice(0, LIMITS.hooks),
            names: names.slice(0, LIMITS.names),
            shared: files.some((f) => isSharedUi(f.path) || isSharedUi(f.previousPath)),
        },
    };
}

const need = (ok, message) => {
    if (!ok) throw new Error(`Refused the summary artifact: ${message}`);
};

// Stage 2's reading of summary.json: only these fields, in these shapes, for this run.
export function validateSummary(text, run) {
    need(Buffer.byteLength(text) <= LIMITS.bytes, `it is over ${LIMITS.bytes} bytes`);
    let d;
    try {
        d = JSON.parse(text);
    } catch {
        need(false, "it isn't JSON");
    }
    const list = (v, max, ok) => Array.isArray(v) && v.length <= max && v.every(ok);
    need(d !== null && typeof d === "object", "it isn't an object");
    need(Number.isSafeInteger(d.pr) && d.pr > 0, "pr isn't a PR number");
    need(d.headSha === run.head_sha, `headSha isn't the run's commit ${run.head_sha}`);
    need(
        !run.pull_requests?.length || run.pull_requests.some((p) => p.number === d.pr),
        `PR #${d.pr} isn't the run's PR`
    );
    need(
        list(d.pages, LIMITS.pages, (p) => typeof p === "string" && ID.test(p)),
        "pages isn't a list of page ids"
    );
    need(
        list(d.hooks, LIMITS.hooks, (h) => h && ID.test(h.id) && MEMBER.test(h.on) && CHANGES.includes(h.change)),
        "hooks isn't a list of hooks"
    );
    need(
        list(d.names, LIMITS.names, (n) => typeof n === "string" && NAME.test(n)),
        "names isn't a list of game names"
    );
    // A break carries the page's own words (a row's name), so it shows only in a code span, its backticks taken out.
    need(
        d.layout === undefined ||
            d.layout === null ||
            list(d.layout, LIMITS.layout, (b) => typeof b === "string" && b.length <= LIMITS.line && !/[\r\n]/.test(b)),
        "layout isn't a list of layout breaks"
    );
    return {
        pr: d.pr,
        headSha: d.headSha,
        pages: [...d.pages],
        hooks: d.hooks.map(({ id, on, change }) => ({ id, on, change })),
        names: [...d.names],
        shared: d.shared === true,
        layout: d.layout ? d.layout.map((b) => b.replace(/`/g, "'")) : null,
    };
}

/**
 * The layout breaks in a page-shots report.json (DESIGN.md's Page standards, page-shots/layout.mjs), each after its
 * shot's name: every layout rule broken, said once when it holds at rest and with the controls showing, every box too
 * wide for the window, and every error of the page, since one that failed shows nothing to measure.
 */
export function layoutOf(report) {
    const breaks = (report.shots ?? []).flatMap((shot) => {
        const rules = (shot.layout ?? []).map((b) => b.replace(/ \((at rest|controls showing)\)$/, ""));
        const wide = (shot.overflow?.boxes ?? []).map(({ box, by }) => `${box} is ${by}px too wide for the window`);
        const failed = errorsOf(shot).map((error) => `error: ${error.replace(/\s+/g, " ")}`);
        return [...new Set([...failed, ...rules, ...wide])].map((b) => `${shot.name}: ${b}`);
    });
    return breaks.slice(0, LIMITS.layout).map((b) => b.slice(0, LIMITS.line));
}

// The PR the artifact names must be the one the run was for: same head commit, from the same repository.
export const samePr = (pr, run) =>
    Boolean(pr) && pr.head.sha === run.head_sha && pr.head.repo?.full_name === run.head_repository?.full_name;

const SHOWN = 20;
const items = (values, format = (v) => `\`${v}\``) =>
    values.length
        ? values.slice(0, SHOWN).map(format).join(", ") +
          (values.length > SHOWN ? ` and ${values.length - SHOWN} more` : "")
        : "none";

// The PR's release line, in a code span (the PR's own words), or a gentle note: a missing line never fails a check.
function releaseLine({ line, kind, problem }) {
    if (!line) return "- Release line: none yet (see the PR template).";
    const shown = `\`${line.slice(0, LIMITS.line).replace(/`/g, "'")}\``;
    return kind ? `- Release line (${kind}): ${shown}.` : `- Release line: ${shown}, but ${problem}.`;
}

export function renderComment({ data, rules, check, runUrl, shotsUrl, release = {} }) {
    const ruleLines = rules.problems.length
        ? ["- PR rules: not met.", ...rules.problems.map((p) => `  - ${p}`)]
        : ["- PR rules: met."];
    const checkWord = { success: "passed", failure: "failed", cancelled: "cancelled" }[check] ?? "didn't finish";
    const lines = [
        MARKER,
        "### PR summary",
        "",
        releaseLine(release),
        `- Kind: ${rules.kind}.`,
        ...ruleLines,
        `- The check: ${checkWord}.`,
        `- Pages it touches: ${items(data.pages)}.`,
        `- Hooks it adds, changes or removes: ${items(data.hooks, (h) => `\`${h.id}\`${h.on ? ` on \`${h.on}\`` : ""} (${h.change})`)}.`,
        `- Game names it newly uses: ${items(data.names)}.`,
    ];
    if (data.pages.length || data.shared) {
        const layout = data.layout;
        const where = data.shared ? "every page (it changes a shared piece)" : "the touched pages";
        const count = `${layout?.length === LIMITS.layout ? "at least " : ""}${layout?.length}`;
        if (!layout) lines.push(`- Layout of ${where}: not measured, see the run.`);
        else if (!layout.length) lines.push(`- Layout of ${where}: follows the page standards.`);
        else
            lines.push(
                `- Layout of ${where}: ${count} break${layout.length === 1 ? "" : "s"} of the page standards:`,
                ...layout.map((b) => `  - \`${b}\``)
            );
    }
    if (data.pages.length)
        lines.push(
            shotsUrl
                ? `- Screenshots of the touched pages: [page-shots](${shotsUrl}) (a zip; GitHub asks you to sign in).`
                : "- Screenshots of the touched pages: none were made, see the run."
        );
    lines.push("", `For commit ${data.headSha.slice(0, 7)}, from [this run](${runUrl}).`);
    return lines.join("\n");
}

/**
 * Stage 2. run: the workflow_run event's run. Throws on a bad artifact; returns { posted: false, reason } when the
 * artifact is fine but its PR has moved on (a newer run will post) or doesn't match the run.
 */
export async function post({ dir, run, repo, github, core }) {
    const file = path.join(dir, "summary.json");
    need(fs.existsSync(file), "summary.json is missing");
    need(fs.statSync(file).size <= LIMITS.bytes, `it is over ${LIMITS.bytes} bytes`);
    const data = validateSummary(fs.readFileSync(file, "utf8"), run);
    const pr = await github.pull(data.pr);
    if (!samePr(pr, run)) return { posted: false, reason: `PR #${data.pr} isn't at the run's commit ${run.head_sha}` };
    const rules = await checkPr({
        files: await github.files(pr.number),
        body: pr.body,
        core,
        issue: github.issue,
    });
    const check = (await github.runJobs(run.id)).find((j) => j.name === "check")?.conclusion;
    const shots = data.pages.length ? (await github.runArtifacts(run.id)).find((a) => a.name === "page-shots") : null;
    const shotsUrl = shots && `https://github.com/${repo}/actions/runs/${run.id}/artifacts/${shots.id}`;
    const release = parseReleaseLine(pr.body);
    const body = renderComment({ data, rules, check, runUrl: run.html_url, shotsUrl, release });
    const mine = (await github.comments(pr.number)).find(
        (c) => c.user?.login === "github-actions[bot]" && c.body?.startsWith(MARKER)
    );
    if (mine) await github.updateComment(mine.id, body);
    else await github.addComment(pr.number, body);
    return { posted: true, body };
}

/**
 * Stage 1's verdict on the layout of the touched pages, or of every page when a shared piece changed (summary.json's
 * pages, shared and layout): it passes with nothing touched or a measure without breaks, and fails on a break or when
 * pages went unmeasured (the shots didn't finish).
 */
export function layoutGate({ pages = [], shared = false, layout = null }) {
    if (!pages.length && !shared) return { pass: true, message: "No page touched, so no layout to check." };
    const which = shared ? "The pages" : "The touched pages";
    if (!layout) return { pass: false, message: `${which}' layout wasn't measured: the page shots didn't finish.` };
    if (layout.length)
        return {
            pass: false,
            message: `${which} break the page standards' layout rules (DESIGN.md):\n${layout.join("\n")}`,
        };
    return { pass: true, message: `${which} follow the layout rules.` };
}

/**
 * The shots one window width has and another hasn't, from every part's shot names ("800/world-1/anvil"): a page has the
 * same tabs at each width, so one that is missing went unmeasured.
 */
export function missingShots(names) {
    const split = names.map((name) => [name.slice(0, name.indexOf("/")), name.slice(name.indexOf("/") + 1)]);
    const widths = [...new Set(split.map(([width]) => width))];
    const has = new Set(names);
    return [...new Set(split.map(([, shot]) => shot))].flatMap((shot) =>
        widths.map((width) => `${width}/${shot}`).filter((name) => !has.has(name))
    );
}

// The pages are measured in parts, a few browsers at a time; each takes the next part once it is done with one, so none
// is left with the slow pages. A browser waits for its page more than it computes, so there are more than cores.
const PARTS = 16;
const BROWSERS = 6;

async function collect({ base: baseRef, out, shots }) {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    const base = git("merge-base", baseRef, "HEAD").trim();
    const files = parseNameStatus(git("diff", "--name-status", "-z", "-M", base, "HEAD"));
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "pr-summary-base-"));
    git("worktree", "add", "--detach", baseDir, base);
    try {
        const read = (dir) => (p) =>
            p && fs.existsSync(path.join(dir, p)) ? fs.readFileSync(path.join(dir, p), "utf8") : null;
        const pageTexts = (folder) =>
            fs.existsSync(path.join(root, folder))
                ? fs
                      .readdirSync(path.join(root, folder), { recursive: true })
                      .filter((f) => f.endsWith(".js"))
                      .map((f) => fs.readFileSync(path.join(root, folder, f), "utf8"))
                : [];
        const { data } = summaryData({
            pr: Number(process.env.PR_NUMBER ?? 0),
            headSha: process.env.HEAD_SHA ?? git("rev-parse", "HEAD").trim(),
            files,
            head: read(root),
            base: read(baseDir),
            pageTexts,
            namesHead: collectNames(root),
            namesBase: collectNames(baseDir),
        });
        // The touched pages' shots, and the layout rules they break. A flagged run still leaves its report; one that
        // didn't finish leaves none, and the layout stays unmeasured (null).
        data.layout = null;
        if (shots && (data.pages.length || data.shared)) {
            const pages = data.pages.join(",");
            const options = data.shared ? ["--measure", `--pictures=${pages}`] : [`--pages=${pages}`];
            const layouts = [];
            const all = path.join(out, "shots");
            fs.rmSync(all, { recursive: true, force: true });
            // Five widths a page: no more parts than that.
            const parts = data.shared ? PARTS : Math.min(PARTS, data.pages.length * 5);
            const names = [];
            const next = Array.from({ length: parts }, (_, i) => i + 1);
            const browse = async () => {
                for (let part = next.shift(); part; part = next.shift()) {
                    const dir = path.join(out, "parts", String(part));
                    fs.rmSync(dir, { recursive: true, force: true });
                    const shoot = [path.join(root, "scripts/page-shots/shoot.mjs"), ...options];
                    shoot.push(`--part=${part}/${parts}`, `--out=${dir}`);
                    await new Promise((done) => {
                        spawn(process.execPath, shoot, { stdio: "inherit" }).on("exit", done).on("error", done);
                    });
                    const report = path.join(dir, "report.json");
                    const measured = fs.existsSync(report) ? JSON.parse(fs.readFileSync(report, "utf8")) : null;
                    layouts.push(measured && layoutOf(measured));
                    names.push(...(measured?.shots ?? []).map(({ name }) => name));
                    // One folder of pictures and reports to upload, as one run would leave it.
                    if (fs.existsSync(report)) fs.renameSync(report, path.join(dir, `report-${part}.json`));
                    if (fs.existsSync(dir)) fs.cpSync(dir, all, { recursive: true });
                }
            };
            await Promise.all(Array.from({ length: BROWSERS }, browse));
            // Two windows are measured on some pages only (800: FOLDING, 1280: PICTURED, shoot.mjs).
            const full = names.filter((name) => !/^(800|1280)\//.test(name));
            layouts.push(missingShots(full).map((name) => `${name}: not measured, other window widths have it`));
            data.layout = layouts.includes(null) ? null : layouts.flat().slice(0, LIMITS.layout);
        }
        fs.mkdirSync(out, { recursive: true });
        fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(data, null, 2));
        console.log(JSON.stringify(data, null, 2));
    } finally {
        git("worktree", "remove", "--force", baseDir);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const { values, positionals } = parseArgs({
        allowPositionals: true,
        options: {
            base: { type: "string", default: "HEAD^1" },
            out: { type: "string", default: path.join(root, ".scratch/pr-summary") },
            shots: { type: "boolean", default: false },
        },
    });
    const [command, dir] = positionals;
    if (command === "collect") await collect(values);
    else if (command === "gate") {
        const { pass, message } = layoutGate(JSON.parse(fs.readFileSync(path.join(dir, "summary.json"), "utf8")));
        (pass ? console.log : console.error)(message);
        if (!pass) process.exitCode = 1;
    } else if (command === "post") {
        const run = JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")).workflow_run;
        const repo = process.env.GITHUB_REPOSITORY;
        const result = await post({
            dir,
            run,
            repo,
            github: githubApi({ token: process.env.GITHUB_TOKEN, repo }),
            core: readCorePaths(),
        });
        console.log(result.posted ? result.body : `Not posting: ${result.reason}`);
    } else {
        console.error(
            "usage: node scripts/pr-summary.mjs collect [--base REF] [--out DIR] [--shots] | gate DIR | post DIR"
        );
        process.exitCode = 2;
    }
}
