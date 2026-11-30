import { ChangeEvent, RefObject, useRef } from 'react';
import { ImagePlus, LoaderCircle, Upload } from 'lucide-react';
import { adminMockSettings } from '../data';
import * as S from '../Admin.styles';
import { createRestaurantMonogram } from '../../../utils/restaurantMonogram';
import { validateBrandSettings } from '../domain/brandSettingsValidation';
import { PromotionBannerSettings } from './PromotionBannerSettings';
import { ChatGptLogo } from '../../../components/ChatGptLogo';

type Settings = typeof adminMockSettings;

type Props = {
  settings: Settings;
  update: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  restaurantSlug: string;
  currentPlanCode: string;
  subscriptionStatus: string;
  logoInput: RefObject<HTMLInputElement | null>;
  onLogoChange: (event: ChangeEvent<HTMLInputElement>) => void | Promise<void>;
  onCoverChange: (event: ChangeEvent<HTMLInputElement>) => void | Promise<void>;
  onEnhanceCover: () => void | Promise<void>;
  isEnhancingCover: boolean;
  onBannerImageChange: (
    localId: string,
    event: ChangeEvent<HTMLInputElement>,
  ) => void | Promise<void>;
  onEnhanceBanner: (localId: string) => void | Promise<void>;
  enhancingBannerLocalId: string | null;
};

export function BrandSettings({
  settings,
  update,
  restaurantSlug,
  currentPlanCode,
  subscriptionStatus,
  logoInput,
  onLogoChange,
  onCoverChange,
  onEnhanceCover,
  isEnhancingCover,
  onBannerImageChange,
  onEnhanceBanner,
  enhancingBannerLocalId,
}: Props) {
  const errors = validateBrandSettings(settings);
  const coverInput = useRef<HTMLInputElement>(null);
  const normalizedPlan = currentPlanCode.trim().toUpperCase();
  const normalizedStatus = subscriptionStatus.trim().toUpperCase();
  const planActive = normalizedStatus === 'ATIVA' || normalizedStatus === 'TESTE';
  const customDomainAllowed =
    planActive && (normalizedPlan === 'PREMIUM' || normalizedPlan === 'GESTAO_TOTAL');
  const landingAllowed = planActive && (normalizedPlan === 'PREMIUM' || normalizedPlan === 'GESTAO_TOTAL');
  const platformHost = (() => {
    try {
      const configured = String(import.meta.env.VITE_APP_URL || '').trim();
      return configured ? new URL(configured).host : 'gastronexa.com.br';
    } catch {
      return 'gastronexa.com.br';
    }
  })();
  const publicSlugUrl = `${platformHost}/${restaurantSlug || 'seu-restaurante'}`;

  const updateCustomDomainPreference = (enabled: boolean) => {
    update('customDomainRequested', enabled);
    if (!enabled && settings.landingPageEnabled) update('landingPageEnabled', false);
  };

  return (
    <S.Stack>
      <S.Card>
        <S.LogoCard>
          <div className="copy">
            <h2>Foto de perfil do restaurante</h2>
            <p>Esta imagem identifica a loja no cardápio digital. Você pode usar uma foto ou o seu logotipo.</p>
          </div>
          <div className="logo">
            {settings.logoUrl ? (
              <img src={settings.logoUrl} alt="Foto de perfil do restaurante" />
            ) : (
              createRestaurantMonogram(settings.restaurantName)
            )}
          </div>
          <div className="upload">
            <input
              hidden
              ref={logoInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Selecionar foto de perfil do restaurante"
              onChange={onLogoChange}
            />
            <button type="button" onClick={() => logoInput.current?.click()}>
              <Upload />
              Trocar foto de perfil
            </button>
            {settings.logoUrl && (
              <button type="button" onClick={() => update('logoUrl', '')}>Remover foto de perfil</button>
            )}
            <small>
              Recomendado: 1600 × 1200 px ou maior,
              <br />
              JPG, PNG ou WebP, máximo 5 MB.
            </small>
          </div>
        </S.LogoCard>
      </S.Card>
      <S.Card>
        <S.LogoCard>
          <div className="copy">
            <h2>Capa do cardápio</h2>
            <p>Esta foto aparece no topo do cardápio e na tela de acesso da loja. Prefira uma imagem horizontal.</p>
          </div>
          <div className="logo">
            {settings.coverImageUrl ? (
              <img src={settings.coverImageUrl} alt="Capa do cardápio" />
            ) : (
              <ImagePlus />
            )}
          </div>
          <div className="upload">
            <input
              hidden
              ref={coverInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Selecionar imagem de capa"
              onChange={onCoverChange}
            />
            <button type="button" onClick={() => coverInput.current?.click()}>
              <Upload />
              Trocar imagem de capa
            </button>
            {settings.coverImageUrl && (
              <button type="button" disabled={isEnhancingCover} onClick={() => update('coverImageUrl', '')}>
                Remover capa
              </button>
            )}
            <button
              type="button"
              disabled={!settings.coverImageUrl || isEnhancingCover}
              onClick={onEnhanceCover}
            >
              {isEnhancingCover ? <LoaderCircle className="spin" /> : <ChatGptLogo />}{' '}
              {isEnhancingCover ? 'Melhorando...' : 'Melhorar com IA'}
            </button>
            <small>A IA reconstrói detalhes e prepara a capa em alta definição.</small>
          </div>
        </S.LogoCard>
      </S.Card>
      <S.Card>
        <h2>Identidade da marca</h2>
        <S.FormGrid>
          <S.Field $full>
            Nome do restaurante
            <S.IdentityNameInput
              aria-label="Nome do restaurante"
              aria-invalid={Boolean(errors.restaurantName)}
              maxLength={120}
              value={settings.restaurantName}
              onChange={(event) => update('restaurantName', event.target.value)}
            />
            {errors.restaurantName && <small>{errors.restaurantName}</small>}
          </S.Field>
          <S.Field>
            Cor principal
            <S.Color>
              <input
                type="color"
                aria-label="Seletor da cor principal"
                value={settings.primaryColor}
                onChange={(event) => update('primaryColor', event.target.value)}
              />
              <input
                aria-label="Código da cor principal da marca"
                aria-invalid={Boolean(errors.primaryColor)}
                maxLength={7}
                value={settings.primaryColor}
                onChange={(event) => update('primaryColor', event.target.value)}
              />
            </S.Color>
            {errors.primaryColor && <small>{errors.primaryColor}</small>}
          </S.Field>
          <S.Field>
            Descrição do restaurante
            <textarea
              aria-label="Descrição do restaurante"
              aria-invalid={Boolean(errors.description)}
              maxLength={500}
              value={settings.description}
              onChange={(event) => update('description', event.target.value)}
            />
            <small>{settings.description.length}/500 caracteres</small>
            {errors.description && <small>{errors.description}</small>}
          </S.Field>
        </S.FormGrid>
      </S.Card>
      <S.Card>
        <h2>Presença digital e domínio</h2>
        <p>
          O endereço GastroNexa do restaurante nunca é removido. Domínio próprio e página personalizada
          são opções adicionais conforme o plano contratado.
        </p>
        <S.FormGrid>
          <S.Field $full>
            <span>Endereço GastroNexa</span>
            <input readOnly value={publicSlugUrl} aria-label="Endereço GastroNexa permanente" />
            <small>
              Sempre disponível. Mesmo usando domínio próprio, este endereço /slug continua
              funcionando.
            </small>
          </S.Field>

          <S.Field $full>
            <span>Domínio próprio</span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                type="checkbox"
                checked={settings.customDomainRequested}
                disabled={!customDomainAllowed && !settings.customDomainRequested}
                onChange={(event) => updateCustomDomainPreference(event.target.checked)}
              />
              Quero usar meu próprio domínio
            </label>
            <small>
              {customDomainAllowed
                ? 'Disponível no seu plano. A configuração técnica de DNS e SSL é feita pelo SUPER_ADMIN.'
                : normalizedPlan === 'BASICO'
                  ? 'Disponível no plano Avançado. No Entrada, use o endereço GastroNexa /slug.'
                  : 'Aguardando uma assinatura Avançado ativa.'}
            </small>
          </S.Field>

          <S.Field $full>
            <span>Página personalizada do restaurante</span>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                type="checkbox"
                checked={settings.landingPageEnabled}
                disabled={
                  (!landingAllowed && !settings.landingPageEnabled) ||
                  (!settings.customDomainRequested && !settings.landingPageEnabled)
                }
                onChange={(event) => update('landingPageEnabled', event.target.checked)}
              />
              Quero uma página personalizada no meu domínio
            </label>
            <small>
              {landingAllowed
                ? settings.customDomainRequested
                  ? 'Disponível no Avançado. O domínio principal mostra a página do restaurante e o cardápio pode usar cardapio.seudominio.com.br.'
                  : 'Primeiro escolha usar domínio próprio para liberar a página personalizada.'
                : normalizedPlan === 'BASICO'
                  ? 'Disponível no plano Avançado. No Entrada, use o endereço GastroNexa /slug.'
                  : 'Aguardando uma assinatura Avançado ativa.'}
            </small>
          </S.Field>
        </S.FormGrid>
      </S.Card>
      <S.Card>
        <h2>Banner da home</h2>
        <p>
          Monte um carrossel de promoções com imagem, título e descrição. A ordem definida aqui será
          respeitada na Home e cada banner poderá ser ocultado sem ser excluído.
        </p>
        {errors.promotionalBanners && <small>{errors.promotionalBanners}</small>}
        <PromotionBannerSettings
          banners={settings.promotionalBanners}
          onChange={(banners) => update('promotionalBanners', banners)}
          onImageChange={onBannerImageChange}
          onEnhance={onEnhanceBanner}
          enhancingLocalId={enhancingBannerLocalId}
        />
      </S.Card>
    </S.Stack>
  );
}
