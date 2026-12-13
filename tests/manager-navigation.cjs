// Utiliser la navigation effectivement présentée au format testé.
async function openModules(page) {
  if(page.viewportSize().width>768) {
    return page.getByRole('navigation',{name:'Modules administratifs'});
  }
  const bar=page.getByRole('navigation',{name:'Navigation rapide mobile'});
  await bar.getByRole('button',{name:'Plus',exact:true}).click();
  const menu=page.getByRole('dialog',{name:'Tous les modules JC Manager'});
  await menu.waitFor();
  return menu;
}

async function navigateModule(page,name) {
  if (name==='Finance' || name==='Activité') {
    await navigateModule(page,'Paramètres');
    await page.getByRole('button',{name:name==='Finance'?'Finance':'Historique des opérations',exact:true}).click();
    return;
  }
  const modules=await openModules(page);
  await modules.getByRole('button',{name,exact:true}).click();
  if(page.viewportSize().width<=768) await modules.waitFor({state:'hidden'});
}
module.exports={openModules,navigateModule};
