/** This PC's address on the home network, for opening the menu on a phone ("192.168.1.20"). */
const os = require("os");

// Adapters no phone reaches: virtual machines, containers and VPNs.
const NOT_HOME =
    /virtual|vmware|vbox|vethernet|hyper-v|wsl|docker|veth|virbr|^br-|vpn|tailscale|zerotier|wireguard|^wg|^tun|^tap|nordlynx|hamachi/i;
// The ranges home routers give out, the most common first.
const HOME_RANGES = [/^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./];

/** Reads only what the PC says of itself: nothing is opened or sent. "" when no address fits. */
function lanAddress(adapters = os.networkInterfaces()) {
    const addresses = Object.entries(adapters)
        .filter(([name]) => !NOT_HOME.test(name))
        .flatMap(([, list]) => list ?? [])
        .filter(({ family, internal }) => (family === "IPv4" || family === 4) && !internal)
        .map(({ address }) => address);
    return HOME_RANGES.flatMap((range) => addresses.filter((address) => range.test(address)))[0] ?? "";
}

module.exports = { lanAddress };
