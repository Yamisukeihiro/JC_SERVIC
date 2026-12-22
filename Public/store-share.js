// CSP-compliant client helper for sharing static offer pages without React.
(() => {
  const copyFallback = (text) => {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-9999px';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.focus();
      area.select();
      area.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  };

  const copyText = async (text) => {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fallback below when Clipboard API is blocked (e.g. iframe preview).
      }
    }
    return copyFallback(text);
  };

  document.querySelectorAll('[data-share-box]').forEach((box) => {
    const shareUrl = window.location.href;
    const title = box.getAttribute('data-share-title') || document.title;
    const summary = box.getAttribute('data-share-text') || title;
    const statusEl = box.querySelector('[data-share-status]');
    const inputEl = box.querySelector('[data-share-url]');
    const waEl = box.querySelector('[data-share-whatsapp]');
    const copyBtn = box.querySelector('[data-share-copy]');
    const nativeBtn = box.querySelector('[data-share-native]');

    if (inputEl instanceof HTMLInputElement) {
      inputEl.value = shareUrl;
      inputEl.addEventListener('focus', () => inputEl.select());
    }

    if (waEl instanceof HTMLAnchorElement) {
      waEl.href = 'https://wa.me/?text=' + encodeURIComponent(summary + ' — ' + shareUrl);
    }

    const setStatus = (msg) => {
      if (statusEl) statusEl.textContent = msg;
    };

    const revealManual = () => {
      if (inputEl instanceof HTMLInputElement) {
        inputEl.hidden = false;
        inputEl.focus();
        inputEl.select();
      }
    };

    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const ok = await copyText(shareUrl);
        if (ok) {
          if (inputEl instanceof HTMLInputElement) inputEl.hidden = true;
          setStatus('Lien copié.');
        } else {
          revealManual();
          setStatus('Sélectionnez le lien ci-dessous pour le copier.');
        }
      });
    }

    if (nativeBtn) {
      nativeBtn.addEventListener('click', async () => {
        if (typeof navigator.share === 'function') {
          try {
            await navigator.share({ title, text: summary, url: shareUrl });
            setStatus('Fiche partagée.');
            return;
          } catch (err) {
            if (err && err.name === 'AbortError') return;
          }
        }
        const ok = await copyText(shareUrl);
        if (ok) {
          setStatus('Lien copié.');
        } else {
          revealManual();
          setStatus('Sélectionnez le lien ci-dessous pour le copier.');
        }
      });
    }
  });
})();
