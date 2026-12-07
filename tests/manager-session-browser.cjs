const assert = require('node:assert/strict');
const {chromium} = require('playwright');

module.exports = async function checkBrowser({email,password,totp,localOrigin,inviteEmail,invitePassword,inviteLanding}) {
  assert.equal(localOrigin,'http://127.0.0.1:54321');
  const uiOrigin = 'http://127.0.0.1:4173';
  const projectOrigin = 'https://iuhepuyfkplgznrqmxyn.supabase.co';
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    // Route the exact project origin to this runner's Auth and REST services.
    // No test identity or business request should reach the hosted project.
    let factorSecret;
    await page.route('**/*',async route=>{
      const req = route.request();
      const url = new URL(req.url());
      if (url.origin === uiOrigin || url.protocol === 'data:') return route.continue();
      if (url.origin !== projectOrigin) return route.abort();
      const response = await route.fetch({url:localOrigin+url.pathname+url.search,maxRedirects:0});
      if (req.method()==='POST' && url.pathname==='/auth/v1/factors' && response.ok()) {
        factorSecret = (await response.json()).totp.secret;
      }
      return route.fulfill({response});
    });
    await page.goto(uiOrigin+'/manager/');
    await page.getByLabel('Adresse e-mail').fill(email);
    await page.getByLabel('Mot de passe').fill(password);
    await page.getByRole('button',{name:'Se connecter'}).click();
    await page.getByRole('button',{name:'Configurer un authentificateur'}).click();
    await page.getByLabel('Code à 6 chiffres').waitFor();
    assert.ok(factorSecret);
    await page.getByLabel('Code à 6 chiffres').fill(totp(factorSecret));
    await page.getByRole('button',{name:'Vérifier',exact:true}).click();
    await page.getByRole('heading',{name:"Vue d'ensemble",exact:true}).waitFor();
    assert.equal(await page.getByRole('navigation',{name:'Modules administratifs'}).count(),1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.getByRole('button',{name:'Règlements',exact:true}).click();
    await page.getByText('Seul le propriétaire peut enregistrer les règlements.').waitFor();
    await page.getByRole('button',{name:'Clients',exact:true}).click();
    await page.getByRole('heading',{name:'Clients',exact:true}).waitFor();
    await page.getByText('Aucun client enregistré. Créez votre première fiche de test.').count();
    await page.getByLabel('Nom',{exact:true}).fill('Client navigateur CI');
    await page.getByLabel('Téléphone international').fill('+22670000001');
    await page.getByRole('button',{name:'Enregistrer le client'}).click();
    await page.getByText('Client navigateur CI',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Consulter la fiche'}).first().click();
    await page.getByRole('heading',{name:'Fiche client',exact:true}).waitFor();
    await page.getByRole('link',{name:'Contacter sur WhatsApp'}).waitFor();
    await page.getByRole('button',{name:'Fermer la fiche'}).click();
    await page.getByRole('button',{name:'Paramètres',exact:true}).click();
    await page.getByRole('heading',{name:'Compte et sécurité'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Activité',exact:true}).count(),0);
    await page.getByRole('button',{name:'Catalogue',exact:true}).click();
    await page.getByText('Netflix Premium UHD 4K',{exact:true}).waitFor();
    await page.getByText('Catalogue et tarifs concordants.',{exact:true}).waitFor();
    await page.getByLabel('Rechercher une référence').fill('Netflix');
    await page.locator('.manager-catalogue-detail').first().waitFor();
    assert.equal(await page.locator('.manager-catalogue-detail').count(),2);
    await page.getByLabel('Filtrer les références').selectOption('differences');
    await page.getByText('Aucune référence ne correspond aux filtres.',{exact:true}).waitFor();
    await page.getByLabel('Filtrer les références').selectOption('all');
    await page.getByLabel('Rechercher une référence').fill('netflix');
    await page.locator('.manager-catalogue-detail').filter({has:page.getByText('Netflix Premium UHD 4K',{exact:true})}).locator('summary').click();
    await page.getByRole('cell',{name:'3 mois (-5%)',exact:true}).waitFor();
    const dimensions=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,overflow:[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1&&!e.closest('.manager-catalogue-table')).slice(0,8).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,80)}))}));assert.ok(dimensions.scroll<=dimensions.width+1,JSON.stringify(dimensions));
    await page.setViewportSize({width:1440,height:900});
    await page.getByRole('button',{name:"Vue d'ensemble",exact:true}).click();
    await page.getByRole('heading',{name:"Vue d'ensemble",exact:true}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const loggedOut=page.waitForResponse(res=>res.url().startsWith(projectOrigin+'/auth/v1/logout') && res.request().method()==='POST');
    await page.getByRole('button',{name:'Se déconnecter'}).click();
    assert.ok((await loggedOut).ok());
    await page.getByRole('button',{name:'Se connecter'}).waitFor();
    assert.equal(await page.getByRole('heading',{name:'Gestion opérationnelle'}).count(),0);
    await page.goto(inviteLanding);
    await page.getByRole('heading',{name:'Activer mon accès Manager'}).waitFor();
    const invited=page.getByText(inviteEmail,{exact:true});
    const failed=page.getByRole('alert');
    await invited.or(failed).first().waitFor();
    assert.equal(await failed.count(),0,await failed.count()?await failed.first().textContent():'Invitation refusée');
    await invited.waitFor();
    assert.equal(await page.evaluate(()=>location.hash.length),0);
    await page.getByLabel('Nouveau mot de passe').fill(invitePassword);
    await page.getByLabel('Confirmer le mot de passe').fill(invitePassword);
    await page.getByRole('button',{name:'Enregistrer mon mot de passe'}).click();
    await page.getByRole('button',{name:'Configurer un authentificateur'}).waitFor();
    assert.equal(await page.getByRole('heading',{name:'Gestion opérationnelle'}).count(),0);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
};
