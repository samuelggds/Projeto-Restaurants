import { describe, expect, it } from 'vitest';
import { adminMockSettings } from './data';
import {
  mapSettingsFromApi,
  mapSettingsToApi,
  mapTableAccountSettingsFromApi,
  restaurantSlugFromSettingsResponse,
} from './Admin';

describe('mapeamento das configurações administrativas', () => {
  it('preserva fotos iniciais ao salvar e aceita trocar ou retirar as imagens da marca', () => {
    const logo = '/cardapio-inicial/espresso.webp';
    const cover = '/marketing-vitrines/hero-restaurantes-1440.webp';
    const original = mapSettingsFromApi({ restaurant: { name: 'Café do Centro', logo, coverImage: cover } });
    expect(mapSettingsToApi(original)).toMatchObject({ restaurantLogo: logo, restaurantCoverImage: cover });
    const newLogo = 'data:image/webp;base64,UklGRg==';
    expect(mapSettingsToApi({ ...original, logoUrl: newLogo, coverImageUrl: '' })).toMatchObject({
      restaurantLogo: newLogo, restaurantCoverImage: '',
    });
  });

  it('mantém QR Code como padrão e preserva a preferência de atendimento no ciclo da API', () => {
    expect(mapSettingsFromApi({ restaurant: {} }).inPersonServiceMode).toBe('QR_ONLY');
    expect(mapSettingsFromApi({ inPersonServiceMode: 'INVALID' }).inPersonServiceMode).toBe('QR_ONLY');
    for (const inPersonServiceMode of ['QR_ONLY', 'NFC_ONLY', 'BOTH'] as const) {
      const settings = mapSettingsFromApi({ inPersonServiceMode });
      expect(settings.inPersonServiceMode).toBe(inPersonServiceMode);
      expect(mapSettingsToApi(settings).inPersonServiceMode).toBe(inPersonServiceMode);
    }
  });

  it('resolve o slug da loja pública a partir do restaurante autenticado', () => {
    expect(
      restaurantSlugFromSettingsResponse({
        restaurant: { id: 9, name: 'North Pizza', slug: 'north-pizza' },
      }),
    ).toBe('north-pizza');
    expect(restaurantSlugFromSettingsResponse({ restaurant: { slug: '../admin' } })).toBe('');
    expect(restaurantSlugFromSettingsResponse({ restaurant: {} })).toBe('');
  });

  it('mapeia todos os banners promocionais pela posição e mantém ids estáveis', () => {
    const settings = mapSettingsFromApi({ restaurant: { name: 'Casa Teste' } }, [
      {
        id: 12,
        title: 'Sobremesa grátis',
        highlight: 'Hoje',
        description: 'Nos pedidos acima de R$ 80.',
        buttonLabel: 'Ver cardápio',
        image: 'https://cdn.example.com/sobremesa.webp',
        active: false,
        position: 1,
      },
      {
        id: 7,
        title: 'Festival de pizzas',
        highlight: '30% OFF',
        description: 'Oferta especial da semana.',
        buttonLabel: 'Pedir agora',
        image: 'https://cdn.example.com/pizza.webp',
        active: true,
        position: 0,
      },
    ]);

    expect(settings.promotionalBanners).toEqual([
      expect.objectContaining({
        id: 7,
        localId: 'promotion-banner-7',
        title: 'Festival de pizzas',
        active: true,
        position: 0,
      }),
      expect.objectContaining({
        id: 12,
        localId: 'promotion-banner-12',
        title: 'Sobremesa grátis',
        active: false,
        position: 1,
      }),
    ]);
  });

  it('mantém marca, negócio, endereço e regras de pedidos no ciclo API/interface', () => {
    const settings = mapSettingsFromApi({
      companyLegalName: 'Restaurante Exemplo LTDA',
      legalDocumentType: 'CNPJ',
      companyDocument: '11222333000181',
      ownerPhone: '85999991234',
      ownerEmail: 'CONTATO@EXEMPLO.COM.BR',
      primaryColor: '#123456',
      averageDeliveryTime: '45',
      deliveryTimeMin: 30,
      deliveryTimeMax: 45,
      autoAcceptOrders: true,
      trackingRequiresLogin: false,
      soundNotifications: false,
      maxConcurrentOrders: 75,
      restaurant: {
        name: 'Restaurante Exemplo',
        logo: 'https://cdn.example.com/logo.webp',
        coverImage: 'https://cdn.example.com/capa.webp',
        description: 'Descrição pública.',
        address: 'Rua das Flores',
        addressNumber: '120',
        addressComplement: 'Loja 2',
        addressDistrict: 'Centro',
        city: 'Fortaleza',
        state: 'CE',
        zipCode: '60000000',
      },
    });

    expect(settings).toMatchObject({
      restaurantName: 'Restaurante Exemplo',
      companyLegalName: 'Restaurante Exemplo LTDA',
      companyDocument: '11222333000181',
      businessPhone: '85999991234',
      businessEmail: 'CONTATO@EXEMPLO.COM.BR',
      businessAddress: 'Rua das Flores',
      businessState: 'CE',
      deliveryTime: 45,
      deliveryTimeMin: 30,
      deliveryTimeMax: 45,
      autoAcceptOrders: true,
      trackingRequiresLogin: false,
      soundNotifications: false,
      maxConcurrentOrders: 75,
    });

    expect(mapSettingsToApi(settings)).toMatchObject({
      restaurantName: 'Restaurante Exemplo',
      companyLegalName: 'Restaurante Exemplo LTDA',
      companyDocument: '11222333000181',
      ownerPhone: '85999991234',
      ownerEmail: 'contato@exemplo.com.br',
      restaurantAddress: 'Rua das Flores',
      restaurantAddressNumber: '120',
      restaurantState: 'CE',
      restaurantLogo: 'https://cdn.example.com/logo.webp',
      restaurantCoverImage: 'https://cdn.example.com/capa.webp',
      restaurantDescription: 'Descrição pública.',
      averageDeliveryTime: 30,
      deliveryTimeMin: 30,
      deliveryTimeMax: 45,
      autoAcceptOrders: true,
      trackingRequiresLogin: false,
      soundNotifications: false,
      maxConcurrentOrders: 75,
    });
  });

  it('mantém os campos de canais, WhatsApp, redes e aparência no ciclo API/interface', () => {
    const settings = mapSettingsFromApi({
      id: 4,
      deliveryFee: 8.5,
      minimumOrder: 25,
      freeShippingMinimum: 90,
      acceptsDelivery: false,
      acceptsPickup: true,
      acceptsPix: false,
      acceptsCard: true,
      tableOrderingEnabled: true,
      waiterCallEnabled: false,
      billRequestEnabled: true,
      whatsapp: '5585999999999',
      whatsappEnabled: true,
      whatsappDisplayName: 'Atendimento da casa',
      whatsappDefaultMessage: 'Olá, preciso de ajuda.',
      receiveOrdersOnWhatsapp: false,
      receiveStatusNotifications: true,
      instagram: '@restaurante',
      facebook: 'restaurante',
      tiktok: '@restaurante',
      youtube: 'https://youtube.com/@restaurante',
      primaryColor: '#112233',
      fontFamily: 'Manrope',
      seoTitle: 'Restaurante do Bairro',
      seoDescription: 'Peça online com segurança.',
      customDomainRequested: true,
      landingPageEnabled: true,
      restaurant: { name: 'Restaurante do Bairro' },
    });

    const payload = mapSettingsToApi(settings);

    expect(payload).toMatchObject({
      deliveryFee: 8.5,
      minimumOrder: 25,
      freeShippingMinimum: 90,
      acceptsDelivery: false,
      acceptsPickup: true,
      acceptsPix: false,
      acceptsCard: true,
      tableOrderingEnabled: true,
      waiterCallEnabled: false,
      billRequestEnabled: true,
      whatsapp: '5585999999999',
      whatsappEnabled: true,
      whatsappDisplayName: 'Atendimento da casa',
      whatsappDefaultMessage: 'Olá, preciso de ajuda.',
      receiveStatusNotifications: true,
      tiktok: '@restaurante',
      youtube: 'https://youtube.com/@restaurante',
      primaryColor: '#112233',
      fontFamily: 'Manrope',
      seoTitle: 'Restaurante do Bairro',
      seoDescription: 'Peça online com segurança.',
      customDomainRequested: true,
      landingPageEnabled: true,
    });
  });

  it('não envia blocos obrigatórios vazios ao salvar outra seção pela primeira vez', () => {
    const payload = mapSettingsToApi({
      ...adminMockSettings,
      restaurantName: 'Restaurante novo',
      acceptsDelivery: false,
    });

    expect(payload.acceptsDelivery).toBe(false);
    expect(payload).not.toHaveProperty('companyLegalName');
    expect(payload).not.toHaveProperty('companyDocument');
    expect(payload).not.toHaveProperty('restaurantAddress');
    expect(payload).not.toHaveProperty('restaurantZipCode');
  });

  it('não envia campos de provedores futuros indisponíveis no salvamento geral', () => {
    const payload = mapSettingsToApi({
      ...adminMockSettings,
      restaurantName: 'Restaurante novo',
      pagarmeEnvironment: 'production',
      pagarmeSecretKey: '',
      pagarmePublicKey: '',
      asaasAccessToken: '',
    });

    expect(payload).not.toHaveProperty('pagarmeEnvironment');
    expect(payload).not.toHaveProperty('pagarmeSecretKey');
    expect(payload).not.toHaveProperty('pagarmePublicKey');
    expect(payload).not.toHaveProperty('asaasAccessToken');
  });

  it('normaliza e preserva as regras da conta de mesa recebidas da API dedicada', () => {
    const tableAccount = mapTableAccountSettingsFromApi({
      enabled: true,
      requirePrepaymentAboveCents: '25000',
      prepaymentWindows: [
        { weekdays: [5, 6], startsAtMinute: 1080, endsAtMinute: 120 },
        { weekdays: [], startsAtMinute: 600, endsAtMinute: 700 },
      ],
      allowCash: true,
      allowCardMachine: true,
      allowOnlinePayment: false,
      allowSplit: false,
      serviceFeeMode: 'mandatory',
      serviceFeeBasisPoints: 1_250,
      preventCloseWithOutstandingBalance: true,
      requireEmployeeApprovalForPreparedItemCancellation: false,
      blockNewOrdersOnClosingRequest: true,
      reservationTimeoutMinutes: 15,
      timeZone: 'America/Manaus',
    });

    expect(tableAccount).toEqual({
      enabled: true,
      requirePrepaymentAboveCents: 25_000,
      prepaymentWindows: [{ weekdays: [5, 6], startsAtMinute: 1080, endsAtMinute: 120 }],
      allowCash: true,
      allowCardMachine: true,
      allowOnlinePayment: false,
      allowSplit: false,
      serviceFeeMode: 'MANDATORY',
      serviceFeeBasisPoints: 1_250,
      preventCloseWithOutstandingBalance: true,
      requireEmployeeApprovalForPreparedItemCancellation: false,
      blockNewOrdersOnClosingRequest: true,
      reservationTimeoutMinutes: 15,
      timeZone: 'America/Manaus',
    });
  });
});
