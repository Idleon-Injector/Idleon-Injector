const { objToString } = require("../utils/helpers");
const { noteCommand } = require("../supportReport");

/** Own argument encoding, context binding, and CDP result decoding for game helpers. */
function createGameBridge(runtime, context) {
    const evaluate = async (expression, options) => {
        let response;
        try {
            response = await runtime.evaluate({ expression, ...options });
        } catch (error) {
            // The game's connection is gone (CDP says "WebSocket is not open: readyState 3 (CLOSED)"): every page
            // shows this instead, as the console does (main.js).
            if (/WebSocket is not open: readyState [23]/.test(error.message))
                throw Object.assign(new Error("The game closed. Restart the injector."), { written: false });
            // The game's page reloads: the call never ran.
            if (/^Cannot find context/.test(error.message)) throw Object.assign(error, { written: false });
            throw error;
        }
        const exception = response?.exceptionDetails;
        if (!exception && (!response?.result || typeof response.result !== "object")) {
            throw new Error("Game evaluation returned no result");
        }
        if (!exception) return { value: response.result.value, error: null };
        // CDP's own text is only "Uncaught"; the reason is the first line of the error's description, its stack below.
        const details = exception.exception?.description ?? exception.text;
        return {
            value: response?.result?.value,
            error: { text: details.split("\n")[0].replace(/^Error: /, ""), details },
        };
    };

    return {
        callHelper(name, args = [], bindContext = false) {
            if (!/^(?:window\.)?[A-Za-z_$][\w$]*$/.test(name)) throw new Error("Invalid game helper name");
            if (!Array.isArray(args)) throw new Error("Game helper arguments must be an array");
            const encoded = args.map((value) => JSON.stringify(value) ?? "undefined").join(", ");
            const expression = bindContext
                ? `${name}.call(${context}${encoded ? `, ${encoded}` : ""})`
                : `${name}(${encoded})`;
            const options = { awaitPromise: true, returnByValue: true };
            if (name === "writeGamePath" || name === "writeGamePaths" || name === "deleteGamePath") {
                options.allowUnsafeEvalBlockedByCSP = true;
            }
            return evaluate(expression, options);
        },

        /** Run a cheat; `on` sets a toggle cheat instead of flipping it. The value is `{ ok, message }`. */
        executeCheat(action, on) {
            // Every command run, from the console window or the menu, for the help report.
            noteCommand(action, on);
            return evaluate(
                `cheat.call(${context}, ${JSON.stringify(String(action))}, ${JSON.stringify(on ?? null)})`,
                {
                    awaitPromise: true,
                    returnByValue: true,
                    allowUnsafeEvalBlockedByCSP: true,
                }
            );
        },

        async isAttached() {
            const result = await evaluate(`!!(${context})`);
            return !!result.value;
        },

        updateConfig(config) {
            return evaluate(
                `if (typeof updateCheatConfig === 'function') {
                    updateCheatConfig(${objToString(config)});
                    'Config updated in game.';
                } else {
                    'Error: updateCheatConfig function not found in game context.';
                }`,
                { awaitPromise: true, allowUnsafeEvalBlockedByCSP: true }
            );
        },
    };
}

module.exports = { createGameBridge };
