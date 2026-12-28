// The docs' links to files in the repo go somewhere: a file moved or removed takes its links with it.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const docs = [...readdirSync(root), ...readdirSync(join(root, "docs")).map((name) => `docs/${name}`)].filter((name) =>
    name.endsWith(".md")
);

test("every link in the docs to a repo file finds it", () => {
    const broken = docs.flatMap((doc) =>
        [...readFileSync(join(root, doc), "utf8").matchAll(/(?:\]\(|src=")([^)"\s]+)[)"]/g)]
            .map(([, target]) => target)
            .filter((target) => !/^(https?:|mailto:|#)/.test(target))
            .filter((target) => !existsSync(join(root, dirname(doc), decodeURIComponent(target.split("#")[0]))))
            .map((target) => `${doc}: ${target}`)
    );
    assert.deepEqual(broken, []);
});
