import { useState } from 'react';
import {
  Clapperboard,
  Headphones,
  Sparkles,
  Grid2X2,
  PenTool,
  Package,
  Cloud,
  GraduationCap,
  Laptop,
  Layers,
  ChevronUp,
} from 'lucide-react';
import type { ServiceCategory } from '../../../types';

const items = [
  ['streaming', 'Films & TV', Clapperboard],
  ['music', 'Musique', Headphones],
  ['ai', 'IA', Sparkles],
  ['design', 'Création', PenTool],
  ['accessories', 'Accessoires', Package],
  ['storage', 'Stockage', Cloud],
  ['office', 'Bureautique', Laptop],
  ['training', 'Formation', GraduationCap],
  ['packs', 'Packs', Layers],
  ['other', 'Autres', Package],
] as const;

type Props = {
  available: Set<ServiceCategory>;
  current: ServiceCategory;
  select: (id: ServiceCategory) => void;
};

export function PhoneCategories({ available, current, select }: Props) {
  const [expanded, setExpanded] = useState(false);
  const categories = items.filter(([id]) => available.has(id));
  const buttons = categories.map(([id, label, Icon]) => (
    <button
      type="button"
      key={id}
      aria-pressed={current === id}
      onClick={() => {
        select(current === id ? 'all' : id);
        setExpanded(false);
      }}
    >
      <Icon size={21} aria-hidden />
      {label}
    </button>
  ));
  return (
    <div className="phone-categories" role="group" aria-label="Catégories du catalogue">
      {buttons.slice(0, 3)}
      {buttons.length > 3 && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? <ChevronUp size={21} aria-hidden /> : <Grid2X2 size={21} aria-hidden />}
          {expanded ? 'Réduire' : 'Plus'}
        </button>
      )}
      {expanded && buttons.slice(3)}
    </div>
  );
}
