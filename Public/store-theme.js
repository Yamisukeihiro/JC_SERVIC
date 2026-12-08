// Share the storefront preference with the pages that also work without React.
try {
  if (localStorage.getItem('jc_theme') === 'dark') {
    document.documentElement.dataset.theme = 'dark';
  }
} catch {
  // Private browsing can disable storage. The light palette remains readable.
}
