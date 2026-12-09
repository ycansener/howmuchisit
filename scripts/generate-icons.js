import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const icons = new URL("../extension/icons/", import.meta.url);
const brand = await readFile(
  new URL("../extension/brand.js", import.meta.url),
  "utf8",
);
await mkdir(icons, { recursive: true });

const browser = await chromium.launch({ channel: "chromium", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 128, height: 128 },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    '<style>body { margin: 0; } #icon { width: 128px; height: 128px; }</style><div id="icon"></div>',
  );
  await page.addScriptTag({ content: brand });
  await page.evaluate(() => {
    document
      .querySelector("#icon")
      .append(HowMuchIsItBrand.createIcon(document));
  });
  for (const size of [16, 32, 48, 128]) {
    await page.locator("#icon").evaluate((icon, size) => {
      icon.style.width = `${size}px`;
      icon.style.height = `${size}px`;
    }, size);
    await page.locator("#icon").screenshot({
      path: fileURLToPath(new URL(`icon-${size}.png`, icons)),
      omitBackground: true,
    });
    console.log(`Generated ${size}x${size} extension icon.`);
  }
} finally {
  await browser.close();
}
