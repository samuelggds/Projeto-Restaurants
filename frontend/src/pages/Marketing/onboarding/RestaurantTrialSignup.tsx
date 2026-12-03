import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { MailCheck } from 'lucide-react';
import { validatePassword, PRIVILEGED_PASSWORD_POLICY } from '../../../features/password-policy';
import {
  RESTAURANT_CATEGORY_OPTIONS,
  type RestaurantCategory,
} from '../../../config/restaurantCategory';
import { isValidWhatsappOrderPhone } from '../../Home/domain/checkout';
import { demoStores, type DemoSlug } from '../landing/storefrontDemo/catalog';
import {
  requestRestaurantOpening,
  getTrialAvailability,
  loadTrialPlans,
  requestTrialCode,
  verifyTrialMenu,
  trialRequestError,
  type OpeningReceipt,
  type TrialChallenge,
  type TrialDetails,
  type TrialPlan,
} from './trialApi';
import OpeningStatus from './OpeningStatus';
import { RESTAURANT_TRIAL_PATH } from '../marketingPaths';
import { trialDuration } from '../trialDuration';
import { SignupMenuFields } from './SignupMenuFields';
import { SignupStorefrontEditor } from './SignupStorefrontEditor';
import { SignupStorefrontPreview } from './SignupStorefrontPreview';
import { useSignupStorefront } from './useSignupStorefront';
import { MAX_SIGNUP_PRODUCTS, useSignupMenu } from './useSignupMenu';
import './RestaurantTrialSignup.css';
import './SignupStorefrontEditor.css';

const storefronts: Partial<Record<RestaurantCategory, DemoSlug>> = {
  PIZZARIA: 'forno-alto',
  HAMBURGUERIA: 'braseiro-burger',
  ACAITERIA: 'acai-da-mata',
  RESTAURANTE: 'salvia-trattoria',
};
const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
// Keep this breakpoint aligned with SignupStorefrontEditor.css. On a narrow
// screen the full storefront sits below the form; do not create its document
// or load its assets while the user is editing a different part of the page.
const compactPreviewQuery = '(max-width: 47rem)';
function listenForCompactPreview(notify: () => void) {
  const query = window.matchMedia?.(compactPreviewQuery);
  query?.addEventListener?.('change', notify);
  return () => query?.removeEventListener?.('change', notify);
}
function isCompactPreview() {
  return window.matchMedia?.(compactPreviewQuery)?.matches ?? false;
}

export default function RestaurantTrialSignup() {
  const compactPreview = useSyncExternalStore(listenForCompactPreview, isCompactPreview, () => false);
  const [previewRequested, setPreviewRequested] = useState(false);
  const menu = useSignupMenu();
  const query = new URLSearchParams(window.location.search);
  const demoModel = (query.get('modelo') || '').toUpperCase();
  const demo = Object.hasOwn(storefronts, demoModel)
    ? demoStores[storefronts[demoModel as RestaurantCategory]]
    : null;
  const [category, setCategory] = useState<RestaurantCategory | ''>('');
  const [restaurantName, setRestaurantName] = useState('');
  const storefront = useSignupStorefront(category, restaurantName);
  const [requestedPlan, setRequestedPlan] = useState(query.get('plano') || 'BASICO');
  const [plans, setPlans] = useState<TrialPlan[] | null>(null);
  const [registration, setRegistration] = useState<'loading' | 'enabled' | 'contact' | 'error'>(
    'loading',
  );
  const [planRequest, setPlanRequest] = useState(0);
  const [details, setDetails] = useState<TrialDetails | null>(null);
  const [challenge, setChallenge] = useState<TrialChallenge | null>(null);
  const [receipt, setReceipt] = useState<OpeningReceipt | null>(null);
  const tracking = query.get('acompanhar') === '1';
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const codeInput = useRef<HTMLInputElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState('');
  const plan = plans?.find((item) => item.code === requestedPlan) || plans?.[0];
  const prepareMenu =
    !menu.session && (menu.files.length > 0 || menu.items.length > 0 || storefront.changed);
  const hasPendingPhotos = menu.files.some((file) => !file.processed);
  const selectedDemoSlug = category && storefronts[category];
  const photo = selectedDemoSlug
    ? demoStores[selectedDemoSlug].cover
    : category
      ? null
      : demo?.cover;

  useEffect(() => {
    document.title = tracking
      ? 'Acompanhar solicitação | GastroNexa'
      : 'Cadastrar meu restaurante | GastroNexa';
    if (tracking) return;
    const controller = new AbortController();
    getTrialAvailability(controller.signal)
      .then((mode) => {
        if (!controller.signal.aborted) setRegistration(mode);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRegistration('error');
      });
    loadTrialPlans(controller.signal)
      .then((available) => {
        if (!controller.signal.aborted) setPlans(available);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPlans([]);
      });
    return () => controller.abort();
  }, [planRequest, tracking]);

  useEffect(() => {
    if (menu.session) reviewHeading.current?.focus();
    else if (challenge) codeInput.current?.focus();
  }, [challenge, menu.session]);

  async function sendCode(values: TrialDetails) {
    if (pending.current) return;
    if (
      menu.session &&
      challenge &&
      details?.email === values.email &&
      Date.parse(menu.session.expiresAt) > Date.now()
    ) {
      setDetails(values);
      setEditing(false);
      setError('');
      menu.readFiles(menu.session);
      return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const next = await requestTrialCode(values.email);
      if (menu.session || (details && details.email !== values.email)) {
        storefront.clearUploads();
        menu.resetSession(details?.email === values.email);
      }
      if (challenge && !editing) setNotice('Novo código enviado. Use o código mais recente.');
      if (codeInput.current) codeInput.current.value = '';
      setDetails(values);
      setChallenge(next);
      setEditing(false);
    } catch (err) {
      if (isAxiosError(err) && err.response?.data?.code === 'TRIAL_SIGNUP_UNAVAILABLE') {
        setRegistration('contact');
        setChallenge(null);
        return;
      }
      setError(
        trialRequestError(
          err,
          'Não foi possível enviar o código. Confira sua conexão e tente novamente.',
        ),
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !category ||
      !plan ||
      registration !== 'enabled' ||
      pending.current ||
      menu.job ||
      storefront.reading
    )
      return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const read = (key: string) => String(values.get(key) || '').trim();
    const phone = form.elements.namedItem('whatsapp') as HTMLInputElement;
    phone.setCustomValidity(
      isValidWhatsappOrderPhone(phone.value) ? '' : 'Informe um número brasileiro com DDD.',
    );
    if (!form.reportValidity()) return;
    if (storefront.banners.some((b) => !b.title.trim())) {
      setError('Preencha o título de cada banner antes de continuar.');
      return;
    }
    void sendCode({
      email: read('email').toLowerCase(),
      restaurantName: read('restaurantName'),
      ownerName: read('ownerName'),
      whatsapp: read('whatsapp').replace(/\D/g, ''),
      whatsappNotifications: values.has('whatsappNotifications'),
      category,
      plan: plan.code,
      quotedMonthlyFee: plan.monthlyFee,
      quotedTrialDays: plan.trialDays,
    });
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challenge || !details || pending.current || menu.job || storefront.reading) return;
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const fields = new FormData(form);
    const password = String(fields.get('password') || '');
    if (!prepareMenu) {
      const passwordInput = form.elements.namedItem('password') as HTMLInputElement;
      const [passwordError] = validatePassword(password, password, PRIVILEGED_PASSWORD_POLICY);
      passwordInput.setCustomValidity(passwordError || '');
      if (!form.reportValidity()) return;
    }
    pending.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (prepareMenu) {
        const session = await verifyTrialMenu(
          details.email,
          challenge.challenge,
          String(fields.get('code') || ''),
        );
        menu.readFiles(session);
        return;
      }
      const skipPending = fields.has(menu.items.length ? 'useReviewedItems' : 'useTemplate');
      if (menu.session && hasPendingPhotos && !skipPending) {
        setError('Leia ou remova as fotos pendentes ou confirme que deseja continuar sem elas.');
        return;
      }
      if (menu.items.length > MAX_SIGNUP_PRODUCTS || menu.selection) {
        setError(
          'Você pode cadastrar até 100 produtos. Retire os itens que deseja cadastrar depois.',
        );
        return;
      }
      const proof = menu.session
        ? {
            menuToken: menu.session.menuToken,
            ...(menu.items.length ? { menuItems: menu.reviewedProducts() } : {}),
            ...(storefront.changed
              ? { storefront: await storefront.reviewedStorefront(menu.session.menuToken) }
              : {}),
          }
        : { challenge: challenge.challenge, code: String(fields.get('code') || '') };
      const result = await requestRestaurantOpening({
        ...details,
        ...proof,
        password,
      });
      setReceipt(result);
      if (result.status === 'PENDING' || result.status === 'APPROVED') {
        window.dispatchEvent(new Event('gx:commercial-trial-confirmed'));
      }
      storefront.clearUploads();
      menu.clear();
      setChallenge(null);
    } catch (err) {
      if (isAxiosError(err) && err.response?.data?.code === 'TRIAL_SIGNUP_UNAVAILABLE') {
        setRegistration('contact');
        setChallenge(null);
      } else if (isAxiosError(err) && err.response?.data?.code === 'TRIAL_PLAN_CHANGED') {
        setEditing(true);
        setPlans(null);
        setPlanRequest((previous) => previous + 1);
        setError(
          'As condições desse plano mudaram. Revise o plano atualizado e confirme sua escolha.',
        );
      } else if (isAxiosError(err) && err.response?.data?.code === 'TRIAL_MENU_SESSION_INVALID') {
        storefront.clearUploads();
        menu.resetSession();
        setChallenge(null);
        setError('A verificação expirou. Peça um novo código para continuar com seus produtos.');
      } else {
        setError(
          trialRequestError(
            err,
            err instanceof Error && !isAxiosError(err)
              ? err.message
              : menu.session
                ? 'Confira os dados e tente enviar novamente.'
                : 'Não foi possível confirmar o código ou o cadastro. Tente novamente.',
          ),
        );
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const showPreview = registration === 'enabled' && !tracking && !receipt;
  const mountPreview = showPreview && (!compactPreview || previewRequested);
  function toggleMobilePreview(open: boolean) {
    setPreviewRequested(open);
    const target = document.getElementById(open ? 'gx-signup-preview' : 'gx-trial-title');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'start' });
  }
  return (
    <main className="gx-trial">
      <header className="gx-trial__nav">
        <a className="gx-trial__brand" href="/" aria-label="GastroNexa, página inicial">
          <img src="/gastronexa-logo.svg" alt="" />
          <span>GastroNexa</span>
        </a>
        <a href={tracking ? RESTAURANT_TRIAL_PATH : RESTAURANT_TRIAL_PATH + '?acompanhar=1'}>
          {tracking ? 'Cadastrar restaurante' : 'Acompanhar solicitação'}
        </a>
      </header>
      <div
        className={
          showPreview
            ? 'gx-trial__layout gx-trial__layout--preview'
            : receipt || tracking
              ? 'gx-trial__layout gx-trial__layout--complete'
              : 'gx-trial__layout'
        }
      >
        {showPreview ? (
          <aside
            id="gx-signup-preview"
            className="gx-trial__preview"
            aria-label="Prévia do seu cardápio"
            tabIndex={-1}
          >
            {mountPreview ? (
              <SignupStorefrontPreview
                name={restaurantName.trim() || 'Seu restaurante'}
                category={storefront.defaults.category}
                cover={storefront.cover}
                logo={storefront.logo}
                banners={storefront.banners}
                products={menu.items.length ? menu.items : storefront.defaults.products}
              />
            ) : (
              <section className="signup-storefront-preview" aria-label="Prévia do cardápio">
                <h2>Prévia do cardápio</h2>
                <p>Veja como seu cardápio está ficando com os dados e fotos escolhidos.</p>
                <button
                  type="button"
                  className="gx-trial__primary"
                  onClick={() => toggleMobilePreview(true)}
                >
                  Carregar prévia do cardápio
                </button>
              </section>
            )}
            <button
              type="button"
              className="gx-trial__preview-jump"
              aria-controls="gx-signup-preview"
              onClick={() => toggleMobilePreview(false)}
            >
              Voltar ao cadastro
            </button>
          </aside>
        ) : (
          <aside className="gx-trial__story" aria-label="Seu cardápio na GastroNexa">
            <img src={photo || '/marketing-vitrines/hero-restaurantes-mobile-640.webp'} alt="" />
            <div>
              <p>
                Seu restaurante,
                <br />
                <em>com a sua cara.</em>
              </p>
              <span>
                {demo
                  ? `Você experimentou o cardápio ${demo.name}. Agora escolha o tipo da sua loja.`
                  : 'Escolha o tipo da sua loja e personalize o cardápio com seus pratos e preços.'}
              </span>
            </div>
          </aside>
        )}
        <section className="gx-trial__panel" aria-labelledby="gx-trial-title">
          {tracking || receipt ? (
            <OpeningStatus
              receipt={receipt ?? undefined}
              initialProof={
                receipt && details
                  ? { email: details.email, menuToken: receipt.menuToken }
                  : undefined
              }
            />
          ) : registration !== 'enabled' ? (
            <>
              <h1 id="gx-trial-title">Cadastre seu restaurante</h1>
              {registration === 'contact' ? (
                <>
                  <p>
                    O cadastro de novos restaurantes está com a equipe GastroNexa. Fale com a gente
                    para obter ajuda com o cadastro.
                  </p>
                  <a className="gx-trial__primary" href="/#contato">
                    Falar com a equipe
                  </a>
                </>
              ) : registration === 'error' ? (
                <>
                  <p role="alert">Não foi possível consultar a disponibilidade do cadastro.</p>
                  <button
                    type="button"
                    className="gx-trial__primary"
                    onClick={() => {
                      setRegistration('loading');
                      setPlanRequest((n) => n + 1);
                    }}
                  >
                    Tentar novamente
                  </button>
                </>
              ) : (
                <p role="status">Verificando a disponibilidade do cadastro…</p>
              )}
            </>
          ) : challenge && details && plan && !editing ? (
            <>
              <MailCheck className="gx-trial__icon" aria-hidden="true" />
              <h1 id="gx-trial-title" ref={reviewHeading} tabIndex={-1}>
                {menu.session ? 'Prepare seu restaurante' : 'Confirme seu e-mail'}
              </h1>
              <p>
                {menu.session ? (
                  <>
                    Confirmamos o e-mail <strong>{details.email}</strong>. Finalize o cardápio de{' '}
                    <strong>{details.restaurantName}</strong> e solicite seu teste grátis.
                  </>
                ) : (
                  <>
                    Enviamos um código de seis dígitos para <strong>{details.email}</strong>. Ele
                    vale por {challenge.expiresInMinutes} minutos.
                  </>
                )}
              </p>
              <form onSubmit={confirm} aria-busy={busy}>
                <button
                  type="button"
                  className="gx-trial__preview-jump"
                  aria-controls="gx-signup-preview"
                  onClick={() => toggleMobilePreview(true)}
                >
                  Ver prévia do meu cardápio
                </button>
                <fieldset disabled={busy} className="gx-trial__fields">
                  {menu.session ? (
                    <>
                      <SignupStorefrontEditor storefront={storefront} />
                      <SignupMenuFields menu={menu} review />
                    </>
                  ) : (
                    <label>
                      Código do e-mail
                      <input
                        name="code"
                        ref={codeInput}
                        autoComplete="one-time-code"
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        required
                      />
                    </label>
                  )}
                  {!prepareMenu && (
                    <>
                      {menu.session &&
                        !menu.items.length &&
                        !menu.job &&
                        (menu.files.length > 0 || !storefront.changed) && (
                          <label className="gx-trial__agree">
                            <input name="useTemplate" type="checkbox" required />
                            <span>
                              Usar o cardápio modelo do meu tipo de restaurante e deixar as fotos de
                              lado. Poderei cadastrar meus produtos no painel.
                            </span>
                          </label>
                        )}
                      {menu.session && menu.items.length > 0 && hasPendingPhotos && !menu.job && (
                        <label className="gx-trial__agree">
                          <input name="useReviewedItems" type="checkbox" required />
                          <span>
                            Continuar com os produtos revisados e deixar as fotos pendentes de lado.
                          </span>
                        </label>
                      )}
                      <label>
                        Crie sua senha
                        <input
                          name="password"
                          type="password"
                          autoComplete="new-password"
                          minLength={8}
                          maxLength={128}
                          required
                          aria-describedby="gx-trial-password"
                          onInput={(e) => e.currentTarget.setCustomValidity('')}
                        />
                      </label>
                      <small id="gx-trial-password">
                        Use ao menos 8 caracteres, com maiúscula, minúscula, número e símbolo.
                      </small>
                      <div className="gx-trial__terms">
                        <strong>
                          {plan.name} · {trialDuration(plan.trialDays)} grátis
                        </strong>
                        <span>
                          O teste começa quando a equipe aprovar seu restaurante. Você pode
                          solicitar o teste sem cartão e sem pagar. Após o teste, a mensalidade do
                          plano é de {currency.format(plan.monthlyFee)}.
                        </span>
                      </div>
                      <label className="gx-trial__agree">
                        <input name="acceptTerms" type="checkbox" required />{' '}
                        <span>
                          Concordo com as condições do teste e os{' '}
                          <a href="/termos" target="_blank" rel="noopener noreferrer">
                            termos de uso
                          </a>
                          .
                        </span>
                      </label>
                      <small>
                        Ao solicitar o teste, você confirma o cardápio e as imagens da prévia para a
                        abertura do restaurante.
                      </small>
                    </>
                  )}
                </fieldset>
                {error && (
                  <p className="gx-trial__error" role="alert">
                    {error}
                  </p>
                )}
                {notice && <p role="status">{notice}</p>}
                <button
                  type="submit"
                  className="gx-trial__primary"
                  disabled={
                    busy ||
                    storefront.reading ||
                    Boolean(menu.job) ||
                    Boolean(menu.session && menu.selection)
                  }
                >
                  {busy
                    ? 'Aguarde…'
                    : prepareMenu
                      ? 'Preparar meu cardápio'
                      : 'Solicitar teste grátis'}
                </button>
                <div className="gx-trial__actions">
                  {!menu.session && (
                    <button type="button" disabled={busy} onClick={() => void sendCode(details)}>
                      Reenviar código
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      menu.stop();
                      setError('');
                      setNotice('');
                      setEditing(true);
                    }}
                  >
                    Editar dados
                  </button>
                </div>
              </form>
            </>
          ) : (
            <>
              <h1 id="gx-trial-title" tabIndex={-1}>
                Cadastre seu restaurante
              </h1>
              <p>Monte seu primeiro cardápio e solicite um teste grátis para o seu restaurante.</p>
              {!category && demo && (
                <p>Você experimentou o cardápio {demo.name}. Escolha o tipo da sua loja.</p>
              )}
              <button
                type="button"
                className="gx-trial__preview-jump"
                aria-controls="gx-signup-preview"
                onClick={() => toggleMobilePreview(true)}
              >
                Ver prévia do meu cardápio
              </button>
              <form onSubmit={start} aria-busy={busy}>
                <fieldset disabled={busy} className="gx-trial__fields">
                  <div className="gx-trial__pair">
                    <label>
                      Nome do restaurante
                      <input
                        name="restaurantName"
                        autoComplete="organization"
                        value={restaurantName}
                        onChange={(e) => setRestaurantName(e.currentTarget.value)}
                        minLength={2}
                        maxLength={120}
                        required
                      />
                    </label>
                    <label>
                      Tipo de restaurante
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value as RestaurantCategory)}
                        required
                        name="category"
                      >
                        <option value="" disabled>
                          Selecione o tipo
                        </option>
                        {RESTAURANT_CATEGORY_OPTIONS.map(({ value, label }) => (
                          <option value={value} key={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label>
                    Nome do proprietário
                    <input
                      name="ownerName"
                      autoComplete="name"
                      defaultValue={details?.ownerName}
                      minLength={2}
                      maxLength={120}
                      required
                    />
                  </label>
                  <div className="gx-trial__pair">
                    <label>
                      E-mail de acesso
                      <input
                        name="email"
                        type="email"
                        autoComplete="email"
                        defaultValue={details?.email}
                        maxLength={254}
                        required
                      />
                    </label>
                    <label>
                      WhatsApp com DDD
                      <input
                        name="whatsapp"
                        type="tel"
                        autoComplete="tel"
                        defaultValue={details?.whatsapp}
                        maxLength={24}
                        required
                        placeholder="(11) 99999-9999"
                        onInput={(e) => e.currentTarget.setCustomValidity('')}
                      />
                    </label>
                  </div>
                  <label className="gx-trial__agree">
                    <input
                      type="checkbox"
                      name="whatsappNotifications"
                      defaultChecked={details?.whatsappNotifications ?? false}
                    />
                    <span>
                      Quero receber os links de acesso e os lembretes da mensalidade neste WhatsApp.
                    </span>
                  </label>
                  <SignupStorefrontEditor storefront={storefront} />
                  <SignupMenuFields menu={menu} />
                  <label>
                    Plano
                    <select
                      name="plan"
                      value={plan?.code || ''}
                      onChange={(e) => setRequestedPlan(e.target.value)}
                      disabled={!plan}
                    >
                      {!plan && (
                        <option value="">
                          {plans ? 'Planos indisponíveis' : 'Carregando planos…'}
                        </option>
                      )}
                      {plans?.map((item) => (
                        <option value={item.code} key={item.code}>
                          {item.name} · {currency.format(item.monthlyFee)}/mês
                        </option>
                      ))}
                    </select>
                  </label>
                </fieldset>
                {plan && (
                  <p className="gx-trial__hint">
                    {trialDuration(plan.trialDays)} de teste grátis a partir da aprovação, sem
                    cartão. Após o teste, {currency.format(plan.monthlyFee)}/mês.
                  </p>
                )}
                {plans?.length === 0 && (
                  <p role="alert" className="gx-trial__error">
                    Os planos estão indisponíveis.{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setPlans(null);
                        setPlanRequest((n) => n + 1);
                      }}
                    >
                      Tentar novamente
                    </button>
                  </p>
                )}
                {error && (
                  <p className="gx-trial__error" role="alert">
                    {error}
                  </p>
                )}
                <button
                  className="gx-trial__primary"
                  type="submit"
                  disabled={busy || storefront.reading || !plan || Boolean(menu.job)}
                >
                  {busy
                    ? 'Aguarde…'
                    : menu.session
                      ? 'Continuar cadastro'
                      : 'Receber código por e-mail'}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
