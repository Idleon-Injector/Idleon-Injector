// Settings › Phone says which address to open on the phone: the one the home router gave this PC, or none.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { lanAddress } = createRequire(import.meta.url)("../src/modules/server/lanAddress.js");
const v4 = (address, more = {}) => ({ address, family: "IPv4", internal: false, ...more });

test("the home network's address, before a virtual machine's or a VPN's", () => {
    assert.equal(
        lanAddress({
            "vEthernet (WSL)": [v4("172.20.0.1")],
            NordLynx: [v4("10.5.0.2")],
            "Loopback Pseudo-Interface 1": [v4("127.0.0.1", { internal: true })],
            Ethernet: [v4("fe80::1", { family: "IPv6" }), v4("192.168.1.20")],
        }),
        "192.168.1.20"
    );
    assert.equal(lanAddress({ wlan0: [v4("10.0.0.7")] }), "10.0.0.7");
    assert.equal(lanAddress({ en0: [v4("172.16.4.2", { family: 4 })] }), "172.16.4.2");
});

test("none rather than one that wouldn't open: a public address, a link without a router, no network", () => {
    assert.equal(lanAddress({ Ethernet: [v4("84.12.7.9")], "Wi-Fi": [v4("169.254.3.3")] }), "");
    assert.equal(lanAddress({ Ethernet: undefined }), "");
    assert.equal(lanAddress({}), "");
});
