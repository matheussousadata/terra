import { supabaseUrl, publishableKey } from './config.js';

let session;
let refresh;
const authHeaders = { apikey: publishableKey, 'Content-Type': 'application/json' };

async function getToken(grant, credentials) {
  const response = await fetch(supabaseUrl + '/auth/v1/token?grant_type=' + grant, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify(credentials),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('Não foi possível autenticar no Supabase.');
  return response.json();
}

export async function signIn(email, password) {
  session = await getToken('password', { email, password });
}

export function signOut() {
  session = undefined;
}

export async function getAccessToken() {
  if (!session) throw new Error('Sessão encerrada.');
  if (Date.now() / 1000 + 30 >= session.expires_at) {
    const current = session;
    if (refresh?.session !== current) {
      const work = getToken('refresh_token', { refresh_token: current.refresh_token }).then(renewed => {
        if (session !== current) throw new Error('Sessão encerrada.');
        session = renewed;
        return renewed.access_token;
      }).finally(() => {
        if (refresh?.session === current) refresh = undefined;
      });
      refresh = { session: current, work };
    }
    return refresh.work;
  }
  return session.access_token;
}

export async function readTelemetry() {
  const token = await getAccessToken();
  const query = new URLSearchParams({
    select: 'device_id,soil_pct,air_temp_c,air_humidity_pct,pump_on,recorded_at',
    recorded_at: 'gte.' + new Date(Date.now() - 7 * 86400000).toISOString(),
    order: 'recorded_at.desc',
    limit: '1000'
  });
  const response = await fetch(supabaseUrl + '/rest/v1/terra_readings?' + query, {
    headers: { apikey: publishableKey, Authorization: 'Bearer ' + token },
    cache: 'no-store',
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('Falha ao consultar as leituras.');
  const rows = await response.json();
  return rows.map(row => ({
    device: row.device_id,
    at: Date.parse(row.recorded_at),
    soil: row.soil_pct,
    temp: row.air_temp_c,
    air: row.air_humidity_pct,
    pump: row.pump_on
  })).filter(row => Number.isFinite(row.at) && Number.isFinite(row.soil));
}
