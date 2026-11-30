import restaurantSettingsRepository from '../repositories/RestaurantSettingsRepository.js';

type RestaurantIdPayload = {
  restaurantId: number | string;
};

type RestaurantSettingsFallback = {
  id: number | null;
  restaurantId: number;
  deliveryFeeMode: 'FIXED' | 'DISTANCE';
  deliveryFee: number;
  deliveryFeeRanges: Array<{
    id: number;
    maxDistanceKm: number;
    fee: number;
    active: boolean;
  }>;
  minimumOrder: number;
  freeShippingMinimum: number | null;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  acceptsPix: boolean;
  openFinancePixEnabled: boolean;
  acceptsCard: boolean;
  tableOrderingEnabled: boolean;
  inPersonServiceMode: 'QR_ONLY' | 'NFC_ONLY' | 'BOTH';
  waiterCallEnabled: boolean;
  billRequestEnabled: boolean;
  pixProvider: string;
  pixKey: string | null;
  legalDocumentType: string | null;
  companyDocument: string | null;
  companyLegalName: string | null;
  companyTradeName: string | null;
  companyAddress: string | null;
  companyCnae: string | null;
  monthlyRevenue: number | null;
  ownerFullName: string | null;
  ownerCpf: string | null;
  ownerBirthDate: Date | null;
  ownerEmail: string | null;
  ownerPhone: string | null;
  ownerAddress: string | null;
  bankName: string | null;
  bankCode: string | null;
  bankAccountType: string | null;
  bankBranch: string | null;
  bankAccount: string | null;
  bankHolderDocument: string | null;
  cardGateway: string | null;
  gatewayMerchantId: string | null;
  mercadoPagoAccessToken: string | null;
  pagarmeSecretKey: string | null;
  pagarmePublicKey: string | null;
  pagarmeEnvironment: string | null;
  picpayToken: string | null;
  asaasAccessToken: string | null;
  mercadoPagoAccessTokenConfigured: boolean;
  pagarmeSecretKeyConfigured: boolean;
  picpayTokenConfigured: boolean;
  asaasAccessTokenConfigured: boolean;
  ownerDocumentFileUrl: string | null;
  bankProofFileUrl: string | null;
  companyContractFileUrl: string | null;
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
  youtube: string | null;
  primaryColor: string;
  fontFamily: string;
  seoTitle: string | null;
  seoDescription: string | null;
  customDomainRequested: boolean;
  landingPageEnabled: boolean;
  whatsapp: string | null;
  whatsappEnabled: boolean;
  whatsappAiEnabled: boolean;
  whatsappAiTypingEnabled: boolean;
  whatsappAiMinDelaySeconds: number;
  whatsappAiBusinessHoursOnly: boolean;
  whatsappDisplayName: string | null;
  whatsappDefaultMessage: string | null;
  receiveOrdersOnWhatsapp: boolean;
  receiveStatusNotifications: boolean;
  businessHours: null;
  isOpenForOrders: boolean;
  averageDeliveryTime: string | null;
  deliveryTimeMin: number | null;
  deliveryTimeMax: number | null;
  autoAcceptOrders: boolean;
  trackingRequiresLogin: boolean;
  soundNotifications: boolean;
  maxConcurrentOrders: number;
  restaurant: {
    name: string;
    slug: string;
    logo: string | null;
    coverImage: string | null;
    description: string | null;
    whatsapp: string | null;
    address: string | null;
    addressNumber: string | null;
    addressComplement: string | null;
    addressDistrict: string | null;
    city: string | null;
    state: string | null;
    zipCode: string | null;
  };
};

class GetRestaurantSettingsService {
  async execute({ restaurantId }: RestaurantIdPayload) {
    const normalizedRestaurantId = Number(restaurantId);
    const settings = await restaurantSettingsRepository.findByRestaurantId(normalizedRestaurantId);

    if (!settings) {
      const restaurant =
        await restaurantSettingsRepository.findRestaurantById(normalizedRestaurantId);

      if (!restaurant) {
        throw new Error('Restaurante não encontrado!');
      }

      const fallback: RestaurantSettingsFallback = {
        id: null,
        restaurantId: normalizedRestaurantId,
        deliveryFeeMode: 'FIXED',
        deliveryFee: 0,
        deliveryFeeRanges: [],
        minimumOrder: 0,
        freeShippingMinimum: null,
        acceptsDelivery: true,
        acceptsPickup: true,
        acceptsPix: true,
        openFinancePixEnabled: false,
        acceptsCard: true,
        tableOrderingEnabled: true,
        inPersonServiceMode: 'QR_ONLY',
        waiterCallEnabled: true,
        billRequestEnabled: true,
        pixProvider: 'MERCADO_PAGO',
        pixKey: null,
        legalDocumentType: null,
        companyDocument: null,
        companyLegalName: null,
        companyTradeName: null,
        companyAddress: null,
        companyCnae: null,
        monthlyRevenue: null,
        ownerFullName: null,
        ownerCpf: null,
        ownerBirthDate: null,
        ownerEmail: null,
        ownerPhone: null,
        ownerAddress: null,
        bankName: null,
        bankCode: null,
        bankAccountType: null,
        bankBranch: null,
        bankAccount: null,
        bankHolderDocument: null,
        cardGateway: null,
        gatewayMerchantId: null,
        mercadoPagoAccessToken: null,
        pagarmeSecretKey: null,
        pagarmePublicKey: null,
        pagarmeEnvironment: 'production',
        picpayToken: null,
        asaasAccessToken: null,
        mercadoPagoAccessTokenConfigured: false,
        pagarmeSecretKeyConfigured: false,
        picpayTokenConfigured: false,
        asaasAccessTokenConfigured: false,
        ownerDocumentFileUrl: null,
        bankProofFileUrl: null,
        companyContractFileUrl: null,
        instagram: null,
        facebook: null,
        tiktok: null,
        youtube: null,
        primaryColor: '#c95d3d',
        fontFamily: 'Inter',
        seoTitle: null,
        seoDescription: null,
        customDomainRequested: false,
        landingPageEnabled: false,
        whatsapp: String(restaurant.whatsapp || '').trim() || null,
        whatsappEnabled: false,
        whatsappAiEnabled: true,
        whatsappAiTypingEnabled: true,
        whatsappAiMinDelaySeconds: 3,
        whatsappAiBusinessHoursOnly: false,
        whatsappDisplayName: null,
        whatsappDefaultMessage: null,
        receiveOrdersOnWhatsapp: false,
        receiveStatusNotifications: false,
        businessHours: null,
        isOpenForOrders: true,
        averageDeliveryTime: null,
        deliveryTimeMin: null,
        deliveryTimeMax: null,
        autoAcceptOrders: false,
        trackingRequiresLogin: true,
        soundNotifications: true,
        maxConcurrentOrders: 20,
        restaurant: {
          name: restaurant.name,
          slug: restaurant.slug,
          logo: restaurant.logo,
          coverImage: restaurant.coverImage,
          description: restaurant.description,
          whatsapp: String(restaurant.whatsapp || '').trim() || null,
          address: restaurant.address,
          addressNumber: restaurant.addressNumber,
          addressComplement: restaurant.addressComplement,
          addressDistrict: restaurant.addressDistrict,
          city: restaurant.city,
          state: restaurant.state,
          zipCode: restaurant.zipCode,
        },
      };

      return fallback;
    }

    const { deliveryFeeRanges = [], ...restaurant } = settings.restaurant;

    return {
      ...settings,
      restaurant,
      deliveryFeeRanges: deliveryFeeRanges.map((range) => ({
        id: range.id,
        maxDistanceKm: Number(range.maxDistanceKm),
        fee: Number(range.fee),
        active: range.active,
      })),
      mercadoPagoAccessToken: null,
      mercadoPagoRefreshToken: null,
      pagarmeSecretKey: null,
      picpayToken: null,
      asaasAccessToken: null,
      asaasWebhookTokenHash: null,
      mercadoPagoAccessTokenConfigured: Boolean(
        String(settings?.mercadoPagoAccessToken || '').trim(),
      ),
      pagarmeSecretKeyConfigured: Boolean(String(settings?.pagarmeSecretKey || '').trim()),
      picpayTokenConfigured: Boolean(String(settings?.picpayToken || '').trim()),
      asaasAccessTokenConfigured: Boolean(String(settings?.asaasAccessToken || '').trim()),
      whatsapp: String(settings?.restaurant?.whatsapp || '').trim() || null,
    };
  }
}

export default new GetRestaurantSettingsService();
