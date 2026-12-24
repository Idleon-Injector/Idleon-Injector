/**
 * World 7 - The Button
 *
 * OptionsListAccount[594]: how often it was pressed (each press goes one further in the order of its bonuses), [595]: the
 * insta skips left. The game works its bonuses out again only when asked (Button_Bonuses with -1).
 */
import { definePage } from "../../../menu/menuModel.js";
import { readComputed, readGgaEntries } from "../../../services/api.js";
import { UpgradesPage } from "../../../components/views/account/components/UpgradesPage.js";
import { writeVerified } from "../../../components/views/account/accountShared.js";

const VALUES = [
    { option: 594, name: "Presses done", picture: "town:ButtonG" },
    { option: 595, name: "Insta skips", picture: "town:ButtonG" },
];

const read = async () => {
    const options = await readGgaEntries(
        "OptionsListAccount",
        VALUES.map(({ option }) => String(option))
    );
    const things = VALUES.map(({ option, name, picture }) => ({
        id: String(option),
        name,
        picture,
        fields: [
            {
                label: "Amount",
                path: `OptionsListAccount[${option}]`,
                value: Math.max(0, Number(options[option]) || 0),
                write: async (next) => {
                    await writeVerified(`OptionsListAccount[${option}]`, next);
                    await readComputed("minehead", "Button_Bonuses", [0, -1]);
                    return next;
                },
            },
        ],
    }));
    // Two numbers that have nothing in common, so nothing changes them at once.
    return [{ id: "button", large: true, sets: [], things }];
};

export default definePage({
    id: "w7.button",
    world: 7,
    system: "The Button",
    description: "Presses done and remaining charges of World 7's Button.",
    keywords: ["Button", "Presses", "Charges"],
    lines: () => VALUES.map(({ name }) => [name]),
    component: () =>
        UpgradesPage({
            title: "The Button",
            description: "Presses done and insta skips of World 7's Button.",
            what: "Button value",
            word: () => "values",
            read,
            opens: String(VALUES[0].option),
        }),
});
