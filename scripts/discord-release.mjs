/**
 * Posts a published GitHub release to Discord (#injector-updates) through the DISCORD_RELEASE_WEBHOOK secret.
 *
 *   node scripts/discord-release.mjs <tag>
 *
 * Without the secret it only prints a notice, so a missing webhook never fails a release.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { UNDER_THE_HOOD } from "./release-notes.mjs";

const DESCRIPTION_LIMIT = 4096; // Discord's limit for an embed description
const MESSAGE_LIMIT = 6000; // and for all of a message's embeds together

// The bullet lines under each heading of notes from scripts/release-notes.mjs, or null for notes written another way.
function sections(body) {
    const found = {};
    let current = null;
    let prose = false;
    for (const line of (body || "").split(/\r?\n/)) {
        const heading = line.match(/^#{1,6}\s+(.+?)\s*$/)?.[1] ?? line.match(/^<summary>(.+)<\/summary>$/)?.[1];
        if (heading) current = found[heading] = [];
        else if (line.trim() === "</details>") current = null;
        else if (current && /^[-*]\s+/.test(line)) current.push(line.replace(/^[-*]\s+/, ""));
        // Anything else under a heading but the generator's own lines (its folded block, its thanks) is prose.
        else if (current && line.trim() && !/^<\/?\w+>$/.test(line.trim()) && !/^Thanks to .+\.$/.test(line))
            prose = true;
    }
    // Generated notes give each of their headings at least one line and nothing else; a heading over prose ("## New"
    // and a paragraph, with bullets or without) is notes written by hand, posted whole.
    const known = ["New", "Improved", "Fixed", UNDER_THE_HOOD].filter((h) => h in found);
    return !prose && known.length && known.every((h) => found[h].length) ? found : null;
}

const count = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : "");

/** Text cut to `limit` characters, ending in a link to the full notes when it was cut. */
const fit = (text, limit, url) => {
    if (text.length <= limit) return text;
    const more = `\n\n... [Read the full notes](${url})`;
    return text.slice(0, limit - more.length) + more;
};

/**
 * The webhook body for a release, with nobody pinged: every New line without its PR numbers, then "Plus N
 * improvements and M fixes", then a link to the full notes. Notes written another way are posted whole. A written
 * intro above generated notes (3.0's) gets an embed of its own on top, so both fit Discord's limits.
 */
export function releaseMessage({ name, tagName, url, body }) {
    const found = sections(body);
    const title = (name || tagName).slice(0, 256);
    let notes;
    let intro = "";
    if (found) {
        const news = (found.New ?? []).map((line) => `- ${line.replace(/\s*\(#\d+(?:,\s*#\d+)*\)$/, "")}`);
        const more = [
            count(found.Improved?.length, "improvement", "improvements"),
            count(found.Fixed?.length, "fix", "fixes"),
        ].filter(Boolean);
        const plus = more.length ? `${news.length ? "Plus " : ""}${more.join(" and ")}.` : "";
        intro = fit((body || "").split(/^(?:#{1,6}\s|<details>|<summary>)/m)[0].trim(), DESCRIPTION_LIMIT, url);
        notes = [news.join("\n"), plus, `[Full notes on GitHub](${url})`].filter(Boolean).join("\n\n");
    } else {
        // Headings become bold lines, as the old post's reduce_headings did, so long notes stay compact.
        notes = (body || "")
            .split(/\r?\n/)
            .map((line) => line.replace(/^#{1,6}\s+(.+)$/, "**$1**"))
            .join("\n")
            .trim();
    }
    // One message's embeds hold MESSAGE_LIMIT characters together (titles and footers count).
    notes = fit(notes, Math.min(DESCRIPTION_LIMIT, MESSAGE_LIMIT - title.length - intro.length - 9), url);
    const changelog = { description: notes || undefined, color: 2105893, footer: { text: "Changelog" } };
    return {
        allowed_mentions: { parse: [] },
        embeds: intro
            ? [{ title, url, description: intro, color: 2105893 }, changelog]
            : [{ title, url, ...changelog }],
    };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const tag = process.argv[2];
    const webhook = process.env.DISCORD_RELEASE_WEBHOOK;
    if (!webhook) {
        console.log(
            "::notice title=Not posted to Discord::The DISCORD_RELEASE_WEBHOOK secret isn't set, so this release wasn't posted to #injector-updates."
        );
        process.exit(0);
    }
    if (!tag) throw new Error("Usage: node scripts/discord-release.mjs <tag>");

    const args = ["release", "view", tag, "--json", "name,tagName,url,body"];
    if (process.env.GITHUB_REPOSITORY) args.push("--repo", process.env.GITHUB_REPOSITORY);
    const release = JSON.parse(execFileSync("gh", args, { encoding: "utf8" }));

    const res = await fetch(webhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(releaseMessage(release)),
    });
    // The webhook URL is a secret, so the error names only the status.
    if (!res.ok) throw new Error(`Discord refused the release post: ${res.status} ${await res.text()}`);
    console.log(`Posted ${release.tagName} to Discord.`);
}
