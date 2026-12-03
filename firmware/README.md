# Terra ESP32

## Instalar e configurar

Abra `Terra_ESP32/Terra_ESP32.ino` na Arduino IDE. Selecione **ESP32 Dev Module** para o ESP-WROOM-32 e instale **ArduinoJson 7**. Copie `terra_config.example.h` como `terra_config.h` na pasta do sketch. Preencha Wi-Fi, chave publicável do Supabase, e-mail e senha da conta técnica da estação. Use o código do município na URL em `CITY_QUERY`, como `Teresina` ou `São Luís` codificado como `S%C3%A3o%20Lu%C3%ADs`. A chave Gemini fica na Vercel.

Use o Monitor Serial em 115200 baud com final de linha **Nova linha**. O limite fixo é ADC 3300. Abaixo desse valor o solo é classificado como úmido, acima como seco. Exatamente 3300 é o limite neutro, que impede iniciar uma nova rega. As referências seco/úmido salvas por versões anteriores são ignoradas nesta versão.

A telemetria codifica a classificação como índice de 100 (úmido), 0 (seco) e 50 (limite). Esses valores não estimam o percentual real de água no solo. Leituras fora do intervalo ADC 30 a 4065 continuam inválidas. O sensor fica no GPIO34.

Teste primeiro com a alimentação da bomba desconectada. A saída física está habilitada com `HABILITAR_BOMBA = true`. Antes de energizar a bomba, valide em bancada fonte, lógica ativa em HIGH, driver com pull-down e proteção da bomba. Ao reiniciar, o automático aguarda leitura e previsão válidas para avaliar a rega. Confirme que o timer interrompe o pulso.

## Operação

- O sensor é lido a cada 200 ms e o ESP32 consulta a previsão a cada 5 minutos. O automático exige solo classificado como seco (ADC acima de 3300) e previsão válida. Adia o pulso quando a maior chance horária chega a 65% e o volume previsto nas próximas seis horas chega a 1 mm.
- Cada pulso tem limite de 3 segundos. O controle espera 30 segundos para absorção e bloqueia após três tentativas sem atingir a classificação úmido. Uma leitura inválida ou uma previsão vencida impede o automático. O sensor atual não mede nível do reservatório nem fluxo.
- O Gemini recebe uma amostra do solo e da previsão pelo servidor. O ESP32 solicita uma análise na primeira medição válida e volta a solicitar em mudanças relevantes, respeitando o intervalo mínimo de 15 minutos, ou depois de duas horas. A análise aparece no painel com a telemetria e usa a cota pública compartilhada de 20 chamadas por dia. A saída da bomba é governada pelas regras locais.
- Em **Irrigação**, conecte o ESP32 por USB no Chrome ou Edge, selecione 1 a 3 segundos e use **Ligar bomba**. O ESP32 confirma o início e encerra pelo timer local. Após um pulso manual, use **Retomar automático** para rearmar. **Parar** desliga e pausa a automação. Feche o Monitor Serial antes de abrir a porta pelo painel.
- O envio ao Supabase usa as credenciais da estação. Confira o limiar 3300 com o solo usado no cultivo. O firmware envia a umidade e o estado da saída da bomba. Temperatura e umidade do ar do dispositivo ficam vazias sem o hardware correspondente.
