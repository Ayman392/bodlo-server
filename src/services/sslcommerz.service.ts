import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";

export interface SSLCommerzInitPayload {
  totalAmount: number;
  transactionId: string;
  productName: string;
  productCategory?: string;
  customerName: string;
  customerEmail: string;
  customerAddress: string;
  customerCity?: string;
  customerPhone?: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl: string;
}

export interface SSLCommerzInitResponse {
  status?: string;
  failedreason?: string;
  sessionkey?: string;
  GatewayPageURL?: string;
  [key: string]: unknown;
}

export interface SSLCommerzValidationResponse {
  status?: string;
  tran_id?: string;
  val_id?: string;
  amount?: string;
  store_amount?: string;
  currency?: string;
  bank_tran_id?: string;
  card_type?: string;
  card_issuer?: string;
  tran_date?: string;
  [key: string]: unknown;
}

function getSSLCommerzConfig() {
  const { storeId, storePasswd, isLive } = env.sslcommerz;
  if (!storeId || !storePasswd) {
    throw new AppError(
      500,
      "SSLCommerz credentials (SSLC_STORE_ID / SSLC_STORE_PASSWD) are not configured on the server"
    );
  }
  const baseUrl = isLive
    ? "https://securepay.sslcommerz.com"
    : "https://sandbox.sslcommerz.com";

  return { storeId, storePasswd, baseUrl };
}

export async function initSSLCommerzSession(
  payload: SSLCommerzInitPayload
): Promise<{
  gatewayUrl: string;
  sessionKey?: string;
  raw: SSLCommerzInitResponse;
}> {
  const { storeId, storePasswd, baseUrl } = getSSLCommerzConfig();

  const city = payload.customerCity?.trim() || "Dhaka";
  const phone = payload.customerPhone?.trim() || "01700000000";

  const form = new URLSearchParams({
    store_id: storeId,
    store_passwd: storePasswd,
    total_amount: String(payload.totalAmount),
    currency: "BDT",
    tran_id: payload.transactionId,
    success_url: payload.successUrl,
    fail_url: payload.failUrl,
    cancel_url: payload.cancelUrl,
    ipn_url: payload.ipnUrl,
    shipping_method: "Courier",
    product_name: payload.productName.slice(0, 250),
    product_category: (payload.productCategory || "Pre-Owned Goods").slice(0, 100),
    product_profile: "physical-goods",
    cus_name: payload.customerName.slice(0, 50),
    cus_email: payload.customerEmail,
    cus_add1: payload.customerAddress.slice(0, 50),
    cus_city: city.slice(0, 50),
    cus_postcode: "1200",
    cus_country: "Bangladesh",
    cus_phone: phone,
    ship_name: payload.customerName.slice(0, 50),
    ship_add1: payload.customerAddress.slice(0, 50),
    ship_city: city.slice(0, 50),
    ship_postcode: "1200",
    ship_country: "Bangladesh",
  });

  const response = await fetch(`${baseUrl}/gwprocess/v4/api.php`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  });

  if (!response.ok) {
    throw new AppError(
      502,
      `SSLCommerz session initialization failed with HTTP ${response.status}`
    );
  }

  const data = (await response.json()) as SSLCommerzInitResponse;

  if (data.status !== "SUCCESS" || !data.GatewayPageURL) {
    throw new AppError(
      502,
      data.failedreason || "SSLCommerz failed to create a payment session"
    );
  }

  return {
    gatewayUrl: data.GatewayPageURL,
    sessionKey: data.sessionkey,
    raw: data,
  };
}

export async function validateSSLCommerzPayment(
  valId: string
): Promise<SSLCommerzValidationResponse> {
  const { storeId, storePasswd, baseUrl } = getSSLCommerzConfig();

  const url = `${baseUrl}/validator/api/validationserverAPI.php?val_id=${encodeURIComponent(
    valId
  )}&store_id=${encodeURIComponent(storeId)}&store_passwd=${encodeURIComponent(
    storePasswd
  )}&v=1&format=json`;

  const response = await fetch(url, { method: "GET" });
  if (!response.ok) {
    throw new AppError(
      502,
      `SSLCommerz validation API failed with HTTP ${response.status}`
    );
  }

  return (await response.json()) as SSLCommerzValidationResponse;
}
