import { supabaseUrl, publishableKey } from './config.js';

export async function readTelemetry() {
  const query = new URLSearchParams({
    select: 'device_id,soil_pct,air_temp_c,air_humidity_pct,pump_on,recorded_at,ai_summary',
    recorded_at: 'gte.' + new Date(Date.now() - 7 * 86400000).toISOString(),
    order: 'recorded_at.desc',
    limit: '1000'
  });
  const response = await fetch(supabaseUrl + '/rest/v1/terra_readings?' + query, {
    headers: { apikey: publishableKey },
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
    pump: row.pump_on,
    summary: row.ai_summary
  })).filter(row => Number.isFinite(row.at) && Number.isFinite(row.soil));
}
