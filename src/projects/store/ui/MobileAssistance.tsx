import { useEffect } from 'react';
import { ChevronDown, MessageCircle } from 'lucide-react';
import { whatsappUrl } from '../../../config/business';
import { ContactSection } from './ContactSection';
import { OrderSteps } from './OrderSteps';
import { FAQSection } from './FAQSection';

const topics = [
  ['commande', 'Comment commander ?', OrderSteps],
  ['faq', 'Questions fréquentes', FAQSection],
  ['contact', 'Coordonnées et formulaire', ContactSection],
] as const;

export function MobileAssistance() {
  useEffect(() => {
    function revealTopic() {
      const id = location.hash.slice(1);
      if (!topics.some(([key]) => key === id)) return;
      const panel = document.getElementById(id)?.closest('details');
      if (panel) {
        panel.open = true;
        panel.scrollIntoView({ block: 'start' });
      }
    }
    revealTopic();
    window.addEventListener('hashchange', revealTopic);
    return () => window.removeEventListener('hashchange', revealTopic);
  }, []);

  return (
    <section id="assistance" className="store-shell phone-help" aria-labelledby="help-heading">
      <h2 id="help-heading">Besoin d’aide ?</h2>
      <a
        className="store-action store-action-dark"
        href={whatsappUrl('Bonjour JC Services, pouvez-vous me renseigner ?')}
        target="_blank"
        rel="noopener noreferrer"
      >
        <MessageCircle size={20} aria-hidden /> Écrire sur WhatsApp
      </a>
      {topics.map(([id, title, Section]) => (
        <details key={id} className="phone-fold" name="help-topics">
          <summary>
            {title}
            <ChevronDown size={18} aria-hidden />
          </summary>
          <Section />
        </details>
      ))}
    </section>
  );
}
