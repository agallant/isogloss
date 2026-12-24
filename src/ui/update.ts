import { signal } from '@preact/signals';

/** Set once a newer build is downloaded and waiting; calling it switches to that build. */
export const updateReady = signal<(() => void) | null>(null);

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const base = import.meta.env.BASE_URL;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Also fires when the very first worker takes over; only an accepted update should reload.
    if (reloading) location.reload();
  });
  const register = async () => {
    const reg = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base });
    const offer = () => {
      updateReady.value = () => {
        // Another tab may have switched already; then this one only needs to load the new build.
        if (!reg.waiting) return location.reload();
        reloading = true;
        reg.waiting.postMessage('activate');
      };
    };
    const watch = (worker: ServiceWorker | null) => {
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) offer();
      });
    };
    if (reg.waiting && navigator.serviceWorker.controller) offer();
    // An update started by another tab can be under way before this page starts listening.
    watch(reg.installing);
    reg.addEventListener('updatefound', () => watch(reg.installing));
    // An installed app can stay open for days, so look again whenever it comes to the front.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  };
  // Private browsing and storage limits can refuse the worker; the app still runs without it.
  register().catch((error: unknown) => console.warn('Offline mode unavailable', error));
}
