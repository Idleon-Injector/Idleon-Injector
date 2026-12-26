// The strip's copy of the menu's names and pictures (src/cheats/ui/stripPins.js) is what the menu shows now.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { PINS_PATH, stripPins } from "./strip-pins.mjs";

test("the strip's pins are the menu's names and pictures", async () => {
    assert.equal(
        fs.readFileSync(PINS_PATH, "utf8").replaceAll("\r\n", "\n"),
        await stripPins(),
        "run npm run config:generate"
    );
});
