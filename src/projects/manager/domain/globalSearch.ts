import { SERVICES_DATA } from '../../../data/services.ts';

export interface SearchNavShortcut {
  id: string;
  label: string;
  subtitle: string;
  keywords: readonly string[];
  view: 'overview' | 'clients' | 'abonnements' | 'mails' | 'statistics' | 'catalogue' | 'promotions' | 'settings';
  filter?: string;
}

export interface SearchCatalogOffer {
  id: string;
  name: string;
  category: string;
  priceLabel: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  ai: 'Intelligence Artificielle',
  streaming: 'Streaming',
  music: 'Musique',
  design: 'Design & Création',
  productivity: 'Productivité',
  packs: 'Packs',
  gaming: 'Gaming & Divertissement',
  cloud: 'Stockage & Cloud',
  vpn: 'Sécurité & VPN',
};

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function filterNavigationShortcuts(
  shortcuts: readonly SearchNavShortcut[],
  query: string
): SearchNavShortcut[] {
  const needle = normalizeSearchText(query);
  if (!needle) return shortcuts.slice(0, 6);
  return shortcuts.filter((item) => {
    const haystack = normalizeSearchText(
      [item.label, item.subtitle, ...item.keywords].join(' ')
    );
    return haystack.includes(needle);
  });
}

export function searchCatalogOffers(query: string, limit = 6): SearchCatalogOffer[] {
  const needle = normalizeSearchText(query);
  if (!needle) return [];

  const matches: SearchCatalogOffer[] = [];
  for (const service of SERVICES_DATA) {
    const categoryLabel = CATEGORY_LABELS[service.category] ?? service.category;
    const haystack = normalizeSearchText(
      [
        service.name,
        service.category,
        categoryLabel,
        service.description,
        service.tag ?? '',
        service.accountType ?? '',
        ...(service.features ?? []),
      ].join(' ')
    );
    if (!haystack.includes(needle)) continue;

    matches.push({
      id: service.id,
      name: service.name,
      category: categoryLabel,
      priceLabel:
        service.basePrice > 0
          ? `${Math.round(service.basePrice).toLocaleString('fr-FR')} FCFA · ${service.duration}`
          : 'Sur demande',
    });
    if (matches.length >= limit) break;
  }

  return matches;
}
