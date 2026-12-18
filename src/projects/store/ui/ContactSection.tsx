import { MessageCircle } from 'lucide-react';
import { BUSINESS, whatsappUrl } from '../../../config/business';
import { trackStoreEvent } from '../domain/analytics';

export function ContactSection() {
  return (
    <section id="contact" aria-labelledby="contact-title">
      <div className="store-shell store-support">
        <div>
          <h2 id="contact-title">Une autre question ?</h2>
          <p>Notre équipe vous aide à choisir une formule ou à suivre votre commande.</p>
        </div>
        <a
          className="jc-primary"
          href={whatsappUrl('Bonjour ' + BUSINESS.name + ', j’ai une question.')}
          onClick={() => trackStoreEvent('open_whatsapp_contact', { source: 'contact_direct' })}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MessageCircle size={20} aria-hidden />
          Écrire sur WhatsApp
        </a>
      </div>
    </section>
  );
}
