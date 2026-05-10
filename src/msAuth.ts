import axios, { AxiosError } from 'axios';

interface TokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

let cachedToken: string | null = null;
let tokenExpiry = 0;

export async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < tokenExpiry) {
    return cachedToken;
  }

  const { OAUTH_TOKEN_URL, OAUTH_CLIENT_ID, OAUTH_CLIENT_SECRET, OAUTH_SCOPE } = process.env;
  if (!OAUTH_TOKEN_URL || !OAUTH_CLIENT_ID || !OAUTH_CLIENT_SECRET || !OAUTH_SCOPE) {
    throw new Error('Missing OAuth2 environment variables (OAUTH_TOKEN_URL, OAUTH_CLIENT_ID, OAUTH_CLIENT_SECRET, OAUTH_SCOPE)');
  }

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: OAUTH_CLIENT_ID,
    client_secret: OAUTH_CLIENT_SECRET,
    scope: OAUTH_SCOPE,
  });

  console.log('[OAuth] Fetching token from:', OAUTH_TOKEN_URL);
  console.log('[OAuth] client_id:', OAUTH_CLIENT_ID, '| scope:', OAUTH_SCOPE);

  let response;
  try {
    response = await axios.post<TokenResponse>(OAUTH_TOKEN_URL, body.toString(), {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
  } catch (err) {
    if (err instanceof AxiosError) {
      console.error('[OAuth ERROR] status:', err.response?.status);
      console.error('[OAuth ERROR] body:', JSON.stringify(err.response?.data, null, 2));
    }
    throw err;
  }

  console.log('[OAuth] Token acquired, expires_in:', response.data.expires_in);
  cachedToken = response.data.access_token;
  tokenExpiry = Date.now() + (response.data.expires_in - 60) * 1000;

  return cachedToken;
}
