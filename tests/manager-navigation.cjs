// Utiliser la navigation effectivement présentée au format testé.
async function openModules(page) {
  if(page.viewportSize().width>768) {
    const nav=page.getByRole('navigation',{name:'Modules administratifs'});
    const more=nav.locator('details.manager-extra');
    await more.waitFor();
    if (!(await more.evaluate(el=>el.open))) await more.locator('summary').click();
    return nav;
  }
  const bar=page.getByRole('navigation',{name:'Navigation rapide mobile'});
  await bar.getByRole('button',{name:'Plus',exact:true}).click();
  const menu=page.getByRole('dialog',{name:'Tous les modules JC Manager'});
  await menu.waitFor();
  return menu;
}

async function navigateModule(page,name) {
  if (name==='Finance') {
    await navigateModule(page,'Paramètres');
    await page.getByRole('button',{name:'Finance',exact:true}).click();
    return;
  }
  if (page.viewportSize().width<=768) {
    const primary=page.getByRole('navigation',{name:'Navigation rapide mobile'}).getByRole('button',{name,exact:true});
    if(await primary.count()) { await primary.click(); return; }
  }
  const modules=await openModules(page);
  await modules.getByRole('button',{name,exact:true}).click();
  if(page.viewportSize().width<=768) await modules.waitFor({state:'hidden'});
}
module.exports={openModules,navigateModule};
