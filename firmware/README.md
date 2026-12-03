# Terra ESP32

## Instalar e configurar

Abra `Terra_ESP32/Terra_ESP32.ino` na Arduino IDE. Selecione **ESP32 Dev Module** para o ESP-WROOM-32 e instale **ArduinoJson 7**. Copie `terra_config.example.h` como `terra_config.h` na pasta do sketch. Preencha Wi-Fi, chave publicável do Supabase, e-mail e senha da conta técnica da estação. Use o código do município na URL em `CITY_QUERY`, como `Teresina` ou `São Luís` codificado como `S%C3%A3o%20Lu%C3%ADs`. A chave Gemini fica na Vercel.

Use o Monitor Serial em 115200 baud com final de linha **Nova linha**. O limite fixo é ADC 3300. Abaixo desse valor o solo é classificado como úmido, acima como seco. Exatamente 3300 é o limite neutro, que impede iniciar uma nova rega. As referências seco/úmido salvas por versões anteriores são ignoradas nesta versão.

A telemetria codifica a classificação como índice de 100 (úmido), 0 (seco) e 50 (limite). Esses valores não estimam o percentual real de água no solo. Leituras fora do intervalo ADC 30 a 4065 continuam inválidas. O sensor fica no GPIO34.

A montagem atual usa o LED no GPIO18 como a bomba, com `BOMBA_REPRESENTADA_POR_LED = true`. Ligue GPIO18 ao resistor em série e ao ânodo do LED, com o cátodo no GND. O estado da bomba, do LED, do USB e da telemetria vem da mesma variável. O comando manual funciona com o sensor desconectado e usa o timer local de 1 a 3 segundos. O automático continua exigindo solo e previsão válidos.

## Operação

- O sensor é lido a cada 200 ms e o ESP32 consulta a previsão a cada 5 minutos. O automático exige solo classificado como seco (ADC acima de 3300) e previsão válida. Adia o pulso quando a maior chance horária chega a 65% e o volume previsto nas próximas seis horas chega a 1 mm.
- Cada pulso tem limite de 3 segundos. No automático, o controle espera 30 segundos para absorção e bloqueia após três tentativas sem atingir a classificação úmido. Uma leitura inválida ou uma previsão vencida impede o automático. O sensor atual não mede nível do reservatório nem fluxo.
- O Gemini recebe uma amostra do solo e da previsão pelo servidor. O ESP32 solicita uma análise na primeira medição válida e volta a solicitar em mudanças relevantes, respeitando o intervalo mínimo de 15 minutos, ou depois de duas horas. A análise aparece no painel com a telemetria e usa a cota pública compartilhada de 20 chamadas por dia. A saída da bomba é governada pelas regras locais.
- Em **Irrigação**, conecte o ESP32 por USB no Chrome ou Edge, selecione 1 a 3 segundos e use **Ligar bomba**. O ESP32 confirma o início e encerra pelo timer local. O painel mostra Bomba ligada e LED aceso, depois Bomba desligada e LED apagado. Em modo LED, o pulso manual funciona durante a pausa e com sensor inválido. O comando `led` usa o mesmo pulso de 3 segundos e o mesmo estado da bomba. Após um pulso manual, use **Retomar automático** para rearmar. **Parar** desliga e pausa a automação. Feche o Monitor Serial antes de abrir a porta pelo painel.
- O envio ao Supabase usa as credenciais da estação. Confira o limiar 3300 com o solo usado no cultivo. O firmware envia a umidade e o estado da saída da bomba. Temperatura e umidade do ar do dispositivo ficam vazias sem o hardware correspondente.

## Atualizar o firmware

Extraia todos os arquivos do ZIP e preserve seu `terra_config.h` preenchido. Grave o sketch pela Arduino IDE, feche a IDE e recarregue o dashboard com Ctrl+F5. A revisão envia `TERRA ESTADO` imediatamente após comandos e transições, com bomba, LED, modo e tempo restante. O painel mostra estado desconhecido quando a confirmação vence ou o USB desconecta. A Visão geral acompanha o USB conectado e identifica registros históricos quando consulta o Supabase.
