import { moistureChart } from './chart.js';
import { getAccessToken, readTelemetry, signIn, signOut } from './telemetry.js';
import { irrigationAdvice } from './irrigation-rules.js';
import { currentForecast, currentTemperature, staleReading, terraApi, weatherPanel } from './weather-panel.js';

const icons = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  activity: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  drop: '<path d="M12 3s-6.5 7.4-6.5 11.5a6.5 6.5 0 0 0 13 0C18.5 10.4 12 3 12 3Z"/><path d="M9 15a3 3 0 0 0 3 3"/>',
  chip: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  link: '<path d="m10 13 4-4m-6 6-1 1a3.5 3.5 0 0 0 5 5l4-4a3.5 3.5 0 0 0 0-5m0-3 1-1a3.5 3.5 0 0 0-5-5L8 7a3.5 3.5 0 0 0 0 5"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  temp: '<path d="M9 14.3V5a3 3 0 1 1 6 0v9.3a5 5 0 1 1-6 0Z"/><path d="M12 9v8"/><circle cx="12" cy="17" r="1"/>',
  wind: '<path d="M3 8h12a3 3 0 1 0-3-3M3 12h16a2 2 0 1 1-2 2M3 16h8a3 3 0 1 1-3 3"/>',
  pump: '<rect x="6" y="7" width="12" height="12" rx="3"/><path d="M6 12H3V9m15 4h3v5m-9-11V4m-3 0h6"/><circle cx="12" cy="13" r="2"/>',
  leaf: '<path d="M20.5 4c-6.8 0-14 2.7-14 9a5.5 5.5 0 0 0 5.5 5.5c6.3 0 8.5-7.7 8.5-14.5ZM4 21l10-10"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  rain: '<path d="M6 15a4 4 0 1 1 .7-8 5.5 5.5 0 0 1 10.6 1A3.5 3.5 0 0 1 18 15M9 15l-1 3m5-3-1 3m5-3-1 3"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14-5l-2 2m0-5v5h5m-5 5a8 8 0 0 0 14 5l2-2m0 5v-5h-5"/>'
};
const icon = name => '<svg class="icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
const $ = selector => document.querySelector(selector);
const pages = { 'visao-geral': 'Visão geral', telemetria: 'Telemetria', clima: 'Clima e análise', irrigacao: 'Irrigação', dispositivos: 'Dispositivos' };
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const clock = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
const fmt = (value, unit = '') => value == null ? '—' : typeof value === 'string' ? value : number.format(value) + unit;
const clamp = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
const escape = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeText = value => escape(value || '—');
const settingsKey = 'terra-irrigation-v3';
function preferences() {
  try { return JSON.parse(localStorage.getItem(settingsKey)) || {}; } catch { return {}; }
}
const saved = preferences();
const state = {
  live: false, readings: [], connection: 0, busy: false, error: '', lastSync: null,
  range: 24, device: '', threshold: clamp(saved.threshold, 15, 65, 35),
  duration: clamp(saved.duration, 5, 120, 20),
  events: Array.isArray(saved.events) ? saved.events.filter(e => typeof e?.text === 'string' && Number.isFinite(e.at)).slice(0, 30) : []
};
const initialCity = typeof saved.city === 'string' && saved.city.length <= 70 ? saved.city : 'Teresina';
const weather = { city: initialCity, draft: initialCity, loading: false, error: '', forecast: null, request: 0 };
const analysis = { enabled: null, busy: false, error: '', result: null, request: 0 };
function save() {
  try {
    localStorage.setItem(settingsKey, JSON.stringify({ threshold: state.threshold, duration: state.duration, events: state.events, city: weather.city }));
    return true;
  } catch { return false; }
}
const demoEnd = Math.floor(Date.now() / 900000) * 900000;
const demo = Array.from({ length: 672 }, (_, i) => {
  const pump = i > 0 && i % 36 === 0;
  return {
    device: 'TERRA-ESP32-01', at: demoEnd - i * 900000,
    soil: Math.max(22, Math.round(43 + 7 * Math.sin(i / 7) + 4 * Math.sin(i / 2.9) - 9 * Math.cos(i / 27))),
    temp: Math.round(298 + 34 * Math.sin(i / 15)) / 10,
    air: Math.round(68 + 9 * Math.sin(i / 20)), pump
  };
});
const simulateEvents = [
  { at: demoEnd - 900000, text: 'Leitura recebida do ESP32 de demonstração' },
  { at: demoEnd - 3600000, text: 'Ciclo automático de teste concluído' }
];
let disposeChart = () => {};
let toastTimer;

function toast(message) {
  $('#toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 4100);
}
function updateMenu(open) {
  $('#sidebar').classList.toggle('open', open);
  $('#menu').setAttribute('aria-expanded', String(open));
  $('#menu').setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
}
function currentPage() {
  const hash = location.hash.slice(1);
  return Object.hasOwn(pages, hash) ? hash : 'visao-geral';
}
function allRows() { return state.live ? state.readings : demo; }
function activeRows() {
  const rows = allRows();
  const device = state.device || rows[0]?.device;
  return rows.filter(row => row.device === device);
}
function rangeEnd() { return state.live ? Date.now() : demoEnd; }
function inRange(rows) {
  const end = rangeEnd();
  return rows.filter(row => row.at >= end - state.range * 3600000 && row.at <= end);
}
function decision(soil, threshold, rain = 0, decline = 0) {
  const projected = Math.max(0, soil - decline);
  const dry = soil < 20 || (projected < threshold && rain < 65);
  return { projected, dry };
}
function tile(name, tone = '') { return '<span class="tile ' + tone + '">' + icon(name) + '</span>'; }
function panelHeader(title, detail, action = '') {
  return '<div class="panel-head"><div><h2>' + title + '</h2><p class="sub">' + detail + '</p></div>' + action + '</div>';
}
function hero(title, detail, eyebrow, meta = '') {
  return '<section class="hero"><div><div class="eyebrow">' + eyebrow + '</div><h1>' + title + '</h1><p>' + detail + '</p></div>' + meta + '</section>';
}
function metric(label, type, tone, value, unit, detail) {
  return '<article class="kpi"><div class="kpi-head">' + tile(type, tone) + label + '</div><div class="kpi-value">' +
    fmt(value) + (value != null && unit ? '<small>' + unit + '</small>' : '') + '</div><p>' + detail + '</p></article>';
}
function kpis(row) {
  const pump = row?.pump == null ? null : row.pump ? 'Ligada' : 'Desligada';
  const outside = currentTemperature(currentForecast(weather));
  const outsideDetail = outside ? escape(outside.place) + ' · ' + outside.time :
    weather.loading ? 'Consultando Open-Meteo…' : 'Open-Meteo · Indisponível';
  return '<section class="kpis" aria-label="Indicadores do clima e do sensor">' +
    metric('Temperatura externa', 'temp', 'amber', outside?.celsius, '°C', outsideDetail) +
    metric('Temperatura no sensor', 'temp', '', row?.temp, '°C', state.live ? 'Leitura do dispositivo' : 'Leitura simulada') +
    metric('Umidade do ar', 'wind', 'blue', row?.air, '%', 'Umidade relativa') +
    metric('Bomba de água', 'pump', '', pump, '', 'Estado na última leitura') + '</section>';
}
function chartCard(rows) {
  const range = [6, 24, 168].map(hours => '<button type="button" data-range="' + hours +
    '" aria-pressed="' + (state.range === hours) + '">' + (hours === 168 ? '7 dias' : hours + 'h') + '</button>').join('');
  const description = rows.length ? rows.length + (rows.length === 1 ? ' leitura no período' : ' leituras no período') : 'Sem leituras neste período';
  return '<section class="panel">' + panelHeader('Histórico de umidade do solo', description, '<div class="segments" aria-label="Período do gráfico">' + range + '</div>') +
    '<div class="plot"><canvas aria-label="Histórico de umidade do solo" role="img"' + (rows.length ? '' : ' hidden') +
    '></canvas><div class="chart-tip" hidden></div>' + (rows.length ? '' : '<p class="chart-empty">Aguardando leituras para este período.</p>') +
    '</div><div class="legend"><span><i></i>Umidade medida</span><span><i class="threshold"></i>Meta mínima</span></div></section>';
}
function adviceFor(row) {
  return irrigationAdvice({
    soil: row?.soil, threshold: state.threshold,
    stale: staleReading(row, state.live), rain: currentForecast(weather)
  });
}
function recommendation(row) {
  const forecast = currentForecast(weather);
  const advice = adviceFor(row);
  const context = forecast ? escape(forecast.place) + ' · Próximas 6 horas' :
    weather.loading ? 'Consultando previsão…' : 'Previsão indisponível';
  const rain = forecast ? '<dl class="forecast-stats"><div><dt>Maior chance horária</dt><dd>' + fmt(forecast.peak, '%') +
    '</dd></div><div><dt>Volume previsto</dt><dd>' + fmt(forecast.total, ' mm') + '</dd></div></dl>' : '';
  return '<section class="panel recommendation">' + panelHeader('Orientação de rega', context) +
    rain + '<div class="status-box ' + (advice.warning ? 'warning' : '') + '"><h3>' + advice.title + '</h3><p>' + advice.detail +
    '</p></div><a class="button" href="#clima">Ver clima e análise</a></section>';
}
function climate(rows) {
  return hero('Clima e análise', 'Compare a umidade do solo com a previsão de chuva antes de irrigar.', 'Apoio à irrigação') +
    weatherPanel({
      weather, analysis, row: rows[0], live: state.live, threshold: state.threshold, advice: adviceFor(rows[0]), escape, fmt
    });
}
function activity(rows) {
  const events = state.live ? rows.slice(0, 3).map(row => ({ at: row.at, text: 'Leitura recebida de ' + row.device }))
    : [...state.events, ...simulateEvents].sort((a, b) => b.at - a.at).slice(0, 3);
  const list = events.map(event => '<li>' + tile('activity') + '<span>' + safeText(event.text) +
    '</span><time datetime="' + new Date(event.at).toISOString() + '">' + date.format(event.at) + '</time></li>').join('');
  return '<section class="panel">' + panelHeader('Atividade recente', state.live ? 'Telemetria recebida' : 'Registro de demonstração',
    '<a class="text-link" href="#telemetria">Ver leituras</a>') +
    (list ? '<ul class="event-list">' + list + '</ul>' : '<p class="sub">Nenhuma leitura disponível.</p>') + '</section>';
}
function overview(rows, filtered) {
  const latest = rows[0];
  const readingTime = latest ? '<time datetime="' + new Date(latest.at).toISOString() + '">' +
    clock.format(latest.at) + ' · BRT</time>' : 'Sem leitura';
  const scale = latest ? '<meter min="0" max="100" value="' + latest.soil +
    '" aria-label="Umidade do solo"></meter>' : '';
  const soilCard = '<div class="soil-feature"><div class="soil-feature-head">' + icon('drop') +
    '<h2>Umidade do solo</h2><span>' + readingTime + '</span></div><strong class="soil-value">' +
    fmt(latest?.soil, '%') + '</strong>' + scale + '<span class="soil-target">Meta mínima de ' + fmt(state.threshold, '%') +
    '</span></div>';
  return '<section class="hero overview-hero"><div><h1>Visão geral</h1><p>Monitore o solo e saiba quando avaliar a próxima rega.</p></div>' +
    soilCard + '</section>' + kpis(latest) + '<div class="split overview-split">' +
    recommendation(latest) + chartCard(filtered) + '</div>' + activity(rows);
}
function deviceSelect() {
  const devices = [...new Set(allRows().map(row => row.device))];
  if (devices.length < 2) return '';
  return '<label class="filter">Dispositivo<select id="device-select">' + devices.map(device =>
    '<option value="' + escape(device) + '"' + (device === state.device ? ' selected' : '') + '>' + escape(device) + '</option>').join('') +
    '</select></label>';
}
function readTable(rows) {
  const action = rows.length ? '<button class="button compact" id="export">' + icon('download') + 'Exportar CSV</button>' : '';
  const body = rows.slice(0, 50).map(row => '<tr><td>' + date.format(row.at) + '</td><td>' + safeText(row.device) + '</td><td>' +
    fmt(row.soil, '%') + '</td><td>' + fmt(row.temp, ' °C') + '</td><td>' + fmt(row.air, '%') + '</td><td>' +
    (row.pump == null ? '—' : row.pump ? 'Ligada' : 'Desligada') + '</td></tr>').join('');
  return '<section class="panel">' + panelHeader('Registro de leituras', rows.length > 50 ? 'Últimas 50 leituras do período' : 'Horário de Brasília', action) +
    (rows.length ? '<div class="table-wrap" tabindex="0" role="region" aria-label="Tabela de telemetria"><table><thead><tr><th scope="col">Data e hora</th><th scope="col">Dispositivo</th><th scope="col">Solo</th><th scope="col">Temperatura</th><th scope="col">Umidade do ar</th><th scope="col">Bomba</th></tr></thead><tbody>' + body + '</tbody></table></div>' :
      '<p class="sub">Não há registros no intervalo escolhido.</p>') + '</section>';
}
function csvDevice(device) {
  return /^[=+@-]/.test(device) ? "'" + device : device;
}
function exportCsv(rows) {
  const records = [['Data (ISO 8601)', 'Dispositivo', 'Solo (%)', 'Temperatura (°C)', 'Umidade do ar (%)', 'Bomba', 'Origem'],
    ...rows.map(row => [new Date(row.at).toISOString(), csvDevice(row.device), row.soil, row.temp, row.air,
      row.pump == null ? '' : row.pump ? 'Ligada' : 'Desligada', state.live ? 'Sensor' : 'Simulação'])];
  const csv = '\uFEFF' + records.map(record => record.map(value => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(';')).join('\r\n');
  const href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = href;
  link.download = state.live ? 'terra-leituras.csv' : 'terra-leituras-simuladas.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
function telemetry(filtered) {
  const refreshButton = state.live ? '<button class="button compact" id="refresh"' + (state.busy ? ' disabled' : '') + '>' +
    icon('refresh') + (state.busy ? 'Atualizando' : 'Atualizar') + '</button>' : '';
  const controls = deviceSelect() + refreshButton;
  return hero('Telemetria', 'Consulte o histórico de leituras e exporte os dados por período.', 'Histórico de sensores') +
    (controls ? '<div class="header-actions">' + controls + '</div>' : '') + chartCard(filtered) + readTable(filtered);
}
function slider(id, label, min, max, value, unit) {
  return '<label for="' + id + '">' + label + ' <output for="' + id + '" id="' + id + '-out">' + value + unit +
    '</output><input id="' + id + '" type="range" min="' + min + '" max="' + max + '" value="' + value + '" data-unit="' + unit + '"></label>';
}
function irrigation(rows) {
  return hero('Irrigação', 'Ajuste a meta de umidade e teste cenários de rega.', 'Laboratório de irrigação') +
    '<div class="notice">Os controles desta página são de simulação. Nenhum comando é enviado à bomba.</div><div class="split"><section class="panel">' +
    panelHeader('Cenário de teste', 'A recomendação considera umidade, tendência de queda e chance de chuva.') +
    '<form id="simulate-form" class="form-stack"><div class="form-row">' + slider('soil', 'Umidade atual', 0, 100, Math.round(rows[0]?.soil ?? 38), '%') +
    slider('rain', 'Chance de chuva', 0, 100, 30, '%') + slider('decline', 'Queda prevista', 0, 30, 7, ' p.p.') +
    slider('duration', 'Duração do pulso', 5, 120, state.duration, ' s') + '</div><button class="button primary">Registrar simulação</button></form></section>' +
    '<section class="panel recommendation">' + panelHeader('Decisão simulada', 'Regras de referência') +
    '<div class="status-box" id="sim-result" aria-live="polite"><h3 id="sim-title"></h3><p id="sim-detail"></p></div></section></div>' +
    '<section class="panel">' + panelHeader('Preferências de cultivo', 'A meta de umidade é usada no gráfico e na orientação de irrigação.') +
    '<form class="form-stack" id="settings-form">' + slider('threshold', 'Meta mínima de umidade do solo', 15, 65, state.threshold, '%') +
    '<button class="button">Salvar preferências</button></form></section>';
}
function devices() {
  const latest = new Map();
  for (const row of allRows()) if (!latest.has(row.device)) latest.set(row.device, row);
  const cards = [...latest].map(([device, row]) => {
    const recent = Date.now() - row.at <= 30 * 60000;
    const status = state.live ? (recent ? 'Leitura recente' : 'Sem leitura recente') : 'Dispositivo simulado';
    return '<article class="device">' + tile('chip') + '<h3>' + safeText(device) + '</h3><p class="sub">' +
      status + '<br>Última leitura · ' + date.format(row.at) + '</p></article>';
  }).join('');
  const action = '<button class="button compact" id="devices-connection">' + (state.live ? 'Encerrar sessão' : 'Conectar sensores') + '</button>';
  return hero('Dispositivos', 'Veja os sensores que enviaram leituras para o projeto Terra.', 'Rede IoT') +
    '<section class="panel">' + panelHeader('Estações ESP32', state.live ? 'Dispositivos da sua conta nos últimos 7 dias' : 'Estação cadastrada para demonstração', action) +
    (cards ? '<div class="device-grid">' + cards + '</div>' : '<p class="sub">Nenhum dispositivo enviou leituras para esta conta.</p>') + '</section>';
}
function updateSimulation() {
  const soil = Number($('#soil').value);
  const rain = Number($('#rain').value);
  const decline = Number($('#decline').value);
  const { dry, projected } = decision(soil, state.threshold, rain, decline);
  $('#sim-title').textContent = dry ? 'Irrigação sugerida' : 'Monitoramento sugerido';
  $('#sim-detail').textContent = 'Umidade projetada de ' + projected + '% para a meta de ' + state.threshold + '%.';
  $('#sim-result').classList.toggle('warning', dry);
  return dry;
}
function render() {
  const page = currentPage();
  const rows = activeRows();
  const filtered = inRange(rows);
  const main = $('#main');
  disposeChart();
  $('#crumb').textContent = pages[page];
  $('#source-pill').classList.toggle('live', state.live);
  $('#source-pill span').textContent = state.live ? 'Sensores' : 'Simulação';
  $('#side-mode-title').textContent = state.live ? 'Telemetria IoT' : 'Ambiente de teste';
  $('#side-mode-description').textContent = state.live ? 'Leituras do Supabase' : 'Dados simulados';
  $('#connection').innerHTML = icon('link') + (state.live ? 'Sair da conta' : 'Conectar sensores');
  document.querySelectorAll('[data-page]').forEach(link => {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  const views = { 'visao-geral': overview, telemetria: (_, points) => telemetry(points), clima: climate, irrigacao: irrigation, dispositivos: devices };
  const notice = state.error ? '<p class="notice" role="status">' + escape(state.error) + '</p>' : '';
  main.innerHTML = notice + views[page](rows, filtered);
  const canvas = $('canvas');
  disposeChart = canvas ? moistureChart(canvas, $('.chart-tip'), filtered, rangeEnd(), state.range, state.threshold) : () => {};
  main.querySelectorAll('[data-range]').forEach(button => button.addEventListener('click', () => {
    state.range = Number(button.dataset.range);
    render();
    main.querySelector('[data-range="' + state.range + '"]')?.focus();
  }));
  $('#device-select')?.addEventListener('change', event => { state.device = event.target.value; resetAnalysis(); render(); $('#device-select')?.focus(); });
  $('#refresh')?.addEventListener('click', () => sync(true));
  $('#export')?.addEventListener('click', () => { exportCsv(filtered); toast('CSV exportado.'); });
  $('#devices-connection')?.addEventListener('click', connection);
  $('#weather-city')?.addEventListener('input', event => { weather.draft = event.target.value; });
  $('#weather-city-form')?.addEventListener('submit', event => {
    event.preventDefault();
    loadWeather(weather.draft.trim());
  });
  $('#analyze-rain')?.addEventListener('click', () => analyzeRain(rows[0]));
  if (page === 'irrigacao') {
    updateSimulation();
    main.querySelectorAll('input[type="range"]').forEach(input => input.addEventListener('input', () => {
      $('#' + input.id + '-out').textContent = input.value + input.dataset.unit;
      if (['soil', 'rain', 'decline'].includes(input.id)) updateSimulation();
    }));
    $('#settings-form').addEventListener('submit', event => {
      event.preventDefault();
      state.threshold = Number($('#threshold').value);
      resetAnalysis();
      toast(save() ? 'Preferências salvas.' : 'Meta atualizada nesta sessão.');
      updateSimulation();
    });
    $('#simulate-form').addEventListener('submit', event => {
      event.preventDefault();
      state.duration = Number($('#duration').value);
      const text = updateSimulation() ? 'Pulso de ' + state.duration + ' s simulado' : 'Monitoramento simulado sem acionamento';
      state.events = [{ at: Date.now(), text }, ...state.events].slice(0, 30);
      toast(save() ? text + '.' : text + ' nesta sessão.');
    });
  }
}

function resetAnalysis() {
  Object.assign(analysis, { busy: false, error: '', result: null, request: analysis.request + 1 });
}

function refreshWeatherView() {
  if (['visao-geral', 'clima'].includes(currentPage())) {
    const active = document.activeElement;
    const editingCity = active?.id === 'weather-city';
    render();
    if (editingCity) $('#weather-city')?.focus({ preventScroll: true });
  }
}

async function loadWeather(city) {
  const request = ++weather.request;
  if (city !== weather.city) {
    weather.forecast = null;
    resetAnalysis();
  }
  Object.assign(weather, { loading: true, error: '' });
  refreshWeatherView();
  try {
    const forecast = await terraApi('/api/weather?' + new URLSearchParams({ city }));
    if (request !== weather.request) return;
    Object.assign(weather, { city, forecast });
    save();
  } catch (error) {
    if (request !== weather.request) return;
    weather.error = error.message;
  } finally {
    if (request === weather.request) {
      weather.loading = false;
      refreshWeatherView();
    }
  }
}

async function analyzeRain(row) {
  const forecast = currentForecast(weather);
  if (analysis.busy || !state.live || !row || !forecast || staleReading(row, state.live)) return;
  const request = ++analysis.request;
  const threshold = state.threshold;
  Object.assign(analysis, { busy: true, error: '', result: null });
  render();
  try {
    const token = await getAccessToken();
    if (request !== analysis.request) return;
    const { summary } = await terraApi('/api/analysis', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ soil: row.soil, threshold, peak: forecast.peak, total: forecast.total })
    });
    if (request !== analysis.request) return;
    analysis.result = {
      summary,
      context: forecast.place + ' · Leitura de ' + date.format(row.at) + ' · Solo ' + fmt(row.soil, '%') + ' · Meta ' + fmt(threshold, '%')
    };
  } catch (error) {
    if (request !== analysis.request) return;
    analysis.error = error.message;
  } finally {
    if (request === analysis.request) {
      analysis.busy = false;
      if (currentPage() === 'clima') render();
    }
  }
}

async function sync(manual = false) {
  if (!state.live || state.busy) return;
  const connection = state.connection;
  state.busy = true;
  if (manual) render();
  try {
    const rows = await readTelemetry();
    if (connection !== state.connection) return;
    state.readings = rows;
    if (!rows.some(row => row.device === state.device)) {
      const nextDevice = rows[0]?.device || '';
      if (nextDevice !== state.device) resetAnalysis();
      state.device = nextDevice;
    }
    state.lastSync = Date.now();
    state.error = '';
    if (manual) toast('Leituras atualizadas.');
  } catch {
    if (connection !== state.connection) return;
    state.error = state.lastSync ? 'A atualização falhou. O painel mostra os últimos dados recebidos.' :
      'Não foi possível consultar o Supabase. Atualize na aba Telemetria ou tente entrar novamente.';
  } finally {
    if (connection === state.connection) {
      state.busy = false;
      if (manual || !['irrigacao', 'clima'].includes(currentPage()) ||
        (currentPage() === 'clima' && document.activeElement?.id !== 'weather-city')) render();
    }
  }
}
function connection() {
  if (state.live) {
    signOut();
    resetAnalysis();
    Object.assign(state, { live: false, readings: [], device: '', error: '', lastSync: null, busy: false });
    state.connection++;
    render();
    toast('Sessão encerrada. Exibindo dados simulados.');
    return;
  }
  $('#form-error').hidden = true;
  $('#login-dialog').showModal();
}

document.querySelectorAll('[data-icon]').forEach(node => node.insertAdjacentHTML('afterbegin', icon(node.dataset.icon)));
$('#connection').addEventListener('click', connection);
$('#close-login').addEventListener('click', () => $('#login-dialog').close());
$('#login-dialog').addEventListener('cancel', event => {
  if ($('#sign-in').disabled) event.preventDefault();
});
$('#login-dialog').addEventListener('close', () => { $('#password').value = ''; });
$('#login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('#sign-in');
  button.disabled = true;
  $('#close-login').disabled = true;
  $('#form-error').hidden = true;
  try {
    await signIn($('#email').value.trim(), $('#password').value);
    $('#login-dialog').close();
    state.live = true;
    state.device = '';
    state.connection++;
    render();
    await sync();
  } catch {
    $('#form-error').textContent = 'A conexão falhou. Confira as credenciais da sua conta TERRA e tente novamente.';
    $('#form-error').hidden = false;
  } finally {
    button.disabled = false;
    $('#close-login').disabled = false;
  }
});
$('#menu').addEventListener('click', () => updateMenu(!$('#sidebar').classList.contains('open')));
document.addEventListener('keydown', event => { if (event.key === 'Escape') updateMenu(false); });
document.querySelectorAll('nav a, .brand').forEach(link => link.addEventListener('click', () => updateMenu(false)));
window.addEventListener('hashchange', () => {
  if (location.hash === '#main') return;
  updateMenu(false);
  render();
  $('#main').focus({ preventScroll: true });
  window.scrollTo(0, 0);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
setInterval(() => { if (!document.hidden) sync(); }, 15000);
render();
loadWeather(weather.city);
terraApi('/api/analysis').then(data => { analysis.enabled = data.enabled === true; }).catch(() => {
  analysis.enabled = false;
}).finally(() => { if (currentPage() === 'clima') render(); });
setInterval(() => { if (!document.hidden && !weather.loading) loadWeather(weather.city); }, 5 * 60000);
