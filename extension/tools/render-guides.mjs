import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { guide, platforms } from './guide.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const output = resolve(process.argv[2] || 'dist');
const folder = join(output, 'guides');
const previews = resolve('docs/install');
await mkdir(folder, {recursive:true});
await mkdir(previews, {recursive:true});
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  const page = await browser.newPage({viewport:{width:920,height:1320},deviceScaleFactor:2,offline:true});
  for (const id of platforms) {
    await page.setContent(guide(id));
    const sheet = page.locator('article:visible');
    if ((await sheet.count()) !== 1 || await sheet.getAttribute('class') !== id.toLowerCase()) {
      throw Error('Wrong initial tab for ' + id);
    }
    await sheet.screenshot({path:join(previews,id+'.png')});
    await page.pdf({path:join(folder,id+'.pdf'),printBackground:true,preferCSSPageSize:true,tagged:true});
    console.log(id, await sheet.boundingBox());
  }
  await page.setContent(guide());
  await page.locator('body').evaluate(el => el.classList.add('print-all'));
  await page.evaluate(() => {document.title = 'Figazu · Установка в Chrome, Firefox, Safari и Figma Desktop'});
  await page.pdf({path:join(output,'Figazu-Install.pdf'),printBackground:true,preferCSSPageSize:true,tagged:true,outline:true});
  await writeFile(join(output,'Figazu-Install.html'), guide());
  await writeFile(new URL('../install.html',import.meta.url), guide('Chrome'));
} finally {
  await browser.close();
}
