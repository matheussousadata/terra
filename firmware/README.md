# Terra ESP32

## Instalar e configurar

Abra `Terra_ESP32/Terra_ESP32.ino` na Arduino IDE. Selecione **ESP32 Dev Module** para o ESP-WROOM-32 e instale **ArduinoJson 7**. Copie `terra_config.example.h` como `terra_config.h` na pasta do sketch. Preencha Wi-Fi, chave publicável do Supabase, e-mail e senha da conta técnica da estação. Use o código do município na URL em `CITY_QUERY`, como `Teresina` ou `São Luís` codificado como `S%C3%A3o%20Lu%C3%ADs`. A chave Gemini fica na Vercel.

Use o Monitor Serial em 115200 baud com final de linha **Nova linha**. Envie `seco` com o sensor em solo seco, depois `umido` com ele em solo úmido e drenado. Uma calibração válida fica salva na memória do ESP32. Teste primeiro com a alimentação da bomba desconectada e confira o GPIO26 e a interface de potência. A saída física vem desabilitada. Depois de validar em bancada a fonte, a lógica ativa em HIGH, o driver com pull-down e a proteção da bomba, altere `HABILITAR_BOMBA` para `true` e grave novamente. Confirme que a bomba fica desligada no boot e que o timer interrompe o pulso.

## Operação

- O sensor é lido a cada 200 ms e o ESP32 consulta a previsão a cada 5 minutos. O automático exige solo abaixo de 35% e previsão válida. Adia o pulso quando a maior chance horária chega a 65% e o volume previsto nas próximas seis horas chega a 1 mm.
- Cada pulso tem limite de 3 segundos. O controle espera 30 segundos para absorção e bloqueia após três tentativas sem atingir 60%. Uma leitura inválida ou uma previsão vencida impede o automático. O sensor atual não mede nível do reservatório nem fluxo.
- O Gemini recebe uma amostra do solo e da previsão pelo servidor. O ESP32 solicita uma análise na primeira medição válida e volta a solicitar em mudanças relevantes, respeitando o intervalo mínimo de 15 minutos, ou depois de duas horas. A análise aparece no painel com a telemetria e usa a cota pública compartilhada de 20 chamadas por dia. A saída da bomba é governada pelas regras locais.
- Em **Irrigação**, conecte o ESP32 por USB no Chrome ou Edge, selecione 1 a 3 segundos e use **Ligar bomba**. O ESP32 confirma o início e encerra pelo timer local. Após um pulso manual, use **Retomar automático** para rearmar. **Parar** desliga e pausa a automação. Feche o Monitor Serial antes de abrir a porta pelo painel.
- O envio ao Supabase usa as credenciais da estação. Calibre os sensores individualmente. O firmware envia a umidade e o estado da saída da bomba. Temperatura e umidade do ar do dispositivo ficam vazias sem o hardware correspondente.
