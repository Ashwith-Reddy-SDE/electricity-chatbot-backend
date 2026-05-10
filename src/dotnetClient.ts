import axios, { AxiosError } from 'axios';
import { getAccessToken } from './msAuth.js';

function logRequest(label: string, url: string, params: Record<string, unknown>) {
  console.log(`\n[API] ${label}`);
  console.log(`  URL:    ${url}`);
  console.log(`  Params: ${JSON.stringify(params)}`);
}

function logError(label: string, err: unknown) {
  if (err instanceof AxiosError) {
    console.error(`[API ERROR] ${label} → ${err.response?.status ?? 'no response'}`);
    console.error(`  Response body:`, JSON.stringify(err.response?.data, null, 2));
    console.error(`  Request URL:  `, err.config?.url);
    console.error(`  Request params:`, err.config?.params);
  } else {
    console.error(`[API ERROR] ${label}:`, err);
  }
}

const ACCOUNT_LOOKUP_URL = process.env.DOTNET_ACCOUNT_LOOKUP_URL!;
const ACCOUNT_DETAILS_URL = process.env.DOTNET_ACCOUNT_DETAILS_URL!;
const TDSP_BY_ZIP_URL = process.env.DOTNET_TDSP_BY_ZIP_URL!;
const PLANS_BY_PROVIDER_URL = process.env.DOTNET_PLANS_BY_PROVIDER_URL!;
const API_KEY = process.env.ACCOUNT_API_KEY!;

function apiHeaders(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    'x-api-key': API_KEY,
  };
}

// ── Lookup API ────────────────────────────────────────────────────────────────

interface LookupApiResponse {
  referralId: string;
  accountId: string;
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
  logRequest('AccountLookup', ACCOUNT_LOOKUP_URL, params);

  let response;
  try {
    response = await axios.get<LookupApiResponse>(ACCOUNT_LOOKUP_URL, {
      headers: apiHeaders(token),
      params,
    });
  } catch (err) {
    logError('AccountLookup', err);
    throw err;
  }

  console.log('[API] AccountLookup response:', JSON.stringify(response.data, null, 2));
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

export interface Invoice {
  accountNo: string;
  companyName: string;
  totalDueAmount: number;
  billNumber: string;
  billDate: string;
  usageKwh: string;
  previousBalance: number;
  paymentAdjustments: number;
  currentCharges: number;
  amountDue: number;
  dueDate: string;
  beginOfMonthServicePeriod: string;
  endOfMonthServicePeriod: string;
  invoiceURL: string;
  billType: string | null;
}

export interface AccountBalance {
  accountNumber: string;
  balance: number;
  totalDue: number;
  pastDue: number;
  currentAging: number;
  aging30Days: number;
  aging60Days: number;
  aging90Days: number;
  agingTotal: number;
  unappliedPayments: number;
}

export interface AccountSummary {
  rmAccountNumber: string;
  customerName: string;
  companyName: string;
  serviceAddress: string;
  serviceAddress2: string;
  serviceCity: string;
  serviceState: string;
  serviceZip: string;
  accountStatus: string;
  ldcStatus: string;
  ratingGroup: string;
  newRatingGroup: string | null;
  contractRate: string;
  onPeakRate: string;
  offPeakRate: string;
  contractStartDate: string;
  contractEndDate: string;
  renewDate: string;
  currentDue: number;
  dueDate: string;
  lastAmountPaid: number;
  lastPaidDate: string;
  autoPayEnabled: boolean;
  isAutoPayEnabled: boolean;
  autopayEnrolledDate: string;
  billingPreference: string;
  invoices: Invoice[];
  accountBalance: AccountBalance;
  tdsp: string;
  meterId: string;
  outageUrl: string;
  smartMeterFlag: boolean;
  classType: string;
  state: string;
  isBillReady: boolean;
  referralCode: string;
  billingSource: string;
}

export async function getAccountDetails(
  userId: string,
  accountNumber: string,
): Promise<AccountSummary[]> {
  const token = await getAccessToken();
  logRequest('GetCRMAccountSummary', ACCOUNT_DETAILS_URL, { userId, accountNumber });

  let response;
  try {
    response = await axios.get<AccountSummary[]>(ACCOUNT_DETAILS_URL, {
      headers: apiHeaders(token),
      params: { userId, accountNumber },
    });
  } catch (err) {
    logError('GetCRMAccountSummary', err);
    throw err;
  }

  console.log('[API] GetCRMAccountSummary status:', response.status);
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

function keyHeaders() {
  return { 'x-api-key': API_KEY };
}

export async function getProvidersByZip(zipCode: string): Promise<TdspProvider[]> {
  logRequest('GetTDSPByZip', TDSP_BY_ZIP_URL, { zipCode, meterId: '' });
  try {
    const response = await axios.get<TdspProvider[]>(TDSP_BY_ZIP_URL, {
      headers: keyHeaders(),
      params: { zipCode, meterId: '' },
    });
    console.log('[API] GetTDSPByZip status:', response.status);
    console.log('[API] GetTDSPByZip response:', JSON.stringify(response.data, null, 2));
    return response.data;
  } catch (err) {
    logError('GetTDSPByZip', err);
    throw err;
  }
}

export async function getPlansByProvider(providerId: number, zipCode: string): Promise<PlansResponse> {
  logRequest('GetPlansByProvider', PLANS_BY_PROVIDER_URL, { providerId, zipcode: zipCode, promocode: '' });
  try {
    const response = await axios.get<PlansResponse>(PLANS_BY_PROVIDER_URL, {
      headers: keyHeaders(),
      params: { providerId, zipcode: zipCode, promocode: '' },
    });
    console.log('[API] GetPlansByProvider status:', response.status);
    console.log('[API] GetPlansByProvider plan count:', response.data.plan?.length ?? 0);
    console.log('[API] GetPlansByProvider plans:', JSON.stringify(response.data.plan?.map(p => p.displayLabel), null, 2));
    return response.data;
  } catch (err) {
    logError('GetPlansByProvider', err);
    throw err;
  }
}
