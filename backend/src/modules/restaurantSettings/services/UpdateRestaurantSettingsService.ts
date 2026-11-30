import { normalizeWhatsappAiPreferences } from '../../restaurantWhatsappAi/domain/restaurantWhatsappAiPreferences.js';
import { isBoundedEmail } from '../../../validators/boundedEmail.js';
import { NfcDebtDeadlineMode, type Prisma } from '@prisma/client';
import { normalizeNfcDebtDeadlineMode, assertNfcClosingSchedule } from '../../nfcRegistration/domain/nfcComandaDeadline.js';
import restaurantSettingsRepository from '../repositories/RestaurantSettingsRepository.js';
import prisma from '../../../config/prisma.js';
import orderCapacityQueueService from '../../orders/services/OrderCapacityQueueService.js';
import updateDeliveryFeeSettingsService from './UpdateDeliveryFeeSettingsService.js';
import { normalizeRestaurantImage } from '../utils/normalizeRestaurantImage.js';
import { normalizeInPersonServiceMode } from '../utils/inPersonServiceMode.js';
import { hasNfcCardAccess } from '../../billing/domain/planFeaturePolicy.js';
import {
  normalizeEstablishmentAddress,
  validateEstablishmentAddress,
} from '../utils/establishmentAddress.js';
import { normalizeDeliveryTimeRangeInput } from '../utils/deliveryTimeRange.js';
import { normalizeBusinessHours } from '../utils/businessHours.js';
import {
  normalizeFontFamily,
  normalizeIntegerInRange,
  normalizeNonNegativeMoney,
  normalizeOptionalNonNegativeMoney,
  normalizeOptionalText,
  normalizePrimaryColor,
  normalizeSocialReference,
  normalizeStrictBoolean,
  normalizeWhatsappNumber,
} from '../utils/adminSettingsValidation.js';
import {
  hasCustomDomainAccess,
  hasHostedLandingAccess,
} from '../../billing/domain/planFeaturePolicy.js';

type UpdateRestaurantSettingsPayload = {
  restaurantId: number | string;
  deliveryFee?: number;
  deliveryFeeMode?: 'FIXED' | 'DISTANCE' | string;
  deliveryFeeRanges?: Array<{
    id?: number;
    maxDistanceKm?: number;
    fee?: number;
    active?: boolean;
  }>;
  courierFeePerDelivery?: number;
  minimumOrder?: number;
  freeShippingMinimum?: number | null;
  acceptsDelivery?: boolean;
  acceptsPickup?: boolean;
  acceptsPix?: boolean;
  openFinancePixEnabled?: boolean;
  acceptsCard?: boolean;
  tableOrderingEnabled?: boolean;
  inPersonServiceMode?: unknown;
  nfcDebtDeadlineMode?: unknown;
  waiterCallEnabled?: boolean;
  billRequestEnabled?: boolean;
  pixProvider?: string;
  pixKey?: string | null;
  legalDocumentType?: string | null;
  companyDocument?: string | null;
  companyLegalName?: string | null;
  companyTradeName?: string | null;
  companyAddress?: string | null;
  companyCnae?: string | null;
  monthlyRevenue?: number | null;
  ownerFullName?: string | null;
  ownerCpf?: string | null;
  ownerBirthDate?: string | null;
  ownerEmail?: string | null;
  ownerPhone?: string | null;
  ownerAddress?: string | null;
  bankName?: string | null;
  bankCode?: string | null;
  bankAccountType?: string | null;
  bankBranch?: string | null;
  bankAccount?: string | null;
  bankHolderDocument?: string | null;
  cardGateway?: string | null;
  gatewayMerchantId?: string | null;
  mercadoPagoAccessToken?: string | null;
  pagarmeSecretKey?: string | null;
  pagarmePublicKey?: string | null;
  pagarmeEnvironment?: string | null;
  picpayToken?: string | null;
  asaasAccessToken?: string | null;
  ownerDocumentFileUrl?: string | null;
  bankProofFileUrl?: string | null;
  companyContractFileUrl?: string | null;
  whatsapp?: string | null;
  whatsappEnabled?: boolean;
  whatsappAiEnabled?: boolean;
  whatsappAiTypingEnabled?: boolean;
  whatsappAiMinDelaySeconds?: number;
  whatsappAiBusinessHoursOnly?: boolean;
  whatsappDisplayName?: string | null;
  whatsappDefaultMessage?: string | null;
  receiveOrdersOnWhatsapp?: boolean;
  receiveStatusNotifications?: boolean;
  instagram?: string | null;
  facebook?: string | null;
  tiktok?: string | null;
  youtube?: string | null;
  primaryColor?: string | null;
  fontFamily?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  customDomainRequested?: boolean;
  landingPageEnabled?: boolean;
  restaurantName?: string | null;
  restaurantLogo?: string | null;
  restaurantCoverImage?: string | null;
  restaurantDescription?: string | null;
  restaurantAddress?: string | null;
  restaurantAddressNumber?: string | null;
  restaurantAddressComplement?: string | null;
  restaurantAddressDistrict?: string | null;
  restaurantCity?: string | null;
  restaurantState?: string | null;
  restaurantZipCode?: string | null;
  businessHours?: unknown;
  isOpenForOrders?: boolean;
  averageDeliveryTime?: string | number | null;
  deliveryTimeMin?: string | number | null;
  deliveryTimeMax?: string | number | null;
  autoAcceptOrders?: boolean;
  trackingRequiresLogin?: boolean;
  soundNotifications?: boolean;
  maxConcurrentOrders?: number;
};

class UpdateRestaurantSettingsService {
  private isValidCpf(value: string) {
    if (!/^\d{11}$/.test(value) || /^(\d)\1+$/.test(value)) return false;
    const digit = (base: string, factor: number) => {
      const sum = base
        .split('')
        .reduce((total, number, index) => total + Number(number) * (factor - index), 0);
      const result = (sum * 10) % 11;
      return result === 10 ? 0 : result;
    };
    return value.endsWith(`${digit(value.slice(0, 9), 10)}${digit(value.slice(0, 10), 11)}`);
  }

  private isValidCnpj(value: string) {
    if (!/^\d{14}$/.test(value) || /^(\d)\1+$/.test(value)) return false;
    const digit = (base: string, weights: number[]) => {
      const sum = base
        .split('')
        .reduce((total, number, index) => total + Number(number) * weights[index], 0);
      const remainder = sum % 11;
      return remainder < 2 ? 0 : 11 - remainder;
    };
    const first = digit(value.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const second = digit(value.slice(0, 12) + first, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return value.endsWith(`${first}${second}`);
  }

  private getAsaasBaseUrl() {
    return String(process.env.ASAAS_API_BASE_URL || 'https://api.asaas.com')
      .trim()
      .replace(/\/+$/, '');
  }

  private async resolveAsaasWalletIdentifierByToken(token: string) {
    const normalizedToken = String(token || '').trim();
    if (!normalizedToken) {
      return '';
    }

    const response = await fetch(`${this.getAsaasBaseUrl()}/v3/myAccount`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        access_token: normalizedToken,
      },
    });

    if (!response.ok) {
      return '';
    }

    const body = (await response.json()) as {
      walletId?: string;
      id?: string;
    };

    return String(body?.walletId || body?.id || '').trim();
  }

  async execute({
    restaurantId,
    deliveryFee,
    deliveryFeeMode,
    deliveryFeeRanges,
    courierFeePerDelivery,
    minimumOrder,
    freeShippingMinimum,
    acceptsDelivery,
    acceptsPickup,
    acceptsPix,
    openFinancePixEnabled,
    acceptsCard,
    tableOrderingEnabled,
    inPersonServiceMode,
    nfcDebtDeadlineMode,
    waiterCallEnabled,
    billRequestEnabled,
    pixProvider,
    pixKey,
    legalDocumentType,
    companyDocument,
    companyLegalName,
    companyTradeName,
    companyAddress,
    companyCnae,
    monthlyRevenue,
    ownerFullName,
    ownerCpf,
    ownerBirthDate,
    ownerEmail,
    ownerPhone,
    ownerAddress,
    bankName,
    bankCode,
    bankAccountType,
    bankBranch,
    bankAccount,
    bankHolderDocument,
    cardGateway,
    gatewayMerchantId,
    mercadoPagoAccessToken,
    pagarmeSecretKey,
    pagarmePublicKey,
    pagarmeEnvironment,
    picpayToken,
    asaasAccessToken,
    ownerDocumentFileUrl,
    bankProofFileUrl,
    companyContractFileUrl,
    whatsapp,
    whatsappEnabled,
    whatsappAiEnabled,
    whatsappAiTypingEnabled,
    whatsappAiMinDelaySeconds,
    whatsappAiBusinessHoursOnly,
    whatsappDisplayName,
    whatsappDefaultMessage,
    receiveOrdersOnWhatsapp,
    receiveStatusNotifications,
    instagram,
    facebook,
    tiktok,
    youtube,
    primaryColor,
    fontFamily,
    seoTitle,
    seoDescription,
    customDomainRequested,
    landingPageEnabled,
    restaurantName,
    restaurantLogo,
    restaurantCoverImage,
    restaurantDescription,
    restaurantAddress,
    restaurantAddressNumber,
    restaurantAddressComplement,
    restaurantAddressDistrict,
    restaurantCity,
    restaurantState,
    restaurantZipCode,
    businessHours,
    isOpenForOrders,
    averageDeliveryTime,
    deliveryTimeMin,
    deliveryTimeMax,
    autoAcceptOrders,
    trackingRequiresLogin,
    soundNotifications,
    maxConcurrentOrders,
  }: UpdateRestaurantSettingsPayload) {
    const settings = await restaurantSettingsRepository.findByRestaurantId(restaurantId);

    if (!settings) {
      throw new Error('Configurações não encontradas!');
    }

    const normalizedWhatsapp =
      whatsapp === undefined ? undefined : normalizeWhatsappNumber(whatsapp);
    const normalizedRestaurantName =
      restaurantName === undefined ? undefined : String(restaurantName || '').trim();
    const normalizedRestaurantLogo =
      restaurantLogo === undefined ? undefined : normalizeRestaurantImage(restaurantLogo);
    const normalizedRestaurantCoverImage =
      restaurantCoverImage === undefined
        ? undefined
        : normalizeRestaurantImage(restaurantCoverImage);
    const normalizedRestaurantDescription =
      restaurantDescription === undefined
        ? undefined
        : normalizeOptionalText(restaurantDescription, 'Descrição do restaurante', 500);
    const establishmentAddress = normalizeEstablishmentAddress({
      address: restaurantAddress,
      number: restaurantAddressNumber,
      complement: restaurantAddressComplement,
      district: restaurantAddressDistrict,
      city: restaurantCity,
      state: restaurantState,
      zipCode: restaurantZipCode,
    });
    const hasAddressPayload = [
      restaurantAddress,
      restaurantAddressNumber,
      restaurantAddressComplement,
      restaurantAddressDistrict,
      restaurantCity,
      restaurantState,
      restaurantZipCode,
    ].some((value) => value !== undefined);
    const addressValidationError = hasAddressPayload
      ? validateEstablishmentAddress(establishmentAddress)
      : null;
    if (addressValidationError) throw new Error(addressValidationError);
    const normalizedBankName =
      bankName === undefined ? undefined : String(bankName || '').trim() || null;
    const normalizedBankBranch =
      bankBranch === undefined ? undefined : String(bankBranch || '').trim() || null;
    const normalizedBankAccount =
      bankAccount === undefined ? undefined : String(bankAccount || '').trim() || null;
    const normalizedCardGateway =
      cardGateway === undefined ? undefined : String(cardGateway || '').trim() || null;
    const normalizedGatewayMerchantId =
      gatewayMerchantId === undefined ? undefined : String(gatewayMerchantId || '').trim() || null;
    const requestedMercadoPagoAccessToken = String(mercadoPagoAccessToken || '').trim();
    if (requestedMercadoPagoAccessToken) {
      throw new Error(
        'Credenciais do Mercado Pago devem ser conectadas pelo fluxo OAuth em Configurações > Pagamentos.',
      );
    }
    const normalizedPagarmeSecretKey =
      pagarmeSecretKey === undefined ? undefined : String(pagarmeSecretKey || '').trim() || null;
    const normalizedPagarmePublicKey =
      pagarmePublicKey === undefined ? undefined : String(pagarmePublicKey || '').trim() || null;
    const normalizedPagarmeEnvironment =
      pagarmeEnvironment === undefined
        ? undefined
        : String(pagarmeEnvironment || '').trim().toLowerCase() === 'sandbox'
          ? 'sandbox'
          : 'production';
    const normalizedPicPayToken =
      picpayToken === undefined ? undefined : String(picpayToken || '').trim() || null;
    const normalizedAsaasAccessToken =
      asaasAccessToken === undefined ? undefined : String(asaasAccessToken || '').trim() || null;
    const selectedNfcMode = inPersonServiceMode === undefined ? undefined : normalizeInPersonServiceMode(inPersonServiceMode);
    if (selectedNfcMode && selectedNfcMode !== 'QR_ONLY') {
      const subscription = await prisma.subscription.findUnique({
        where: { restaurantId: Number(restaurantId) }, select: { plan: true, status: true, restaurant: { select: { active: true, accessBlockReason: true, billingTemporaryAccessUntil: true } } },
      });
      if (!hasNfcCardAccess(subscription?.plan, subscription?.status, subscription?.restaurant)) {
        throw new Error('Cartões NFC disponíveis somente nos planos Premium e Gestão Total ativos ou em teste.');
      }
    }
    const normalizedBusinessHours = normalizeBusinessHours(businessHours);
    const normalizedNfcDebtDeadlineMode = nfcDebtDeadlineMode === undefined ? undefined : normalizeNfcDebtDeadlineMode(nfcDebtDeadlineMode);
    const resultingDeadlineMode = normalizedNfcDebtDeadlineMode ?? settings.nfcDebtDeadlineMode;
    if (resultingDeadlineMode === NfcDebtDeadlineMode.BUSINESS_CLOSING) {
      assertNfcClosingSchedule(resultingDeadlineMode, normalizedBusinessHours === undefined ? settings.businessHours : normalizedBusinessHours);
    }
    const normalizedIsOpenForOrders =
      isOpenForOrders === undefined
        ? undefined
        : normalizeStrictBoolean(isOpenForOrders, 'Recebimento de pedidos', true);
    const normalizedDeliveryTimeRange = normalizeDeliveryTimeRangeInput({
      averageDeliveryTime,
      deliveryTimeMin,
      deliveryTimeMax,
    });
    const normalizedAutoAcceptOrders =
      autoAcceptOrders === undefined
        ? undefined
        : normalizeStrictBoolean(autoAcceptOrders, 'Aceite automático de pedidos', false);
    const normalizedTrackingRequiresLogin =
      trackingRequiresLogin === undefined
        ? undefined
        : normalizeStrictBoolean(trackingRequiresLogin, 'Login para rastreamento', true);
    const normalizedSoundNotifications =
      soundNotifications === undefined
        ? undefined
        : normalizeStrictBoolean(soundNotifications, 'Notificação sonora', true);
    const normalizedMaxConcurrentOrders =
      maxConcurrentOrders === undefined
        ? undefined
        : normalizeIntegerInRange(maxConcurrentOrders, 'Limite de pedidos simultâneos', 1, 500);
    const normalizedCustomDomainRequested =
      customDomainRequested === undefined
        ? undefined
        : normalizeStrictBoolean(customDomainRequested, 'Domínio próprio', false);
    const normalizedLandingPageEnabled =
      landingPageEnabled === undefined
        ? undefined
        : normalizeStrictBoolean(landingPageEnabled, 'Página personalizada do restaurante', false);
    const resultingCustomDomainRequested =
      normalizedCustomDomainRequested ?? settings.customDomainRequested ?? false;
    const resultingLandingPageEnabled =
      normalizedLandingPageEnabled ?? settings.landingPageEnabled ?? false;
    if (resultingLandingPageEnabled && !resultingCustomDomainRequested) {
      throw new Error('A página personalizada exige que o domínio próprio também esteja ativado.');
    }
    const enablingCustomDomain =
      normalizedCustomDomainRequested === true && settings.customDomainRequested !== true;
    const enablingLanding =
      normalizedLandingPageEnabled === true && settings.landingPageEnabled !== true;
    if (enablingCustomDomain || enablingLanding) {
      const subscription = await prisma.subscription.findUnique({
        where: { restaurantId: Number(restaurantId) },
        select: { plan: true, status: true, restaurant: { select: { active: true, accessBlockReason: true, billingTemporaryAccessUntil: true } } },
      });
      if (enablingCustomDomain && !hasCustomDomainAccess(subscription?.plan, subscription?.status, subscription?.restaurant)) {
        throw new Error('Domínio próprio está disponível somente nos planos Premium e Gestão Total ativos.');
      }
      if (enablingLanding && !hasHostedLandingAccess(subscription?.plan, subscription?.status, subscription?.restaurant)) {
        throw new Error('A página personalizada do restaurante está disponível somente no plano Gestão Total ativo.');
      }
    }
    const normalizedWhatsappEnabled =
      whatsappEnabled === undefined
        ? undefined
        : normalizeStrictBoolean(whatsappEnabled, 'Integração com WhatsApp', false);
    const resolvedWhatsappNumber =
      normalizedWhatsapp === undefined
        ? String(settings?.restaurant?.whatsapp || '').replace(/\D/g, '') || null
        : normalizedWhatsapp;
    if (normalizedWhatsappEnabled === true && !resolvedWhatsappNumber) {
      throw new Error('Informe o número comercial antes de ativar o WhatsApp.');
    }
    const normalizedLegalDocumentType =
      legalDocumentType === undefined
        ? undefined
        : String(legalDocumentType || '')
            .trim()
            .toUpperCase() || null;
    const normalizedCompanyDocument =
      companyDocument === undefined
        ? undefined
        : String(companyDocument || '').replace(/\D/g, '') || null;
    const normalizedOwnerCpf =
      ownerCpf === undefined ? undefined : String(ownerCpf || '').replace(/\D/g, '') || null;
    const normalizedOwnerPhone =
      ownerPhone === undefined ? undefined : normalizeWhatsappNumber(ownerPhone);
    const normalizedOwnerEmail =
      ownerEmail === undefined
        ? undefined
        : String(ownerEmail || '')
            .trim()
            .toLowerCase() || null;
    const normalizedBankHolderDocument =
      bankHolderDocument === undefined
        ? undefined
        : String(bankHolderDocument || '').replace(/\D/g, '') || null;
    const normalizedOwnerBirthDate =
      ownerBirthDate === undefined ? undefined : ownerBirthDate ? new Date(ownerBirthDate) : null;

    const resolvedAsaasToken =
      normalizedAsaasAccessToken === undefined
        ? String(settings.asaasAccessToken || '').trim()
        : String(normalizedAsaasAccessToken || '').trim();

    const resolvedPixProvider = String(pixProvider || settings.pixProvider || 'MERCADO_PAGO')
      .trim()
      .toUpperCase();

    const resolvedCardGateway =
      normalizedCardGateway === undefined
        ? String(settings.cardGateway || '')
            .trim()
            .toUpperCase()
        : String(normalizedCardGateway || '')
            .trim()
            .toUpperCase();

    const requestedPixProvider =
      pixProvider === undefined ? null : String(pixProvider || '').trim().toUpperCase();
    const requestedCardGateway =
      cardGateway === undefined ? null : String(cardGateway || '').trim().toUpperCase();
    if (
      (requestedPixProvider && requestedPixProvider !== 'MERCADO_PAGO') ||
      (requestedCardGateway && requestedCardGateway !== 'MERCADO_PAGO')
    ) {
      throw new Error(
        'No momento, apenas Mercado Pago está disponível para Pix e cartão. Asaas e Pagar.me estão temporariamente indisponíveis.',
      );
    }

    const futureProvidersEnabled = process.env.ENABLE_FUTURE_PAYMENT_PROVIDERS === 'true';
    if (
      !futureProvidersEnabled &&
      (normalizedPagarmeSecretKey !== undefined ||
        normalizedPagarmePublicKey !== undefined ||
        normalizedAsaasAccessToken !== undefined)
    ) {
      throw new Error(
        'Asaas e Pagar.me estão temporariamente indisponíveis.',
      );
    }

    let resolvedGatewayMerchantId =
      normalizedGatewayMerchantId === undefined
        ? String(settings.gatewayMerchantId || '').trim() || null
        : normalizedGatewayMerchantId;
    let gatewayMerchantIdAutoResolved = false;
    let gatewayMerchantIdAutoResolvedSource: string | null = null;

    const shouldTryAutoResolveGatewayMerchantId =
      !resolvedGatewayMerchantId &&
      Boolean(resolvedAsaasToken) &&
      (resolvedPixProvider === 'ASAAS' || resolvedCardGateway === 'ASAAS');

    if (shouldTryAutoResolveGatewayMerchantId) {
      try {
        const autoWalletId = await this.resolveAsaasWalletIdentifierByToken(resolvedAsaasToken);

        if (autoWalletId) {
          resolvedGatewayMerchantId = autoWalletId;
          gatewayMerchantIdAutoResolved = true;
          gatewayMerchantIdAutoResolvedSource = 'asaas_myAccount';
        }
      } catch {
        // Non-blocking fallback: webhook can still backfill gatewayMerchantId later.
      }
    }

    if (
      restaurantName !== undefined &&
      (String(normalizedRestaurantName || '').length < 2 ||
        String(normalizedRestaurantName || '').length > 120)
    ) {
      throw new Error('Nome do restaurante deve ter entre 2 e 120 caracteres.');
    }

    const resolvedDocumentType =
      normalizedLegalDocumentType || String(settings.legalDocumentType || '');
    const resolvedCompanyDocument =
      normalizedCompanyDocument || String(settings.companyDocument || '');
    const resolvedBankHolderDocument =
      normalizedBankHolderDocument || String(settings.bankHolderDocument || '');

    if (
      resolvedDocumentType === 'CNPJ' &&
      resolvedCompanyDocument &&
      !this.isValidCnpj(resolvedCompanyDocument)
    ) {
      throw new Error('CNPJ inválido para cadastro da empresa.');
    }

    if (
      resolvedDocumentType === 'CPF' &&
      resolvedCompanyDocument &&
      !this.isValidCpf(resolvedCompanyDocument)
    ) {
      throw new Error('CPF inválido para cadastro de autônomo.');
    }

    if (
      resolvedCompanyDocument &&
      resolvedBankHolderDocument &&
      resolvedCompanyDocument !== resolvedBankHolderDocument
    ) {
      throw new Error(
        'A titularidade da conta bancária deve ser igual ao documento cadastrado (CPF/CNPJ).',
      );
    }

    if (companyLegalName !== undefined && String(companyLegalName || '').trim().length < 2) {
      throw new Error('Razão social inválida.');
    }
    if (ownerPhone !== undefined && !normalizedOwnerPhone) {
      throw new Error('Telefone comercial inválido.');
    }
    if (
      normalizedOwnerEmail !== undefined &&
      (!normalizedOwnerEmail || !isBoundedEmail(normalizedOwnerEmail))
    ) {
      throw new Error('E-mail comercial inválido.');
    }

    const settingsUpdateData: Prisma.RestaurantSettingsUpdateInput = {
      deliveryFee:
        deliveryFee === undefined
          ? undefined
          : normalizeNonNegativeMoney(deliveryFee, 'Taxa de entrega'),
      courierFeePerDelivery:
        courierFeePerDelivery === undefined
          ? undefined
          : normalizeNonNegativeMoney(courierFeePerDelivery, 'Repasse por entrega'),
      minimumOrder:
        minimumOrder === undefined
          ? undefined
          : normalizeNonNegativeMoney(minimumOrder, 'Pedido mínimo'),
      freeShippingMinimum:
        freeShippingMinimum === undefined
          ? undefined
          : normalizeOptionalNonNegativeMoney(freeShippingMinimum, 'Frete grátis acima de'),
      acceptsDelivery:
        acceptsDelivery === undefined
          ? undefined
          : normalizeStrictBoolean(acceptsDelivery, 'Delivery', true),
      acceptsPickup:
        acceptsPickup === undefined
          ? undefined
          : normalizeStrictBoolean(acceptsPickup, 'Retirada', true),
      acceptsPix:
        acceptsPix === undefined
          ? undefined
          : normalizeStrictBoolean(acceptsPix, 'Pagamento por PIX', true),
      openFinancePixEnabled:
        openFinancePixEnabled === undefined
          ? undefined
          : normalizeStrictBoolean(openFinancePixEnabled, 'Pix via Open Finance', false),
      acceptsCard:
        acceptsCard === undefined
          ? undefined
          : normalizeStrictBoolean(acceptsCard, 'Pagamento por cartão', true),
      tableOrderingEnabled:
        tableOrderingEnabled === undefined
          ? undefined
          : normalizeStrictBoolean(tableOrderingEnabled, 'Pedidos por QR Code', true),
      inPersonServiceMode:
        inPersonServiceMode === undefined
          ? undefined
          : selectedNfcMode,
      waiterCallEnabled:
        waiterCallEnabled === undefined
          ? undefined
          : normalizeStrictBoolean(waiterCallEnabled, 'Chamados ao garçom', true),
      billRequestEnabled:
        billRequestEnabled === undefined
          ? undefined
          : normalizeStrictBoolean(billRequestEnabled, 'Solicitação da conta', true),
      pixProvider: resolvedPixProvider,
      pixKey,
      legalDocumentType: normalizedLegalDocumentType,
      companyDocument: normalizedCompanyDocument,
      companyLegalName:
        companyLegalName === undefined ? undefined : String(companyLegalName || '').trim() || null,
      companyTradeName:
        companyTradeName === undefined ? undefined : String(companyTradeName || '').trim() || null,
      companyAddress:
        companyAddress === undefined ? undefined : String(companyAddress || '').trim() || null,
      companyCnae: companyCnae === undefined ? undefined : String(companyCnae || '').trim() || null,
      monthlyRevenue:
        monthlyRevenue === undefined
          ? undefined
          : monthlyRevenue === null
            ? null
            : Number(monthlyRevenue),
      ownerFullName:
        ownerFullName === undefined ? undefined : String(ownerFullName || '').trim() || null,
      ownerCpf: normalizedOwnerCpf,
      ownerBirthDate: normalizedOwnerBirthDate,
      ownerEmail: normalizedOwnerEmail,
      ownerPhone: normalizedOwnerPhone,
      ownerAddress:
        ownerAddress === undefined ? undefined : String(ownerAddress || '').trim() || null,
      bankName: normalizedBankName,
      bankCode: bankCode === undefined ? undefined : String(bankCode || '').trim() || null,
      bankAccountType:
        bankAccountType === undefined
          ? undefined
          : String(bankAccountType || '')
              .trim()
              .toUpperCase() || null,
      bankBranch: normalizedBankBranch,
      bankAccount: normalizedBankAccount,
      bankHolderDocument: normalizedBankHolderDocument,
      cardGateway: normalizedCardGateway,
      gatewayMerchantId: resolvedGatewayMerchantId,
      pagarmeSecretKey: normalizedPagarmeSecretKey,
      pagarmePublicKey: normalizedPagarmePublicKey,
      pagarmeEnvironment: normalizedPagarmeEnvironment,
      picpayToken: normalizedPicPayToken,
      asaasAccessToken: normalizedAsaasAccessToken,
      ownerDocumentFileUrl:
        ownerDocumentFileUrl === undefined
          ? undefined
          : String(ownerDocumentFileUrl || '').trim() || null,
      bankProofFileUrl:
        bankProofFileUrl === undefined ? undefined : String(bankProofFileUrl || '').trim() || null,
      companyContractFileUrl:
        companyContractFileUrl === undefined
          ? undefined
          : String(companyContractFileUrl || '').trim() || null,
      primaryColor: primaryColor === undefined ? undefined : normalizePrimaryColor(primaryColor),
      instagram:
        instagram === undefined ? undefined : normalizeSocialReference(instagram, 'Instagram'),
      facebook: facebook === undefined ? undefined : normalizeSocialReference(facebook, 'Facebook'),
      tiktok: tiktok === undefined ? undefined : normalizeSocialReference(tiktok, 'TikTok'),
      youtube: youtube === undefined ? undefined : normalizeSocialReference(youtube, 'YouTube'),
      fontFamily: fontFamily === undefined ? undefined : normalizeFontFamily(fontFamily),
      seoTitle:
        seoTitle === undefined
          ? undefined
          : normalizeOptionalText(seoTitle, 'Título para buscadores', 70),
      seoDescription:
        seoDescription === undefined
          ? undefined
          : normalizeOptionalText(seoDescription, 'Descrição para buscadores', 160),
      customDomainRequested: normalizedCustomDomainRequested,
      landingPageEnabled: normalizedLandingPageEnabled,
      whatsappEnabled: normalizedWhatsappEnabled,
      ...normalizeWhatsappAiPreferences({
        whatsappAiEnabled,
        whatsappAiTypingEnabled,
        whatsappAiMinDelaySeconds,
        whatsappAiBusinessHoursOnly,
      }),
      whatsappDisplayName:
        whatsappDisplayName === undefined
          ? undefined
          : normalizeOptionalText(whatsappDisplayName, 'Nome exibido no WhatsApp', 80),
      whatsappDefaultMessage:
        whatsappDefaultMessage === undefined
          ? undefined
          : normalizeOptionalText(whatsappDefaultMessage, 'Mensagem inicial do WhatsApp', 500),
      receiveOrdersOnWhatsapp:
        receiveOrdersOnWhatsapp === undefined
          ? undefined
          : normalizeStrictBoolean(receiveOrdersOnWhatsapp, 'Pedidos pelo WhatsApp', false),
      receiveStatusNotifications:
        receiveStatusNotifications === undefined
          ? undefined
          : normalizeStrictBoolean(
              receiveStatusNotifications,
              'Notificações de status pelo WhatsApp',
              false,
            ),
      businessHours: normalizedBusinessHours as Prisma.InputJsonValue | undefined,
      nfcDebtDeadlineMode: normalizedNfcDebtDeadlineMode,
      isOpenForOrders: normalizedIsOpenForOrders,
      averageDeliveryTime: normalizedDeliveryTimeRange?.averageDeliveryTime,
      deliveryTimeMin: normalizedDeliveryTimeRange?.deliveryTimeMin,
      deliveryTimeMax: normalizedDeliveryTimeRange?.deliveryTimeMax,
      autoAcceptOrders: normalizedAutoAcceptOrders,
      trackingRequiresLogin: normalizedTrackingRequiresLogin,
      soundNotifications: normalizedSoundNotifications,
      maxConcurrentOrders: normalizedMaxConcurrentOrders,
    };

    const restaurantData: Prisma.RestaurantUpdateInput = {};

    if (normalizedWhatsapp !== undefined) {
      restaurantData.whatsapp = normalizedWhatsapp;
    }

    if (normalizedRestaurantName !== undefined) {
      restaurantData.name = normalizedRestaurantName;
    }

    if (normalizedRestaurantLogo !== undefined) {
      restaurantData.logo = normalizedRestaurantLogo;
    }

    if (normalizedRestaurantCoverImage !== undefined) {
      restaurantData.coverImage = normalizedRestaurantCoverImage;
    }
    if (normalizedRestaurantDescription !== undefined) {
      restaurantData.description = normalizedRestaurantDescription;
    }
    if (hasAddressPayload && establishmentAddress.address) {
      restaurantData.address = establishmentAddress.address;
      restaurantData.addressNumber = establishmentAddress.number;
      restaurantData.addressComplement = establishmentAddress.complement || null;
      restaurantData.addressDistrict = establishmentAddress.district;
      restaurantData.city = establishmentAddress.city;
      restaurantData.state = establishmentAddress.state;
      restaurantData.zipCode = establishmentAddress.zipCode;
    }

    const { updatedSettings: updated, deliverySettings } = await prisma.$transaction(
      async (tx) => {
        const updatedSettings = await restaurantSettingsRepository.update(
          restaurantId,
          settingsUpdateData,
          tx,
        );
        if (Object.keys(restaurantData).length > 0) {
          await tx.restaurant.update({
            where: {
              id: Number(restaurantId),
            },
            data: restaurantData,
          });
        }
        const deliverySettings = await updateDeliveryFeeSettingsService.execute(
          {
            restaurantId,
            deliveryFeeMode,
            deliveryFeeRanges,
          },
          tx,
        );
        return { updatedSettings, deliverySettings };
      },
    );

    if (normalizedMaxConcurrentOrders !== undefined) {
      await orderCapacityQueueService.drainAfterCapacityChange(Number(restaurantId));
    }

    return {
      ...updated,
      ...(deliverySettings ?? {}),
      mercadoPagoAccessToken: null,
      mercadoPagoRefreshToken: null,
      picpayToken: null,
      asaasAccessToken: null,
      asaasWebhookTokenHash: null,
      mercadoPagoAccessTokenConfigured: Boolean(
        String(updated?.mercadoPagoAccessToken || '').trim(),
      ),
      picpayTokenConfigured: Boolean(String(updated?.picpayToken || '').trim()),
      asaasAccessTokenConfigured: Boolean(String(updated?.asaasAccessToken || '').trim()),
      whatsapp:
        whatsapp !== undefined
          ? normalizedWhatsapp
          : String(settings?.restaurant?.whatsapp || '').trim() || null,
      restaurantName:
        restaurantName !== undefined
          ? normalizedRestaurantName
          : String(settings?.restaurant?.name || '').trim() || null,
      restaurantLogo:
        restaurantLogo !== undefined
          ? normalizedRestaurantLogo
          : String(settings?.restaurant?.logo || '').trim() || null,
      restaurantCoverImage:
        restaurantCoverImage !== undefined
          ? normalizedRestaurantCoverImage
          : String(settings?.restaurant?.coverImage || '').trim() || null,
      restaurantDescription:
        restaurantDescription !== undefined
          ? normalizedRestaurantDescription
          : String(settings?.restaurant?.description || '').trim() || null,
      gatewayMerchantIdConfigured: Boolean(String(updated?.gatewayMerchantId || '').trim()),
      gatewayMerchantIdAutoResolved,
      gatewayMerchantIdAutoResolvedSource,
    };
  }
}

export default new UpdateRestaurantSettingsService();
