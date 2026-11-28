import Anthropic from '@anthropic-ai/sdk';
import { getAccountDetails, getProvidersByZip, getPlansByProvider, Plan } from './accountApiClient.js';
import { BRAND_LABEL, allowedFetchHosts } from './config.js';
import { sendEmail } from './emailClient.js';

export const TOOLS_EXISTING: Anthropic.Tool[] = [
  {
    name: 'get_account_summary',
    description:
      "Fetch the customer's full account summary including billing history, invoices, balance, contract, and payment info. Call this only when the account summary was not pre-loaded (i.e. it is missing from the system context).",
    input_schema: {
      type: 'object',
      properties: {
        userId: { type: 'string', description: 'userId from the system context' },
        accountNumber: { type: 'string', description: 'accountNumber from the system context' },
      },
      required: ['userId', 'accountNumber'],
    },
  },
  {
    name: 'send_email',
    description:
      "Send an email to the authenticated customer. Use their email address from the account summary. Never ask the customer for their email.",
    input_schema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'Customer email address (from account summary or system context)' },
        subject: { type: 'string', description: 'Email subject line' },
        body_html: {
          type: 'string',
          description: 'Email body as clean HTML. Use headings, tables, and lists to make it readable.',
        },
      },
      required: ['to', 'subject', 'body_html'],
    },
  },
];

export const TOOLS_NEW: Anthropic.Tool[] = [
  {
    name: 'get_providers_by_zip',
    description:
      'Get the electricity delivery providers (TDSPs) available for a ZIP code. Call this when the customer asks about plans or rates for their area. If multiple providers are returned, present them and ask the customer to select one before calling get_plans_by_provider.',
    input_schema: {
      type: 'object',
      properties: {
        zipCode: { type: 'string', description: 'Customer ZIP code' },
      },
      required: ['zipCode'],
    },
  },
  {
    name: 'get_plans_by_provider',
    description:
      `Get available ${BRAND_LABEL} plans for a specific TDSP provider. Use the id from get_providers_by_zip and the ZIP code the customer provided.`,
    input_schema: {
      type: 'object',
      properties: {
        providerId: { type: 'number', description: 'Provider id from get_providers_by_zip' },
        zipCode: { type: 'string', description: 'Customer ZIP code used in get_providers_by_zip' },
      },
      required: ['providerId', 'zipCode'],
    },
  },
  {
    name: 'fetch_webpage',
    description:
      `Fetch text content from an allowed company website or content CDN URL to answer general questions about ${BRAND_LABEL}.`,
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full URL (company website or content CDN) to fetch' },
      },
      required: ['url'],
    },
  },
];

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function summarizePlan(plan: Plan) {
  return {
    name: plan.displayLabel,
    type: plan.productTypeDescription,
    termMonths: plan.term,
    rates: {
      at500kWh: plan.averageRate500,
      at1000kWh: plan.averageRate1000,
      at1500kWh: plan.averageRate1500,
      at2000kWh: plan.averageRate2000,
    },
    monthlyFee: plan.monthlyFee,
    earlyTerminationFee: plan.earlyTerminationFee,
    renewableContent: `${plan.renewableContentPercentage}%`,
    category: plan.planFilterDisplayName?.trim().replace(/\n/g, '') || null,
    description: stripHtml(plan.shortMessage),
    chargeDetails: plan.chargeDetails?.map((d) => ({
      type: d.title,
      hours: d.hours,
      rateCentsPerKwh: d.rate,
      usagePercentage: d.percentage || null,
    })),
  };
}

export async function runTool(
  name: string,
  input: Record<string, unknown>,
): Promise<string> {
  if (name === 'get_account_summary') {
    const { userId, accountNumber } = input as { userId: string; accountNumber: string };
    const result = await getAccountDetails(userId, accountNumber);
    return JSON.stringify(result);
  }

  if (name === 'get_providers_by_zip') {
    const { zipCode } = input as { zipCode: string };
    const providers = await getProvidersByZip(zipCode);
    return JSON.stringify(
      providers.map((p) => ({
        id: p.selectedProviderID,
        name: p.selectedProviderDisplayName.trim(),
        state: p.selectedProviderState,
      })),
    );
  }

  if (name === 'get_plans_by_provider') {
    const { providerId, zipCode } = input as { providerId: number; zipCode: string };
    const result = await getPlansByProvider(providerId, zipCode);
    if (!result.plan?.length) return JSON.stringify({ plans: [], message: 'No plans available for this provider.' });
    return JSON.stringify({ plans: result.plan.map(summarizePlan) });
  }

  if (name === 'fetch_webpage') {
    const { url } = input as { url: string };
    const parsed = new URL(url);
    const allowed = allowedFetchHosts();
    if (!allowed.some(h => parsed.hostname === h || parsed.hostname.endsWith('.' + h))) {
      throw new Error(`Only URLs on these hosts are allowed: ${allowed.join(', ') || '(none configured)'}`);
    }
    const response = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; EnergySupportChatbot/1.0)' },
    });
    if (!response.ok) throw new Error(`Fetch failed: ${response.status}`);
    const html = await response.text();
    const text = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return text.slice(0, 10000);
  }

  if (name === 'send_email') {
    const { to, subject, body_html } = input as { to: string; subject: string; body_html: string };
    if (!to) throw new Error('Recipient email address is required');
    await sendEmail({ to, subject, bodyHtml: body_html });
    return JSON.stringify({ success: true, sent_to: to });
  }

  throw new Error(`Unknown tool: ${name}`);
}
