import { supabaseUrl, publishableKey } from '../config.js';
import { irrigationAdvice } from '../irrigation-rules.js';

const model = 'gemini-3.1-flash-lite';
const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.GEMINI_API_KEY;
  const quotaToken = process.env.TERRA_ANALYSIS_TOKEN;
  if (req.method === 'GET') return res.status(200).json({ enabled: Boolean(key && quotaToken) });
  if (req.method !== 'POST') return res.setHeader('Allow', 'GET, POST').status(405).json({ error: 'Método inválido.' });
  if (!key || !quotaToken) return res.status(503).json({ error: 'A integração com Gemini aguarda configuração na Vercel.' });
  const { soil, threshold, peak, total } = req.body ?? {};
  if (!within(soil, 0, 100) || !within(threshold, 15, 65) || !within(peak, 0, 100) || !within(total, 0, 500)) {
    return res.status(400).json({ error: 'A análise exige uma leitura recente e uma previsão válida.' });
  }
  try {
    const quota = await fetch(supabaseUrl + '/rest/v1/rpc/terra_claim_analysis', {
      method: 'POST',
      headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: quotaToken }),
      signal: AbortSignal.timeout(5000)
    });
    if (!quota.ok) return res.status(503).json({ error: 'Controle de cota temporariamente indisponível.' });
    if (!(await quota.json())) return res.status(429).json({ error: 'Limite diário de análises atingido. A orientação por regras continua disponível.' });

    const advice = irrigationAdvice({ soil, threshold, rain: { peak, total } });
    const prompt = [
      'Explique a orientação de irrigação do painel escolar TERRA em português do Brasil.',
      'Use até 3 frases, texto simples. Restrinja-se aos dados informados e à orientação calculada.',
      'Probabilidade máxima horária se refere a um intervalo de uma hora; não é a chance acumulada nas seis horas.',
      'A previsão é incerta. Não afirme que a chuva vai ocorrer. Não prescreva duração, vazão ou acionamento de bomba.',
      'Indique o que observar ou medir novamente.',
      JSON.stringify({ solo_pct: soil, meta_pct: threshold, probabilidade_maxima_horaria_pct: peak, chuva_prevista_6h_mm: total, orientacao: advice.title })
    ].join('\n');
    const result = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: 300, temperature: 0.2, thinkingConfig: { thinkingLevel: 'MINIMAL' } }
      }),
      signal: AbortSignal.timeout(18000)
    });
    if (result.status === 429) return res.status(429).json({ error: 'Limite do Gemini atingido. A orientação por regras continua disponível.' });
    if (!result.ok) return res.status(502).json({ error: 'O Gemini está indisponível. Confira a configuração e tente novamente.' });
    const response = await result.json();
    const summary = response.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join(' ').trim();
    if (!summary) return res.status(502).json({ error: 'O Gemini não retornou uma análise.' });
    return res.status(200).json({ summary: summary.slice(0, 1400) });
  } catch (error) {
    console.warn('Terra analysis request failed', error.name);
    return res.status(502).json({ error: 'Não foi possível consultar a IA agora.' });
  }
}
