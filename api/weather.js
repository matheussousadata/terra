const defaultCity = { name: 'Teresina', admin1: 'Piauí', latitude: -5.09, longitude: -42.80, timezone: 'America/Fortaleza' };

async function openMeteo(origin, params) {
  const response = await fetch(origin + '?' + new URLSearchParams(params), { signal: AbortSignal.timeout(6500) });
  if (!response.ok) throw new Error('Previsão indisponível');
  return response.json();
}

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.setHeader('Allow', 'GET').status(405).json({ error: 'Método inválido.' });
  const city = req.query.city ?? defaultCity.name;
  if (typeof city !== 'string' || !/^[\p{L}\p{M} .,'’()-]{2,70}$/u.test(city.trim())) {
    return res.status(400).json({ error: 'Informe o nome de um município brasileiro.' });
  }
  try {
    let place = defaultCity;
    if (city.trim().toLowerCase() !== 'teresina') {
      const locations = await openMeteo('https://geocoding-api.open-meteo.com/v1/search', {
        name: city.trim(), countryCode: 'BR', count: '1', language: 'pt'
      });
      place = locations.results?.[0];
      if (!place) return res.status(404).json({ error: 'Município não encontrado. Confira o nome ou acrescente o estado.' });
    }
    const currentHour = Math.floor(Date.now() / 3600000) * 3600;
    const forecast = await openMeteo('https://api.open-meteo.com/v1/forecast', {
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      current: 'temperature_2m',
      temperature_unit: 'celsius',
      hourly: 'precipitation_probability,rain,showers',
      timeformat: 'unixtime',
      forecast_hours: '8'
    });
    const h = forecast.hourly;
    const hours = h.time.flatMap((end, i) => {
      if (end <= currentHour || end > currentHour + 21600) return [];
      const [chance, rain, showers] = [h.precipitation_probability[i], h.rain[i], h.showers[i]];
      if (![chance, rain, showers].every(Number.isFinite)) return [];
      return [{ end, chance, mm: Math.round((rain + showers) * 100) / 100 }];
    });
    if (hours.length !== 6) throw new Error('Previsão horária incompleta');
    const current = forecast.current;
    const temperature = Number.isFinite(current?.temperature_2m) && Number.isFinite(current?.time)
      ? { celsius: current.temperature_2m, at: current.time * 1000 }
      : null;
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60');
    return res.status(200).json({
      place: [place.name, place.admin1].filter(Boolean).join(' · '),
      timezone: place.timezone || 'America/Sao_Paulo',
      fetchedAt: Date.now(),
      temperature,
      hours,
      peak: Math.max(...hours.map(h => h.chance)),
      total: Math.round(hours.reduce((sum, h) => sum + h.mm, 0) * 100) / 100
    });
  } catch {
    return res.status(502).json({ error: 'Não foi possível obter a previsão agora. Tente novamente.' });
  }
}
