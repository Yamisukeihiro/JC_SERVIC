const {chromium}=require('playwright');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({headless:true});try{const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));const base='http://127.0.0.1:4173';
await page.goto(base+'/offres/');assert.equal(await page.locator('.listing a').count(),26);await page.locator('.listing a[href="/offres/netflix/"]').click();await page.getByRole('heading',{level:1,name:'Netflix Premium UHD 4K'}).waitFor();assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://jcservic.vercel.app/offres/netflix/');const description=await page.locator('article h1 + p').innerText();
assert.equal(await page.locator('meta[name="description"]').getAttribute('content'),description);
assert.equal(await page.locator('meta[property="og:description"]').getAttribute('content'),description);
await page.getByRole('link',{name:/3 mois/}).click();const detail=page.locator('dialog[aria-labelledby="product-title"]');await detail.waitFor({state:'visible'});await detail.getByText('Présentation et accès',{exact:true}).click();await detail.getByText(description,{exact:true}).waitFor();assert.match(await detail.locator('[data-testid="product-price"]').textContent(),/8[\s\u202f]?550/);await detail.getByRole('button',{name:'Fermer la fiche produit'}).click();assert.equal(new URL(page.url()).searchParams.has('offre'),false);await page.goto(base+'/confidentialite/');await page.getByRole('heading',{level:1,name:'Confidentialité et données'}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.goto(base+'/guides/');
const guides=await page.locator('.guide-card').evaluateAll(cards=>cards.map(a=>({title:a.querySelector('h2').textContent,path:a.pathname})));
assert.equal(guides.length,3);
for(const guide of guides){
 await page.goto(base+guide.path);
 await page.getByRole('heading',{level:1,name:guide.title,exact:true}).waitFor();
 assert.equal(await page.locator('.guide-copy section').count(),3);
 assert.equal(await page.locator('.guide-related a').count(),2);
 await page.locator('.guide-heading img').evaluate(img=>img.decode());
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const target=await page.locator('.guide-copy .primary').getAttribute('href');
 assert.ok((await page.request.get(base+target)).ok());
}
const sitemap=await page.request.get(base+'/sitemap.xml');assert.equal((await sitemap.text()).match(/<loc>/g).length,34);assert.deepEqual(errors,[]);console.log('Fiches partageables, liens profonds, confidentialité et sitemap : OK')}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
