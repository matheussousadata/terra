#pragma once
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <time.h>
#if __has_include("terra_config.h")
#include "terra_config.h"
#else
#include "terra_config.example.h"
#endif
#include "terra_ca.h"

constexpr uint32_t CLIMA_VALIDO_MS = 20 * 60000UL;
constexpr uint32_t INTERVALO_CLIMA_MS = 5 * 60000UL;
constexpr uint32_t INTERVALO_IA_MS = 2 * 3600000UL;
constexpr uint32_t INTERVALO_ENVIO_MS = 30000UL;

struct DadosRede {
  int solo = -1;
  bool bomba = false;
  bool chuva = true;
  bool previsao = false;
  uint32_t verificada = 0;
};
portMUX_TYPE redeMux = portMUX_INITIALIZER_UNLOCKED;
DadosRede dadosRede;

DadosRede copiarRede() {
  portENTER_CRITICAL(&redeMux);
  const DadosRede copia = dadosRede;
  portEXIT_CRITICAL(&redeMux);
  return copia;
}

bool climaFavoravel(const DadosRede& dados, uint32_t agora) {
  return dados.previsao && !dados.chuva && uint32_t(agora - dados.verificada) < CLIMA_VALIDO_MS;
}

bool pedirJson(const String& url, const String* corpo, JsonDocument& resposta,
               const String& sessao = "", bool supabase = false) {
  WiFiClientSecure cliente;
  cliente.setCACert(TERRA_CA_CERTS);
  cliente.setHandshakeTimeout(5);
  HTTPClient http;
  http.setConnectTimeout(5000);
  http.setTimeout(22000);
  if (!http.begin(cliente, url)) return false;
  if (supabase) http.addHeader("apikey", SUPABASE_PUBLIC_KEY);
  if (sessao.length()) http.addHeader("Authorization", "Bearer " + sessao);
  if (corpo) http.addHeader("Content-Type", "application/json");
  const int codigo = corpo ? http.POST(*corpo) : http.GET();
  bool ok = codigo >= 200 && codigo < 300;
  if (ok && codigo != 201 && codigo != 204) ok = !deserializeJson(resposta, http.getString());
  http.end();
  return ok;
}

String jsonTexto(const JsonDocument& doc) {
  String texto;
  serializeJson(doc, texto);
  return texto;
}

void tarefaRede(void*) {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  uint32_t ultimaConsulta = millis() - INTERVALO_CLIMA_MS;
  uint32_t ultimaIA = millis() - INTERVALO_IA_MS;
  uint32_t ultimoEnvio = millis() - INTERVALO_ENVIO_MS;
  uint32_t ultimaAutenticacao = millis() - 60000UL;
  uint32_t renovarEm = 0;
  String sessao;
  String analisePendente;
  double chance = 0, volume = 0;
  int categoriaAnterior = -1;
  while (true) {
    const uint32_t agora = millis();
    if (WiFi.status() != WL_CONNECTED || time(nullptr) < 1700000000) {
      vTaskDelay(pdMS_TO_TICKS(500));
      continue;
    }
    if (uint32_t(agora - ultimaConsulta) >= INTERVALO_CLIMA_MS) {
      ultimaConsulta = agora;
      JsonDocument previsao;
      const bool consultada = pedirJson(String(TERRA_ORIGIN) + "/api/weather?city=" + CITY_QUERY, nullptr, previsao);
      const int64_t horario = previsao["fetchedAt"].as<int64_t>() / 1000;
      const int64_t idade = int64_t(time(nullptr)) - horario;
      const bool valida = consultada && idade >= -60 && idade <= 1200 &&
                          previsao["peak"].is<double>() && previsao["total"].is<double>();
      if (valida) {
        chance = previsao["peak"].as<double>();
        volume = previsao["total"].as<double>();
      }
      // Uma falha de rede preserva somente a ultima previsao ate o vencimento.
      if (valida) {
        portENTER_CRITICAL(&redeMux);
        dadosRede.previsao = true;
        dadosRede.chuva = chance >= 65 && volume >= 1;
        dadosRede.verificada = millis() - uint32_t(idade > 0 ? idade : 0) * 1000UL;
        portEXIT_CRITICAL(&redeMux);
      }
    }
    const DadosRede dados = copiarRede();
    const int categoria = (dados.solo < UMIDADE_LIGAR ? 1 : 0) + (dados.chuva ? 2 : 0);
    const uint32_t desdeIA = agora - ultimaIA;
    const bool novaAnalise = desdeIA >= INTERVALO_IA_MS ||
                            (categoria != categoriaAnterior && desdeIA >= 15 * 60000UL);
    if (dados.solo >= 0 && dados.previsao && uint32_t(millis() - dados.verificada) < CLIMA_VALIDO_MS &&
        novaAnalise) {
      ultimaIA = agora;
      categoriaAnterior = categoria;
      JsonDocument entrada, saida;
      entrada["soil"] = dados.solo;
      entrada["threshold"] = UMIDADE_LIGAR;
      entrada["peak"] = chance;
      entrada["total"] = volume;
      const String corpo = jsonTexto(entrada);
      if (pedirJson(String(TERRA_ORIGIN) + "/api/analysis", &corpo, saida)) {
        analisePendente = saida["summary"].as<String>();
      }
    }
    if (STATION_EMAIL[0] && STATION_PASSWORD[0] && SUPABASE_PUBLIC_KEY[0] &&
        (sessao.isEmpty() || int32_t(agora - renovarEm) >= 0) &&
        uint32_t(agora - ultimaAutenticacao) >= 60000UL) {
      ultimaAutenticacao = agora;
      JsonDocument entrada, saida;
      entrada["email"] = STATION_EMAIL;
      entrada["password"] = STATION_PASSWORD;
      const String corpo = jsonTexto(entrada);
      if (pedirJson(String(SUPABASE_ORIGIN) + "/auth/v1/token?grant_type=password", &corpo, saida, "", true)) {
        sessao = saida["access_token"].as<String>();
        renovarEm = millis() + 1000UL * max(60, (saida["expires_in"] | 3600) - 90);
      } else sessao = "";
    }
    const DadosRede atual = copiarRede();
    if (atual.solo >= 0 && sessao.length() && uint32_t(agora - ultimoEnvio) >= INTERVALO_ENVIO_MS) {
      ultimoEnvio = agora;
      JsonDocument entrada, saida;
      entrada["device_id"] = STATION_ID;
      entrada["soil_pct"] = atual.solo;
      entrada["pump_on"] = atual.bomba;
      if (analisePendente.length()) entrada["ai_summary"] = analisePendente;
      const String corpo = jsonTexto(entrada);
      if (pedirJson(String(SUPABASE_ORIGIN) + "/rest/v1/terra_readings", &corpo, saida, sessao, true)) {
        analisePendente = "";
      }
    }
    vTaskDelay(pdMS_TO_TICKS(200));
  }
}


