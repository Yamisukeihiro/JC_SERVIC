import { useSyncExternalStore } from 'react';

// Keep the same breakpoint as the existing Store bottom bar.
const phones = window.matchMedia('(max-width: 700px)');
function subscribe(notify: () => void) {
  phones.addEventListener('change', notify);
  return () => phones.removeEventListener('change', notify);
}
const matches = () => phones.matches;
export function useStoreMobile() {
  return useSyncExternalStore(subscribe, matches);
}
