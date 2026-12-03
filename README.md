# TERRA

Dashboard de irrigação para o projeto IoT TERRA. A visão geral combina umidade do solo, temperatura, umidade do ar, estado da bomba e uma orientação por limiar de umidade. A aba Telemetria filtra por dispositivo e período, com download de CSV.

## Executar

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Abra http://127.0.0.1:8000/. O site é estático. Na Vercel, use a raiz do projeto e deixe o comando de build em branco.

## Simulação

O painel abre com leituras demonstrativas. A aba Irrigação permite testar umidade, previsão de queda, chance de chuva e duração de pulso. A orientação usa regras determinísticas. Preferências e eventos simulados ficam no navegador. O painel apenas exibe o estado da bomba informado pelo sensor.

## Telemetria real

- `supabase/schema.sql` é a migração inicial, já aplicada no projeto configurado. Execute-a uma única vez ao configurar outro projeto.
- Crie uma conta técnica exclusiva da estação em **Authentication → Users** no Supabase. A estação usa essa conta somente para envio autenticado. A telemetria dos últimos sete dias é pública, com acesso restrito às colunas de medição, identificador do dispositivo e horário. Use IDs de dispositivo distintos se houver mais de uma estação na mesma conta.
- No firmware, configure a URL do projeto, a chave publicável e as credenciais específicas da estação fora do código versionado. Autentique com `POST /auth/v1/token?grant_type=password` usando a chave no cabeçalho `apikey` e o e-mail e senha no corpo JSON. Renove o acesso com `grant_type=refresh_token`. Use HTTPS com verificação TLS.
- Envie as leituras para `POST /rest/v1/terra_readings`. Envie a chave publicável no cabeçalho `apikey`, o token da sessão em `Authorization: Bearer …` e `Content-Type: application/json`. O banco registra o proprietário e o horário de recebimento automaticamente. Se o firmware repetir envios, envie um UUID estável no campo opcional `id` e use `Prefer: resolution=ignore-duplicates`.
- Abra o dashboard. O painel consulta as 1.000 leituras mais recentes dos últimos sete dias, atualizadas a cada 15 s enquanto a aba estiver visível.

```json
{
  "device_id": "TERRA-ESP32-01",
  "soil_pct": 42.6,
  "air_temp_c": 30.2,
  "air_humidity_pct": 63,
  "pump_on": false
}
```

Apenas `device_id` e `soil_pct` são obrigatórios. Umidade é percentual de 0 a 100 e temperatura é em Celsius. Calibre a leitura analógica do solo no firmware antes de converter para percentual.

## Clima e análise

**Clima e análise** consulta a [Open-Meteo](https://open-meteo.com/) para o município do cultivo, com Teresina como padrão. A API é gratuita para uso não comercial, com atribuição. O painel usa seis intervalos horários. Exibe a maior probabilidade horária e a soma do volume previsto. O pico horário não é uma probabilidade acumulada.

A orientação compara a meta do solo com a leitura recente e a previsão. Os limiares de 20% (solo muito seco), 65% (pico horário) e 1 mm (volume previsto em seis horas) são parâmetros didáticos configurados no código. O painel não envia comandos à bomba.

Para habilitar **Analisar com Gemini**, gere uma chave em [Google AI Studio](https://aistudio.google.com/app/apikey) em um projeto no plano gratuito e defina `GEMINI_API_KEY` em **Vercel → Settings → Environment Variables → Production**. Publique uma nova versão após salvar. O endpoint funciona sem login e usa uma cota global de 20 solicitações por dia em UTC. Configure também `TERRA_ANALYSIS_TOKEN` como segredo de produção e armazene apenas seu SHA-256 em `terra_private.analysis_quota.token_hash`. O painel aceita a leitura recente ou usa uma leitura identificada como simulação. Somente os valores de umidade, meta, probabilidade e volume previstos, mais a orientação derivada, são enviados ao Gemini. Confira a [política de uso de dados e preços do plano](https://ai.google.dev/gemini-api/docs/pricing).

A interface pode rodar com o servidor estático descrito acima. Para testar os endpoints locais junto com a interface, execute `vercel dev` na raiz com a CLI da Vercel.

## ESP32 autônomo e bomba com timer

O firmware está em `firmware/Terra_ESP32`. Consulte `firmware/README.md` para instalação, configuração e validação da montagem. O controle manual do painel usa USB serial no Chrome ou Edge. A decisão automática roda no ESP32 e usa a medição local e a previsão recente. A análise textual do Gemini é enviada ao painel com a telemetria.
