import { useApp } from '../context/AppContext';
import React, { useState } from 'react';
import { MessageCircle, Clock, Smartphone, Send, CheckCircle2, ShieldCheck } from 'lucide-react';
import { PAYMENT_METHODS } from '../../../data/services';
import { BUSINESS, whatsappUrl } from '../../../config/business';
import { BrandIconBadge } from '../../../components/ServiceIcons';
import {trackStoreEvent} from '../domain/analytics';

export const ContactSection: React.FC = () => {
  const { operatorNames } = useApp();
  const [formData, setFormData] = useState({
    name: '',
    contact: '',
    subject: '',
    message: '',
  });
  const [isSubmitted, setIsSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.contact.trim() || !formData.message.trim()) return;
    setIsSubmitted(true);
  };

  const preparedMessage = whatsappUrl(
    `Bonjour ${BUSINESS.name},\nNom : ${formData.name.trim()}\nContact : ${formData.contact.trim()}\nObjet : ${formData.subject.trim()}\nMessage : ${formData.message.trim()}`
  );

  return (
    <section id="contact" className="store-section bg-[var(--bg-main)]">
      <div className="store-shell">
        <div className="text-center max-w-2xl mx-auto mb-10">
          <p className="store-overline">Assistance et contact</p>
          <h2 className="text-3xl sm:text-5xl text-[var(--text-main)]">Contactez notre équipe</h2>
          <p className="text-sm sm:text-base text-[var(--text-muted)] mt-3">
            Pour toute question ou commande spécifique, discutez directement sur WhatsApp ou
            préparez votre message ci-dessous.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 sm:p-7 space-y-6">
            <h3 className="text-lg font-bold text-[var(--text-main)]">Coordonnées directes</h3>

            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 bg-[var(--jc-ok-bg)] text-[var(--jc-ok-fg)] border border-[var(--jc-ok-border)]">
                <MessageCircle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <strong className="text-base font-bold block text-[var(--text-main)]">
                  WhatsApp JC Services
                </strong>
                <p className="text-sm font-mono font-semibold text-[var(--text-muted)]">
                  {BUSINESS.whatsappDisplay}
                </p>
                <a
                  href={whatsappUrl('Bonjour JC Services, j’ai une question.')}
                  onClick={()=>trackStoreEvent('open_whatsapp_contact',{source:'contact_direct'})}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)] hover:underline underline-offset-4 pt-1"
                >
                  Démarrer la discussion →
                </a>
              </div>
            </div>

            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 bg-[var(--bg-subtle)] text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)] border border-[var(--border-subtle)]">
                <Clock className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-0.5">
                <strong className="text-base font-bold block text-[var(--text-main)]">
                  Disponibilité et délais
                </strong>
                <p className="text-sm text-[var(--text-muted)]">
                  Avant de régler, écrivez-nous sur WhatsApp pour vérifier la disponibilité et le délai d’activation.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-4">
              <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 bg-[var(--jc-amber-soft)] text-[var(--jc-amber-text)] border border-[var(--jc-amber-border)]">
                <Smartphone className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-2 flex-1 min-w-0">
                <strong className="text-base font-bold block text-[var(--text-main)]">
                  Moyens de règlement
                </strong>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  {operatorNames ? 'Paiement direct disponible avec ' + operatorNames + '.' :
                    'Indiquez votre préférence dans le panier. JC Services confirme le montant et le destinataire sur WhatsApp.'}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {PAYMENT_METHODS.map((m) => (
                    <BrandIconBadge key={m.id} iconKey={m.iconKey} size="sm" />
                  ))}
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-[var(--border-subtle)] flex items-start gap-2.5 text-sm text-[var(--text-muted)] leading-relaxed">
              <ShieldCheck
                className="w-4 h-4 shrink-0 mt-0.5 text-[var(--jc-forest)] dark:text-[var(--jc-sage-accent)]"
                aria-hidden="true"
              />
              <span>
                Pour les transferts directs, utilisez uniquement le numéro et le titulaire affichés
                dans la demande de règlement. Sinon, confirmez sur WhatsApp. Le numéro de contact
                n’est pas une instruction de transfert.
              </span>
            </div>
          </div>

          <div className="lg:col-span-7 min-w-0 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 sm:p-7">
            <h3 className="text-lg font-bold text-[var(--text-main)] mb-1.5">Écrire au support</h3>
            <p className="text-sm text-[var(--text-muted)] mb-6 leading-relaxed">
              Préparez votre message puis envoyez-le directement dans WhatsApp. Ne communiquez aucun
              mot de passe, code PIN ou code de validation.
            </p>

            {isSubmitted ? (
              <div className="py-8 text-center space-y-4">
                <div className="w-14 h-14 mx-auto rounded-full flex items-center justify-center bg-[var(--jc-ok-bg)] text-[var(--jc-ok-fg)] border border-[var(--jc-ok-border)]">
                  <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
                </div>
                <h4 className="text-base font-bold text-[var(--text-main)]">
                  Votre message est prêt
                </h4>
                <p className="text-sm text-[var(--text-muted)] max-w-sm mx-auto leading-relaxed">
                  Vérifiez votre demande, puis ouvrez WhatsApp pour l’envoyer. Aucun message n’a
                  encore été transmis.
                </p>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                  <a
                    href={preparedMessage}
                    onClick={()=>trackStoreEvent('open_whatsapp_contact',{source:'contact_form'})}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="jc-primary inline-flex items-center gap-2 px-5 py-3 rounded-lg font-bold text-sm"
                  >
                    <MessageCircle size={16} aria-hidden="true" />
                    <span>Ouvrir WhatsApp</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setIsSubmitted(false)}
                    className="text-sm font-semibold underline underline-offset-4 text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                  >
                    Modifier ou préparer un nouveau message
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="contact-name" className="text-sm font-bold text-[var(--text-main)]">
                      Votre nom ou prénom *
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      required
                      maxLength={100}
                      autoComplete="name"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="Ex : Stéphane"
                      className="jc-checkout-input !mt-1"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="contact-contact"
                      className="text-sm font-bold text-[var(--text-main)]"
                    >
                      Numéro WhatsApp ou e-mail *
                    </label>
                    <input
                      id="contact-contact"
                      type="text"
                      required
                      maxLength={100}
                      value={formData.contact}
                      onChange={(e) => setFormData({ ...formData, contact: e.target.value })}
                      placeholder="Ex : +226 XX XX XX XX"
                      className="jc-checkout-input !mt-1"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="contact-subject"
                    className="text-sm font-bold text-[var(--text-main)]"
                  >
                    Objet de la demande
                  </label>
                  <input
                    id="contact-subject"
                    type="text"
                    value={formData.subject}
                    onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                    placeholder="Ex : Information Canva Pro, ChatGPT ou Pack Cinéma"
                    className="jc-checkout-input !mt-1"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="contact-message"
                    className="text-sm font-bold text-[var(--text-main)]"
                  >
                    Message *
                  </label>
                  <textarea
                    id="contact-message"
                    required
                    rows={4}
                    maxLength={1000}
                    value={formData.message}
                    onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                    placeholder="Expliquez ce que vous souhaitez commander ou savoir…"
                    className="jc-checkout-input !mt-1 resize-y"
                  />
                </div>

                <button
                  type="submit"
                  className="jc-primary w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg font-bold text-sm cursor-pointer"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  <span>Préparer ma demande</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
