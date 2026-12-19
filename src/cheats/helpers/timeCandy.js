/**
 * The map the player is on while wide candy uses a time candy as if on map 1.
 *
 * The game's candy use checks the map and works out the candy's gains in one call: _event_InvItem4custom rewinds
 * the clock, then asks ActorEvents_189's AFKgains what that time is worth. wide candy needs map 1 for the check;
 * the gains belong to the map the player is on. The candy hook (hooks/events038.js) sets this for the length of
 * the call, and the AFKgains hook (hooks/events189.js) puts the map back for the gains while it is set.
 */
export const timeCandy = { realMap: null };
