import { ArrowUpRight } from 'lucide-react';
import { guidePath, guides } from '../../../data/guides';

export function JournalSection() {
  return (
    <section id="journal" className="edition-journal store-section" aria-labelledby="journal-title">
      <div className="store-shell">
        <div className="store-section-heading"><div>
          <p className="store-overline">Les guides JC Services</p>
          <h2 id="journal-title">Le journal numérique.</h2>
        </div><a href="/guides/" className="edition-text-link">Tous les guides <ArrowUpRight size={16} /></a></div>
        <div className="edition-stories">
          {guides.map(guide => <a className="edition-story" key={guide.slug} href={guidePath(guide.slug)}>
            <img src={'/editorial/' + guide.image + '.webp'} alt={guide.alt} loading="lazy" width="520" height="390" />
            <p>{guide.category}</p><h3>{guide.title} <ArrowUpRight size={18} /></h3>
          </a>)}
        </div>
      </div>
    </section>
  );
}
