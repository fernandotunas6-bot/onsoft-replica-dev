/**
 * Analytics utility for Google Tag Manager integration
 * Uses environment variables to conditionally load GTM in production
 */

declare global {
  interface Window {
    dataLayer: unknown[];
    gtag: (...args: unknown[]) => void;
  }
}

export const GTM_ID = import.meta.env.VITE_GTM_ID || '';
const IS_PRODUCTION = import.meta.env.PROD;

/**
 * Initialize Google Tag Manager
 * Only loads GTM if VITE_GTM_ID environment variable is set AND in production mode
 */
export const initGTM = (): void => {
  // Sem registos na consola em produção: o site público corre sem GTM por omissão.
  if (!GTM_ID || !IS_PRODUCTION) return;

  // Initialize dataLayer
  window.dataLayer = window.dataLayer || [];

  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });

  // Ficheiro externo e não o excerto em linha da Google: a CSP do WEB só deixa correr
  // ficheiros (scripts/siga/static-csp.mjs, que abre esta origem quando há VITE_GTM_ID).
  const gtmScript = document.createElement('script');
  gtmScript.async = true;
  gtmScript.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(GTM_ID)}`;
  document.head.appendChild(gtmScript);

  // GTM noscript fallback
  const noscript = document.createElement('noscript');
  noscript.innerHTML = `
    <iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_ID}"
    height="0" width="0" style="display:none;visibility:hidden"></iframe>
  `;
  document.body.insertBefore(noscript, document.body.firstChild);
};

/**
 * Track custom events
 * @param eventName - The event name
 * @param parameters - Event parameters
 */
export const trackEvent = (eventName: string, parameters?: Record<string, unknown>): void => {
  if (!GTM_ID || !IS_PRODUCTION || typeof window === 'undefined') return;

  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: eventName,
    ...parameters,
  });
};

/**
 * Track page views (useful for SPA route changes)
 * @param path - The page path
 * @param title - Optional page title
 */
export const trackPageView = (path: string, title?: string): void => {
  if (!GTM_ID || !IS_PRODUCTION || typeof window === 'undefined') return;

  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({
    event: 'page_view',
    page_path: path,
    page_title: title || document.title,
  });
};
