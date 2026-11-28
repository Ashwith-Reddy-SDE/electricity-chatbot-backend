import axios, { AxiosError } from 'axios';
import { getAccessToken } from './oauth.js';
import { ACCOUNT_API } from './config.js';

// Client for the provider's account / plans API. Endpoint URLs, the API-key
// header name and its value all come from environment variables (see config.ts).
// Customer details are never logged.

function logRequest(label: string) {
  console.log(`[API] ${label}`);
}

function logError(label: string, err: unknown) {
  if (err instanceof AxiosError) {
    console.error(`[API ERROR] ${label} → ${err.response?.status ?? 'no response'}`);
  } else {
    console.error(`[API ERROR] ${label}:`, err instanceof Error ? err.message : err);
  }
}

function keyHeaders(): Record<string, string> {
  return ACCOUNT_API.key ? { [ACCOUNT_API.keyHeader]: ACCOUNT_API.key } : {};
}

function apiHeaders(token: string) {
  return { Authorization: `Bearer ${token}`, ...keyHeaders() };
}

// ── Lookup API ────────────────────────────────────────────────────────────────

interface LookupApiResponse {
  name: string;
  phone: string;
  email: string;
  accountNumber: string;
  errorMessage: string;
  statusCode: number;
  userID: number;
  ssn: string | null;
}

export interface AccountInfo {
  user_id: string;
  account_number: string;
  customer_name: string;
  email: string;
  phone: string;
}

export async function lookupAccount(params: {
  lastName: string;
  zipCode: string;
  AccountNumber?: string;
  ssn?: string;
}): Promise<AccountInfo> {
  const token = await getAccessToken();
  logRequest('AccountLookup');

  let response;
  try {
    response = await axios.get<LookupApiResponse>(ACCOUNT_API.lookupUrl, {
      headers: apiHeaders(token),
      params,
    });
  } catch (err) {
    logError('AccountLookup', err);
    throw err;
  }

  const data = response.data;

  if (data.errorMessage) {
    throw new Error(data.errorMessage);
  }
  if (data.userID == null) {
    throw new Error('Account not found');
  }

  return {
    user_id: String(data.userID),
    account_number: data.accountNumber,
    customer_name: data.name,
    email: data.email,
    phone: data.phone,
  };
}

// ── Summary API ───────────────────────────────────────────────────────────────

/**
 * Account summary as returned by the account API. It is passed to the model
 * as-is, so its exact shape is defined by your API (see ACCOUNT_DATA_GUIDE in
 * claude.ts for the fields the prompt describes).
 */
export type AccountSummary = Record<string, unknown>;

export async function getAccountDetails(
  userId: string,
  accountNumber: string,
): Promise<AccountSummary[]> {
  const token = await getAccessToken();
  logRequest('AccountSummary');

  let response;
  try {
    response = await axios.get<AccountSummary[]>(ACCOUNT_API.summaryUrl, {
      headers: apiHeaders(token),
      params: { userId, accountNumber },
    });
  } catch (err) {
    logError('AccountSummary', err);
    throw err;
  }

  console.log('[API] AccountSummary status:', response.status);
  return response.data;
}

// ── Plans API ─────────────────────────────────────────────────────────────────

export interface TdspProvider {
  selectedProviderID: number;
  selectedProviderDisplayName: string;
  selectedProviderState: string;
}

export interface PlanChargeDetail {
  title: string;
  hours: string;
  rate: number;
  percentage: number;
}

export interface Plan {
  displayLabel: string;
  productTypeDescription: string;
  offerId: number;
  term: number;
  averagePrice: number;
  averageRate500: number;
  averageRate1000: number;
  averageRate1500: number;
  averageRate2000: number;
  earlyTerminationFee: string;
  monthlyFee: number;
  renewableContentPercentage: string;
  chargeDetails: PlanChargeDetail[];
  planFilterDisplayName: string;
  shortMessage: string;
  friendlyName: string;
}

export interface PlansResponse {
  plan: Plan[];
  statusCode: number;
  message: string | null;
}

export async function getProvidersByZip(zipCode: string): Promise<TdspProvider[]> {
  logRequest('ProvidersByZip');
  try {
    const response = await axios.get<TdspProvider[]>(ACCOUNT_API.providersByZipUrl, {
      headers: keyHeaders(),
      params: { zipCode },
    });
    return response.data;
  } catch (err) {
    logError('ProvidersByZip', err);
    throw err;
  }
}

export async function getPlansByProvider(providerId: number, zipCode: string): Promise<PlansResponse> {
  logRequest('PlansByProvider');
  try {
    const response = await axios.get<PlansResponse>(ACCOUNT_API.plansByProviderUrl, {
      headers: keyHeaders(),
      params: { providerId, zipcode: zipCode, promocode: '' },
    });
    return response.data;
  } catch (err) {
    logError('PlansByProvider', err);
    throw err;
  }
}
