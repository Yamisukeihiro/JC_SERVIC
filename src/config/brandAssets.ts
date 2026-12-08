// Keys intentionally separated from the catalogue. Only approved local assets
// should be registered here. The UI uses a neutral label if a mark is unavailable.
export const brandLabels: Record<string,string> = {
 netflix:'Netflix', prime:'Prime Video', chatgpt:'ChatGPT', claude:'Claude',
 canva:'Canva', capcut:'CapCut', spotify:'Spotify', snapchat:'Snapchat',
 iptv:'IPTV', airpods:'AirPods', earbuds:'Écouteurs', charger:'Chargeur', cable:'Câble',
 'google-one':'Google One', google:'Google', apple:'Apple', nordvpn:'NordVPN',
 icloud:'iCloud', duolingo:'Duolingo', notion:'Notion', cursor:'Cursor',
 'microsoft-office':'Microsoft 365', microsoft:'Microsoft 365',
 'microsoft-365':'Microsoft 365', microsoft365:'Microsoft 365',
 wave:'Wave', orange:'Orange Money', moov:'Moov Money', mtn:'MTN MoMo', card:'Carte bancaire', cash:'Espèces', bank:'Virement bancaire', other:'Autre moyen',
 'pack-cinema':'Pack cinéma', 'pack-crea':'Pack création', 'pack-ia':'Pack IA',
};
export const brandAssetPaths: Partial<Record<string,string>> = {
  "chatgpt": "/brands/chatgpt.svg",
  "canva": "/brands/canva.svg",
  "capcut": "/brands/capcut.svg",
  "prime": "/brands/prime.svg",
  "google-one": "/brands/google-one.svg",
  "microsoft-office": "/brands/microsoft-office.svg",
  "moov": "/brands/moov.png",
  "orange": "/brands/orange.png",
  "wave": "/brands/wave.png",
  "mtn": "/brands/mtn.png"
};
export const vectorBrandKeys = ['netflix','spotify','snapchat','claude','nordvpn','icloud','duolingo','notion','cursor','google','apple'] as const;
