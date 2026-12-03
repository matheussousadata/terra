let port;
let reader;
let busy = false;
let ready = false;
let message = 'Feche a Arduino IDE e o Monitor Serial antes de conectar o ESP32.';
let pending;
let bootTimer;
let statusTimer;
let handshakeTimer;
let lastStatus = '';
let duration = '1';

function clearPending() {
  if (pending) clearTimeout(pending.timeout);
  pending = undefined;
}

function show(text = message) {
  message = text;
  const status = document.querySelector('#pump-status');
  if (!status) return;
  status.textContent = message;
  const connected = Boolean(port?.writable);
  document.querySelector('#pump-connect').disabled = busy || connected || !navigator.serial;
  document.querySelector('#pump-disconnect').disabled = !connected || busy;
  document.querySelector('#pump-check').disabled = !connected || busy;
  document.querySelector('#pump-device-status').textContent = lastStatus;
  document.querySelectorAll('[data-pump-command],#pump-duration').forEach(button => {
    const stopping = button.dataset.pumpCommand === 'parar';
    button.disabled = !connected || busy || (!stopping && (!ready || Boolean(pending)));
  });
  document.querySelector('#pump-duration').value = duration;
}

function acknowledge(line) {
  if (line.startsWith('ADC=')) {
    lastStatus = line;
    if (!ready) {
      ready = true;
      clearTimeout(handshakeTimer);
      show('Conexão confirmada com o firmware Terra em 115200 baud.');
    } else show();
    return;
  }
  const states = {
    'TERRA MANUAL INICIADO': 'Pulso confirmado pelo ESP32. O timer local fará o desligamento.',
    'TERRA MANUAL ENCERRADO': 'Pulso encerrado pelo ESP32.',
    'TERRA MANUAL REJEITADO': 'O firmware antigo recusou o pulso. Confira o estado abaixo e grave a revisão com controle manual por timer.',
    'TERRA PARADA': 'Bomba desligada e automação pausada.',
    'TERRA AUTO': 'Automação retomada. A bomba aguarda leitura e previsão válidas.',
    'TERRA AUTO REJEITADO': 'O ESP32 precisa de uma leitura válida do sensor.'
  };
  if (line.startsWith('TERRA MANUAL REJEITADO: ')) {
    const reasons = {
      SAIDA_DESABILITADA: 'Grave o firmware atualizado com a saída da bomba habilitada.',
      SENSOR_INVALIDO: 'Leitura inválida. Confira o sensor no GPIO34.',
      BOMBA_EM_USO: 'A bomba já está em uso. Use Parar para interromper.',
      CONTROLE_BLOQUEADO: 'Controle bloqueado após falha ou tentativas de rega. Confira o dispositivo e use Retomar automático.',
      PAUSA_ABSORCAO: 'Aguarde a pausa de 30 segundos para absorção antes de outro pulso.',
      DURACAO_INVALIDA: 'Selecione uma duração de 1, 2 ou 3 segundos.'
    };
    clearPending();
    show(reasons[line.slice('TERRA MANUAL REJEITADO: '.length)] || line);
    return;
  }
  if (!states[line]) return;
  if (pending && line.startsWith(pending.prefix)) clearPending();
  show(states[line]);
}

function clearConnectionTimers() {
  clearTimeout(bootTimer);
  clearInterval(statusTimer);
  clearTimeout(handshakeTimer);
}

async function readReplies(serialPort) {
  let buffer = '';
  const decoder = new TextDecoder();
  const currentReader = serialPort.readable.getReader();
  reader = currentReader;
  try {
    while (true) {
      const { value, done } = await currentReader.read();
      if (done) break;
      const lines = (buffer + decoder.decode(value, { stream: true })).split('\n');
      buffer = lines.pop().slice(-512);
      lines.forEach(line => acknowledge(line.trim()));
    }
  } catch {
    // Uma desconexão USB também encerra a leitura.
  } finally {
    currentReader.releaseLock();
    if (reader === currentReader) reader = undefined;
    if (port === serialPort) {
      clearConnectionTimers();
      clearPending();
      port = undefined;
      ready = false;
      lastStatus = '';
      try { await serialPort.close(); } catch { /* O dispositivo pode já ter fechado. */ }
      show('USB desconectado. O ESP32 mantém o timer local de qualquer pulso iniciado.');
    }
  }
}

async function writeLine(command) {
  if (!port?.writable) throw new Error('Porta desconectada');
  const writer = port.writable.getWriter();
  try {
    await writer.write(new TextEncoder().encode(command + '\n'));
  } finally {
    writer.releaseLock();
  }
}

async function checkStatus() {
  try { await writeLine('status'); } catch {
    show('A comunicação USB falhou. Desconecte e conecte novamente pelo painel.');
  }
}

async function connect() {
  if (busy || port) return;
  busy = true;
  ready = false;
  lastStatus = '';
  show('Selecione a porta COM3 do ESP32.');
  try {
    const selected = await navigator.serial.requestPort();
    await selected.open({ baudRate: 115200 });
    port = selected;
    show('Porta aberta. Aguardando a inicialização e a resposta do ESP32…');
    void readReplies(selected);
    bootTimer = setTimeout(() => {
      void checkStatus();
      statusTimer = setInterval(() => { void checkStatus(); }, 2000);
    }, 1800);
    handshakeTimer = setTimeout(() => {
      if (!ready) show('Porta aberta sem resposta do firmware Terra. Confira a placa selecionada e pressione EN/RESET uma vez.');
    }, 9000);
  } catch (error) {
    const errors = {
      NotFoundError: 'Seleção cancelada. Clique em Conectar ESP32 e escolha a COM3.',
      NetworkError: 'A COM3 está ocupada ou indisponível. Feche a Arduino IDE inteira e outras abas conectadas ao ESP32. Retire e recoloque o USB, depois tente novamente.',
      InvalidStateError: 'Esta porta já está aberta. Feche outras abas do Terra e reconecte o dispositivo.',
      SecurityError: 'O navegador bloqueou a porta. Abra o Terra diretamente em uma aba do Chrome ou Edge e autorize o acesso ao USB.',
      NotAllowedError: 'Acesso à porta negado. Autorize a conexão na janela do navegador e confira as permissões do Windows.'
    };
    show(errors[error.name] || 'Não foi possível abrir a COM3. Feche programas que usam a porta e reconecte o USB. Detalhe: ' + error.name);
  } finally {
    busy = false;
    show();
  }
}

async function disconnect() {
  if (!port || busy) return;
  busy = true;
  show('Liberando a porta USB…');
  clearConnectionTimers();
  clearPending();
  try {
    // Cancela o stream para liberar o reader e permitir fechar a porta.
    await reader?.cancel();
  } finally {
    busy = false;
    show();
  }
}

async function send(command, prefix) {
  const stopping = command === 'parar';
  if (!port?.writable || busy || (!stopping && (!ready || pending))) return;
  clearPending();
  pending = { prefix, timeout: setTimeout(() => {
    pending = undefined;
    show('O ESP32 não confirmou o comando. Consulte o estado ou reconecte a porta.');
  }, 3500) };
  show('Aguardando confirmação do ESP32…');
  try {
    await writeLine(command);
  } catch {
    clearPending();
    show('Falha ao enviar o comando. Reconecte o ESP32 pelo painel.');
  }
}

export function pumpControls() {
  return '<section class="panel"><h2>Controle da bomba</h2>' +
    '<p class="sub">Conecte o cabo USB neste computador e feche a Arduino IDE para liberar a COM3.</p>' +
    '<div class="form-stack"><div class="form-row">' +
    '<label for="pump-duration">Duração do pulso<select id="pump-duration"><option value="1">1 segundo</option>' +
    '<option value="2">2 segundos</option><option value="3">3 segundos</option></select></label></div>' +
    '<div class="header-actions pump-actions" style="flex-wrap:wrap">' +
    '<button type="button" id="pump-connect" class="button">Conectar ESP32 por USB</button>' +
    '<button type="button" id="pump-disconnect" class="button">Desconectar USB</button>' +
    '<button type="button" id="pump-check" class="button">Consultar estado</button>' +
    '<button type="button" data-pump-command="manual" class="button primary">Ligar bomba</button>' +
    '<button type="button" data-pump-command="parar" class="button">Parar</button>' +
    '<button type="button" data-pump-command="auto" class="button">Retomar automático</button></div>' +
    '<p class="sub" id="pump-status" role="status"></p>' +
    '<p class="sub" id="pump-device-status" style="overflow-wrap:anywhere"></p></div></section>';
}

export function bindPumpControls(root) {
  root.querySelector('#pump-connect').addEventListener('click', connect);
  root.querySelector('#pump-disconnect').addEventListener('click', disconnect);
  root.querySelector('#pump-check').addEventListener('click', checkStatus);
  root.querySelector('#pump-duration').addEventListener('change', event => { duration = event.target.value; });
  root.querySelectorAll('[data-pump-command]').forEach(button => {
    button.addEventListener('click', () => {
      const command = button.dataset.pumpCommand;
      if (command === 'manual') {
        if (['1', '2', '3'].includes(duration)) void send('manual ' + duration, 'TERRA MANUAL');
      } else if (command === 'parar') void send('parar', 'TERRA PARADA');
      else if (command === 'auto') void send('auto', 'TERRA AUTO');
    });
  });
  show(navigator.serial ? message : 'Use Chrome ou Edge no computador com o ESP32 conectado por USB.');
}
