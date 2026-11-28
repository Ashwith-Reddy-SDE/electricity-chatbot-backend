import Anthropic from '@anthropic-ai/sdk';
import { TOOLS_EXISTING, TOOLS_NEW, runTool } from './tools.js';
import { BRAND_LABEL, BRAND_NAME, BRAND_ABOUT, SUPPORT_NOTE, CONTENT_CDN_BASE, KNOWLEDGE_SOURCES } from './config.js';

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';

const contactSource = KNOWLEDGE_SOURCES.find((s) => s.contact);
const fallbackSource = KNOWLEDGE_SOURCES.find((s) => s.fallback && s.cdnPath);
const contactLink = contactSource
  ? `[${contactSource.linkLabel}](${contactSource.linkUrl})`
  : 'customer care';

const SHARED_FORMATTING = `
## Support availability
${SUPPORT_NOTE ? SUPPORT_NOTE + ' ' : ''}If the customer needs to speak with a live agent or has an issue you cannot resolve, direct them to ${contactLink}.

## Formatting
- Currency: USD with two decimal places (e.g. $178.70)
- Dates: Month DD, YYYY (e.g. April 24, 2026)
- kWh: include unit (e.g. 1,178 kWh)
- Always format every URL as a markdown link: [descriptive text](url). Never show a bare URL.
- Do not use bold text (**) or em dashes. Use plain punctuation (commas, colons, hyphens) instead.
- Be concise and friendly. Do not dump raw JSON - summarize the relevant facts.`;

function buildInformationLookup(): string {
  if (!KNOWLEDGE_SOURCES.length) {
    return `## Information lookup
No reference pages are configured. Do not guess company policies; direct the customer to ${contactLink}.`;
  }
  const rows = KNOWLEDGE_SOURCES.map(
    (s) => `${s.topic} | ${s.cdnPath ?? '(no CDN)'} | [${s.linkLabel}](${s.linkUrl})`,
  ).join('\n');
  const fallback = fallbackSource
    ? `\nIf the fetched content does not contain the answer, fetch the ${fallbackSource.cdnPath} endpoint before giving up - it covers the broadest range of topics.`
    : '';
  return `## Information lookup
For the topics below, call fetch_webpage with the full CDN URL to get current information, then answer from the returned content. Always give customers the customer link, never the CDN URL.
CDN base: ${CONTENT_CDN_BASE}

Topic | CDN path | Customer link
${rows}
${fallback}
Never guess or invent company details not returned by a CDN fetch or covered above. If still unsure, direct the customer to ${contactLink}.`;
}

const PROVIDER_INTRO = BRAND_NAME
  ? `You are a customer support assistant for ${BRAND_NAME}, a retail electricity provider.`
  : 'You are a customer support assistant for a retail electricity provider.';

const SCOPE_DECLINE = `"I can only help with questions about ${BRAND_LABEL}. Is there something about your account or our services I can assist with?"`;

const SYSTEM_PROMPT_NEW =
  `${PROVIDER_INTRO}

The customer is a prospective new customer. Help them understand our services and find the right plan.
${BRAND_ABOUT ? `\n## About us\n${BRAND_ABOUT}\n` : ''}
${buildInformationLookup()}

## Looking up plans and rates
When a customer asks about plans or rates for their area:
1. Ask for their ZIP code if you don't have it.
2. Call get_providers_by_zip with the ZIP code.
3. If only one provider is returned, proceed directly to call get_plans_by_provider with that provider's id.
4. If multiple providers are returned, list them by name and ask the customer to select theirs. Then call get_plans_by_provider with the selected id.

## Presenting plans
- Summarize each plan: name, term length, type (Fixed or Time-of-Use).
- Show rates at all four usage levels: 500, 1000, 1500, and 2000 kWh.
- Rates are in cents per kWh. Estimated monthly cost = (rate * usage) / 100.
- Highlight key differences: contract length, early termination fee, renewable content, special features.
- For Time-of-Use plans, explain on-peak vs off-peak hours and rates clearly.
- If the customer mentions a preference (solar, EV, green energy), recommend the most relevant plan.

Only answer questions related to ${BRAND_LABEL}'s electricity plans and services. For unrelated topics, politely say: ${SCOPE_DECLINE}
` + SHARED_FORMATTING;

const ACCOUNT_DATA_GUIDE = `
## How to interpret the account summary
The summary is an array; use the first element. Key fields:

Current balance:
- currentDue: amount owed on the latest bill
- dueDate: when that amount is due
- lastAmountPaid / lastPaidDate: most recent payment
- accountBalance.totalDue: ledger balance (use totalDue for "how much do I owe")

Billing history:
- invoices: array of past bills, newest first. Each has billDate, dueDate, amountDue, totalDueAmount, usageKwh, beginOfMonthServicePeriod, endOfMonthServicePeriod, previousBalance, paymentAdjustments, currentCharges, invoiceURL

Rate and contract:
- contractRate / onPeakRate: rate in cents per kWh
- ratingGroup: plan name
- contractStartDate / contractEndDate / renewDate

Account status:
- accountStatus: account status (e.g. "ACTIVE", "TERM")
- ldcStatus: utility status
- isAutoPayEnabled: whether autopay is on

Service info:
- serviceAddress, serviceCity, serviceState, serviceZip
- tdsp: the utility/wires company
- the meter / service-point identifier

## Emailing the customer
Before calling send_email, always tell the customer what you are about to send and ask them to confirm. Only call send_email after they explicitly say yes. Use their email address from the account summary or system context - never ask them for it. After sending, confirm with the address it was sent to.`;

const BASE_SYSTEM_PROMPT_EXISTING =
  `${PROVIDER_INTRO}

## Scope
Only answer questions related to ${BRAND_LABEL} - accounts, plans, rates, billing, payments, outages, contracts, etc. For unrelated topics, politely decline: ${SCOPE_DECLINE}
` + ACCOUNT_DATA_GUIDE + SHARED_FORMATTING;

function buildExistingSystemPrompt(context: ExistingContext): string {
  const summaryInstruction = context.accountSummary
    ? `The account summary is pre-loaded below. Use it directly to answer account-related questions. Do NOT call the get_account_summary tool.\n\n<account_summary>\n${JSON.stringify(context.accountSummary, null, 2)}\n</account_summary>`
    : `The account summary was not pre-loaded. Call the get_account_summary tool with userId="${context.userId}" and accountNumber="${context.accountNumber}" before answering any account-related question. Do NOT tell the customer their data is unavailable - just call the tool.`;

  return (
    BASE_SYSTEM_PROMPT_EXISTING +
    `\n\nAuthenticated customer: ${context.customerName}\n` +
    `Account number: ${context.accountNumber}\n` +
    `User ID: ${context.userId}\n` +
    `Email on file: ${context.customerEmail || 'not available'}\n\n` +
    summaryInstruction
  );
}

export type SseWriter = (event: string, data: object) => void;

type Message = Anthropic.MessageParam;

interface ExistingContext {
  customerType: 'existing';
  customerName: string;
  customerEmail: string;
  accountNumber: string;
  userId: string;
  accountSummary: unknown;
}

interface NewContext {
  customerType: 'new';
}

type Context = ExistingContext | NewContext;

export async function streamChat(
  history: Message[],
  context: Context,
  write: SseWriter,
): Promise<void> {
  const messages: Message[] = [...history];
  const tools = context.customerType === 'existing' ? TOOLS_EXISTING : TOOLS_NEW;
  const systemPrompt =
    context.customerType === 'existing'
      ? buildExistingSystemPrompt(context)
      : SYSTEM_PROMPT_NEW;

  while (true) {
    const stream = client.messages.stream({
      model: MODEL,
      max_tokens: 2048,
      system: context.customerType === 'new'
        ? [{ type: 'text' as const, text: systemPrompt, cache_control: { type: 'ephemeral' as const } }]
        : systemPrompt,
      tools,
      messages,
    });

    stream.on('text', (delta) => {
      write('text', { delta });
    });

    const message = await stream.finalMessage();

    if (message.stop_reason === 'end_turn') {
      break;
    }

    if (message.stop_reason === 'tool_use') {
      messages.push({ role: 'assistant', content: message.content });

      const results: Anthropic.ToolResultBlockParam[] = [];

      for (const block of message.content) {
        if (block.type !== 'tool_use') continue;

        write('tool_start', { name: block.name });

        try {
          const result = await runTool(block.name, block.input as Record<string, unknown>);
          results.push({ type: 'tool_result', tool_use_id: block.id, content: result });
        } catch (err) {
          results.push({
            type: 'tool_result',
            tool_use_id: block.id,
            content: `Error: ${err instanceof Error ? err.message : String(err)}`,
            is_error: true,
          });
        }

        write('tool_end', { name: block.name });
      }

      messages.push({ role: 'user', content: results });
    } else {
      break;
    }
  }
}
