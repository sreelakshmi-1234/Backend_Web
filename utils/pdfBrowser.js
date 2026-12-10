const puppeteer = require("puppeteer");
const PQueue = require("p-queue").default;

let browser;
const queue = new PQueue({ concurrency: 2 }); 

async function getBrowser() {
  if (!browser) {
    browser = await puppeteer.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-gpu",
      ],
    });

    browser.on("disconnected", () => {
      console.error("  Puppeteer browser disconnected. Recreating...");
      browser = null;
    });
  }
  return browser;
}

async function withPage(fn) {
  return queue.add(async () => {
    const browser = await getBrowser();
    const page = await browser.newPage();
    try {
      return await fn(page);
    } finally {
      await page.close();
    }
  });
}

module.exports = { withPage };
