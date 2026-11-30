import type { PaymentConnectionOverview } from '../../Services/paymentConnectionService';

export type AdminSection =
  | 'overview'
  | 'orders'
  | 'support'
  | 'catalog'
  | 'customers'
  | 'coupons'
  | 'subscriptions'
  | 'managed-service'
  | 'help'
  | 'settings'
  | 'employees'
  | 'reservations';
export type SettingsSection =
  | 'brand'
  | 'business'
  | 'address'
  | 'hours'
  | 'orders'
  | 'promotions'
  | 'delivery'
  | 'table'
  | 'table-account'
  | 'nfc-registration'
  | 'whatsapp'
  | 'printing'
  | 'employee-payments'
  | 'courier-payments'
  | 'payments'
  | 'social'
  | 'appearance'
  | 'security';
export type EmployeeRole = 'COOK' | 'WAITER' | 'ATTENDANT' | 'COURIER';
export type BusinessHour = {
  id: string;
  label: string;
  enabled: boolean;
  openingTime: string;
  closingTime: string;
};
export type DeliveryFeeRangeAdmin = {
  id?: number;
  maxDistanceKm: number;
  fee: number;
  active: boolean;
};

export type TablePrepaymentWindow = {
  weekdays: number[];
  startsAtMinute: number;
  endsAtMinute: number;
};

export type TableAccountAdminSettings = {
  enabled: boolean;
  requirePrepaymentAboveCents: number | null;
  prepaymentWindows: TablePrepaymentWindow[];
  allowCash: boolean;
  allowCardMachine: boolean;
  allowOnlinePayment: boolean;
  allowSplit: boolean;
  serviceFeeMode: 'DISABLED' | 'OPTIONAL' | 'MANDATORY';
  serviceFeeBasisPoints: number;
  preventCloseWithOutstandingBalance: boolean;
  requireEmployeeApprovalForPreparedItemCancellation: boolean;
  blockNewOrdersOnClosingRequest: boolean;
  reservationTimeoutMinutes: number;
  timeZone: string;
};

export type AdminOrderItem = {
  id: number;
  name: string;
  quantity: number;
  unitPrice?: number;
  observation?: string;
  options: string[];
};

export type AdminOrder = {
  id: string;
  numericId: number;
  publicId?: string;
  userId?: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  tableNumber?: number;
  status: string;
  total: number;
  paid?: boolean;
  type?: string;
  paymentMethod?: string;
  payOnDelivery?: boolean;
  payOnDeliveryMethod?: string;
  createdAt?: string;
  updatedAt?: string;
  paidAt?: string;
  preparationStartedAt?: string;
  readyAt?: string;
  deliveryStartedAt?: string;
  deliveredAt?: string;
  observation?: string;
  items?: AdminOrderItem[];
  itemsSubtotal?: number;
  productDiscountTotal?: number;
  couponDiscount?: number;
  deliveryFeeAmount?: number;
  couponCode?: string;
  assignedCourierId?: number;
  capacityQueuedAt?: string;
  capacityAdmittedAt?: string;
  refundStatus?: 'NOT_REQUESTED' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED';
  refundRequestedAt?: string;
  refundedAt?: string;
  refundFailureReason?: string;
  refundProvider?: string;
  refundExternalId?: string;
};

export type AdminProduct = {
  id: string;
  categoryId: number;
  name: string;
  category: string;
  price: number;
  image: string;
  description?: string;
  stock?: number | null;
  preparationTime?: number;
  active?: boolean;
  featured?: boolean;
  kind?: 'STANDARD' | 'COMBO';
  saleMode?: 'COMPLETE' | 'BUILDABLE';
  pricingMode?: 'BASE' | 'HIGHEST_OPTION';
  configurationVersion?: number;
  confirmDiscardConfiguration?: boolean;
  ingredients?: Array<{
    id?: number;
    name: string;
    price: number;
    required?: boolean;
    active?: boolean;
  }>;
  optionGroups?: AdminProductOptionGroup[];
  compositionItems?: AdminProductCompositionItem[];
  portionConfiguration?: AdminProductPortionConfiguration | null;
  discount?: AdminProductDiscount | null;
  pricing?: AdminProductPricing | null;
};

export type DiscountType = 'PERCENTAGE' | 'FIXED';

export type AdminProductDiscount = {
  type: DiscountType;
  value: number;
  badgeLabel: string;
  active: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
};

export type AdminProductPricing = {
  basePrice: number;
  finalPrice: number;
  discountAmount: number;
  discountPercentage: number;
  hasDiscount: boolean;
};

export type ProductDiscountPayload = {
  type: DiscountType;
  value: number;
  badgeLabel: string;
  active: boolean;
  startsAt?: string;
  endsAt?: string;
};

export type AdminCoupon = {
  kind?: 'PROMOTIONAL' | 'LOYALTY';
  audience?: 'ALL' | 'AUTHENTICATED' | 'NEW_CUSTOMERS' | 'RETURNING_CUSTOMERS' | 'INACTIVE_CUSTOMERS' | 'SPECIFIC_CUSTOMERS';
  inactivityMonths?: number | null;
  recipientUserIds?: number[];
  usageLimit?: number | null;
  usageCount?: number;
  allowDelivery?: boolean;
  allowPickup?: boolean;
  allowTable?: boolean;
  id: string;
  code: string;
  title: string;
  description: string;
  discountType: DiscountType | 'FREE_SHIPPING';
  discount: number;
  minimumSubtotal: number;
  maxDiscount?: number | null;
  loyaltyPurchasesRequired: number;
  perCustomerLimit: number;
  redemptionValidityDays: number;
  active: boolean;
  expiration?: string | null;
};

export type CouponPayload = Omit<AdminCoupon, 'id'> & {
  expiration?: string | null;
};

export type AdminCategory = {
  id: number;
  name: string;
  description?: string | null;
  active?: boolean;
  image?: string | null;
  sortOrder?: number;
};

export type AdminIngredient = {
  id: number;
  name: string;
  price: number;
  category: string;
  active: boolean;
  image?: string | null;
};

export type AdminProductOption = {
  id?: number;
  ingredientId?: number;
  referenceProductId?: number;
  additionalPrice?: number;
  pricingMode?: 'ADDITIVE' | 'ABSOLUTE';
  absolutePrice?: number | null;
  allowQuantity?: boolean;
  minQuantity?: number;
  maxQuantity?: number;
  defaultQuantity?: number;
  defaultSelected?: boolean;
  locked?: boolean;
  active?: boolean;
};

export type AdminProductCompositionItem = {
  id?: number;
  ingredientId: number;
  removable: boolean;
  active?: boolean;
};

export type AdminProductPortionConfiguration = {
  enabled: boolean;
  optionGroupName: string;
  minPortions: number;
  maxPortions: number;
  pricingStrategy: 'ADD' | 'HIGHEST' | 'AVERAGE' | 'PROPORTIONAL' | 'FIXED';
  allowPortionObservations: boolean;
};

export type AdminProductConfigurationTemplate = {
  id: number;
  name: string;
  description?: string | null;
  configuration: {
    optionGroups: AdminProductOptionGroup[];
    compositionItems: AdminProductCompositionItem[];
    portionConfiguration?: AdminProductPortionConfiguration | null;
  };
};

export type AdminProductOptionGroup = {
  id?: number;
  name: string;
  description?: string;
  required: boolean;
  selectionType: 'SINGLE' | 'MULTIPLE';
  minSelections: number;
  maxSelections: number;
  options: AdminProductOption[];
};

export type AdminPromotionBanner = {
  id?: number;
  /** Identidade estável do rascunho, inclusive antes de o backend atribuir um id. */
  localId: string;
  title: string;
  highlight: string;
  description: string;
  buttonLabel: string;
  image: string;
  active: boolean;
  position: number;
};

export type AdminSettings = {
  restaurantName: string;
  companyLegalName: string;
  legalDocumentType: 'CPF' | 'CNPJ';
  companyDocument: string;
  businessPhone: string;
  businessEmail: string;
  businessZipCode: string;
  businessAddress: string;
  businessAddressNumber: string;
  businessAddressComplement: string;
  businessAddressDistrict: string;
  businessCity: string;
  businessState: string;
  businessHours: BusinessHour[];
  /** True only after a complete weekly schedule has been loaded or explicitly edited. */
  businessHoursConfigured: boolean;
  isOpenForOrders: boolean;
  logoUrl?: string;
  coverImageUrl?: string;
  primaryColor: string;
  description: string;
  whatsapp: string;
  whatsappDisplayName: string;
  whatsappDefaultMessage: string;
  whatsappEnabled: boolean;
  whatsappAiEnabled: boolean;
  whatsappAiTypingEnabled: boolean;
  whatsappAiMinDelaySeconds: number;
  whatsappAiBusinessHoursOnly: boolean;
  receiveOrdersOnWhatsapp: boolean;
  receiveStatusNotifications: boolean;
  instagram: string;
  facebook: string;
  tiktok: string;
  youtube: string;
  minimumOrder: number;
  deliveryFee: number;
  deliveryFeeMode: 'FIXED' | 'DISTANCE';
  freeShippingMinimum: number;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  acceptsPix: boolean;
  openFinancePixEnabled: boolean;
  acceptsCard: boolean;
  deliveryTime: number;
  deliveryTimeMin: number;
  deliveryTimeMax: number;
  autoAcceptOrders: boolean;
  trackingRequiresLogin: boolean;
  soundNotifications: boolean;
  maxConcurrentOrders: number;
  tableOrderingEnabled: boolean;
  inPersonServiceMode: 'QR_ONLY' | 'NFC_ONLY' | 'BOTH';
  nfcDebtDeadlineMode: 'TWENTY_FOUR_HOURS' | 'BUSINESS_CLOSING';
  waiterCallEnabled: boolean;
  billRequestEnabled: boolean;
  tableAccount: TableAccountAdminSettings;
  fontFamily: string;
  seoTitle: string;
  seoDescription: string;
  customDomainRequested: boolean;
  landingPageEnabled: boolean;
  pixProvider: string;
  pixKey: string;
  cardGateway: string;
  mercadoPagoAccessToken: string;
  mercadoPagoAccessTokenConfigured: boolean;
  pagarmeSecretKey: string;
  pagarmePublicKey: string;
  pagarmeEnvironment: 'sandbox' | 'production';
  pagarmeSecretKeyConfigured: boolean;
  asaasAccessToken: string;
  asaasAccessTokenConfigured: boolean;
  promotionalBanners: AdminPromotionBanner[];
  deliveryFeeRanges: DeliveryFeeRangeAdmin[];
};

export type Employee = {
  id: string;
  name: string;
  username: string;
  phone?: string;
  role: EmployeeRole;
  active: boolean;
  permissions: {
    viewOrders: boolean;
    updateOrderStatus: boolean;
    manageQrTables: boolean;
  };
};

export type EmployeeFormPayload = Omit<Employee, 'id'> & {
  password?: string;
  confirmPassword?: string;
};

export type AdminPageProps = {
  welcomeAccountKey?: string;
  initialArea?: Exclude<AdminSection, 'help'>;
  initialSettings?: AdminSettings;
  restaurantSlug?: string;
  currentPlanCode?: string;
  subscriptionStatus?: string;
  initialEmployees?: Employee[];
  initialOrders?: AdminOrder[];
  initialProducts?: AdminProduct[];
  initialCategories?: AdminCategory[];
  initialIngredients?: AdminIngredient[];
  initialCoupons?: AdminCoupon[];
  promotionsLoading?: boolean;
  promotionsError?: string;
  onUpdateOrderStatus?: (id: number, status: string) => void | Promise<void>;
  onConfirmOrderPayment?: (id: number) => void | Promise<void>;
  onCancelOrder?: (id: number) => void | Promise<void>;
  onSaveProduct?: (product: AdminProduct) => void | Promise<void>;
  onDeleteProduct?: (id: string) => void | Promise<void>;
  onCreateCategory?: (name: string) => void | Promise<void>;
  onUpdateCategory?: (
    id: number,
    updates: { name?: string; image?: string | null },
  ) => void | Promise<void>;
  onDeleteCategory?: (id: number) => void | Promise<void>;
  onReorderCategories?: (categoryIds: number[]) => void | Promise<void>;
  onCreateIngredient?: (
    ingredient: Omit<AdminIngredient, 'id'>,
  ) => AdminIngredient | void | Promise<AdminIngredient | void>;
  onUpdateIngredient?: (
    ingredient: AdminIngredient,
    imageUpdate?: string | null,
  ) => void | Promise<void>;
  onDeleteIngredient?: (id: number) => void | Promise<void>;
  onReloadCatalog?: () => void | Promise<void>;
  onApplyProductDiscount?: (
    productId: string,
    payload: ProductDiscountPayload,
  ) => void | Promise<void>;
  onDeleteProductDiscount?: (productId: string) => void | Promise<void>;
  onCreateCoupon?: (payload: CouponPayload) => void | Promise<void>;
  onUpdateCoupon?: (id: string, payload: CouponPayload) => void | Promise<void>;
  onDeleteCoupon?: (id: string) => void | Promise<void>;
  onReloadPromotions?: () => void | Promise<void>;
  onOpenSettings?: () => void;
  onSaveSettings?: (settings: AdminSettings) => void | Promise<void>;
  onConnectMercadoPago?: () => void | Promise<void>;
  onDisconnectMercadoPago?: () => void | Promise<void>;
  onLoadPaymentConnections?: () => Promise<PaymentConnectionOverview>;
  onOnboardAsaas?: (payload: {
    cpf?: string;
    cnpj?: string;
    restaurantName: string;
    pixKey: string;
    incomeValue: number;
    birthDate?: string;
  }) => void | Promise<void>;
  onCreateEmployee?: (employee: EmployeeFormPayload) => Employee | Promise<Employee>;
  onUpdateEmployee?: (
    employee: EmployeeFormPayload & { id: string },
  ) => Employee | Promise<Employee>;
  onDeactivateEmployee?: (id: string) => void | Promise<void>;
  onReactivateEmployee?: (id: string) => void | Promise<void>;
  onViewStore?: () => void;
  onReportSupport?: (payload: { subject: string; message: string }) => Promise<void>;
  onLogout?: () => void;
};
