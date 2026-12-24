// Only render successful HTML from explicitly authorized storefronts.
// Never navigate Chrome to the merchant. No third-party resources, cookies or subrequests.
let rendering = false;
export async function renderCreatorHtml(html: string, target: URL): Promise<string | null> {
  const hosts = (process.env.STUDIO_RENDER_HOSTS ?? '').split(',').map((s) => s.trim().toLowerCase());
  const executablePath = process.env.STUDIO_CHROME_PATH;
  if (
    !executablePath ||
    rendering ||
    target.protocol !== 'https:' ||
    !hosts.includes(target.hostname) ||
    /captcha|access denied|robot check|just a moment|verify you are human/i.test(html.slice(0, 20000))
  )
    return null;
  rendering = true;
  let browser: any;
  try {
    const { chromium } = require('playwright-core');
    browser = await chromium.launch({ executablePath, chromiumSandbox: true, headless: true, timeout: 3000 });
    const context = await browser.newContext({
      offline: true,
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    await context.route('**/*', (route: any) => route.abort());
    const page = await context.newPage();
    const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">`;
    const read = async () => {
      await page.setContent(csp + html, { waitUntil: 'domcontentloaded', timeout: 1800 });
      await page.waitForTimeout(250);
      return page.evaluate(() => document.documentElement.outerHTML.slice(0, 1800000));
    };
    return await Promise.race([
      read(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2200)),
    ]);
  } catch {
    return null;
  } finally {
    await browser?.close().catch(() => {});
    rendering = false;
  }
}
