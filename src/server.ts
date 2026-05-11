import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import Anthropic from '@anthropic-ai/sdk';
import { lookupAccount, getAccountDetails } from './dotnetClient.js';
import { streamChat } from './claude.js';

console.log('[ENV] Variables present:', Object.keys(process.env).filter(k => !k.startsWith('npm_')).join(', '));

const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) throw new Error('JWT_SECRET environment variable is required');

interface SessionPayload {
  userId: string;
  accountNumber: string;
  customerName: string;
  customerEmail: string;
}

// Extend Express Request to carry the verified session
declare global {
  namespace Express {
    interface Request {
      session?: SessionPayload;
    }
  }
}

const app = express();

const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',').map((o) => o.trim());
app.use(cors({ origin: allowedOrigins ?? true }));
app.use(express.json({ limit: '64kb' }));

// ── Rate limiters ─────────────────────────────────────────────────────────────

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please try again in 15 minutes.' },
});

const chatLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});

// ── JWT helpers ───────────────────────────────────────────────────────────────

function signSession(payload: SessionPayload): string {
  return jwt.sign(payload, JWT_SECRET!, { expiresIn: '4h' });
}

function verifySession(authHeader: string | undefined): SessionPayload | null {
  if (!authHeader?.startsWith('Bearer ')) return null;
  try {
    return jwt.verify(authHeader.slice(7), JWT_SECRET!) as SessionPayload;
  } catch {
    return null;
  }
}

function requireSession(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  const session = verifySession(req.headers.authorization);
  if (!session) {
    res.status(401).json({ error: 'Session expired. Please sign in again.' });
    return;
  }
  req.session = session;
  next();
}

// ── Routes ────────────────────────────────────────────────────────────────────

app.post('/api/auth', authLimiter, async (req, res) => {
  const { lastName, zipCode, accountNumber, ssn } = req.body as {
    lastName?: string;
    zipCode?: string;
    accountNumber?: string;
    ssn?: string;
  };

  if (!lastName?.trim() || !zipCode?.trim()) {
    res.status(400).json({ error: 'Last name and ZIP code are required' });
    return;
  }

  if (!accountNumber?.trim() && !ssn?.trim()) {
    res.status(400).json({ error: 'Account number or SSN last 4 is required' });
    return;
  }

  try {
    const account = await lookupAccount({
      lastName: lastName.trim(),
      zipCode: zipCode.trim(),
      ...(accountNumber?.trim() ? { AccountNumber: accountNumber.trim() } : {}),
      ...(ssn?.trim() ? { ssn: ssn.trim() } : {}),
    });

    const token = signSession({
      userId: account.user_id,
      accountNumber: account.account_number,
      customerName: account.customer_name,
      customerEmail: account.email,
    });

    res.json({ account, token });
  } catch {
    res.status(404).json({ error: 'We could not find an account matching the information provided. Please check your details and try again.' });
  }
});

app.post('/api/account-summary', requireSession, async (req, res) => {
  const { userId, accountNumber } = req.session!;

  try {
    const summary = await getAccountDetails(userId, accountNumber);
    res.json({ summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load account summary';
    res.status(500).json({ error: message });
  }
});

app.post('/api/chat', chatLimiter, async (req, res) => {
  const { messages, customer_type, account_summary } = req.body as {
    messages: Anthropic.MessageParam[];
    customer_type: 'new' | 'existing';
    account_summary?: unknown;
  };

  if (!messages || !Array.isArray(messages)) {
    res.status(400).json({ error: 'messages array is required' });
    return;
  }

  // Cap history length to limit token abuse
  if (messages.length > 100) {
    res.status(400).json({ error: 'Conversation too long' });
    return;
  }

  let context: Parameters<typeof streamChat>[1];

  if (customer_type === 'existing') {
    const session = verifySession(req.headers.authorization);
    if (!session) {
      res.status(401).json({ error: 'Session expired. Please sign in again.' });
      return;
    }
    context = {
      customerType: 'existing',
      accountNumber: session.accountNumber,
      userId: session.userId,
      customerName: session.customerName,
      customerEmail: session.customerEmail,
      accountSummary: account_summary ?? null,
    };
  } else {
    context = { customerType: 'new' };
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const write = (event: string, data: object) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await streamChat(messages, context, write);
    write('done', {});
  } catch (err) {
    write('error', { message: 'An error occurred. Please try again.' });
  } finally {
    res.end();
  }
});

const PORT = parseInt(process.env.PORT || '3001', 10);
app.listen(PORT, () => {
  console.log(`Backend listening on http://localhost:${PORT}`);
  console.log(`[ENV] TDSP URL: ${process.env.DOTNET_TDSP_BY_ZIP_URL}`);
  console.log(`[ENV] Plans URL: ${process.env.DOTNET_PLANS_BY_PROVIDER_URL}`);
});
