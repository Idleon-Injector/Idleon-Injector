/** How the Advice Fish are shown on World 7's page and the automation's: by what each one's advice is about. */
import { cleanName } from "./accountShared.js";

// The fish all look the same, so each shows the thing its advice is about; one a game update brings shows the fish.
const PICTURES = [
    "skull:0", // mobs come back faster
    "cave:ShopUpg4", // Stamina in Spelunking
    "cave:ShopUpg12", // Spelunking by itself
    "skull:4", // kills per kill
    "page:ClassSwap", // Class EXP
    "item:PeanutG", // golden food
    "royal:0", // Royal Guardian
];

export const fishPicture = (index) => PICTURES[index] ?? "page:W7_fish";
/** "Advice on Sleeping": what it is about is enough under a picture. */
export const fishName = (name) => cleanName(name).replace(/^Advice on /, "");
