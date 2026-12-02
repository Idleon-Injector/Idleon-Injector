/**
 * Builds the release archives from an allowlist and writes SHA256SUMS for them.
 *
 *   node scripts/release.mjs pack <archive name>   archive the built binary, cheats.js and config.js into release/
 *   node scripts/release.mjs self-check <archive> unpack release/<archive> and run its binary with --self-check
 *   node scripts/release.mjs sums <dir>            write <dir>/SHA256SUMS for every release archive in <dir>
 *   node scripts/release.mjs guard                 fail if package.json's version already has a release or draft
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
// The updater's own list, so the archive names and the binary inside each can't drift from what it downloads.
const { RELEASE_ARCHIVES, CHECKSUMS_ASSET } = createRequire(import.meta.url)("../src/modules/autoUpdater.js");
export const ARCHIVES = Object.values(RELEASE_ARCHIVES).flat();
export { CHECKSUMS_ASSET };

// Windows' own tar (bsdtar) writes and reads zip; Git Bash's GNU tar on the PATH doesn't, and it's what the updater extracts with.
const tar = process.platform === "win32" ? join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
// GNU tar (Linux) can't write zip; there it takes zip/unzip, which only the tests need.
const zipViaTar = process.platform !== "linux";

/** The allowlist: exactly the files an archive holds, at its root. */
export function allowedFiles(archiveName) {
    const archive = ARCHIVES.find((entry) => entry.name === archiveName);
    if (!archive)
        throw new Error(`${archiveName} isn't a release archive (${ARCHIVES.map((a) => a.name).join(", ")}).`);
    // LICENSE: MIT asks for the notice to ship with every copy.
    return [archive.binary, "cheats.js", "config.js", "LICENSE"];
}

/** The file names inside an archive. */
export function listArchive(path) {
    const out =
        path.endsWith(".zip") && !zipViaTar
            ? execFileSync("unzip", ["-Z1", path], { encoding: "utf8" })
            : execFileSync(tar, ["-tf", path], { encoding: "utf8" });
    return out
        .split(/\r?\n/)
        .filter(Boolean)
        .map((name) => name.replace(/^\.\//, ""));
}

/** Throws unless the archive holds exactly its allowlist. */
export function checkArchive(path, archiveName) {
    const allowed = allowedFiles(archiveName);
    const names = listArchive(path);
    const extra = names.filter((name) => !allowed.includes(name));
    const missing = allowed.filter((name) => !names.includes(name));
    if (extra.length || missing.length) {
        throw new Error(
            `${archiveName} doesn't match its allowlist.` +
                (extra.length ? ` Not allowed: ${extra.join(", ")}.` : "") +
                (missing.length ? ` Missing: ${missing.join(", ")}.` : "")
        );
    }
}

/** Archives the allowlisted files from `srcDir` into `outDir/<archiveName>` and checks the result. */
export function pack(archiveName, srcDir, outDir) {
    const files = allowedFiles(archiveName);
    const missing = files.filter((file) => !fs.statSync(join(srcDir, file), { throwIfNoEntry: false })?.isFile());
    if (missing.length) throw new Error(`Can't pack ${archiveName}: ${missing.join(", ")} not built in ${srcDir}.`);

    fs.mkdirSync(outDir, { recursive: true });
    const out = join(outDir, archiveName);
    fs.rmSync(out, { force: true });
    // COPYFILE_DISABLE keeps macOS tar from adding ._ metadata files.
    const env = { ...process.env, COPYFILE_DISABLE: "1" };
    if (archiveName.endsWith(".zip") && !zipViaTar) {
        execFileSync("zip", ["-q", "-X", out, ...files], { cwd: srcDir, env });
    } else {
        execFileSync(tar, ["-a", "-cf", out, "-C", srcDir, ...files], { env });
    }
    checkArchive(out, archiveName);
    return out;
}

/**
 * Unpacks the archive into a new folder and runs its binary there with --self-check, so it loads the config, cheats.js
 * and the menu's files the way a player's first start does. Throws if it fails or takes more than a minute.
 */
export function selfCheck(path, archiveName) {
    const binary = allowedFiles(archiveName)[0];
    const dir = fs.mkdtempSync(join(tmpdir(), "idleon-self-check-"));
    try {
        if (path.endsWith(".zip") && !zipViaTar) execFileSync("unzip", ["-q", path, "-d", dir]);
        else execFileSync(tar, ["-xf", path, "-C", dir]);
        execFileSync(join(dir, binary), ["--self-check"], { cwd: dir, stdio: "inherit", timeout: 60_000 });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

/** `sha256sum` output for every release archive in `dir`; throws if one is missing. */
export function checksums(dir) {
    const missing = ARCHIVES.filter(({ name }) => !fs.existsSync(join(dir, name))).map(({ name }) => name);
    if (missing.length) throw new Error(`Not releasing without every platform: missing ${missing.join(", ")}.`);
    return ARCHIVES.map(({ name }) => {
        const hash = createHash("sha256")
            .update(fs.readFileSync(join(dir, name)))
            .digest("hex");
        return `${hash}  ${name}\n`;
    }).join("");
}

/**
 * Why `version` can't be built: it already has a release, draft or published. Builds aren't byte-for-byte
 * repeatable, so rebuilding a tested draft would ship files nobody tested. `releases` is the API's list.
 */
export function existingRelease(releases, version) {
    const release = releases.find((entry) => entry.tag_name === version);
    if (!release) return null;
    return `${version} already has a ${release.draft ? "draft release" : "release"}. Bump the version to build again.`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [command, arg] = process.argv.slice(2);
    if (command === "pack" && arg) {
        console.log(`Packed ${pack(arg, root, join(root, "release"))}: ${allowedFiles(arg).join(", ")}`);
    } else if (command === "self-check" && arg) {
        selfCheck(join(root, "release", arg), arg);
    } else if (command === "sums" && arg) {
        const text = checksums(arg);
        fs.writeFileSync(join(arg, CHECKSUMS_ASSET), text);
        process.stdout.write(text);
    } else if (command === "guard") {
        const { version } = createRequire(import.meta.url)("../package.json");
        // Drafts are listed only to a token that can push (GH_TOKEN with contents: write).
        const out = execFileSync(
            "gh",
            ["api", "--paginate", "repos/{owner}/{repo}/releases", "--jq", ".[] | {tag_name, draft}"],
            { cwd: root, encoding: "utf8" }
        );
        const problem = existingRelease(out.split("\n").filter(Boolean).map(JSON.parse), version);
        if (problem) {
            console.error(`::error::${problem}`);
            process.exit(1);
        }
        console.log(`${version} has no release yet.`);
    } else {
        console.error(
            "Usage: node scripts/release.mjs pack <archive name> | self-check <archive name> | sums <dir> | guard"
        );
        process.exit(1);
    }
}
