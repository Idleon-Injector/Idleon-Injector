// The HP and MP text takes the maximums the bars just worked out; everything else in the game still works them out fresh.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { importRepo, loadGame } from "./known-bugs/index.mjs";

const { context, state } = await loadGame({ setupDone: false });
const { cheatConfig } = state;

let clock = 1e6;
performance.now = () => clock;

// The game: the maximums, the text that is drawn in each frame, and the bars that ask every 100 ms.
const worked = { HP: 0, MP: 0 };
let max = { HP: 4210, MP: 812 };
let broken = false;
let healed = 0;
class Stats {
    static _customBlock_PlayerHPmax() {
        worked.HP++;
        if (broken) throw new Error("no player yet");
        return max.HP;
    }
    static _customBlock_PlayerMPmax(...other) {
        worked.MP++;
        return other.length ? "of another player" : max.MP;
    }
}
let shown = "";
const attributes = context["com.stencyl.Engine"].engine.gameAttributes.h;
Object.assign(attributes, { PlayerHP: 100, PlayerMP: 50 });
class Text {
    _event_All(hp, mp) {
        shown = `${hp}/${Math.ceil(Stats._customBlock_PlayerHPmax())}`;
        shown += ` ${mp}/${Math.ceil(Stats._customBlock_PlayerMPmax())}`;
        if (Stats._customBlock_PlayerHPmax() < hp || Stats._customBlock_PlayerMPmax() < mp) shown += " over";
        attributes.PlayerHP += healed;
        return this;
    }
}
context["scripts.ActorEvents_12"] = Stats;
context["scripts.ActorEvents_29"] = Text;
const { setup } = await importRepo("src/cheats/core/setup.js");
const { hookFailures } = await setup.call(context);
const text = new Text();

/** Ten seconds at 88 frames a second; the maximums change twice. The texts that were shown. */
function play({ bars = true } = {}) {
    max = { HP: 4210, MP: 812 };
    Object.assign(worked, { HP: 0, MP: 0 });
    clock += 5000;
    const start = clock;
    let bar = start;
    const texts = [];
    for (let frame = 0; frame < 880; frame++) {
        clock = start + frame * 11.36;
        for (; bars && bar <= clock; bar += 100) {
            assert.equal(Stats._customBlock_PlayerHPmax(), max.HP);
            assert.equal(Stats._customBlock_PlayerMPmax(), max.MP);
        }
        if (frame === 300) max = { HP: 123456, MP: 812 };
        if (frame === 500) max = { HP: 9e6, MP: 77777 };
        text._event_All(4000 - frame, 700 - (frame % 90));
        texts.push(shown);
    }
    return texts;
}

beforeEach(() => {
    cheatConfig.fastHpText = true;
    broken = false;
});

test("its hooks install", () => {
    assert.deepEqual(
        hookFailures.filter((failure) => failure.startsWith("hpText")),
        []
    );
});

test("the same text in every frame, up to 0.1 s later after a maximum changed, for the bars' work alone", () => {
    const quick = play();
    assert.deepEqual(worked, { HP: 100, MP: 100 });
    cheatConfig.fastHpText = false;
    const own = play();
    assert.deepEqual(worked, { HP: 1860, MP: 1860 });
    const late = own.flatMap((line, frame) => (line === quick[frame] ? [] : [frame]));
    assert.ok(late.length > 0);
    for (const frame of late)
        assert.ok([300, 500].some((change) => frame >= change && (frame - change) * 11.36 <= 100));
});

test("without the bars the text works them out itself, a few times a second", () => {
    const texts = play({ bars: false });
    assert.ok(worked.HP > 60 && worked.HP < 80, `${worked.HP} times`);
    assert.match(texts.at(-1), /\/9000000 .*\/77777$/);
});

test("anything but the text gets a fresh answer, right after a frame too", () => {
    play();
    max = { HP: 1, MP: 2 };
    assert.equal(Stats._customBlock_PlayerHPmax(), 1);
    assert.equal(Stats._customBlock_PlayerMPmax(), 2);
    assert.equal(Stats._customBlock_PlayerMPmax("someone"), "of another player");
    text._event_All(0, 0);
    assert.equal(shown, "0/1 0/2", "and what they get is the newest for the text");
});

test("an error goes on to the game, and the next frame works it out again", () => {
    play();
    clock += 1000;
    broken = true;
    assert.throws(() => text._event_All(1, 1), /no player yet/);
    broken = false;
    max = { HP: 50, MP: 60 };
    assert.equal(Stats._customBlock_PlayerHPmax(), 50);
    assert.equal(text._event_All(1, 1), text);
    assert.equal(shown, "1/50 1/60");
});

test("off: every frame works them out as always", () => {
    cheatConfig.fastHpText = false;
    play();
    assert.equal(worked.HP, 1860);
});

test("a text that changes HP itself is left to the game from then on, told once", () => {
    const errors = [];
    console.error = (...args) => errors.push(args.join(" "));
    healed = 5;
    text._event_All(1, 1);
    healed = 0;
    play();
    assert.equal(worked.HP, 1860);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /^HP text:/);
});
