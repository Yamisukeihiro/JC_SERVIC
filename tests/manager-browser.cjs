const assert = require('node:assert/strict');
const {chromium} = require('playwright');

// The caller creates an invited account only on the disposable runner.
module.exports = async function checkManagerBrowser({email,password,totp}) {
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:4173/manager/');
    await page.getByLabel('Adresse e-mail').fill(email);
    await page.getByLabel('Mot de passe',{exact:true}).fill(password);
    await page.getByRole('button',{name:'Se connecter'}).click();
    await page.getByRole('button',{name:'Configurer mon application'}).click();
    await page.getByText('Saisir la clé manuellement').click();
    const secret = await page.locator('details code').innerText();
    await page.getByLabel('Code à 6 chiffres').fill(totp(secret));
    await page.getByRole('button',{name:'Vérifier le code'}).click();
    await page.getByRole('heading',{name:'Commandes'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Journal',exact:true}).count(),0);
    await page.getByRole('button',{name:'Clients',exact:true}).click();
    await page.getByRole('button',{name:'Ajouter un client'}).click();
    await page.getByLabel('Nom du client').fill('Client navigateur CI');
    await page.getByLabel('Téléphone international').fill('+22670000001');
    await page.getByRole('button',{name:'Enregistrer le client'}).click();
    await page.getByRole('cell',{name:'Client navigateur CI'}).waitFor();
    await page.getByRole('button',{name:'Formules'}).click();
    await page.getByRole('cell',{name:'1 article',exact:true}).first().waitFor();
    await page.getByRole('button',{name:'Suivante'}).click();
    await page.getByText('Page 2',{exact:true}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth + 1));
    await page.getByRole('button',{name:'Se déconnecter'}).click();
    await page.getByRole('heading',{name:'Connexion à Manager'}).waitFor();
    assert.equal(await page.getByRole('table').count(),0);
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
};
