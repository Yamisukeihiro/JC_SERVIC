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
 wave:'Wave', orange:'Orange Money', moov:'Moov Money', mtn:'MTN MoMo', card:'Carte',
 'pack-cinema':'Pack cinéma', 'pack-crea':'Pack création', 'pack-ia':'Pack IA',
};
export const brandAssetPaths: Partial<Record<string,string>> = {};
export const vectorBrandKeys = ['netflix','spotify','snapchat','claude','nordvpn','icloud','duolingo','notion','cursor','google','apple'] as const;
