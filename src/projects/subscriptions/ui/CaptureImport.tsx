import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkCapture, type CheckInput, type CheckResult } from '../domain/captureChecks';
import { ScanText, TriangleAlert } from 'lucide-react';
import { parseCapture, matchCapture, type Capture } from '../domain/subscriptionCapture';
import { CaptureError, readCapture } from './readCapture';
import type { OfferProductOption, OfferPriceOption } from './SubscriptionManagement';

const fr = (value: string) => value.split('-').reverse().join('/');
const money = (value: number) => value.toLocaleString('fr-FR') + ' FCFA';

export function CaptureImport({ products, prices, busy, onReview, onApply }: {
  products: OfferProductOption[];
  prices: OfferPriceOption[];
  busy: boolean;
  onReview: (pending: boolean) => void;
  onApply: (capture: Capture, match: ReturnType<typeof matchCapture>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const reading = useRef<AbortController | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [review, setReview] = useState<Capture | null>(null);
  const [uncertain, setUncertain] = useState(false);
  useEffect(() => () => reading.current?.abort(), []);

  function reset() {
    reading.current?.abort();
    reading.current = null;
    setReview(null);
    setMessage('');
    setError('');
    onReview(false);
  }

  async function scan(file: File) {
    reset();
    const controller = new AbortController();
    reading.current = controller;
    onReview(true);
    setMessage('Préparation de la lecture sur cet appareil…');
    const timeout = window.setTimeout(() => {
      if (reading.current !== controller) return;
      reset();
      setError('Lecture trop longue. Recadrez la capture ou saisissez les informations à la main.');
    }, 60000);
    try {
      const result = await readCapture(file, controller.signal, value => {
        if (!controller.signal.aborted) setMessage('Lecture de la capture… ' + value + ' %');
      });
      if (controller.signal.aborted) return;
      const data = parseCapture(result.text, products);
      if (!(data.name || data.phone || data.service || data.start || data.end || data.months || data.days)) {
        throw new CaptureError('Aucun abonnement identifié. Recadrez la capture ou continuez la saisie manuelle.');
      }
      setUncertain(!result.confidence || result.confidence < 80);
      setReview(data);
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(e instanceof CaptureError ? e.message :
        'Lecture indisponible. Vérifiez votre connexion, essayez une autre capture ou saisissez la fiche à la main.');
      onReview(false);
    } finally {
      window.clearTimeout(timeout);
      if (reading.current === controller) {
        reading.current = null;
        setMessage('');
      }
    }
  }
  const match = review && matchCapture(review, products, prices);
  const mismatch = match && review?.amount && review.amount !== match.price.unit_price;
  return <section className="jc-capture jc-form-span-full" aria-label="Import par capture">
    <input type="file" hidden aria-label="Choisir une capture" accept="image/png,image/jpeg,image/webp" ref={input}
      onChange={e => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (file) void scan(file);
      }} />
    {!message && !review && <>
      <button type="button" disabled={busy} onClick={() => input.current?.click()}>
        <ScanText size={18} aria-hidden="true" />Importer une capture
      </button>
      <small>Une seule fiche par image. PNG, JPG ou WebP, 8 Mo max. La capture reste sur cet appareil.</small>
    </>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {review && <>
      <strong role="status">Informations à vérifier</strong>
      <dl>
        {[
          ['Client', review.name || 'À identifier'],
          ['Téléphone', review.phone || 'Non détecté'],
          ['Service', review.service || 'À préciser'],
          ['Formule', review.plan || 'Non détectée'],
          ['Début', fr(review.start) || 'À préciser'],
          ['Durée', review.months ? review.months + ' mois' : review.days ? review.days + ' jours' : 'À vérifier'],
          [review.end ? 'Fin lue' : 'Fin calculée', fr(review.end || review.expectedEnd) || 'À préciser'],
          ['Montant lu', review.amount ? money(review.amount) : 'Non détecté'],
        ].map(([title, value]) => <div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}
      </dl>
      <small>{match ? 'Catalogue · ' + match.product.name + ' · ' + match.price.duration + ' · ' + money(match.price.unit_price)
        : 'Aucune formule unique confirmée. Vous pourrez préciser le service ou choisir une offre.'}</small>
      {uncertain && <p className="jc-capture-warning">Lecture incertaine. Vérifiez chaque champ.</p>}
      {review.warnings.map(w => <p className="jc-capture-warning" key={w}>{w}</p>)}
      {!!mismatch && <p className="jc-capture-warning"><TriangleAlert size={16} aria-hidden="true" />
        Montant différent du tarif. Le prix du catalogue est conservé.</p>}
      <small>La fin de validité est exclue. Aucun règlement ne sera créé. Le préremplissage remplace le client,
        le service et les dates du brouillon. Le compte et les notes sont conservés.</small>
      <button type="button" className="jc-v2-primary" disabled={busy}
        onClick={() => { onApply(review, match || undefined); reset(); }}>Préremplir le formulaire</button>
    </>}
    {(message || review) && <button type="button" onClick={reset}>{message ? 'Arrêter la lecture' : 'Ignorer la capture'}</button>}
  </section>;
}

export function useCaptureReview(client: SupabaseClient, enabled: boolean, busy: boolean,
  draft: CheckInput, choose: (id: string, query: string) => void) {
  const [result, setResult] = useState<(CheckResult & { key: string }) | null>(null);
  const [confirmed, setConfirmed] = useState('');
  const key = enabled && (draft.customer || draft.name.trim() || draft.phone.trim()) ? JSON.stringify(draft) : '';
  useEffect(() => {
    setResult(null);
    setConfirmed('');
    if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const timeout = setTimeout(() => controller.abort('timeout'), 15000);
      try {
        const check = await checkCapture(client, JSON.parse(key), controller.signal);
        if (!controller.signal.aborted) setResult({ key, ...check });
      } catch {
        if (!controller.signal.aborted || controller.signal.reason === 'timeout') {
          setResult({ key, customers: [], overlap: false, incomplete: true });
        }
      } finally {
        clearTimeout(timeout);
      }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [client, key]);
  const ready = key && result?.key === key;
  const checked = Boolean(ready && draft.start && draft.end && draft.label.trim() && confirmed === key);
  const review = enabled && <div className="jc-capture-review jc-form-span-full">
    {!key ? <small>Choisissez un client ou cochez « Nouveau client ».</small>
      : !ready ? <small role="status">Recherche de doublons…</small> : <>
        {result.customers.length > 0 && <>
          <p className="jc-capture-warning" role="alert">Client déjà présent avec ce nom ou ce numéro.</p>
          {result.customers.slice(0, 5).map(c => <button type="button" key={c.id} disabled={busy}
            onClick={() => choose(c.id, c.phone || c.name)}>Utiliser {c.name} {c.phone}</button>)}
        </>}
        {result.overlap && <p role="alert" className="jc-capture-warning">Doublon possible. Une période du même service
          couvre déjà ces dates en partie ou en totalité. Vérifiez avant de créer une autre fiche.</p>}
        {result.incomplete && <p role="alert" className="jc-capture-warning">Recherche de doublons incomplète.
          Vérifiez le registre avant de continuer.</p>}
        <label className="manager-checkbox">
          <input type="checkbox" checked={checked} disabled={busy || !draft.start || !draft.end || !draft.label.trim()}
            onChange={e => setConfirmed(e.target.checked ? key : '')} />
          {result.overlap || result.customers.length || result.incomplete
            ? 'J’ai vérifié les alertes et je confirme la création d’une nouvelle fiche.'
            : 'J’ai vérifié le client, le service et les dates.'}
        </label>
      </>}
  </div>;
  return { review, validated: !enabled || checked };
}
