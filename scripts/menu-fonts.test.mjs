// The menu's fonts ship with it: it asks no outside server for anything before its first paint.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ui = fileURLToPath(new URL("../src/ui/", import.meta.url));
const styles = join(ui, "styles");
const sheets = [join(ui, "entry", "style.css"), ...readdirSync(styles).map((name) => join(styles, name))];

test("the menu's page and styles name no outside address", () => {
    for (const file of [join(ui, "entry", "index.html"), ...sheets])
        assert.doesNotMatch(
            readFileSync(file, "utf8"),
            /(?:url\(\s*["']?|@import\s+["']|(?:href|src)=["'])(?:https?:)?\/\//,
            file
        );
});

test("every font a stylesheet names is there, with its family's license", () => {
    let fonts = 0;
    for (const sheet of sheets)
        for (const [, url] of readFileSync(sheet, "utf8").matchAll(/url\("([^"]+\.woff2)"\)/g)) {
            const file = resolve(dirname(sheet), url);
            assert.ok(existsSync(file), `${url} in ${sheet}`);
            assert.ok(existsSync(join(dirname(file), "OFL.txt")), `license next to ${url}`);
            fonts++;
        }
    assert.ok(fonts > 0, "the menu names its fonts");
});

let server;
before(async () => {
    const { createWebServer, startServer } = require("../src/modules/server/webServer");
    server = await startServer(createWebServer({ enableUI: true }), 0);
});
after(() => new Promise((done) => server.close(done)));

test("the server sends a font as a font", async () => {
    const res = await fetch(
        `http://127.0.0.1:${server.address().port}/assets/fonts/fira-sans/fira-sans-400-latin.woff2`
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "font/woff2");
});
