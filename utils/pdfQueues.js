const PQueue = require("p-queue").default;

const downloadQueue = new PQueue({ concurrency: 2 });
const emailQueue = new PQueue({ concurrency: 1 });

module.exports = { downloadQueue, emailQueue };
