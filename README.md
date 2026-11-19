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
- Crie uma conta técnica exclusiva da estação em **Authentication → Users** no Supabase. A estação e o painel usam essa conta para envio e consulta. Contas diferentes não veem as leituras umas das outras. Use IDs de dispositivo distintos se houver mais de uma estação na mesma conta.
- No firmware, configure a URL do projeto, a chave publicável e as credenciais específicas da estação fora do código versionado. Autentique com `POST /auth/v1/token?grant_type=password` usando a chave no cabeçalho `apikey` e o e-mail e senha no corpo JSON. Renove o acesso com `grant_type=refresh_token`. Use HTTPS com verificação TLS.
- Envie as leituras para `POST /rest/v1/terra_readings`. Envie a chave publicável no cabeçalho `apikey`, o token da sessão em `Authorization: Bearer …` e `Content-Type: application/json`. O banco registra o proprietário e o horário de recebimento automaticamente. Se o firmware repetir envios, envie um UUID estável no campo opcional `id` e use `Prefer: resolution=ignore-duplicates`.
- No dashboard, selecione **Conectar sensores** e entre com a conta da estação. O painel consulta as 1.000 leituras mais recentes dos últimos sete dias, atualizadas a cada 15 s enquanto a aba estiver visível. A sessão da interface dura até encerrar ou recarregar a página.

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
