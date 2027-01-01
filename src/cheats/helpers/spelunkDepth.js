// A pending layer belongs to this game session. Cheat settings are copied to disk even on unrelated saves.
let pending = 0;

export function setSpelunkDepth(params) {
    const depth = Number(params[1]);
    if (params.length !== 2 || !/^\d+$/.test(params[1]) || !Number.isSafeInteger(depth)) {
        return { ok: false, message: "Enter a whole number above 0, or 0 to cancel." };
    }
    pending = depth;
    return depth ? `Next layer set to depth ${depth}.` : "Depth change cancelled.";
}

export function takeSpelunkDepth() {
    const depth = pending;
    pending = 0;
    return depth;
}
