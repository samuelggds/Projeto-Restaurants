(() => {
  'use strict';

  const measurementId = 'G-XWQS254MB2';
  const preferenceKey = 'gastronexa:commercial-analytics:v1';
  const disableKey = 'ga-disable-' + measurementId;
  const cookiePrefix = 'gxcommercial';
  const hosts = new Set(['www.gastronexa.com.br', 'gastronexa.com.br']);
  const titles = new Map([
    ['/', 'GastroNexa | Sistema de gestão para restaurantes'],
    ['/ativar/restaurante', 'Cadastrar meu restaurante | GastroNexa'],
    ['/solucoes/sistema-para-restaurantes', 'Sistema de gestão para restaurantes | GastroNexa'],
    ['/solucoes/cardapio-digital', 'Cardápio digital com QR Code para restaurantes | GastroNexa'],
    ['/solucoes/delivery-proprio', 'Sistema de delivery próprio para restaurantes | GastroNexa'],
    ['/solucoes/whatsapp-ia', 'Atendimento com IA no WhatsApp para restaurantes | GastroNexa'],
    ['/solucoes/sistema-para-pizzarias', 'Sistema para pizzarias | GastroNexa'],
    ['/solucoes/sistema-para-hamburguerias', 'Sistema para hamburguerias | GastroNexa'],
  ]);
  const pathOf = (url) => url.pathname.replace(/\/+$/u, '') || '/';
  const allowed = (url) => {
    if (url.protocol !== 'https:' || !hosts.has(url.hostname) || !titles.has(pathOf(url))) {
      return false;
    }
    // Fail closed on unrecognized URL parameters; never pass arbitrary campaign or tracking IDs.
    for (const [key, value] of url.searchParams) {
      if (key === 'utm_source' && ['chatgpt.com', 'google', 'bing'].includes(value)) continue;
      if (pathOf(url) !== '/ativar/restaurante') return false;
      if (key === 'plano' && ['BASICO', 'PREMIUM', 'GESTAO_TOTAL'].includes(value)) continue;
      if (key === 'modelo' && ['PIZZARIA', 'HAMBURGUERIA', 'ACAITERIA', 'RESTAURANTE'].includes(value))
        continue;
      return false;
    }
    return true;
  };
  const initialUrl = new URL(location.href);
  if (
    window.top !== window.self ||
    !allowed(initialUrl) ||
    document.getElementById('gx-analytics-preferences')
  ) {
    return;
  }

  const initialPath = pathOf(initialUrl);
  const active = () => {
    const current = new URL(location.href);
    return allowed(current) && pathOf(current) === initialPath;
  };
  const referrer = (() => {
    try {
      const source = new URL(document.referrer);
      return ['http:', 'https:'].includes(source.protocol) ? source.origin + '/' : '';
    } catch {
      return '';
    }
  })();
  const pageContext = {
    page_location: initialUrl.origin + initialPath,
    page_title: titles.get(initialPath),
    page_referrer: referrer,
  };

  function readChoice() {
    try {
      const stored = localStorage.getItem(preferenceKey);
      return stored === 'granted' || stored === 'denied' ? stored : null;
    } catch {
      return null;
    }
  }

  let choice = readChoice();
  let initialized = false;
  let script = null;
  let trialReported = false;
  let contactReported = false;
  window[disableKey] = true;

  const denied = {
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  };
  const granted = { ...denied, analytics_storage: 'granted' };

  function command() {
    window.dataLayer.push(arguments);
  }

  function removeAnalyticsCookies() {
    for (const item of document.cookie.split(';')) {
      const name = item.split('=')[0].trim();
      if (name.startsWith(cookiePrefix + '_') || name.startsWith('_' + cookiePrefix + '_')) {
        document.cookie = name + '=; Max-Age=0; Path=/; Secure; SameSite=Lax';
      }
    }
  }

  function stop() {
    window[disableKey] = true;
    if (initialized) command('consent', 'update', denied);
    removeAnalyticsCookies();
  }

  function track(name, parameters = {}) {
    if (choice !== 'granted' || !initialized || !active() || window[disableKey]) return;
    command('event', name, { ...pageContext, ...parameters, send_to: measurementId });
  }

  function start() {
    if (choice !== 'granted' || !active()) return;
    window[disableKey] = false;
    if (initialized) {
      command('consent', 'update', granted);
      if (script) return;
    } else {
      window.dataLayer = window.dataLayer || [];
      window.gtag = command;
      command('consent', 'default', denied);
      command('consent', 'update', granted);
      command('js', new Date());
      command('set', {
        ...pageContext,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        ads_data_redaction: true,
      });
      command('config', measurementId, {
        ...pageContext,
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        cookie_domain: 'none',
        cookie_prefix: cookiePrefix,
        cookie_expires: 7776000,
        cookie_update: false,
        cookie_flags: 'SameSite=Lax;Secure',
      });
      initialized = true;
      track('page_view');
    }
    // The Google script is never requested before an affirmative choice.
    script = document.createElement('script');
    script.async = true;
    script.referrerPolicy = 'no-referrer';
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId;
    script.addEventListener('error', () => {
      script.remove();
      script = null;
    });
    document.head.appendChild(script);
  }

  const preferences = document.createElement('div');
  preferences.id = 'gx-analytics-preferences';
  preferences.innerHTML = `
    <button class="gx-analytics-open" type="button" aria-expanded="false" aria-controls="gx-analytics-notice">Preferências de cookies</button>
    <section id="gx-analytics-notice" class="gx-analytics-notice" aria-labelledby="gx-analytics-heading" hidden>
      <h2 id="gx-analytics-heading">Sua privacidade</h2>
      <p>Com sua autorização, usamos o Google Analytics para medir visitas e ações comerciais. Recusar não impede o uso do site. Você pode alterar sua escolha a qualquer momento.</p>
      <a href="/cookies/">Política de cookies</a>
      <div class="gx-analytics-actions">
        <button type="button" data-choice="denied">Recusar cookies de análise</button>
        <button type="button" data-choice="granted">Aceitar cookies de análise</button>
      </div>
    </section>`;
  document.body.appendChild(preferences);
  const open = preferences.querySelector('.gx-analytics-open');
  const notice = preferences.querySelector('.gx-analytics-notice');

  function setVisible(visible) {
    notice.hidden = !visible;
    open.setAttribute('aria-expanded', String(visible));
  }

  function applyChoice(next, save) {
    choice = next;
    if (save) {
      try {
        localStorage.setItem(preferenceKey, next);
      } catch {
        // Storage restrictions must not block the website or force consent.
      }
    }
    if (next === 'granted') start();
    else stop();
    setVisible(next === null);
  }

  open.addEventListener('click', () => setVisible(notice.hidden));
  preferences.addEventListener('click', (event) => {
    const button = event.target.closest('[data-choice]');
    if (!button) return;
    applyChoice(button.dataset.choice, true);
    open.focus();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === preferenceKey || event.key === null) applyChoice(readChoice(), false);
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) applyChoice(readChoice(), false);
  });

  // A document containing a loaded third-party tag must not become a private SPA route.
  // Marketing navigation already uses ordinary links; guard programmatic route changes too.
  for (const method of ['pushState', 'replaceState']) {
    const original = history[method].bind(history);
    history[method] = (state, unused, url) => {
      if (url != null) {
        const target = new URL(url, location.href);
        if (
          target.origin === location.origin &&
          (!allowed(target) || pathOf(target) !== initialPath)
        ) {
          stop();
          if (method === 'replaceState') location.replace(target.href);
          else location.assign(target.href);
          return;
        }
      }
      original(state, unused, url);
    };
  }
  window.addEventListener('popstate', () => {
    if (!active()) {
      stop();
      location.reload();
    }
  });

  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('.gx-storefronts__open, [data-gx-demo]')) {
        track('demo_click');
        return;
      }
      const link = event.target.closest('a[href]');
      if (!link) return;
      const target = new URL(link.href, location.href);
      if (
        target.origin === location.origin &&
        pathOf(target) === '/ativar/restaurante' &&
        allowed(target)
      ) {
        track('trial_cta_click');
      } else if (
        target.origin === location.origin &&
        pathOf(target) === '/' &&
        ['#vitrines', '#plataforma', '#apresentacao'].includes(target.hash)
      ) {
        track('demo_click');
      }
    },
    true,
  );

  window.addEventListener('gx:commercial-contact-confirmed', () => {
    if (initialPath !== '/' || contactReported || choice !== 'granted' || !active()) return;
    contactReported = true;
    track('generate_lead', { lead_type: 'contact' });
  });
  window.addEventListener('gx:commercial-trial-confirmed', () => {
    if (initialPath !== '/ativar/restaurante' || trialReported || choice !== 'granted' || !active()) {
      return;
    }
    trialReported = true;
    track('generate_lead', { lead_type: 'trial' });
  });

  applyChoice(choice, false);
})();
