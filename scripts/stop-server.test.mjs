// Try again stops the old copy's menu server before the new copy starts: open tabs and requests are dropped at once, so
// the tabs reconnect to the new copy, and the port is free for the new copy's menu.
import { createRequire } from "node:module";
import net from "node:net";
import { test } from "node:test";
import { until } from "./known-bugs/index.mjs";

const require = createRequire(import.meta.url);
const WebSocket = require("ws");
const { createWebServer, startServer, stopServer } = require("../src/modules/server/webServer");

test("stopping the menu server drops open tabs and requests, and frees its port for the next copy", async () => {
    const router = createWebServer({ enableUI: false });
    let asked = false;
    router.get("/api/hang", () => {
        asked = true;
        return new Promise(() => {});
    });
    const runtime = { evaluate: async () => ({ result: { value: {} } }) };
    const server = await startServer(router, 0, { runtime, context: "ctx" });
    const { port } = server.address();

    // A menu tab: its WebSocket, opened like the UI's.
    const tab = new WebSocket(`ws://127.0.0.1:${port}/`, {
        origin: `http://localhost:${port}`,
        headers: { Host: `localhost:${port}` },
    });
    await new Promise((resolve, reject) => tab.on("open", resolve).on("error", reject));
    const tabClosed = new Promise((resolve) => tab.on("close", resolve));

    // A request the server never answers, on a connection the browser keeps open.
    const request = net.connect(port, "127.0.0.1");
    await new Promise((resolve) => request.on("connect", resolve));
    request.write(`GET /api/hang HTTP/1.1\r\nHost: localhost:${port}\r\nConnection: keep-alive\r\n\r\n`);
    const requestClosed = new Promise((resolve) => request.on("close", resolve));
    request.on("error", () => {});
    await until(() => asked, "the request to reach its handler");

    let stopped = false;
    void stopServer(server).then(() => (stopped = true));
    // Well under Try again's 2 s cap: the stop doesn't wait for the tab or the request to finish.
    await until(() => stopped, "the server to stop", 1000);
    await tabClosed;
    await requestClosed;

    const next = await startServer(createWebServer({ enableUI: false }), port);
    await new Promise((resolve) => next.close(resolve));
});
