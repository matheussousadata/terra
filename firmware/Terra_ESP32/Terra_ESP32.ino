/*
  TERRA - ESP32 classico (ESP-WROOM-32), Arduino IDE
  Sensor capacitivo V2.0: AOUT -> GPIO34, VCC -> 3V3, GND -> GND.
  LED verde: GPIO18 -> resistor -> anodo; catodo -> GND.
  Nesta montagem, o LED representa a bomba. GPIO26 permanece desligado.
  BOMBA_REPRESENTADA_POR_LED define o modo de operacao.
  Monitor Serial: 115200 baud, final de linha "Nova linha".
  Comandos: ajuda, status, auto, parar, led, manual 1..3.
*/

#include <stdint.h>

// ---------- PARAMETROS AJUSTAVEIS ----------
constexpr uint8_t PINO_SENSOR = 34;
constexpr uint8_t PINO_LED = 18;
constexpr uint8_t PINO_BOMBA = 26;

// Montagem atual: a bomba e representada pelo LED no GPIO18.
constexpr bool BOMBA_REPRESENTADA_POR_LED = true;
constexpr bool HABILITAR_BOMBA = true;

// Interface de potencia prevista: HIGH liga, LOW desliga.
// Nao usar diretamente com modulos ativos em LOW sem adaptar o firmware.
constexpr int UMIDADE_LIGAR = 35;
constexpr int UMIDADE_DESLIGAR = 60;
constexpr uint32_t TEMPO_MAX_BOMBA_MS = 3000;
constexpr uint32_t PAUSA_ABSORCAO_MS = 30000;
constexpr uint8_t MAX_CICLOS_SEM_ATINGIR_ALVO = 3;
constexpr uint32_t INTERVALO_LEITURA_MS = 200;
constexpr uint32_t INTERVALO_LOG_MS = 1000;
constexpr int ADC_MIN_VALIDO = 30;
constexpr int ADC_MAX_VALIDO = 4065;
constexpr int LIMIAR_ADC_UMIDADE = 3300;

// Logica independente do hardware; tambem usada nos testes locais.
enum class EstadoTerra { PARADO, AGUARDANDO, IRRIGANDO, ABSORVENDO, BLOQUEADO };

class ControleTerra {
 public:
  EstadoTerra estado = EstadoTerra::PARADO;
  uint32_t desde = 0;
  uint8_t ciclos = 0;

  bool bombaSolicitada() const { return estado == EstadoTerra::IRRIGANDO; }
  void parar(uint32_t agora) {
    estado = EstadoTerra::PARADO;
    desde = agora;
    ciclos = 0;
  }
  void iniciar(uint32_t agora) {
    estado = EstadoTerra::AGUARDANDO;
    desde = agora;
    ciclos = 0;
  }
  void atualizar(uint32_t agora, int umidade, bool leituraValida, bool climaPermite) {
    if (estado == EstadoTerra::PARADO || estado == EstadoTerra::BLOQUEADO) return;
    if (!leituraValida) {
      estado = EstadoTerra::BLOQUEADO;
      desde = agora;
      return;
    }
    if (umidade >= UMIDADE_DESLIGAR) ciclos = 0;
    switch (estado) {
      case EstadoTerra::AGUARDANDO:
        if (climaPermite && umidade < UMIDADE_LIGAR) {
          if (ciclos >= MAX_CICLOS_SEM_ATINGIR_ALVO) {
            estado = EstadoTerra::BLOQUEADO;
          } else {
            ++ciclos;
            estado = EstadoTerra::IRRIGANDO;
          }
          desde = agora;
        }
        break;
      case EstadoTerra::IRRIGANDO:
        if (!climaPermite || umidade >= UMIDADE_DESLIGAR ||
            uint32_t(agora - desde) >= TEMPO_MAX_BOMBA_MS) {
          estado = EstadoTerra::ABSORVENDO;
          desde = agora;
        }
        break;
      case EstadoTerra::ABSORVENDO:
        if (uint32_t(agora - desde) >= PAUSA_ABSORCAO_MS) {
          estado = EstadoTerra::AGUARDANDO;
          desde = agora;
        }
        break;
      default: break;
    }
  }
};

inline bool adcValido(int adc) {
  return adc >= ADC_MIN_VALIDO && adc <= ADC_MAX_VALIDO;
}

inline const char* bloqueioManual(EstadoTerra estado, bool ativo, bool habilitado,
                                 int adc, bool pausa, uint32_t desdeFim, bool modoLed) {
  if (!habilitado) return "SAIDA_DESABILITADA";
  if (ativo || estado == EstadoTerra::IRRIGANDO) return "BOMBA_EM_USO";
  if (modoLed) return nullptr;
  if (!adcValido(adc)) return "SENSOR_INVALIDO";
  if (estado == EstadoTerra::BLOQUEADO) return "CONTROLE_BLOQUEADO";
  if (estado == EstadoTerra::ABSORVENDO ||
      (pausa && desdeFim < PAUSA_ABSORCAO_MS)) return "PAUSA_ABSORCAO";
  return nullptr;
}

inline bool fimPulsoManual(uint32_t agora, uint32_t inicio, uint32_t duracao,
                           int adc, bool modoLed) {
  return (!modoLed && !adcValido(adc)) || uint32_t(agora - inicio) >= duracao;
}

inline bool saidaBomba(bool habilitado, bool manual, EstadoTerra estado) {
  return habilitado && (manual || estado == EstadoTerra::IRRIGANDO);
}

// Indice de classificacao: 0=seco, 50=limite, 100=umido.
// Este indice codifica a regra ADC, sem estimar agua volumetrica no solo.
inline int percentualUmidade(int adc) {
  if (!adcValido(adc)) return -1;
  if (adc < LIMIAR_ADC_UMIDADE) return 100;
  if (adc > LIMIAR_ADC_UMIDADE) return 0;
  return 50;
}

#ifndef TERRA_HOST_TEST
#include <Arduino.h>
#include "terra_network.h"

ControleTerra controle;
int adcAtual = -1;
int umidadeAtual = -1;
bool bombaLigada = false;
bool manualAtivo = false;
uint32_t inicioManual = 0;
uint32_t duracaoManual = 0;
uint32_t fimManual = 0;
bool pausaManual = false;
uint32_t ultimaLeitura = 0;
uint32_t ultimoLog = 0;
String linha;
bool descartarLinha = false;

const char* nomeEstado() {
  if (manualAtivo) return "MANUAL";
  switch (controle.estado) {
    case EstadoTerra::PARADO: return "PARADO";
    case EstadoTerra::AGUARDANDO: return "AGUARDANDO";
    case EstadoTerra::IRRIGANDO: return "IRRIGANDO";
    case EstadoTerra::ABSORVENDO: return "PAUSA DE ABSORCAO";
    case EstadoTerra::BLOQUEADO: return "BLOQUEADO: conferir sensor/irrigacao";
  }
  return "DESCONHECIDO";
}

void atualizarSaidas() {
  bombaLigada = saidaBomba(HABILITAR_BOMBA, manualAtivo, controle.estado);
  digitalWrite(PINO_LED, bombaLigada ? HIGH : LOW);
  digitalWrite(PINO_BOMBA, !BOMBA_REPRESENTADA_POR_LED && bombaLigada ? HIGH : LOW);
  portENTER_CRITICAL(&redeMux);
  dadosRede.bomba = bombaLigada;
  portEXIT_CRITICAL(&redeMux);
}

void pararTudo() {
  if (manualAtivo) {
    fimManual = millis();
    pausaManual = true;
  }
  manualAtivo = false;
  if (controle.bombaSolicitada() || controle.estado == EstadoTerra::ABSORVENDO) {
    fimManual = controle.bombaSolicitada() ? millis() : controle.desde;
    pausaManual = true;
  }
  controle.parar(millis());
  atualizarSaidas();
}

int lerSensor() {
  // Media aparada: descarta as duas maiores e as duas menores de 16 leituras.
  int valores[16];
  for (int i = 0; i < 16; ++i) valores[i] = analogRead(PINO_SENSOR);
  for (int i = 1; i < 16; ++i) {
    const int valor = valores[i];
    int j = i - 1;
    while (j >= 0 && valores[j] > valor) {
      valores[j + 1] = valores[j];
      --j;
    }
    valores[j + 1] = valor;
  }
  int soma = 0;
  for (int i = 2; i < 14; ++i) soma += valores[i];
  return soma / 12;
}

void imprimirStatus() {
  Serial.printf("ADC=%d | ", adcAtual);
  const char* classificacao = umidadeAtual < 0 ? "LEITURA INVALIDA" :
    adcAtual < LIMIAR_ADC_UMIDADE ? "UMIDO" :
    adcAtual > LIMIAR_ADC_UMIDADE ? "SECO" : "LIMITE";
  Serial.printf("Solo=%s | Limiar ADC=%d | ", classificacao, LIMIAR_ADC_UMIDADE);
  Serial.printf("Estado=%s | Bomba=%s | LED=%s | Ciclos=%u\n",
    nomeEstado(), bombaLigada ? "LIGADA" : "DESLIGADA",
    bombaLigada ? "LIGADO" : "DESLIGADO", unsigned(controle.ciclos));
  const uint32_t decorrido = uint32_t(millis() - inicioManual);
  const uint32_t restante = manualAtivo && decorrido < duracaoManual
    ? duracaoManual - decorrido : 0;
  Serial.printf("TERRA ESTADO {\"bomba\":%s,\"led\":%s,\"modo\":\"%s\",\"restanteMs\":%lu,\"versao\":2,\"gpioLed\":%u}\n",
    bombaLigada ? "true" : "false", bombaLigada ? "true" : "false", nomeEstado(),
    static_cast<unsigned long>(restante), unsigned(PINO_LED));
}

void ajuda() {
  Serial.println("\nTERRA | Comandos, um por linha:");
  Serial.println("auto   : iniciar controle; exige leitura valida");
  Serial.println("parar  : desligar comando e LED imediatamente");
  Serial.println("manual 1..3 : pulso manual por 1 a 3 segundos");
  Serial.println("led    : pulso de 3 segundos; durante um pulso, desliga a bomba/LED");
  Serial.println("status : mostrar leitura e estado");
  Serial.println("ajuda  : mostrar esta lista");
  Serial.println("ADC menor que 3300: UMIDO; maior que 3300: SECO.");
  Serial.println("ADC igual a 3300: LIMITE, sem iniciar uma nova rega.");
  Serial.println("Com bomba habilitada, o automatico aguarda leitura e previsao validas.");
}

void processarComando() {
  linha.trim();
  linha.toLowerCase();
  if (linha == "parar") {
    pararTudo();
    Serial.println("TERRA PARADA");
  } else if (linha == "led" && bombaLigada) {
    pararTudo();
    Serial.println("TERRA PARADA");
  } else if (linha.startsWith("manual ") || linha == "led") {
    if (linha == "led") linha = "manual 3";
    const uint32_t agora = millis();
    const bool duracaoValida = linha.length() == 8 && linha[7] >= '1' && linha[7] <= '3';
    const char* motivo = duracaoValida
      ? bloqueioManual(controle.estado, manualAtivo, HABILITAR_BOMBA, adcAtual,
                       pausaManual, uint32_t(agora - fimManual), BOMBA_REPRESENTADA_POR_LED)
      : "DURACAO_INVALIDA";
    if (motivo) {
      Serial.printf("TERRA MANUAL REJEITADO: %s\n", motivo);
    } else {
      controle.parar(agora);
      inicioManual = agora;
      duracaoManual = uint32_t(linha[7] - '0') * 1000;
      manualAtivo = true;
      atualizarSaidas();
      Serial.println("TERRA MANUAL INICIADO");
    }

  } else if (linha == "auto") {
    pararTudo();
    adcAtual = lerSensor();
    if (!adcValido(adcAtual)) {
      Serial.println("TERRA AUTO REJEITADO");
    } else {
      umidadeAtual = percentualUmidade(adcAtual);
      controle.iniciar(millis());
      if (pausaManual && uint32_t(millis() - fimManual) < PAUSA_ABSORCAO_MS) {
        controle.estado = EstadoTerra::ABSORVENDO;
        controle.desde = fimManual;
      }
      Serial.println("TERRA AUTO");
      Serial.println("Controle automatico iniciado.");
    }
  } else if (linha == "status") {
    // O estado atualizado e emitido ao final do comando.
  } else if (linha == "ajuda") {
    ajuda();
  } else if (linha.length()) {
    Serial.println("Comando desconhecido. Envie ajuda.");
  }
  imprimirStatus();
  linha = "";
}

void lerComandos() {
  // Limita trabalho por volta: o temporizador da bomba continua sendo verificado.
  for (int i = 0; i < 64 && Serial.available(); ++i) {
    const char caractere = char(Serial.read());
    if (caractere == '\r') continue;
    if (caractere == '\n') {
      if (!descartarLinha) processarComando();
      linha = "";
      descartarLinha = false;
    } else if (!descartarLinha) {
      if (linha.length() < 48) linha += caractere;
      else {
        linha = "";
        descartarLinha = true;
      }
    }
  }
}

void setup() {
  // Saidas de logica ativa em HIGH. O hardware precisa de pull-down externo
  // no gate: o firmware nao controla a fase de boot/reset do ESP32.
  pinMode(PINO_BOMBA, OUTPUT);
  digitalWrite(PINO_BOMBA, LOW);
  pinMode(PINO_LED, OUTPUT);
  digitalWrite(PINO_LED, LOW);
  pinMode(PINO_SENSOR, INPUT);
  analogReadResolution(12);
  analogSetPinAttenuation(PINO_SENSOR, ADC_11db);
  Serial.begin(115200);
  linha.reserve(49);
  adcAtual = lerSensor();
  umidadeAtual = percentualUmidade(adcAtual);
  if (HABILITAR_BOMBA && adcValido(adcAtual)) {
    controle.iniciar(millis());
  } else controle.parar(millis());
  if (WIFI_SSID[0]) xTaskCreate(tarefaRede, "terra-rede", 12288, nullptr, 1, nullptr);
  atualizarSaidas();
  Serial.println("\nTERRA | ESP32 | 34=sensor; 18=bomba/LED");
  Serial.println(BOMBA_REPRESENTADA_POR_LED ? "Bomba representada pelo LED. Pulso manual independente do sensor e clima." :
    "Bomba no GPIO26 com indicador no GPIO18.");
  ajuda();
  imprimirStatus();
}

void loop() {
  lerComandos();
  const uint32_t agora = millis();
  if (uint32_t(agora - ultimaLeitura) >= INTERVALO_LEITURA_MS) {
    ultimaLeitura = agora;
    adcAtual = lerSensor();
    umidadeAtual = percentualUmidade(adcAtual);
  }
  const EstadoTerra anterior = controle.estado;
  const bool manualAnterior = manualAtivo;
  const bool leituraValida = adcValido(adcAtual) && umidadeAtual >= 0;
  if (manualAtivo && fimPulsoManual(agora, inicioManual, duracaoManual, adcAtual, BOMBA_REPRESENTADA_POR_LED)) {
    pararTudo();
    Serial.println("TERRA MANUAL ENCERRADO");
  }
  const DadosRede rede = copiarRede();
  controle.atualizar(agora, umidadeAtual, leituraValida, climaFavoravel(rede, agora));
  atualizarSaidas();
  portENTER_CRITICAL(&redeMux);
  dadosRede.solo = leituraValida ? umidadeAtual : -1;
  portEXIT_CRITICAL(&redeMux);
  if (controle.estado != anterior || manualAtivo != manualAnterior) imprimirStatus();
  if (uint32_t(agora - ultimoLog) >= INTERVALO_LOG_MS) {
    ultimoLog = agora;
    imprimirStatus();
  }
  delay(1);
}
#endif
