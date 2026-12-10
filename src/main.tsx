import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ThemeProvider } from './context/ThemeContext';
import './index.css';

if (typeof globalThis === 'undefined' && typeof window !== 'undefined') {
  (window as any).globalThis = window;
}

if (typeof Array.prototype.flat !== 'function') {
  Object.defineProperty(Array.prototype, 'flat', {
    configurable: true,
    writable: true,
    value: function (depth: number = 1) {
      const flatten = (arr: any[], d: number): any[] =>
        d > 0
          ? arr.reduce((acc: any[], val: any) => acc.concat(Array.isArray(val) ? flatten(val, d - 1) : [val]), [])
          : arr.slice();
      return flatten(this, Math.floor(depth));
    }
  });
}

if (typeof Array.prototype.flatMap !== 'function') {
  Object.defineProperty(Array.prototype, 'flatMap', {
    configurable: true,
    writable: true,
    value: function (callback: (value: any, index: number, array: any[]) => any, thisArg?: any) {
      return Array.prototype.map.call(this, callback, thisArg).flat(1);
    }
  });
}

if (typeof Promise !== 'undefined' && typeof (Promise as any).allSettled !== 'function') {
  (Promise as any).allSettled = (promises: Iterable<Promise<unknown>>) =>
    Promise.all(
      Array.from(promises).map((p) =>
        Promise.resolve(p).then(
          (value) => ({ status: 'fulfilled' as const, value }),
          (reason) => ({ status: 'rejected' as const, reason })
        )
      )
    );
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    let refreshingSw = false;
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || refreshingSw) return;
      try {
        const lastReload = Number(window.sessionStorage.getItem('grow_sw_reloaded_at') || '0');
        if (Date.now() - lastReload < 15_000) return;
        window.sessionStorage.setItem('grow_sw_reloaded_at', String(Date.now()));
      } catch {}
      refreshingSw = true;
      window.location.reload();
    });

    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (registration && typeof registration.update === 'function') {
          registration.update().catch(() => {});
          setInterval(() => {
            registration.update().catch(() => {});
          }, 5 * 60 * 1000);
        }
      }
    });
  } catch {
    // Ignore on older browsers / WebViews without SW support
  }
}

createRoot(document.getElementById('root')!).render(
  <ThemeProvider>
    <App />
  </ThemeProvider>
);
