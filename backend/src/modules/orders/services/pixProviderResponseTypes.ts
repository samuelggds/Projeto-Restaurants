export type PixPaymentPayload = {
  id?: string | number;
  status?: string;
  status_detail?: string;
  external_reference?: string;
  transaction_amount?: number;
  currency_id?: string;
  payment_method_id?: string;
  point_of_interaction?: {
    transaction_data?: {
      qr_code?: string;
      qr_code_base64?: string;
    };
  };
  metadata?: {
    restaurant_id?: string;
  };
};

export type AsaasErrorItem = {
  code?: string;
  description?: string;
};

export type AsaasCustomerPayload = {
  id?: string;
  errors?: AsaasErrorItem[];
};

export type AsaasPaymentPayload = {
  id?: string;
  status?: string;
  externalReference?: string;
  value?: number;
  currency?: string;
  errors?: AsaasErrorItem[];
};

export type AsaasPixQrCodePayload = {
  payload?: string;
  encodedImage?: string;
  errors?: AsaasErrorItem[];
};

export type PagarmeChargePayload = {
  id?: string;
  amount?: number;
  paid_amount?: number;
  status?: string;
  currency?: string;
  payment_method?: string;
  order?: {
    code?: string;
    metadata?: Record<string, unknown>;
  };
  last_transaction?: {
    id?: string;
    status?: string;
    amount?: number;
    qr_code?: string;
    qr_code_url?: string;
    expires_at?: string;
  };
};

export type PagarmeOrderPayload = {
  id?: string;
  code?: string;
  amount?: number;
  currency?: string;
  status?: string;
  charges?: PagarmeChargePayload[];
  message?: string;
};
