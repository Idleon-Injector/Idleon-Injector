const zlib = require("zlib");

/**
 * Send a text answer, compressed for a phone or another PC on the network. For this computer it goes as it is: there
 * sending costs less than compressing.
 * @param {Object} req
 * @param {Object} res - its status and headers are set already
 * @param {string|Buffer} body
 */
function sendText(req, res, body) {
    const local = /^(::1|(::ffff:)?127\..*)$/.test(req.socket?.remoteAddress);
    if (local || !/\bgzip\b/.test(req.headers["accept-encoding"])) return res.end(body);
    zlib.gzip(body, (error, small) => {
        if (res.headersSent) return; // the route failed after this answer, and that was sent first
        if (error) return res.end(body);
        res.setHeader("Content-Encoding", "gzip");
        res.setHeader("Vary", "Accept-Encoding");
        res.end(small);
    });
}

module.exports = { sendText };
