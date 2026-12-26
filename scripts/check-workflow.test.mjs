// The Check workflow runs npm run check in parts: together they must be all of it, or a check stops running unseen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const { scripts } = JSON.parse(read("package.json"));
const workflow = read(".github/workflows/check.yml");

test("the parts GitHub checks are the whole of npm run check", () => {
    assert.equal(scripts.check, "npm run check:code && npm test");
    assert.match(workflow, /run: npm run check:code\n/);
    const parts = JSON.parse(workflow.match(/part: (\[.*\])/)[1]);
    const [, total, files] = workflow.match(/run: node --test --test-shard=\$\{\{ matrix\.part \}\}\/(\d+) (.*)/);
    assert.deepEqual(
        parts,
        Array.from({ length: Number(total) }, (_, i) => i + 1)
    );
    assert.equal(`node --test ${files}`, scripts.test);
});
