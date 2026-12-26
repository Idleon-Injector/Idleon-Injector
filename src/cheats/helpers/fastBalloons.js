/** wide fastballoons: whether the EXP balloon being used now is one of the extra ones (hooks/events038.js). */
let extra = false;
export const usingExtra = () => extra;

export function useExtra(use) {
    extra = true;
    try {
        use();
    } finally {
        extra = false;
    }
}
