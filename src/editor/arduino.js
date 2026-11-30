// Placas (Arduino Uno y ESP32-S3 Super Mini): tabla de pines, revisión de conexiones y generación del sketch.
// La configuración sale de lo que está conectado a cada pin; el usuario puede ajustarla a mano.
import { UNO_DIGITAL, UNO_ANALOG, ESP32_GPIO, definition, fold, servoAngles, lcdLines, displayCols } from './catalog.js';
import { nets, netOf, members, keyOf } from './project.js';
import { formatOhms } from './calc.js';

// Los modos con `auto` solo los pone la deducción automática (servo, ultrasónico, pantalla I2C):
// necesitan saber qué componente tienen conectado, así que no se eligen a mano.
export const PIN_MODES = [
  { id: 'auto', label: 'Automático' },
  { id: 'none', label: 'Sin usar' },
  { id: 'input', label: 'Entrada' },
  { id: 'input_pullup', label: 'Entrada con pull-up' },
  { id: 'output', label: 'Salida' },
  { id: 'analog', label: 'Entrada analógica' },
  { id: 'distance', label: 'Distancia (Echo)', auto: true },
  { id: 'trig', label: 'Disparo (Trig)', auto: true },
  { id: 'servo', label: 'Servo', auto: true },
  { id: 'i2c', label: 'Bus I2C', auto: true },
  { id: 'uart', label: 'Serie (UART)', auto: true },
];

export const CONDITIONS = [
  { id: 'activa', label: 'está activa', analog: false },
  { id: 'inactiva', label: 'está inactiva', analog: false },
  { id: 'mayor', label: 'es mayor que', analog: true },
  { id: 'menor', label: 'es menor que', analog: true },
];

export const ACTIONS = [
  { id: 'encender', label: 'encender' },
  { id: 'apagar', label: 'apagar' },
  { id: 'seguir', label: 'que siga a la condición' },
  { id: 'angulo', label: 'mover según la lectura', servo: true },
];

/** Entradas que dan un número en lugar de activa o inactiva, con su rango. */
export const RANGES = {
  analog: { min: 0, max: 1023, start: 512 },
  distance: { min: 2, max: 400, start: 20, unit: 'cm' },
};

export const isInput = (mode) => ['input', 'input_pullup', 'analog', 'distance'].includes(mode);
export const isOutput = (mode) => mode === 'output' || mode === 'servo';
export const isMeasured = (mode) => Boolean(RANGES[mode]);

const PWM = new Set(['D3', 'D5', 'D6', 'D9', 'D10', 'D11']);

/** Datos fijos de cada pin del Arduino Uno. */
export const UNO_PINS = [
  ...UNO_DIGITAL.map((id, number) => ({
    id,
    code: String(number),
    analog: false,
    notes: [
      id === 'D0' ? 'RX del puerto serie' : '',
      id === 'D1' ? 'TX del puerto serie' : '',
      id === 'D2' || id === 'D3' ? 'interrupción' : '',
      PWM.has(id) ? 'PWM' : '',
      id === 'D13' ? 'LED integrado' : '',
    ].filter(Boolean),
  })),
  ...UNO_ANALOG.map((id) => ({
    id,
    code: id,
    analog: true,
    notes: ['analógico', id === 'A4' ? 'SDA' : '', id === 'A5' ? 'SCL' : ''].filter(Boolean),
  })),
];

/** Datos fijos de cada pin de la ESP32-S3 Super Mini. El número es el GPIO. */
export const ESP32_PINS = ESP32_GPIO.map((id) => {
  const n = Number(id.slice(1));
  return {
    id,
    code: String(n),
    analog: n <= 10,
    notes: [
      n <= 10 ? 'analógico' : 'sin analógico con WiFi (ADC2)',
      n === 8 ? 'SDA sugerido' : '', n === 9 ? 'SCL sugerido' : '',
      n === 3 ? 'strapping: no lo uses como entrada' : '',
    ].filter(Boolean),
  };
});

/**
 * Lo que cambia entre placas. `i2c` fijo (Uno: A4 y A5) o null si el bus va en cualquier pin (ESP32).
 * `serial`: pines del puerto serie de carga. `volts`: tensión de sus pines.
 */
export const BOARDS = {
  uno: { name: 'Arduino Uno', volts: 5, pins: UNO_PINS, i2c: { sda: 'A4', scl: 'A5' }, serial: ['D0', 'D1'], analogText: 'A0 a A5' },
  esp32s3: { name: 'ESP32-S3 Super Mini', volts: 3.3, pins: ESP32_PINS, i2c: null, serial: [], analogText: 'G1 a G10', esp32: true },
};

/** Datos de la placa de un componente. */
export const boardSpec = (board) => BOARDS[definition(board.type).board];

// Puertos de módulos con librería o protocolo propio: modo del pin, nombre sugerido y motivo.
const SPECIAL = {
  servo: { mode: 'servo', name: (c) => c.label, reason: (c) => `mueve el servo ${c.label}` },
  trig: { mode: 'trig', name: (c) => `${c.label} Trig`, reason: (c) => `manda el pulso Trig de ${c.label}` },
  echo: { mode: 'distance', name: (c) => `${c.label} distancia`, reason: (c) => `mide el eco de ${c.label} (distancia en cm)` },
  sda: { mode: 'i2c', name: (c) => `${c.label} SDA`, reason: (c) => `SDA de ${c.label}, bus I2C` },
  scl: { mode: 'i2c', name: (c) => `${c.label} SCL`, reason: (c) => `SCL de ${c.label}, bus I2C` },
  'uart-tx': { mode: 'uart', name: (c) => `${c.label} RX`, reason: (c) => `recibe lo que transmite ${c.label} (su TX)` },
  'uart-rx': { mode: 'uart', name: (c) => `${c.label} TX`, reason: (c) => `transmite al RX de ${c.label}` },
};

/**
 * Deduce el modo de un pin a partir de lo que tiene conectado.
 * Devuelve { mode, active, component, reason, issue? } o { mode: null } si no hay nada.
 */
export function inferPin(project, board, pinId, groups = nets(project, 'elec')) {
  const self = keyOf({ c: board.id, p: pinId });
  const others = members(project, netOf(groups, { c: board.id, p: pinId }))
    .filter(({ component, port }) => keyOf({ c: component.id, p: port.id }) !== self);
  const find = (fn) => others.find(fn);

  const special = find(({ port }) => SPECIAL[port.io]);
  if (special) {
    const { mode, name, reason } = SPECIAL[special.port.io];
    const fixed = boardSpec(board).i2c;
    const wrong = fixed && fixed[special.port.io] && fixed[special.port.io] !== pinId;
    return { mode, active: 'HIGH', component: special.component, port: special.port, name: name(special.component),
      reason: reason(special.component), ...(wrong ? { issue: 'i2c-pin' } : {}) };
  }
  const drive = find(({ port }) => port.io === 'drive');
  if (drive) return { mode: 'output', active: 'HIGH', component: drive.component, reason: `mueve ${drive.port.label} de ${drive.component.label}` };
  const signal = find(({ port }) => port.io === 'signal');
  if (signal) {
    // Colector abierto (INT del teclado): la señal solo baja, así que el pin usa su pull-up interno.
    return { mode: signal.port.openDrain ? 'input_pullup' : 'input', active: signal.port.activeLow ? 'LOW' : 'HIGH',
      component: signal.component, reason: `recibe ${signal.port.label} de ${signal.component.label}` };
  }
  const analog = find(({ port }) => port.io === 'analog');
  if (analog) return { mode: 'analog', active: 'HIGH', component: analog.component, reason: `lee el ${analog.port.label} de ${analog.component.label}` };

  // Resistencias conectadas al pin: qué hay del otro lado de cada una.
  const resistors = others.filter(({ port }) => port.passive === 'r').map((item) => ({
    ...item,
    far: members(project, netOf(groups, { c: item.component.id, p: item.port.pair })),
    ohms: Number(item.component.config.ohms),
  }));
  const pullDown = resistors.find((r) => r.far.some(({ port }) => port.role === 'gnd'));
  const pullUp = resistors.find((r) => r.far.some(({ port }) => port.role === 'supply+' && port.domain === '5v'));
  const ledVia = resistors.find((r) => r.far.some(({ port }) => port.io === 'drive'));
  const pull = pullDown ?? pullUp;
  const pullInfo = pull ? { pull: { component: pull.component, ohms: pull.ohms, to: pullDown ? 'GND' : '5V' } } : {};

  const contact = find(({ port }) => port.domain === 'libre' && port.pair && !port.passive);
  if (contact) {
    const far = members(project, netOf(groups, { c: contact.component.id, p: contact.port.pair }));
    const base = { component: contact.component, ...pullInfo };
    const name = contact.component.label;
    if (far.some(({ port }) => port.domain === '24v')) {
      return { ...base, mode: 'input_pullup', active: 'LOW', reason: `contacto de ${name}`, issue: 'contacto-24v' };
    }
    if (far.some(({ port }) => port.role === 'gnd')) {
      if (pullUp) return { ...base, mode: 'input', active: 'LOW', reason: `contacto de ${name} a GND, pull-up ${pullUp.component.label} de ${formatOhms(pullUp.ohms)}` };
      return { ...base, mode: 'input_pullup', active: 'LOW', reason: `contacto de ${name} a GND` };
    }
    if (far.some(({ port }) => port.role === 'supply+')) {
      if (pullDown) return { ...base, mode: 'input', active: 'HIGH', reason: `contacto de ${name} a 5V, pull-down ${pullDown.component.label} de ${formatOhms(pullDown.ohms)}` };
      return { ...base, mode: 'input', active: 'HIGH', reason: `contacto de ${name} a 5V`, issue: 'pull-down' };
    }
    return { ...base, mode: 'input_pullup', active: 'LOW', reason: `contacto de ${name}`, issue: 'contacto-sin-retorno' };
  }
  if (ledVia) {
    const led = ledVia.far.find(({ port }) => port.io === 'drive');
    return { mode: 'output', active: 'HIGH', component: led.component, reason: `mueve ${led.component.label} a través de ${ledVia.component.label}` };
  }
  if (pull) {
    return { mode: 'input', active: pullDown ? 'HIGH' : 'LOW', component: pull.component, reason: `solo tiene ${pull.component.label} a ${pullInfo.pull.to}, sin señal`, issue: 'entrada-sin-senal', ...pullInfo };
  }
  return { mode: null };
}

/** Tabla completa de pines de una placa, con lo deducido y lo configurado a mano. */
export function pinRows(project, board) {
  const groups = nets(project, 'elec');
  return boardSpec(board).pins.map((pin) => {
    const manual = board.config.pins?.[pin.id] ?? {};
    const inferred = inferPin(project, board, pin.id, groups);
    const mode = manual.mode && manual.mode !== 'auto' ? manual.mode : inferred.mode ?? 'none';
    const active = manual.active || (mode === 'input_pullup' ? 'LOW' : inferred.mode === mode ? inferred.active : 'HIGH');
    const name = (manual.name || inferred.name || inferred.component?.label || pin.id).trim();
    return { ...pin, manual, inferred, mode, active, name };
  });
}

export function boards(project) {
  return project.components.filter((c) => BOARDS[definition(c.type).board]);
}

/**
 * Módulos colgados de los pines I2C o serie de una placa. Un pin del bus I2C suele tener varios
 * módulos (pantalla, reloj, teclado), así que se recorre toda la red y no solo el componente deducido.
 */
export function busModules(project, board, rows, kind = 'i2c', groups = nets(project, 'elec')) {
  const ios = kind === 'i2c' ? ['sda', 'scl'] : ['uart-tx', 'uart-rx'];
  const found = new Map();
  for (const row of rows.filter((r) => r.mode === kind)) {
    for (const { component, port } of members(project, netOf(groups, { c: board.id, p: row.id }))) {
      if (ios.includes(port.io)) found.set(component.id, component);
    }
  }
  return [...found.values()];
}

/** Pantallas (LCD y OLED) conectadas al bus I2C de una placa. */
export function displaysOf(project, board, rows, groups) {
  return busModules(project, board, rows, 'i2c', groups).filter((c) => definition(c.type).lcd || definition(c.type).oled);
}

/** Pantallas LCD de 16×2 de una placa (el sketch del Uno usa LiquidCrystal_I2C). */
export const lcdsOf = (project, board, rows, groups) => displaysOf(project, board, rows, groups).filter((c) => c.type === 'lcd-i2c');

// Datos que una pantalla puede mostrar además de los pines, y el módulo que los da.
export const TOKENS = {
  HORA: { width: 8, sample: '12:00:00', needs: 'reloj DS3231' },
  FECHA: { width: 10, sample: '26/11/2026', needs: 'reloj DS3231' },
  HUELLA: { width: 3, sample: '7', needs: 'lector de huella' },
  TECLA: { width: 1, sample: '#', needs: 'teclado' },
};

/** Datos disponibles en las pantallas de una placa, según los módulos que tiene conectados. */
export function tokensOf(project, board, rows, groups) {
  const set = new Set();
  for (const c of busModules(project, board, rows, 'i2c', groups)) {
    const def = definition(c.type);
    if (def.rtc) set.add('HORA').add('FECHA');
    if (def.keypad) set.add('TECLA');
  }
  if (busModules(project, board, rows, 'uart', groups).some((c) => definition(c.type).fingerprint)) set.add('HUELLA');
  return set;
}

/** Revisión específica del Arduino. Cada hallazgo es verificable con la tabla de pines. */
export function reviewArduino(project) {
  const findings = [];
  const groups = nets(project, 'elec');
  for (const board of boards(project)) {
    const spec = boardSpec(board);
    const rows = pinRows(project, board);
    const at = (text) => `${board.label}, ${text}`;
    for (const row of rows) {
      if (row.mode === 'none') continue;
      if (spec.serial.includes(row.id)) {
        findings.push({ level: 'aviso', code: 'pin-serial', where: [board.id],
          text: at(`${row.id}: es el puerto serie. Mientras lo uses, cargar el programa por USB puede fallar y no tendrás Serial para depurar.`) });
      }
      if (row.mode === 'analog' && !row.analog) {
        findings.push({ level: 'error', code: 'analogica-sin-adc', where: [board.id],
          text: at(`${row.id}: solo ${spec.analogText} leen valores analógicos${spec.esp32 ? ' (los demás usan el ADC2, que no funciona con el WiFi encendido)' : ''}. Mueve ${row.name} a uno de esos pines.`) });
      }
      const inferred = row.inferred;
      if (inferred.mode && row.manual.mode && row.manual.mode !== 'auto' && isInput(row.manual.mode) !== isInput(inferred.mode)) {
        findings.push({ level: 'error', code: 'modo-contradice', where: [board.id, inferred.component.id],
          text: at(`${row.id}: lo configuraste como ${PIN_MODES.find((m) => m.id === row.manual.mode).label.toLowerCase()}, pero ${inferred.reason}. Deja el modo en Automático o cambia la conexión.`) });
      }
      if (inferred.issue === 'contacto-24v') {
        findings.push({ level: 'error', code: 'contacto-24v', where: [board.id, inferred.component.id],
          text: at(`${row.id}: el contacto de ${inferred.component.label} lleva 24 V al pin.`),
          suggest: [{ type: 'optoacoplador', text: 'Si el contacto debe quedarse en el circuito de 24 V, lee su señal con un optoacoplador. Si no, conecta su otro extremo a GND del Arduino.' }] });
      }
      if (inferred.issue === 'pull-down' && (row.manual.mode ?? 'auto') === 'auto') {
        findings.push({ level: 'aviso', code: 'pull-down', where: [board.id, inferred.component.id],
          text: at(`${row.id}: el contacto de ${inferred.component.label} va a 5V. Con el contacto abierto el pin queda al aire y lee valores al azar.`),
          suggest: [{ type: 'resistencia', ohms: 10000, text: `Agrega una resistencia de 10 kΩ entre ${row.id} y GND (pull-down). O más simple: lleva el contacto a GND y usa el pull-up interno.` }] });
      }
      if (inferred.issue === 'contacto-sin-retorno') {
        findings.push({ level: 'aviso', code: 'contacto-sin-retorno', where: [board.id, inferred.component.id],
          text: at(`${row.id}: el otro extremo del contacto de ${inferred.component.label} no está conectado. Llévalo a GND.`) });
      }
      if (inferred.issue === 'entrada-sin-senal') {
        findings.push({ level: 'aviso', code: 'entrada-sin-senal', where: [board.id, inferred.component.id],
          text: at(`${row.id}: ${inferred.reason}. El pin siempre va a leer lo mismo. Conecta también el contacto o sensor que quieres leer.`) });
      }
      if (inferred.issue === 'i2c-pin') {
        findings.push({ level: 'error', code: 'i2c-pin', where: [board.id, inferred.component.id],
          text: at(`${row.id}: ${inferred.port.label} de ${inferred.component.label} debe ir a ${spec.i2c[inferred.port.io]}. En el ${spec.name} el bus I2C solo está en ${spec.i2c.sda} (SDA) y ${spec.i2c.scl} (SCL).`) });
      }
      if (inferred.pull && inferred.pull.ohms < 1000) {
        const kind = inferred.pull.to === 'GND' ? 'down' : 'up';
        findings.push({ level: 'aviso', code: 'pull-baja', where: [board.id, inferred.pull.component.id],
          text: at(`${row.id}: ${inferred.pull.component.label} de ${formatOhms(inferred.pull.ohms)} es muy baja para pull-${kind}: con el contacto cerrado gasta ${Math.round(5000 / inferred.pull.ohms)} mA sin necesidad.`),
          suggest: [{ type: 'resistencia', ohms: 10000, text: `Cambia ${inferred.pull.component.label} por una de 10 kΩ.` }] });
      }
    }

    const pinKeys = new Set(spec.pins.map((pin) => keyOf({ c: board.id, p: pin.id })));
    const reported = new Set();
    for (const pin of spec.pins) {
      const group = netOf(groups, { c: board.id, p: pin.id });
      const shared = [...group].filter((key) => pinKeys.has(key));
      if (shared.length > 1 && !reported.has(shared[0])) {
        reported.add(shared[0]);
        findings.push({ level: 'error', code: 'pines-unidos', where: [board.id],
          text: at(`${shared.map((key) => key.split(':')[1]).join(' y ')} están unidos. Si uno es salida, los dos pines se pueden dañar.`) });
      }
    }

    findings.push(...reviewModules(project, board, rows, groups, at));
    findings.push(...reviewBuses(project, board, rows, groups, at));

    (board.config.rules ?? []).forEach((rule, index) => {
      const problem = ruleProblem(rows, rule);
      if (problem) findings.push({ level: 'aviso', code: 'regla-invalida', where: [board.id], text: at(`regla ${index + 1}: ${problem}`) });
    });
  }
  return findings;
}

/** Reglas de los módulos con protocolo propio: ultrasónico, servos y pantalla. */
function reviewModules(project, board, rows, groups, at) {
  const findings = [];
  // Ultrasónico: necesita Trig y Echo, cada uno en su pin.
  const sonars = new Map();
  for (const row of rows) {
    const c = row.inferred.component;
    if (row.inferred.mode !== 'trig' && row.inferred.mode !== 'distance') continue;
    const entry = sonars.get(c.id) ?? { component: c };
    entry[row.inferred.mode] = row;
    sonars.set(c.id, entry);
  }
  for (const { component, trig, distance } of sonars.values()) {
    if (!trig) {
      findings.push({ level: 'error', code: 'ultrasonico-sin-trig', where: [board.id, component.id],
        text: at(`${distance.id} mide el eco de ${component.label}, pero su Trig no está conectado a un pin. Sin el pulso de Trig el sensor no mide nada.`) });
    }
    if (!distance) {
      findings.push({ level: 'error', code: 'ultrasonico-sin-echo', where: [board.id, component.id],
        text: at(`${trig.id} manda el pulso de ${component.label}, pero su Echo no está conectado a un pin. Conéctalo a otro pin digital para leer la distancia.`) });
    }
  }

  // Módulos que reciben o mandan señal a la placa: su GND debe ser el mismo que el del Arduino.
  const boardGnd = keyOf({ c: board.id, p: 'GND' });
  const linked = new Map();
  for (const row of rows) {
    const c = row.inferred.component;
    if (c && definition(c.type).needsPower) linked.set(c.id, c);
  }
  for (const c of linked.values()) {
    const gnd = netOf(groups, { c: c.id, p: 'GND' });
    const grounded = members(project, gnd).some((item) => item.component.id !== c.id && item.port.role === 'gnd');
    if (grounded && !gnd.has(boardGnd)) {
      findings.push({ level: 'error', code: 'sin-tierra-comun', where: [board.id, c.id],
        text: at(`${c.label} se comunica con el Arduino, pero su GND no está unido al GND de ${board.label}. Sin tierra común la señal no tiene referencia y el módulo no responde.`),
        suggest: [{ type: 'fuente-5', text: `Une con un cable el GND de la fuente que alimenta a ${c.label} con el GND del Arduino.` }] });
    }
  }

  // Varios servos del 5V del Arduino piden más corriente de la que entrega.
  const board5v = keyOf({ c: board.id, p: '5V' });
  const fed = project.components.filter((c) => c.type === 'servo' && netOf(groups, { c: c.id, p: 'VCC' }).has(board5v));
  if (fed.length >= 2) {
    findings.push({ level: 'aviso', code: 'servos-en-5v', where: [board.id, ...fed.map((c) => c.id)],
      text: at(`${fed.map((c) => c.label).join(', ')} toman 5 V del Arduino. Cada servo puede pedir más de 500 mA al arrancar o con carga, y el Arduino se reinicia o el USB se apaga.`),
      suggest: [{ type: 'fuente-5', text: 'Alimenta los servos con una fuente de 5 V aparte (su VCC al + de la fuente) y une el GND de la fuente con el GND del Arduino. La señal sigue saliendo de los pines.' }] });
  }

  // Pantalla: texto que cabe y lecturas de pines o datos de módulos que existen.
  const lcds = displaysOf(project, board, rows, groups);
  const tokens = tokensOf(project, board, rows, groups);
  for (const lcd of lcds) {
    const cols = displayCols(lcd);
    lcdLines(lcd).forEach((text, i) => {
      const { bad, length } = lcdParts(text, rows, tokens);
      if (bad.length) {
        const missing = bad.map((b) => TOKENS[b.slice(1, -1).toUpperCase()]).filter(Boolean);
        findings.push({ level: 'aviso', code: 'lcd-dato-invalido', where: [lcd.id],
          text: at(missing.length
            ? `renglón ${i + 1} de ${lcd.label}: ${bad.join(', ')} necesita un ${missing.map((t) => t.needs).join(' y un ')} conectado a ${board.label}.`
            : `renglón ${i + 1} de ${lcd.label}: ${bad.join(', ')} no es un pin usado como entrada o salida. Usa, por ejemplo, {${rows[0].id}} para mostrar la lectura de ${rows[0].id}.`) });
      }
      if (length > cols) {
        findings.push({ level: 'aviso', code: 'lcd-texto-largo', where: [lcd.id],
          text: at(`renglón ${i + 1} de ${lcd.label}: ocupa ${length} caracteres y la pantalla muestra ${cols}. Lo que sobra no se ve.`) });
      }
    });
  }
  if (lcds.length > 1) {
    findings.push({ level: 'aviso', code: 'lcd-varias', where: [board.id, ...lcds.map((c) => c.id)],
      text: at(`tiene ${lcds.length} pantallas en el bus I2C. El código generado solo maneja ${lcds[0].label}; las demás necesitan otra dirección I2C y su propio objeto.`) });
  }
  return findings;
}

/**
 * Bus I2C y puerto serie:
 * - Todos los SDA van al mismo pin y todos los SCL a otro (en el ESP32 se eligen en el programa).
 * - SDA y SCL no se unen entre sí.
 * - Un lector serie necesita su TX y su RX, cada uno en su pin.
 * - En una placa de 3.3 V, un módulo I2C alimentado con 5 V sube el bus a 5 V con sus resistencias.
 */
function reviewBuses(project, board, rows, groups, at) {
  const findings = [];
  const spec = boardSpec(board);
  const byIo = { sda: new Set(), scl: new Set() };
  for (const row of rows.filter((r) => r.mode === 'i2c')) {
    const list = members(project, netOf(groups, { c: board.id, p: row.id }));
    const ios = new Set(list.map(({ port }) => port.io).filter((io) => io === 'sda' || io === 'scl'));
    if (ios.size > 1) {
      findings.push({ level: 'error', code: 'sda-scl-unidos', where: [board.id],
        text: at(`${row.id} tiene unidos un SDA y un SCL. Son dos líneas distintas del bus I2C: cada una va a su propio pin.`) });
    }
    for (const io of ios) byIo[io].add(row.id);
  }
  for (const [io, pins] of Object.entries(byIo)) {
    if (pins.size > 1) {
      findings.push({ level: 'error', code: 'i2c-dividido', where: [board.id],
        text: at(`los ${io.toUpperCase()} de los módulos van a ${[...pins].join(' y ')}. El bus I2C es uno solo: todos los ${io.toUpperCase()} se conectan al mismo pin.`) });
    }
  }
  for (const reader of busModules(project, board, rows, 'uart', groups)) {
    const ends = ['TX', 'RX'].map((p) => rows.find((r) => r.mode === 'uart' && netOf(groups, { c: board.id, p: r.id }).has(keyOf({ c: reader.id, p }))));
    if (!ends[0] || !ends[1]) {
      findings.push({ level: 'error', code: 'uart-incompleto', where: [board.id, reader.id],
        text: at(`${reader.label} solo tiene conectado su ${ends[0] ? 'TX' : 'RX'}. La comunicación serie necesita los dos: TX del módulo a un pin y RX a otro.`) });
    } else if (ends[0].id === ends[1].id) {
      findings.push({ level: 'error', code: 'uart-unido', where: [board.id, reader.id],
        text: at(`TX y RX de ${reader.label} van al mismo pin ${ends[0].id}. Cada uno necesita su pin.`) });
    }
  }
  if (spec.volts < 5) {
    for (const c of busModules(project, board, rows, 'i2c', groups)) {
      const vcc = members(project, netOf(groups, { c: c.id, p: 'VCC' }));
      if (vcc.some(({ port }) => port.role === 'supply+' && port.domain === '5v')) {
        findings.push({ level: 'aviso', code: 'i2c-a-5v', where: [board.id, c.id],
          text: at(`${c.label} está alimentado con 5 V y comparte el bus I2C con una placa de 3.3 V. Sus resistencias de pull-up suben SDA y SCL a 5 V, más de lo que aguantan los pines. Conecta su VCC al 3V3 de ${board.label}: funciona igual con 3.3 V.`) });
      }
    }
  }
  return findings;
}

export function ruleProblem(rows, rule) {
  const input = rows.find((row) => row.id === rule.input);
  const output = rows.find((row) => row.id === rule.output);
  const condition = CONDITIONS.find((c) => c.id === rule.cond);
  if (!input || !isInput(input.mode)) return 'elige un pin configurado como entrada.';
  if (!output || !isOutput(output.mode)) return 'elige un pin configurado como salida.';
  if (rule.action === 'angulo') {
    if (output.mode !== 'servo') return `${output.name} no es un servo: "mover según la lectura" solo sirve para servos.`;
    if (!isMeasured(input.mode)) return `${input.name} no da una lectura: usa una entrada analógica o un sensor de distancia.`;
    return null;
  }
  if (!condition) return 'elige una condición.';
  const range = RANGES[input.mode];
  if (condition.analog && !range) return `${input.name} es digital: usa "está activa" o "está inactiva".`;
  if (!condition.analog && input.mode === 'analog') return `${input.name} es analógica: compárala con un valor de 0 a 1023.`;
  if (!condition.analog && range) return `${input.name} es una distancia: compárala con un valor de ${range.min} a ${range.max} cm.`;
  if (condition.analog && !(Number.isFinite(Number(rule.value)) && rule.value >= range.min && rule.value <= range.max)) {
    return input.mode === 'analog' ? 'el valor debe estar entre 0 y 1023.' : `la distancia debe estar entre ${range.min} y ${range.max} cm.`;
  }
  if (!ACTIONS.some((a) => a.id === rule.action)) return 'elige una acción.';
  return null;
}

// Pantalla LCD de 16×2. El texto admite lecturas de pines: "Luz: {A0}".
export const LCD_COLS = 16;
const LCD_FIELDS = {
  analog: { width: 4, format: '%4d', arg: (row) => row.variable },
  distance: { width: 3, format: '%3ld', arg: (row) => row.variable },
  servo: { width: 3, format: '%3d', arg: (row) => row.variable },
  bool: { width: 2, format: '%s', arg: (row) => `${row.variable} ? "SI" : "NO"` },
};
const lcdField = (row) => LCD_FIELDS[row.mode] ?? LCD_FIELDS.bool;
const SHOWABLE = (mode) => isInput(mode) || isOutput(mode);

/** La pantalla no tiene acentos ni ñ: se cambian por la letra simple y los demás símbolos por "?". */
export function lcdClean(text) {
  return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '?');
}

/**
 * Separa un renglón en texto fijo, lecturas de pines ({A0}, {G4}) y datos de módulos ({HORA}…).
 * `tokens`: datos disponibles en esta placa (ver tokensOf). Devuelve { parts, bad, length }.
 */
export function lcdParts(text, rows, tokens = new Set()) {
  const clean = lcdClean(text);
  const parts = [];
  const bad = [];
  let last = 0;
  for (const match of clean.matchAll(/\{(A[0-5]|D1[0-3]|D[0-9]|G1[0-3]|G[1-9]|HORA|FECHA|HUELLA|TECLA)\}/gi)) {
    if (match.index > last) parts.push({ text: clean.slice(last, match.index) });
    const name = match[1].toUpperCase();
    const row = rows.find((r) => r.id === name && SHOWABLE(r.mode));
    if (row) parts.push({ row, width: lcdField(row).width });
    else if (TOKENS[name] && tokens.has(name)) parts.push({ token: name, width: TOKENS[name].width });
    else {
      parts.push({ text: match[0] });
      bad.push(match[0]);
    }
    last = match.index + match[0].length;
  }
  if (last < clean.length) parts.push({ text: clean.slice(last) });
  const length = parts.reduce((sum, part) => sum + (part.row || part.token ? part.width : part.text.length), 0);
  return { parts, bad, length };
}

/**
 * Texto que muestra un renglón con las lecturas actuales. `valueOf(row)` da el número o el estado del pin;
 * `values` los datos de los módulos ({ HORA: '08:00:00', … }); `cols` el ancho de la pantalla.
 */
export function lcdLine(text, rows, valueOf, { cols = LCD_COLS, values = {} } = {}) {
  const out = lcdParts(text, rows, new Set(Object.keys(values))).parts.map((part) => {
    if (part.token) return String(values[part.token] ?? '').padEnd(part.width).slice(0, part.width);
    if (!part.row) return part.text;
    const value = valueOf(part.row);
    if (typeof value === 'number') return String(Math.round(value)).padStart(part.width);
    return value ? 'SI' : 'NO';
  }).join('');
  return out.padEnd(cols).slice(0, cols);
}

/** Convierte un nombre libre en un identificador válido de C++. */
function identifier(name, used) {
  let base = fold(name).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'senal';
  if (/^[0-9]/.test(base)) base = `x${base}`;
  let id = base;
  for (let n = 2; used.has(id); n += 1) id = `${base}_${n}`;
  used.add(id);
  return id;
}

const MODE_CODE = { input: 'INPUT', input_pullup: 'INPUT_PULLUP', output: 'OUTPUT', distance: 'INPUT' };
const pad = (text, width) => text + ' '.repeat(Math.max(1, width - text.length));
const cString = (text) => text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

// Cómo se escribe en C++ cada dato de módulo dentro de un renglón de la pantalla.
const TOKEN_CODE = {
  HORA: { format: '%s', arg: 'hora' },
  FECHA: { format: '%s', arg: 'fecha' },
  HUELLA: { format: '%-3s', arg: 'huella.c_str()' },
  TECLA: { format: '%c', arg: 'tecla' },
};

/** Genera el sketch de Arduino a partir de la tabla de pines y las reglas. */
export function generateSketch(project, boardId, date = new Date()) {
  const board = project.components.find((c) => c.id === boardId);
  const spec = boardSpec(board);
  const groups = nets(project, 'elec');
  const allRows = pinRows(project, board);
  const rows = allRows.filter((row) => row.mode !== 'none');
  // Nombres que usa el propio sketch.
  const used = new Set(['lcd', 'oled', 'linea', 'medircm', 'rtc', 'ahora', 'hora', 'fecha', 'tecla', 'teclas', 'leertecla', 'huella', 'leerhuellaserial']);
  for (const row of rows) {
    row.variable = identifier(row.name, used);
    row.constant = `PIN_${row.variable.toUpperCase()}`;
  }
  const inputs = rows.filter((row) => isInput(row.mode));
  const outputs = rows.filter((row) => row.mode === 'output');
  const servos = rows.filter((row) => row.mode === 'servo');
  const trigs = rows.filter((row) => row.mode === 'trig');
  const buses = rows.filter((row) => row.mode === 'i2c');
  const uarts = rows.filter((row) => row.mode === 'uart');
  const declared = rows.filter((row) => row.mode !== 'i2c' && row.mode !== 'uart');
  const display = displaysOf(project, board, rows, groups)[0];
  const lcd = display?.type === 'lcd-i2c' ? display : null;
  const oled = display?.type === 'oled-i2c' ? display : null;
  const modules = busModules(project, board, rows, 'i2c', groups);
  const rtc = modules.find((c) => definition(c.type).rtc);
  const keypad = modules.find((c) => definition(c.type).keypad);
  const reader = busModules(project, board, rows, 'uart', groups).find((c) => definition(c.type).fingerprint);
  const keypadInt = keypad && inputs.find((row) => row.inferred.component?.id === keypad.id);
  const busPin = (io) => buses.find((row) => members(project, netOf(groups, { c: board.id, p: row.id })).some(({ port }) => port.io === io));
  const sda = busPin('sda');
  const scl = busPin('scl');
  for (const row of servos) {
    const c = row.inferred.component;
    row.angles = c?.type === 'servo' ? servoAngles(c) : { off: 0, on: 90 };
    row.object = identifier(`servo_${row.variable}`, used);
  }
  for (const row of inputs.filter((r) => r.mode === 'distance')) {
    row.trig = trigs.find((t) => t.inferred.component && t.inferred.component.id === row.inferred.component?.id);
  }
  const width = Math.max(0, ...declared.map((row) => `const uint8_t ${row.constant} = ${row.code};`.length)) + 2;
  const describe = (row) => {
    const what = row.inferred.component ? definition(row.inferred.component.type).name : 'sin componente conectado';
    if (row.mode === 'analog') return `${row.name}, ${what}. Lectura de 0 a 1023`;
    if (row.mode === 'distance') return `${row.name}, ${what}. Distancia en cm, de 2 a 400`;
    if (row.mode === 'trig') return `${row.name}, ${what}. Manda el pulso de medición`;
    if (row.mode === 'servo') return `${row.name}, ${what}. Ángulos ${row.angles.off}° y ${row.angles.on}°`;
    if (row.mode === 'output') return `${row.name}, ${what}. Se activa con ${row.active}`;
    if (row.mode === 'input_pullup') return `${row.name}, ${what}. Pull-up interno: ${row.active} = activa`;
    return `${row.name}, ${what}. ${row.active} = activa`;
  };
  const declare = (row) => `${pad(`const uint8_t ${row.constant} = ${row.code};`, width)}// ${describe(row)}`;

  const lines = [
    '/*',
    `  Proyecto: ${project.name.replace(/\*\//g, '* /')}`,
    `  Placa: ${spec.name}`,
    `  Generado con Rangokit el ${date.toISOString().slice(0, 10)}.`,
    '',
    '  El código sigue la tabla de pines y las reglas del proyecto. No comprueba',
    '  el circuito real: revisa cada conexión antes de energizar.',
    ...(spec.esp32 ? ['', '  Arduino IDE: instala las placas "esp32" de Espressif y elige "ESP32S3 Dev Module"', '  con "USB CDC On Boot: Enabled" para ver el monitor serie por el USB-C.'] : []),
    '*/',
    '',
  ];
  const libs = [];
  if (servos.length) libs.push(spec.esp32 ? '#include <ESP32Servo.h>         // Instálala desde el Administrador de bibliotecas.' : '#include <Servo.h>              // Ya viene con el Arduino IDE.');
  if (buses.length) libs.push('#include <Wire.h>');
  if (lcd) libs.push('#include <LiquidCrystal_I2C.h>  // Instálala desde el Administrador de bibliotecas.');
  if (oled) libs.push('#include <U8g2lib.h>            // Instálala desde el Administrador de bibliotecas.');
  if (rtc) libs.push('#include <RTClib.h>             // Instálala desde el Administrador de bibliotecas.');
  if (libs.length) lines.push('// Librerías', ...libs, '');
  if (rows.some((row) => spec.serial.includes(row.id))) {
    lines.push(`// Aviso: ${spec.serial.join(' y ')} son el puerto serie. Desconéctalos para cargar el programa.`, '');
  }
  if (inputs.length) lines.push('// Entradas', ...inputs.map(declare), '');
  if (trigs.length) lines.push('// Disparo de los sensores ultrasónicos', ...trigs.map(declare), '');
  if (outputs.length) {
    lines.push('// Salidas', ...outputs.map(declare), '');
    lines.push('// Estado deseado de cada salida. true = activa.');
    lines.push(...outputs.map((row) => `bool ${row.variable} = false;`), '');
  }
  if (servos.length) {
    lines.push('// Servos', ...servos.map(declare), '');
    lines.push(...servos.map((row) => `Servo ${row.object};`), '');
    lines.push('// Ángulo deseado de cada servo, en grados.');
    lines.push(...servos.map((row) => `int ${row.variable} = ${row.angles.off};`), '');
  }
  if (buses.length) {
    const who = modules.map((c) => c.label).join(', ');
    lines.push(spec.esp32 && sda && scl
      ? `// Bus I2C (${who}): SDA en GPIO ${sda.code} y SCL en GPIO ${scl.code}. En el ESP32 se eligen en Wire.begin().`
      : `// ${buses.map((row) => row.id).join(' y ')}: bus I2C (${who}). Los maneja la librería Wire.`);
  }
  if (lcd) {
    lines.push(`// Pantalla ${lcd.label}. 0x27 es la dirección más común: si no aparece nada, prueba 0x3F`);
    lines.push('// y ajusta el contraste con el tornillo del módulo.');
    lines.push('LiquidCrystal_I2C lcd(0x27, 16, 2);', '');
  } else if (oled) {
    lines.push(`// Pantalla ${oled.label}: SH1106 (las de 1.3"). Si es una SSD1306 de 0.96", usa U8G2_SSD1306_128X64_NONAME_F_HW_I2C.`);
    lines.push(`U8G2_SH1106_128X64_NONAME_F_HW_I2C oled(U8G2_R0, U8X8_PIN_NONE${spec.esp32 && sda && scl ? `, ${scl.code}, ${sda.code}` : ''});`, '');
  } else if (buses.length) lines.push('');
  if (rtc) lines.push(`// Reloj ${rtc.label}. Guarda la hora con su pila; ajústala una vez con rtc.adjust().`, 'RTC_DS3231 rtc;', '');
  if (keypad) {
    lines.push(
      `// Teclado ${keypad.label} en un PCF8574: filas en P0-P3 y columnas en P4-P7.`,
      'const uint8_t PCF8574_DIR = 0x20;  // 0x38 si el chip es PCF8574A',
      'const char TECLAS[] = "123A456B789C*0#D";',
      "char tecla = ' ';                 // última tecla presionada",
      '',
      '// Pone una fila en LOW a la vez y lee qué columna bajó. Devuelve la tecla o 0.',
      'void escribirPcf(uint8_t valor) {',
      '  Wire.beginTransmission(PCF8574_DIR);',
      '  Wire.write(valor);',
      '  Wire.endTransmission();',
      '}',
      'char leerTecla() {',
      '  char encontrada = 0;',
      '  for (uint8_t fila = 0; fila < 4 && !encontrada; fila++) {',
      '    escribirPcf(0xFF & ~(1 << fila));',
      '    Wire.requestFrom(PCF8574_DIR, (uint8_t)1);',
      '    const uint8_t columnas = (~Wire.read() >> 4) & 0x0F;',
      '    for (uint8_t col = 0; col < 4; col++) {',
      '      if (columnas & (1 << col)) { encontrada = TECLAS[fila * 4 + col]; break; }',
      '    }',
      '  }',
      '  escribirPcf(0xF0);  // reposo: filas en LOW para que INT avise de la siguiente tecla',
      '  return encontrada;',
      '}',
      '',
    );
  }
  if (reader) {
    const pins = ['TX', 'RX'].map((p) => uarts.find((r) => netOf(groups, { c: board.id, p: r.id }).has(keyOf({ c: reader.id, p }))));
    lines.push(
      `// ${reader.label}: lector de huella SIMULADO por el monitor serie (115200), igual que el firmware`,
      '// del reloj checador: escribe H7 para la huella 7 o H? para una huella no registrada.',
      `// Sus pines${pins[0] && pins[1] ? ` (TX del sensor en GPIO ${pins[0].code}, RX en GPIO ${pins[1].code})` : ''} quedan listos para el R503 real,`,
      '// que se lee con la librería Adafruit Fingerprint.',
      'String huella = "";               // número de la última huella, o "?"',
      '',
      'void leerHuellaSerial() {',
      '  static String linea;',
      '  while (Serial.available()) {',
      '    const char c = Serial.read();',
      "    if (c == '\\n' || c == '\\r') {",
      '      linea.trim();',
      "      if (linea.length() > 1 && (linea[0] == 'H' || linea[0] == 'h')) huella = linea.substring(1);",
      '      linea = "";',
      '    } else if (linea.length() < 16) {',
      '      linea += c;',
      '    }',
      '  }',
      '}',
      '',
    );
  }
  if (inputs.some((row) => row.mode === 'distance')) {
    lines.push(
      '// Mide la distancia en cm con un HC-SR04. Si el eco no regresa en 30 ms, devuelve 400 (fuera de rango).',
      'long medirCm(uint8_t trig, uint8_t echo) {',
      '  digitalWrite(trig, LOW);',
      '  delayMicroseconds(2);',
      '  digitalWrite(trig, HIGH);',
      '  delayMicroseconds(10);',
      '  digitalWrite(trig, LOW);',
      '  const unsigned long us = pulseIn(echo, HIGH, 30000UL);',
      '  if (us == 0 || us / 58 > 400) return 400;',
      '  return us / 58;',
      '}',
      '',
    );
  }

  lines.push('void setup() {');
  if (reader) lines.push('  Serial.begin(115200);');
  if (spec.esp32 && inputs.some((row) => row.mode === 'analog')) lines.push('  analogReadResolution(10);  // lecturas de 0 a 1023, igual que en el Arduino Uno');
  // En el Uno, lcd.init() ya arranca Wire; el ESP32 necesita saber en qué pines va el bus.
  if (buses.length && (spec.esp32 || rtc || keypad)) lines.push(spec.esp32 && sda && scl ? `  Wire.begin(${sda.code}, ${scl.code});  // SDA, SCL` : '  Wire.begin();');
  for (const row of inputs) if (row.mode !== 'analog') lines.push(`  pinMode(${row.constant}, ${MODE_CODE[row.mode]});`);
  for (const row of trigs) lines.push(`  digitalWrite(${row.constant}, LOW);`, `  pinMode(${row.constant}, OUTPUT);`);
  if (outputs.length) lines.push('  // Primero el nivel de reposo y luego el modo, para que ninguna salida se active al arrancar.');
  for (const row of outputs) {
    lines.push(`  digitalWrite(${row.constant}, ${row.active === 'HIGH' ? 'LOW' : 'HIGH'});`);
    lines.push(`  pinMode(${row.constant}, OUTPUT);`);
  }
  for (const row of servos) lines.push(`  ${row.object}.attach(${row.constant});`, `  ${row.object}.write(${row.variable});`);
  if (lcd) lines.push('  lcd.init();', '  lcd.backlight();');
  if (oled) lines.push('  oled.begin();');
  if (rtc) lines.push('  rtc.begin();');
  if (keypad) lines.push('  escribirPcf(0xF0);');
  if (!rows.length) lines.push(`  // Sin pines configurados. Conecta componentes ${spec.esp32 ? 'a la placa' : 'al Arduino'} o configura la tabla de pines.`);
  lines.push('}', '', 'void loop() {');

  if (inputs.length) {
    lines.push('  // Leer entradas');
    for (const row of inputs) {
      if (row.mode === 'analog') lines.push(`  const int ${row.variable} = analogRead(${row.constant});`);
      else if (row.mode === 'distance') {
        lines.push(row.trig
          ? `  const long ${row.variable} = medirCm(${row.trig.constant}, ${row.constant});`
          : `  const long ${row.variable} = 400;  // Falta conectar Trig: sin pulso no hay medición.`);
      } else lines.push(`  const bool ${row.variable} = digitalRead(${row.constant}) == ${row.active};`);
    }
    lines.push('');
  }
  if (keypad || reader || rtc) {
    lines.push('  // Leer módulos');
    if (keypad) {
      lines.push(keypadInt
        ? `  if (${keypadInt.variable}) {  // INT en LOW: hay una tecla presionada`
        : '  {  // Sin INT conectado: se revisa el teclado en cada vuelta');
      lines.push('    const char t = leerTecla();', '    if (t) tecla = t;', '  }');
    }
    if (reader) lines.push('  leerHuellaSerial();');
    if (rtc) {
      lines.push('  const DateTime ahora = rtc.now();');
      lines.push('  char hora[9];', '  snprintf(hora, sizeof hora, "%02d:%02d:%02d", ahora.hour(), ahora.minute(), ahora.second());');
      lines.push('  char fecha[11];', '  snprintf(fecha, sizeof fecha, "%02d/%02d/%04d", ahora.day(), ahora.month(), ahora.year());');
    }
    lines.push('');
  }

  const rules = board.config.rules ?? [];
  if (rules.length) {
    lines.push('  // Reglas, en orden. Si dos reglas mandan la misma salida, gana la última.');
    rules.forEach((rule, index) => {
      const problem = ruleProblem(allRows, rule);
      if (problem) {
        lines.push(`  // Regla ${index + 1} omitida: ${problem}`);
        return;
      }
      const input = rows.find((row) => row.id === rule.input);
      const output = rows.find((row) => row.id === rule.output);
      if (rule.action === 'angulo') {
        const { min, max } = RANGES[input.mode];
        const { off, on } = output.angles;
        lines.push(`  // ${index + 1}. ${output.name} se mueve según ${input.name}: ${min} → ${off}°, ${max} → ${on}°.`);
        lines.push(`  ${output.variable} = map(constrain(${input.variable}, ${min}, ${max}), ${min}, ${max}, ${off}, ${on});`);
        return;
      }
      const condition = CONDITIONS.find((c) => c.id === rule.cond);
      const value = Math.round(Number(rule.value));
      const test = { activa: input.variable, inactiva: `!${input.variable}`, mayor: `${input.variable} > ${value}`, menor: `${input.variable} < ${value}` }[rule.cond];
      const action = ACTIONS.find((a) => a.id === rule.action);
      const said = condition.analog ? `${condition.label} ${value}` : condition.label;
      if (output.mode === 'servo') {
        const { off, on } = output.angles;
        if (rule.action === 'seguir') {
          lines.push(`  // ${index + 1}. Si ${input.name} ${said}, ${output.name} va a ${on}°; si no, a ${off}°.`);
          lines.push(`  ${output.variable} = (${test}) ? ${on} : ${off};`);
        } else {
          const angle = rule.action === 'encender' ? on : off;
          lines.push(`  // ${index + 1}. Si ${input.name} ${said}, mover ${output.name} a ${angle}°.`);
          lines.push(`  if (${test}) ${output.variable} = ${angle};`);
        }
        return;
      }
      lines.push(`  // ${index + 1}. Si ${input.name} ${said}, ${action.id === 'seguir' ? `${output.name} sigue la condición` : `${action.label} ${output.name}`}.`);
      if (rule.action === 'seguir') lines.push(`  ${output.variable} = ${test};`);
      else lines.push(`  if (${test}) ${output.variable} = ${rule.action === 'encender' ? 'true' : 'false'};`);
    });
    lines.push('');
  } else if (outputs.length || servos.length) {
    lines.push('  // Sin reglas todavía: agrega reglas en Rangokit o escribe aquí tu lógica.', '');
  }

  if (outputs.length) {
    lines.push('  // Escribir salidas');
    for (const row of outputs) {
      const [on, off] = row.active === 'HIGH' ? ['HIGH', 'LOW'] : ['LOW', 'HIGH'];
      lines.push(`  digitalWrite(${row.constant}, ${row.variable} ? ${on} : ${off});`);
    }
  }
  if (servos.length) {
    if (outputs.length) lines.push('');
    lines.push('  // Mover servos');
    for (const row of servos) lines.push(`  ${row.object}.write(${row.variable});`);
  }
  if (display) {
    if (outputs.length || servos.length) lines.push('');
    const cols = displayCols(display);
    const tokens = tokensOf(project, board, rows, groups);
    const layout = lcdLines(display).map((text) => lcdParts(text, rows, tokens));
    const fieldFormat = (part) => (part.row ? lcdField(part.row).format : TOKEN_CODE[part.token].format);
    const fieldArg = (part) => (part.row ? lcdField(part.row).arg(part.row) : TOKEN_CODE[part.token].arg);
    lines.push(lcd
      ? '  // Pantalla: cada renglón se escribe completo; los espacios del final borran lo anterior.'
      : '  // Pantalla: se dibuja completa en memoria y se manda de una vez.');
    if (layout.some((line) => line.parts.some((part) => part.row || part.token))) lines.push(`  char linea[${cols + 1}];`);
    if (oled) lines.push('  oled.clearBuffer();', '  oled.setFont(u8g2_font_6x12_tf);');
    layout.forEach((line, i) => {
      const fields = line.parts.filter((part) => part.row || part.token);
      const fill = lcd ? ' '.repeat(Math.max(0, cols - line.length)) : '';
      const write = (what) => (lcd ? [`  lcd.setCursor(0, ${i});`, `  lcd.print(${what});`] : [`  oled.drawStr(0, ${12 + i * 16}, ${what});`]);
      if (!fields.length) {
        const text = (line.parts.map((part) => part.text).join('') + fill).slice(0, cols);
        if (oled && !text.trim()) return;
        lines.push(...write(lcd ? `F("${cString(text)}")` : `"${cString(text)}"`));
        return;
      }
      const format = line.parts.map((part) => (part.row || part.token ? fieldFormat(part) : cString(part.text).replace(/%/g, '%%'))).join('') + fill;
      lines.push(`  snprintf(linea, sizeof linea, "${format}", ${fields.map(fieldArg).join(', ')});`);
      lines.push(...write('linea'));
    });
    if (oled) lines.push('  oled.sendBuffer();');
  }
  lines.push('}', '');
  return lines.join('\n');
}
