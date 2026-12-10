import { PAYMENT_METHODS } from '../../../data/services';
import { BUSINESS, whatsappUrl } from '../../../config/business';
import React, { useState } from 'react';
import { MessageCircle, Clock, Smartphone, Send, CheckCircle2, ShieldCheck } from 'lucide-react';
import { BrandIconBadge } from '../../../components/ServiceIcons';
import { useApp } from '../context/AppContext';

export const ContactSection: React.FC = () => {
  const { isDarkMode } = useApp();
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

  const preparedMessage = whatsappUrl(`Bonjour ${BUSINESS.name},\nNom : ${formData.name.trim()}\nContact : ${formData.contact.trim()}\nObjet : ${formData.subject.trim()}\nMessage : ${formData.message.trim()}`);
  return (
    <section id="contact" className="py-14 sm:py-20 transition-colors duration-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <span
            className="text-xs font-black uppercase tracking-widest block mb-1"
            style={{ color: isDarkMode ? '#FFCF85' : '#A45510' }}
          >
            Assistance et contact
          </span>
          <h2
            className="text-2xl sm:text-4xl font-black tracking-tight"
            style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
          >
            Contactez Notre Équipe
          </h2>
          <p
            className="text-sm font-medium mt-2"
            style={{ color: isDarkMode ? '#CED1E4' : '#55596D' }}
          >
            Pour toute question ou commande spécifique, discutez en direct avec nous sur WhatsApp ou envoyez votre message.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Colonne Coordonnées */}
          <div
            className="lg:col-span-5 min-w-0 rounded-3xl border p-4 sm:p-8 space-y-6 shadow-md"
            style={{
              backgroundColor: isDarkMode ? '#202443' : '#FFFFFF',
              borderColor: isDarkMode ? 'rgba(249, 244, 233, 0.15)' : 'rgba(16, 19, 49, 0.12)',
            }}
          >
            <h3
              className="text-lg font-black"
              style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
            >
              Coordonnées Directes
            </h3>

            {/* WhatsApp */}
            <div className="flex items-start gap-4">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-md text-white"
                style={{ backgroundColor: '#25D366' }}
              >
                <MessageCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <strong
                  className="text-sm font-black block"
                  style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
                >
                  WhatsApp JC Services
                </strong>
                <p
                  className="text-xs font-mono font-bold"
                  style={{ color: isDarkMode ? '#CED1E4' : '#55596D' }}
                >
                  {BUSINESS.whatsappDisplay}
                </p>
                <a
                  href={whatsappUrl("Bonjour JC Services, j’ai une question.")}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-black hover:underline pt-1"
                  style={{ color: isDarkMode ? '#FFCF85' : '#A45510' }}
                >
                  Démarrer la discussion →
                </a>
              </div>
            </div>

            {/* Horaires */}
            <div className="flex items-start gap-4">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-md text-white"
                style={{ backgroundColor: '#39467E' }}
              >
                <Clock className="w-6 h-6" />
              </div>
              <div className="space-y-0.5">
                <strong
                  className="text-sm font-black block"
                  style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
                >
                  Horaires d'intervention
                </strong>
                <p
                  className="text-xs font-medium"
                  style={{ color: isDarkMode ? '#CED1E4' : '#55596D' }}
                >
                  Horaires à confirmer directement
                </p>
                <p className="text-[11px] text-slate-400">
                  
                </p>
              </div>
            </div>

            {/* Moyens de règlement */}
            <div className="flex items-start gap-4">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-md text-white"
                style={{ backgroundColor: '#A45510' }}
              >
                <Smartphone className="w-6 h-6" />
              </div>
              <div className="space-y-2 flex-1 min-w-0">
                <strong
                  className="text-sm font-black block"
                  style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
                >
                  Moyens de règlement à confirmer
                </strong>
                <p
                  className="text-xs font-medium"
                  style={{ color: isDarkMode ? '#CED1E4' : '#55596D' }}
                >
                  {PAYMENT_METHODS.map(m=>m.name).join(', ')}. Instructions à confirmer sur WhatsApp.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {PAYMENT_METHODS.map(m=><BrandIconBadge key={m.id} iconKey={m.iconKey} size="sm"/>)}
                </div>
              </div>
            </div>

            <div
              className="pt-4 border-t flex items-center gap-2 text-xs font-bold"
              style={{
                borderColor: isDarkMode ? 'rgba(249, 244, 233, 0.1)' : 'rgba(16, 19, 49, 0.1)',
                color: '#39467E',
              }}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Pour les transferts directs, utilisez uniquement le numéro et le titulaire affichés dans la demande de règlement. Sinon, confirmez sur WhatsApp. Le numéro de contact n’est pas une instruction de transfert.</span>
            </div>
          </div>

          {/* Colonne Formulaire */}
          <div
            className="lg:col-span-7 min-w-0 rounded-3xl border p-4 sm:p-8 shadow-md"
            style={{
              backgroundColor: isDarkMode ? '#202443' : '#FFFFFF',
              borderColor: isDarkMode ? 'rgba(249, 244, 233, 0.15)' : 'rgba(16, 19, 49, 0.12)',
            }}
          >
            <h3
              className="text-lg font-black mb-2"
              style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
            >
              Écrire au support
            </h3>
            <p
              className="text-xs font-medium mb-6"
              style={{ color: isDarkMode ? '#CED1E4' : '#55596D' }}
            >
              Préparez votre message puis envoyez-le directement dans WhatsApp. Ne communiquez aucun mot de passe, code PIN ou code de validation.
            </p>

            {isSubmitted ? (
              <div className="py-8 text-center space-y-3">
                <div
                  className="w-14 h-14 mx-auto rounded-full flex items-center justify-center text-white"
                  style={{ backgroundColor: '#A45510' }}
                >
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h4
                  className="text-base font-black"
                  style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
                >
                  Votre message est prêt
                </h4>
                <p
                  className="text-xs font-medium max-w-sm mx-auto"
                  style={{ color: isDarkMode ? '#CED1E4' : '#55596D' }}
                >
                  Vérifiez votre demande, puis ouvrez WhatsApp pour l’envoyer. Aucun message n’a encore été transmis.
                </p>
                <a href={preparedMessage} target="_blank" rel="noopener noreferrer" className="jc-primary inline-flex px-4 py-3 rounded-lg font-bold text-sm">Ouvrir WhatsApp</a>
                <button
                  type="button"
                  onClick={() => {
                    setIsSubmitted(false);
                  }}
                  className="text-xs font-bold hover:underline"
                  style={{ color: isDarkMode ? '#FFCF85' : '#A45510' }}
                >
                  Modifier ou préparer un nouveau message
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="contact-name"
                      className="text-xs font-black"
                      style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
                    >
                      Votre nom ou prénom *
                    </label>
                    <input id="contact-name"
                      type="text"
                      required
                      maxLength={100} autoComplete="name" value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      placeholder="Ex: Stéphane"
                      className="w-full text-xs px-4 py-3 rounded-xl border focus:outline-none transition-colors"
                      style={{
                        backgroundColor: isDarkMode ? '#101331' : '#F9F4E9',
                        borderColor: isDarkMode ? 'rgba(249, 244, 233, 0.15)' : 'rgba(16, 19, 49, 0.15)',
                        color: isDarkMode ? '#F9F4E9' : '#101331',
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="contact-contact"
                      className="text-xs font-black"
                      style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
                    >
                      Numéro WhatsApp ou Email *
                    </label>
                    <input id="contact-contact"
                      type="text"
                      required
                      maxLength={100} value={formData.contact}
                      onChange={(e) => setFormData({ ...formData, contact: e.target.value })}
                      placeholder="Ex: +226 XX XX XX XX"
                      className="w-full text-xs px-4 py-3 rounded-xl border focus:outline-none transition-colors"
                      style={{
                        backgroundColor: isDarkMode ? '#101331' : '#F9F4E9',
                        borderColor: isDarkMode ? 'rgba(249, 244, 233, 0.15)' : 'rgba(16, 19, 49, 0.15)',
                        color: isDarkMode ? '#F9F4E9' : '#101331',
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="contact-subject"
                    className="text-xs font-black"
                    style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
                  >
                    Objet de la demande
                  </label>
                  <input id="contact-subject"
                    type="text"
                    value={formData.subject}
                    onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
                    placeholder="Ex: Information Canva Pro, ChatGPT ou Pack Cinéma"
                    className="w-full text-xs px-4 py-3 rounded-xl border focus:outline-none transition-colors"
                    style={{
                      backgroundColor: isDarkMode ? '#101331' : '#F9F4E9',
                      borderColor: isDarkMode ? 'rgba(249, 244, 233, 0.15)' : 'rgba(16, 19, 49, 0.15)',
                      color: isDarkMode ? '#F9F4E9' : '#101331',
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="contact-message"
                    className="text-xs font-black"
                    style={{ color: isDarkMode ? '#F9F4E9' : '#101331' }}
                  >
                    Message *
                  </label>
                  <textarea id="contact-message"
                    required
                    rows={4}
                    maxLength={1000} value={formData.message}
                    onChange={(e) => setFormData({ ...formData, message: e.target.value })}
                    placeholder="Expliquez ce que vous souhaitez commander ou savoir..."
                    className="w-full text-xs px-4 py-3 rounded-xl border focus:outline-none transition-colors resize-none"
                    style={{
                      backgroundColor: isDarkMode ? '#101331' : '#F9F4E9',
                      borderColor: isDarkMode ? 'rgba(249, 244, 233, 0.15)' : 'rgba(16, 19, 49, 0.15)',
                      color: isDarkMode ? '#F9F4E9' : '#101331',
                    }}
                  />
                </div>

                <button
                  type="submit"
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl font-black text-xs text-white shadow-md transition-all active:scale-95 disabled:opacity-60 cursor-pointer hover:opacity-95"
                  style={{ backgroundColor: '#A45510' }}
                >
                  <Send className="w-4 h-4" />
                  Préparer ma demande
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
