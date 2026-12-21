import React, { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Upload } from 'lucide-react';
import type { CatalogueProduct } from '../domain/catalogueReconciliation';
import {
  ConfirmDialog,
  FeedbackBanner,
  StatusBadge,
  type ConfirmRequest,
} from '../../../shared/ui/ManagerPrimitives';

export type Logo = { mime: 'image/png' | 'image/jpeg'; logo: string };

export async function prepareLogo(file: File): Promise<Logo> {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  )
    throw Error('Choisissez une image PNG, JPEG ou WebP de 5 Mo maximum.');
  const raw = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = raw;
  });
  if (
    !image.naturalWidth ||
    !image.naturalHeight ||
    image.naturalWidth * image.naturalHeight > 25000000
  )
    throw Error('Dimensions non prises en charge.');
  const canvas = document.createElement('canvas');
  const ratio = Math.min(
    1,
    256 / Math.max(image.naturalWidth, image.naturalHeight)
  );
  canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw Error();
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  let mime: Logo['mime'] = 'image/png';
  let data = canvas.toDataURL(mime).split(',')[1];
  if (data.length > 65536) {
    mime = 'image/jpeg';
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    data = canvas.toDataURL(mime, 0.8).split(',')[1];
  }
  if (data.length > 65536)
    throw Error('Logo trop volumineux après compression.');
  return { mime, logo: data };
}

export function ManagerOfferPublication({
  client,
  product,
  onChanged,
}: {
  client: SupabaseClient;
  product: CatalogueProduct;
  onChanged: () => Promise<void>;
}) {
  const [description, setDescription] = useState('');
  const [logo, setLogo] = useState<Logo | null>(null);
  const [published, setPublished] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  const [messageTone, setMessageTone] = useState<'success' | 'error' | 'info'>('info');
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null);
  const lock = useRef(false);

  useEffect(() => {
    let live = true;
    setReady(false);
    void client
      .rpc('jc_manager_offer_content_v2', { p_id: product.id })
      .then((r) => {
        if (!live) return;
        if (r.error) {
          setMessageTone('error');
          setMessage('Fiche indisponible. Actualisez.');
          return;
        }
        const d = r.data;
        if (d) {
          setDescription(d.description);
          setLogo({ mime: d.mime, logo: d.logo });
          setPublished(d.published === true);
        }
        setReady(true);
      });
    return () => {
      live = false;
    };
  }, [client, product.id]);

  const upload = async (file?: File) => {
    if (!file || lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    setConfirmed(false);
    try {
      setLogo(await prepareLogo(file));
    } catch (e) {
      setMessageTone('error');
      setMessage(e instanceof Error ? e.message : 'Logo illisible.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const executeSave = async (publish: boolean) => {
    if (
      lock.current ||
      !ready ||
      !logo ||
      description.trim().length < 10 ||
      (publish && !confirmed)
    )
      return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const r = await client.rpc('jc_save_manager_offer_content_v2', {
        p_id: product.id,
        p_description: description.trim(),
        p_mime: logo.mime,
        p_logo: logo.logo,
        p_publish: publish,
        p_confirmed: confirmed,
      });
      if (r.error || r.data !== product.id) throw Error();
      setPublished(publish);
      setConfirmed(false);
      setMessageTone('success');
      setMessage(
        publish
          ? 'Offre publiée sur JC Store.'
          : 'Brouillon enregistré. Offre non publique.'
      );
      await onChanged();
    } catch {
      setMessageTone('error');
      setMessage(
        'Opération non confirmée. Vérifiez l’état de la fiche avant de recommencer.'
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const requestSave = (publish: boolean) => {
    if (
      lock.current ||
      !ready ||
      !logo ||
      description.trim().length < 10 ||
      (publish && !confirmed)
    )
      return;
    setConfirmRequest({
      title: publish
        ? `Publier ${product.name} sur JC Store ?`
        : published
          ? `Retirer ${product.name} du Store ?`
          : `Enregistrer le brouillon de ${product.name} ?`,
      message: publish
        ? 'Cette offre et ses tarifs seront visibles sur la boutique publique JC Store.'
        : 'L’offre sera enregistrée en brouillon interne et ne sera pas affichée sur la boutique publique.',
      confirmLabel: publish
        ? 'Publier'
        : published
          ? 'Retirer du Store'
          : 'Enregistrer le brouillon',
      tone: !publish && published ? 'danger' : 'primary',
      onConfirm: () => executeSave(publish),
    });
  };

  return (
    <section
      className="manager-form jc-offer-pub-panel"
      aria-label={'Publication de ' + product.name}
    >
      <div className="jc-offer-pub-head">
        <h4>Fiche boutique — {product.name}</h4>
        <StatusBadge tone={published ? 'ok' : 'neutral'}>
          {published ? 'Publiée sur JC Store' : 'Non publiée'}
        </StatusBadge>
      </div>

      <p className="manager-footnote">Modifiez ici la description, le logo et la publication. Le nom, la catégorie et les tarifs de cette offre ne sont pas encore éditables.</p>
      <label>
        Description publique
        <textarea
          maxLength={1000}
          rows={3}
          value={description}
          disabled={!ready || busy}
          onChange={(e) => {
            setDescription(e.target.value);
            setConfirmed(false);
          }}
        />
      </label>

      <div className="jc-logo-upload-row">
        <label className="jc-logo-upload-field">
          <span className="jc-inline-label">
            <Upload size={14} aria-hidden="true" />
            Logo du produit
          </span>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={!ready || busy}
            onChange={(e) => void upload(e.target.files?.[0])}
          />
        </label>
        {logo && (
          <div className="jc-logo-preview-box">
            <img
              alt="Aperçu du logo"
              src={'data:' + logo.mime + ';base64,' + logo.logo}
              width={84}
              height={84}
            />
          </div>
        )}
      </div>

      <label className="manager-checkbox">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={!ready || busy}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        Je confirme les droits de vente et d’utilisation du logo, les tarifs et la disponibilité.
      </label>

      <div className="manager-line">
        <button
          type="button"
          className={published ? 'jc-v2-danger' : undefined}
          disabled={!ready || busy || !logo || description.trim().length < 10}
          onClick={() => requestSave(false)}
        >
          {published ? 'Retirer du Store' : 'Enregistrer le brouillon'}
        </button>
        <button
          type="button"
          className="jc-v2-primary"
          disabled={
            !ready ||
            busy ||
            !logo ||
            description.trim().length < 10 ||
            !confirmed
          }
          onClick={() => requestSave(true)}
        >
          {published ? 'Mettre à jour la publication' : 'Publier sur JC Store'}
        </button>
      </div>

      {message && (
        <FeedbackBanner
          tone={messageTone}
          message={message}
          onDismiss={() => setMessage('')}
        />
      )}

      <ConfirmDialog
        request={confirmRequest}
        busy={busy}
        onClose={() => setConfirmRequest(null)}
      />
    </section>
  );
}
