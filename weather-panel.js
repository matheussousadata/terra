const forecastAgeLimit = 45 * 60000;
const readingAgeLimit = 30 * 60000;

export const currentForecast = weather =>
  weather.forecast && Date.now() - weather.forecast.fetchedAt < forecastAgeLimit ? weather.forecast : null;

export function currentTemperature(forecast) {
  const temperature = forecast?.temperature;
  if (!temperature || Date.now() - temperature.at > forecastAgeLimit) return null;
  const clock = new Intl.DateTimeFormat('pt-BR', { timeZone: forecast.timezone, hour: '2-digit', minute: '2-digit' });
  return { celsius: temperature.celsius, place: forecast.place, time: clock.format(temperature.at) };
}

export const staleReading = (row, live) =>
  Boolean(live && row && Date.now() - row.at > readingAgeLimit);

export async function terraApi(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(22000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'O serviço está temporariamente indisponível.');
  return data;
}

export function weatherPanel({ weather, analysis, row, automatic, live, threshold, advice, escape, fmt }) {
  const forecast = currentForecast(weather);
  const status = weather.loading ? 'Consultando previsão…' : weather.error || 'Previsão indisponível.';
  const location = '<section class="panel"><div class="weather-head"><div><h2>Local do cultivo</h2>' +
    '<p class="sub">Selecione o município para consultar a temperatura atual e a previsão de chuva.</p></div>' +
    '<form id="weather-city-form" class="weather-form"><label for="weather-city">Município<input id="weather-city" type="search" required minlength="2" maxlength="70" value="' +
    escape(weather.draft) + '"></label><button class="button primary" type="submit">Consultar</button></form></div>' +
    '<p class="sub" role="status">' + escape(weather.loading || weather.error || !forecast ? status : forecast.place) + '</p></section>';
  const source = '<a class="text-link" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a>';
  const temperature = currentTemperature(forecast);
  const conditions = '<section class="panel"><div class="panel-head"><div><h2>Temperatura externa atual</h2>' +
    '<p class="sub">' + (temperature ? escape(temperature.place) + ' · Referência às ' + temperature.time :
      weather.loading ? 'Consultando temperatura…' : 'Temperatura indisponível.') +
    '</p></div>' + source + '</div><div class="kpi-value">' + fmt(temperature?.celsius, ' °C') + '</div></section>';
  let rainCard = '<section class="panel"><h2>Chuva nas próximas 6 horas</h2><p class="sub">' + escape(status) + '</p></section>';
  if (forecast) {
    const clock = new Intl.DateTimeFormat('pt-BR', { timeZone: forecast.timezone, hour: '2-digit', minute: '2-digit' });
    const hours = forecast.hours.map(hour =>
      '<li><time datetime="' + new Date(hour.end * 1000).toISOString() + '">' + clock.format(hour.end * 1000) +
      '</time><strong>' + fmt(hour.chance, '%') + '</strong><span>' + fmt(hour.mm, ' mm') + '</span></li>').join('');
    rainCard = '<section class="panel"><div class="panel-head"><div><h2>Chuva nas próximas 6 horas</h2><p class="sub">' +
      escape(forecast.place) + ' · Consulta às ' + clock.format(forecast.fetchedAt) + '</p></div>' + source +
      '</div><div class="rain-summary"><div><small>Maior chance horária</small><strong>' + fmt(forecast.peak, '%') +
      '</strong></div><div><small>Volume previsto no período</small><strong>' + fmt(forecast.total, ' mm') +
      '</strong></div></div><ul class="rain-hours" aria-label="Previsão por hora">' + hours +
      '</ul><p class="sub">A chance e o volume de cada linha correspondem à hora anterior ao horário exibido.</p></section>';
  }
  const soilDetail = row ? fmt(row.soil, '%') + ' de umidade ' + (live ? 'medida' : 'simulada') + ' · Meta de ' + fmt(threshold, '%') : 'Aguardando leitura do sensor';
  const comparison = '<section class="panel recommendation"><div><h2>Solo × previsão de chuva</h2><p class="sub">' +
    soilDetail + '</p></div><div class="status-box ' + (advice.warning ? 'warning' : '') + '"><h3>' +
    advice.title + '</h3><p>' + advice.detail + '</p></div></section>';
  const aiAvailable = analysis.enabled && row && !staleReading(row, live) && forecast;
  const aiStatus = analysis.enabled === null ? 'Verificando a integração…' : !analysis.enabled ?
    'Integração com Gemini aguardando configuração.' :
      !aiAvailable ? 'A análise precisa de uma leitura recente e uma previsão disponível.' : live ? 'Gere uma explicação com a leitura e a previsão atuais.' : 'Teste o Gemini com umidade simulada e a previsão atual.';
  const aiButton = aiAvailable ? '<button id="analyze-rain" class="button primary"' +
    (analysis.busy ? ' disabled' : '') + '>' + (analysis.busy ? 'Analisando…' : 'Analisar com Gemini') + '</button>' : '';
  const aiResult = analysis.result ? '<div class="status-box"><h3>Análise gerada</h3><p>' +
    escape(analysis.result.summary) + '</p><p>' + escape(analysis.result.context) + '</p></div>' : '';
  const automaticResult = automatic?.summary ? '<div class="status-box"><h3>Análise automática do ESP32</h3><p>' +
    escape(automatic.summary) + '</p><p>' +
    new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Fortaleza' }).format(automatic.at) +
    '</p></div>' : '';
  const ai = '<section class="panel recommendation"><div><h2>Análise com IA</h2><p class="sub">' + aiStatus +
    '</p></div>' + automaticResult + aiResult + (analysis.error ? '<p class="form-error" role="status">' + escape(analysis.error) + '</p>' : '') +
    aiButton + '</section>';
  return location + conditions + rainCard + '<div class="split">' + comparison + ai + '</div>';
}
