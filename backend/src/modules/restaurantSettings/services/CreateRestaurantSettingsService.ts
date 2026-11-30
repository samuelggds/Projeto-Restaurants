import { normalizeWhatsappAiPreferences } from '../../restaurantWhatsappAi/domain/restaurantWhatsappAiPreferences.js';
import { isBoundedEmail } from '../../../validators/boundedEmail.js';
import type { Prisma } from '@prisma/client';
import restaurantSettingsRepository from '../repositories/RestaurantSettingsRepository.js';
import prisma from '../../../config/prisma.js';
import updateDeliveryFeeSettingsService from './UpdateDeliveryFeeSettingsService.js';
import { normalizeRestaurantImage } from '../utils/normalizeRestaurantImage.js';
import { normalizeInPersonServiceMode } from '../utils/inPersonServiceMode.js';
import { hasNfcCardAccess } from '../../billing/domain/planFeaturePolicy.js';
import { normalizeNfcDebtDeadlineMode, assertNfcClosingSchedule } from '../../nfcRegistration/domain/nfcComandaDeadline.js';
import {
  normalizeEstablishmentAddress,
  validateEstablishmentAddress,
} from '../utils/establishmentAddress.js';
import { normalizeDeliveryTimeRangeInput } from '../utils/deliveryTimeRange.js';
import {
  createDisabledBusinessHours,
  normalizeBusinessHours,
} from '../utils/businessHours.js';
import {
  isValidCnpj,
  isValidCpf,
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

type CreateRestaurantSettingsPayload = {
  restaurantId: number | string;
  deliveryFee: number;
  deliveryFeeMode?: 'FIXED' | 'DISTANCE' | string;
  deliveryFeeRanges?: Array<{
    id?: number;
    maxDistanceKm?: number;
    fee?: number;
    active?: boolean;
  }>;
  courierFeePerDelivery?: number;
  minimumOrder: number;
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

class CreateRestaurantSettingsService {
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
  }: CreateRestaurantSettingsPayload) {
    const settingsExists = await restaurantSettingsRepository.findByRestaurantId(restaurantId);

    if (settingsExists) {
      throw new Error('Configurações já existem para esse restaurante!');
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
    const addressValidationError = validateEstablishmentAddress(establishmentAddress);
    if (addressValidationError) throw new Error(addressValidationError);

    if (
      restaurantName !== undefined &&
      (String(normalizedRestaurantName || '').length < 2 ||
        String(normalizedRestaurantName || '').length > 120)
    ) {
      throw new Error('Nome do restaurante deve ter entre 2 e 120 caracteres.');
    }

    const normalizedLegalDocumentType = String(legalDocumentType || '')
      .trim()
      .toUpperCase();
    const normalizedCompanyDocument = String(companyDocument || '').replace(/\D/g, '');
    const normalizedBankHolderDocument = String(bankHolderDocument || '').replace(/\D/g, '');
    const normalizedOwnerCpf = String(ownerCpf || '').replace(/\D/g, '');
    const normalizedOwnerPhone =
      ownerPhone === undefined ? undefined : normalizeWhatsappNumber(ownerPhone);
    const normalizedBusinessHours = normalizeBusinessHours(
      businessHours === undefined ? createDisabledBusinessHours() : businessHours,
    );
    const normalizedNfcDebtDeadlineMode = normalizeNfcDebtDeadlineMode(nfcDebtDeadlineMode);
    assertNfcClosingSchedule(normalizedNfcDebtDeadlineMode, normalizedBusinessHours);
    const normalizedWhatsappEnabled = normalizeStrictBoolean(
      whatsappEnabled,
      'Integração com WhatsApp',
      false,
    );
    if (normalizedWhatsappEnabled && !normalizedWhatsapp) {
      throw new Error('Informe o número comercial antes de ativar o WhatsApp.');
    }

    if (
      normalizedLegalDocumentType === 'CNPJ' &&
      normalizedCompanyDocument.length > 0 &&
      !isValidCnpj(normalizedCompanyDocument)
    ) {
      throw new Error('CNPJ inválido para cadastro da empresa.');
    }

    if (
      normalizedLegalDocumentType === 'CPF' &&
      normalizedCompanyDocument.length > 0 &&
      !isValidCpf(normalizedCompanyDocument)
    ) {
      throw new Error('CPF inválido para cadastro de autônomo.');
    }

    if (
      normalizedCompanyDocument &&
      normalizedBankHolderDocument &&
      normalizedCompanyDocument !== normalizedBankHolderDocument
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
    const normalizedOwnerEmail =
      ownerEmail === undefined
        ? undefined
        : String(ownerEmail || '')
            .trim()
            .toLowerCase();
    if (
      normalizedOwnerEmail !== undefined &&
      (!normalizedOwnerEmail || !isBoundedEmail(normalizedOwnerEmail))
    ) {
      throw new Error('E-mail comercial inválido.');
    }

    if (String(mercadoPagoAccessToken || '').trim()) {
      throw new Error(
        'Credenciais do Mercado Pago devem ser conectadas pelo fluxo OAuth em Configurações > Pagamentos.',
      );
    }

    const requestedPixProvider = String(pixProvider || 'MERCADO_PAGO').trim().toUpperCase();
    const requestedCardGateway = String(cardGateway || '').trim().toUpperCase();
    if (
      requestedPixProvider !== 'MERCADO_PAGO' ||
      (requestedCardGateway && requestedCardGateway !== 'MERCADO_PAGO')
    ) {
      throw new Error(
        'No momento, apenas Mercado Pago está disponível para Pix e cartão. Asaas e Pagar.me estão temporariamente indisponíveis.',
      );
    }

    const futureProvidersEnabled = process.env.ENABLE_FUTURE_PAYMENT_PROVIDERS === 'true';
    if (
      !futureProvidersEnabled &&
      (String(pagarmeSecretKey || '').trim() ||
        String(pagarmePublicKey || '').trim() ||
        String(asaasAccessToken || '').trim())
    ) {
      throw new Error(
        'Asaas e Pagar.me estão temporariamente indisponíveis.',
      );
    }

    const normalizedDeliveryTimeRange = normalizeDeliveryTimeRangeInput({
      averageDeliveryTime,
      deliveryTimeMin,
      deliveryTimeMax,
    });

    const normalizedCustomDomainRequested = normalizeStrictBoolean(
      customDomainRequested,
      'Domínio próprio',
      false,
    );
    const normalizedLandingPageEnabled = normalizeStrictBoolean(
      landingPageEnabled,
      'Página personalizada do restaurante',
      false,
    );
    if (normalizedLandingPageEnabled && !normalizedCustomDomainRequested) {
      throw new Error('A página personalizada exige que o domínio próprio também esteja ativado.');
    }
    if (normalizedCustomDomainRequested || normalizedLandingPageEnabled) {
      const subscription = await prisma.subscription.findUnique({
        where: { restaurantId: Number(restaurantId) },
        select: { plan: true, status: true, restaurant: { select: { active: true, accessBlockReason: true, billingTemporaryAccessUntil: true } } },
      });
      if (
        normalizedCustomDomainRequested &&
        !hasCustomDomainAccess(subscription?.plan, subscription?.status, subscription?.restaurant)
      ) {
        throw new Error('Domínio próprio está disponível somente nos planos Premium e Gestão Total ativos.');
      }
      if (
        normalizedLandingPageEnabled &&
        !hasHostedLandingAccess(subscription?.plan, subscription?.status, subscription?.restaurant)
      ) {
        throw new Error('A página personalizada do restaurante está disponível somente no plano Gestão Total ativo.');
      }
    }

    const selectedMode = normalizeInPersonServiceMode(inPersonServiceMode);
    if (selectedMode !== 'QR_ONLY') {
      const subscription = await prisma.subscription.findUnique({
        where: { restaurantId: Number(restaurantId) }, select: { plan: true, status: true, restaurant: { select: { active: true, accessBlockReason: true, billingTemporaryAccessUntil: true } } },
      });
      if (!hasNfcCardAccess(subscription?.plan, subscription?.status, subscription?.restaurant)) {
        throw new Error('Cartões NFC disponíveis somente nos planos Premium e Gestão Total ativos ou em teste.');
      }
    }
    const settingsCreateData: Prisma.RestaurantSettingsUncheckedCreateInput = {
      restaurantId: Number(restaurantId),
      deliveryFee: normalizeNonNegativeMoney(deliveryFee, 'Taxa de entrega'),
      courierFeePerDelivery: normalizeNonNegativeMoney(
        courierFeePerDelivery,
        'Repasse por entrega',
      ),
      minimumOrder: normalizeNonNegativeMoney(minimumOrder, 'Pedido mínimo'),
      freeShippingMinimum: normalizeOptionalNonNegativeMoney(
        freeShippingMinimum,
        'Frete grátis acima de',
      ),
      acceptsDelivery: normalizeStrictBoolean(acceptsDelivery, 'Delivery', true),
      acceptsPickup: normalizeStrictBoolean(acceptsPickup, 'Retirada', true),
      acceptsPix: normalizeStrictBoolean(acceptsPix, 'Pagamento por PIX', true),
      openFinancePixEnabled: normalizeStrictBoolean(
        openFinancePixEnabled,
        'Pix via Open Finance',
        false,
      ),
      acceptsCard: normalizeStrictBoolean(acceptsCard, 'Pagamento por cartão', true),
      tableOrderingEnabled: normalizeStrictBoolean(
        tableOrderingEnabled,
        'Pedidos por QR Code',
        true,
      ),
      inPersonServiceMode: selectedMode,
      waiterCallEnabled: normalizeStrictBoolean(waiterCallEnabled, 'Chamados ao garçom', true),
      billRequestEnabled: normalizeStrictBoolean(billRequestEnabled, 'Solicitação da conta', true),
      pixProvider: requestedPixProvider,
      pixKey,
      legalDocumentType: normalizedLegalDocumentType || null,
      companyDocument: normalizedCompanyDocument || null,
      companyLegalName: String(companyLegalName || '').trim() || null,
      companyTradeName: String(companyTradeName || '').trim() || null,
      companyAddress: String(companyAddress || '').trim() || null,
      companyCnae: String(companyCnae || '').trim() || null,
      monthlyRevenue:
        monthlyRevenue === undefined || monthlyRevenue === null ? null : Number(monthlyRevenue),
      ownerFullName: String(ownerFullName || '').trim() || null,
      ownerCpf: normalizedOwnerCpf || null,
      ownerBirthDate: ownerBirthDate ? new Date(ownerBirthDate) : null,
      ownerEmail: normalizedOwnerEmail || null,
      ownerPhone: normalizedOwnerPhone ?? null,
      ownerAddress: String(ownerAddress || '').trim() || null,
      bankName: String(bankName || '').trim() || null,
      bankCode: String(bankCode || '').trim() || null,
      bankAccountType:
        String(bankAccountType || '')
          .trim()
          .toUpperCase() || null,
      bankBranch: String(bankBranch || '').trim() || null,
      bankAccount: String(bankAccount || '').trim() || null,
      bankHolderDocument: normalizedBankHolderDocument || null,
      cardGateway: requestedCardGateway || null,
      gatewayMerchantId: String(gatewayMerchantId || '').trim() || null,
      mercadoPagoAccessToken: null,
      pagarmeSecretKey: String(pagarmeSecretKey || '').trim() || null,
      pagarmePublicKey: String(pagarmePublicKey || '').trim() || null,
      pagarmeEnvironment:
        String(pagarmeEnvironment || '').trim().toLowerCase() === 'sandbox'
          ? 'sandbox'
          : 'production',
      picpayToken: String(picpayToken || '').trim() || null,
      asaasAccessToken: String(asaasAccessToken || '').trim() || null,
      ownerDocumentFileUrl: String(ownerDocumentFileUrl || '').trim() || null,
      bankProofFileUrl: String(bankProofFileUrl || '').trim() || null,
      companyContractFileUrl: String(companyContractFileUrl || '').trim() || null,
      primaryColor: normalizePrimaryColor(primaryColor),
      instagram: normalizeSocialReference(instagram, 'Instagram'),
      facebook: normalizeSocialReference(facebook, 'Facebook'),
      tiktok: normalizeSocialReference(tiktok, 'TikTok'),
      youtube: normalizeSocialReference(youtube, 'YouTube'),
      fontFamily: normalizeFontFamily(fontFamily),
      seoTitle: normalizeOptionalText(seoTitle, 'Título para buscadores', 70),
      seoDescription: normalizeOptionalText(seoDescription, 'Descrição para buscadores', 160),
      customDomainRequested: normalizedCustomDomainRequested,
      landingPageEnabled: normalizedLandingPageEnabled,
      whatsappEnabled: normalizedWhatsappEnabled,
      ...normalizeWhatsappAiPreferences({
        whatsappAiEnabled,
        whatsappAiTypingEnabled,
        whatsappAiMinDelaySeconds,
        whatsappAiBusinessHoursOnly,
      }),
      whatsappDisplayName: normalizeOptionalText(
        whatsappDisplayName,
        'Nome exibido no WhatsApp',
        80,
      ),
      whatsappDefaultMessage: normalizeOptionalText(
        whatsappDefaultMessage,
        'Mensagem inicial do WhatsApp',
        500,
      ),
      receiveOrdersOnWhatsapp: normalizeStrictBoolean(
        receiveOrdersOnWhatsapp,
        'Pedidos pelo WhatsApp',
        false,
      ),
      receiveStatusNotifications: normalizeStrictBoolean(
        receiveStatusNotifications,
        'Notificações de status pelo WhatsApp',
        false,
      ),
      businessHours: normalizedBusinessHours as Prisma.InputJsonValue | undefined,
      nfcDebtDeadlineMode: normalizedNfcDebtDeadlineMode,
      isOpenForOrders: normalizeStrictBoolean(isOpenForOrders, 'Recebimento de pedidos', true),
      averageDeliveryTime: normalizedDeliveryTimeRange?.averageDeliveryTime,
      deliveryTimeMin: normalizedDeliveryTimeRange?.deliveryTimeMin,
      deliveryTimeMax: normalizedDeliveryTimeRange?.deliveryTimeMax,
      autoAcceptOrders: normalizeStrictBoolean(
        autoAcceptOrders,
        'Aceite automático de pedidos',
        false,
      ),
      trackingRequiresLogin: normalizeStrictBoolean(
        trackingRequiresLogin,
        'Login para rastreamento',
        true,
      ),
      soundNotifications: normalizeStrictBoolean(soundNotifications, 'Notificação sonora', true),
      maxConcurrentOrders: normalizeIntegerInRange(
        maxConcurrentOrders,
        'Limite de pedidos simultâneos',
        1,
        500,
        20,
      ),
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
    if (establishmentAddress.address) {
      restaurantData.address = establishmentAddress.address;
      restaurantData.addressNumber = establishmentAddress.number;
      restaurantData.addressComplement = establishmentAddress.complement || null;
      restaurantData.addressDistrict = establishmentAddress.district;
      restaurantData.city = establishmentAddress.city;
      restaurantData.state = establishmentAddress.state;
      restaurantData.zipCode = establishmentAddress.zipCode;
    }

    const { createdSettings: created, deliverySettings } = await prisma.$transaction(
      async (tx) => {
        const createdSettings = await restaurantSettingsRepository.create(settingsCreateData, tx);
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
        return { createdSettings, deliverySettings };
      },
    );

    return {
      ...created,
      ...(deliverySettings ?? {}),
      mercadoPagoAccessToken: null,
      mercadoPagoRefreshToken: null,
      picpayToken: null,
      asaasAccessToken: null,
      asaasWebhookTokenHash: null,
      mercadoPagoAccessTokenConfigured: Boolean(
        String(created?.mercadoPagoAccessToken || '').trim(),
      ),
      picpayTokenConfigured: Boolean(String(created?.picpayToken || '').trim()),
      asaasAccessTokenConfigured: Boolean(String(created?.asaasAccessToken || '').trim()),
      whatsapp: normalizedWhatsapp ?? null,
      restaurantName: normalizedRestaurantName ?? null,
      restaurantLogo: normalizedRestaurantLogo ?? null,
      restaurantCoverImage: normalizedRestaurantCoverImage ?? null,
      restaurantDescription: normalizedRestaurantDescription ?? null,
    };
  }
}

export default new CreateRestaurantSettingsService();
