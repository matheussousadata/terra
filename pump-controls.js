let port;
let reader;
let busy = false;
let message = 'Conecte o ESP32 pelo cabo USB para usar os controles.';
let pending;

function show(text = message) {
  message = text;
  const status = document.querySelector('#pump-status');
  if (!status) return;
  status.textContent = message;
  const connected = Boolean(port?.writable);
  document.querySelector('#pump-connect').disabled = busy || connected || !navigator.serial;
  document.querySelectorAll('[data-pump-command],#pump-duration').forEach(button => {
    button.disabled = !connected || busy || Boolean(pending);
  });
}

function acknowledge(line) {
  if (!line.startsWith('TERRA ')) return;
  const states = {
    'TERRA MANUAL INICIADO': 'Pulso iniciado. O ESP32 fará o desligamento pelo timer.',
    'TERRA MANUAL ENCERRADO': 'Pulso encerrado pelo ESP32.',
    'TERRA MANUAL REJEITADO': 'O ESP32 bloqueou o pulso. Confira a calibração, a pausa e a habilitação da saída.',
    'TERRA PARADA': 'Bomba desligada e automação pausada.',
    'TERRA AUTO': 'Automação retomada. A bomba aguarda leitura e previsão válidas.',
    'TERRA AUTO REJEITADO': 'O ESP32 precisa de uma leitura válida e calibrada.'
  };
  if (!states[line]) return;
  if (pending && line.startsWith(pending.prefix)) {
    clearTimeout(pending.timeout);
    pending = undefined;
  }
  show(states[line]);
}

async function readReplies(serialPort) {
  let buffer = '';
  const decoder = new TextDecoder();
  try {
    reader = serialPort.readable.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const lines = (buffer + decoder.decode(value, { stream: true })).split('\n');
      buffer = lines.pop().slice(-512);
      lines.forEach(line => acknowledge(line.trim()));
    }
  } catch {
    // O cabo pode ter sido removido durante a leitura.
  } finally {
    reader?.releaseLock();
    reader = undefined;
    if (port === serialPort) {
      port = undefined;
      if (pending) clearTimeout(pending.timeout);
      pending = undefined;
      try { await serialPort.close(); } catch { /* porta já fechada */ }
      show('ESP32 desconectado. O timer local encerra qualquer pulso em andamento.');
    }
  }
}

async function connect() {
  busy = true;
  show('Selecione a porta USB do ESP32.');
  try {
    const selected = await navigator.serial.requestPort();
    await selected.open({ baudRate: 115200 });
    port = selected;
    show('ESP32 conectado. Selecione a duração do pulso.');
    void readReplies(selected);
  } catch (error) {
    show(error.name === 'NotFoundError' ? 'Seleção de porta cancelada.' :
      'Falha ao abrir a porta. Feche o Monitor Serial e confira o cabo USB.');
  } finally {
    busy = false;
    show();
  }
}

async function send(command, prefix) {
  if (!port?.writable || pending) return;
  const writer = port.writable.getWriter();
  pending = { prefix, timeout: setTimeout(() => {
    pending = undefined;
    show('Sem confirmação do ESP32. Confira o dispositivo e o firmware.');
  }, 2500) };
  show('Aguardando confirmação do ESP32…');
  try {
    await writer.write(new TextEncoder().encode(command + '\n'));
  } catch {
    if (pending) clearTimeout(pending.timeout);
    pending = undefined;
    show('Falha ao enviar o comando ao ESP32.');
  } finally {
    writer.releaseLock();
  }
}

export function pumpControls() {
  return '<section class="panel"><h2>Controle da bomba</h2>' +
    '<p class="sub">Comandos locais pelo cabo USB. O timer é executado no ESP32.</p>' +
    '<div class="form-stack"><div class="form-row">' +
    '<label for="pump-duration">Duração do pulso<select id="pump-duration"><option value="1">1 segundo</option>' +
    '<option value="2">2 segundos</option><option value="3">3 segundos</option></select></label></div>' +
    '<div class="header-actions pump-actions"><button type="button" id="pump-connect" class="button">Conectar ESP32 por USB</button>' +
    '<button type="button" data-pump-command="manual" class="button primary">Ligar bomba</button>' +
    '<button type="button" data-pump-command="parar" class="button">Parar</button>' +
    '<button type="button" data-pump-command="auto" class="button">Retomar automático</button></div>' +
    '<p class="sub" id="pump-status" role="status"></p></div></section>';
}

export function bindPumpControls(root) {
  root.querySelector('#pump-connect').addEventListener('click', connect);
  root.querySelectorAll('[data-pump-command]').forEach(button => {
    button.addEventListener('click', () => {
      const command = button.dataset.pumpCommand;
      if (command === 'manual') {
        const seconds = root.querySelector('#pump-duration').value;
        if (['1', '2', '3'].includes(seconds)) void send('manual ' + seconds, 'TERRA MANUAL');
      } else if (command === 'parar') void send('parar', 'TERRA PARADA');
      else if (command === 'auto') void send('auto', 'TERRA AUTO');
    });
  });
  show(navigator.serial ? message : 'Use Chrome ou Edge no computador para conectar o ESP32 por USB.');
}
