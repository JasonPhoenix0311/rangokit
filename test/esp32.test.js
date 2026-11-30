import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, addComponent, connect, reviewWiring } from '../src/editor/project.js';
import { pinRows, reviewArduino, generateSketch, boards } from '../src/editor/arduino.js';
import { createSim, advance, fingerprint, pressKey, interaction } from '../src/editor/sim.js';
import { buildTemplate, matchProblem, analyzeProject } from '../src/editor/rango.js';
import { extractSlots, proposal } from '../src/editor/dialog.js';

const wire = (project, a, ap, b, bp) => {
  const result = connect(project, { c: a.id, p: ap }, { c: b.id, p: bp });
  assert.ok(result.ok, result.error);
};
const review = (p) => [...reviewWiring(p), ...reviewArduino(p)];
const codes = (p) => review(p).map((f) => f.code);
const START = new Date(2026, 10, 26, 8, 0, 0);
const byType = (p, type) => p.components.find((c) => c.type === type);

/** Placa con un módulo I2C alimentado a 3.3 V en G8/G9. */
function withI2c(type, { sda = 'G8', scl = 'G9', vcc = '3V3' } = {}) {
  const p = createProject();
  const mcu = addComponent(p, 'esp32-s3-supermini');
  const m = addComponent(p, type);
  wire(p, m, 'VCC', mcu, vcc);
  wire(p, m, 'GND', mcu, 'GND');
  wire(p, m, 'SDA', mcu, sda);
  wire(p, m, 'SCL', mcu, scl);
  return { p, mcu, m };
}

test('la ESP32-S3 Super Mini expone G1 a G13 y solo G1 a G10 leen analógico', () => {
  const p = createProject();
  const mcu = addComponent(p, 'esp32-s3-supermini');
  const rows = pinRows(p, mcu);
  assert.deepEqual(rows.map((r) => r.id), Array.from({ length: 13 }, (_, i) => `G${i + 1}`));
  assert.ok(rows.filter((r) => r.analog).every((r) => Number(r.id.slice(1)) <= 10));
  assert.equal(rows.find((r) => r.id === 'G4').code, '4');
  assert.deepEqual(boards(p), [mcu]);
});

test('5 V directo en un pin del ESP32 es un error', () => {
  const p = createProject();
  const mcu = addComponent(p, 'esp32-s3-supermini');
  const g = addComponent(p, 'fuente-5');
  wire(p, g, '+5V', mcu, 'G4');
  const f = review(p).find((x) => x.code === 'pin-3v3-con-5v');
  assert.ok(f && f.level === 'error');
  assert.match(f.text, /3\.3 V y no toleran 5 V/);
});

test('el lector de huella a 5 V es un error y en la simulación no funciona', () => {
  const p = createProject();
  const mcu = addComponent(p, 'esp32-s3-supermini');
  const b = addComponent(p, 'huella-serial');
  wire(p, b, 'VCC', mcu, '5V');
  wire(p, b, 'GND', mcu, 'GND');
  assert.ok(codes(p).includes('modulo-3v3-con-5v'));
  const sim = createSim(p);
  assert.equal(fingerprint(sim, b.id, 'H7'), false);
  assert.ok(sim.events.some((e) => /es de 3\.3 V y está conectado a 5 V/.test(e.text)));
});

test('unir 3V3 con 5V es un error', () => {
  const p = createProject();
  const mcu = addComponent(p, 'esp32-s3-supermini');
  wire(p, mcu, '3V3', mcu, '5V');
  assert.ok(codes(p).includes('fuentes-unidas'));
});

test('el bus I2C es uno solo: SDA repartidos o unidos a SCL son errores', () => {
  const { p, mcu } = withI2c('oled-i2c');
  const rtc = addComponent(p, 'rtc-ds3231');
  wire(p, rtc, 'VCC', mcu, '3V3');
  wire(p, rtc, 'GND', mcu, 'GND');
  wire(p, rtc, 'SDA', mcu, 'G10');
  wire(p, rtc, 'SCL', mcu, 'G9');
  const f = review(p).find((x) => x.code === 'i2c-dividido');
  assert.ok(f, 'SDA en G8 y en G10');
  assert.match(f.text, /G8 y G10/);

  const { p: q } = withI2c('rtc-ds3231', { sda: 'G8', scl: 'G8' });
  assert.ok(codes(q).includes('sda-scl-unidos'));
});

test('el lector serie necesita TX y RX en pines distintos', () => {
  const p = createProject();
  const mcu = addComponent(p, 'esp32-s3-supermini');
  const b = addComponent(p, 'huella-serial');
  wire(p, b, 'VCC', mcu, '3V3');
  wire(p, b, 'GND', mcu, 'GND');
  wire(p, b, 'TX', mcu, 'G5');
  assert.ok(codes(p).includes('uart-incompleto'));
  assert.ok(analyzeProject(p).next.some((n) => /Conecta también RX de B1/.test(n)));
  wire(p, b, 'RX', mcu, 'G6');
  assert.ok(!codes(p).includes('uart-incompleto'));
  const rows = pinRows(p, mcu);
  assert.equal(rows.find((r) => r.id === 'G5').mode, 'uart');
  assert.equal(rows.find((r) => r.id === 'G6').mode, 'uart');
});

test('un módulo I2C a 5 V en el bus de una placa de 3.3 V es un aviso', () => {
  const { p } = withI2c('oled-i2c', { vcc: '5V' });
  const f = review(p).find((x) => x.code === 'i2c-a-5v');
  assert.ok(f && f.level === 'aviso');
  assert.ok(!f.suggest, 'la corrección va en el texto: no hay componente que agregar');
  assert.ok(!codes(withI2c('oled-i2c').p).includes('i2c-a-5v'));
});

test('en el ESP32, G11 a G13 no leen analógico', () => {
  const p = createProject();
  const mcu = addComponent(p, 'esp32-s3-supermini');
  const pot = addComponent(p, 'potenciometro');
  wire(p, pot, 'W', mcu, 'G12');
  const f = review(p).find((x) => x.code === 'analogica-sin-adc');
  assert.ok(f);
  assert.match(f.text, /G1 a G10/);
});

test('la pantalla avisa si un dato no tiene su módulo o el renglón no cabe', () => {
  const { p, m } = withI2c('oled-i2c');
  m.config.lines = ['{HORA}', '', '', 'x'.repeat(22)];
  const found = review(p);
  assert.match(found.find((f) => f.code === 'lcd-dato-invalido').text, /reloj DS3231/);
  assert.match(found.find((f) => f.code === 'lcd-texto-largo').text, /muestra 21/);
});

test('el ejemplo del reloj checador se arma sin errores ni avisos', () => {
  const p = buildTemplate('esp32-reloj-checador');
  assert.deepEqual(review(p).map((f) => `${f.code}: ${f.text}`), []);
  const rows = pinRows(p, byType(p, 'esp32-s3-supermini'));
  const mode = (id) => rows.find((r) => r.id === id).mode;
  assert.deepEqual(['G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9'].map(mode),
    ['output', 'input', 'uart', 'uart', 'input_pullup', 'i2c', 'i2c']);
  const { goals, next } = analyzeProject(p);
  assert.ok(goals.includes('Zumbador sigue a Dedo en el sensor.'));
  assert.ok(goals.includes('OLED1 muestra la hora, la fecha, la huella y la última tecla.'));
  assert.deepEqual(next, []);
});

test('simulación: huella por serial, WAKEUP, zumbador, teclado y hora en la OLED', () => {
  const p = buildTemplate('esp32-reloj-checador');
  const sim = createSim(p, { start: START });
  const oled = byType(p, 'oled-i2c');
  const lector = byType(p, 'huella-serial');
  const teclado = byType(p, 'teclado-4x4-i2c');
  const zumbador = byType(p, 'zumbador');
  assert.equal(interaction(teclado), 'keypad');
  assert.equal(interaction(lector), 'serial');

  advance(sim, 2.05);  // la pantalla se calcula al inicio de cada paso de 10 ms
  assert.deepEqual(sim.parts.get(oled.id).text.map((l) => l.trimEnd()), ['08:00:02', '26/11/2026', 'Huella:', 'Tecla:']);
  assert.equal(sim.parts.get(zumbador.id).energized[0], false);

  assert.equal(fingerprint(sim, lector.id, 'abc'), false, 'orden que no se entiende');
  assert.ok(fingerprint(sim, lector.id, 'H7'));
  assert.ok(pressKey(sim, teclado.id, '#'));
  advance(sim, 0.05);
  const mcu = sim.boards[0];
  assert.equal(mcu.levels.get('G7'), 'LOW', 'INT baja con la tecla');
  assert.equal(sim.parts.get(zumbador.id).energized[0], true, 'WAKEUP activa la regla del zumbador');
  assert.deepEqual(sim.parts.get(oled.id).text.slice(2).map((l) => l.trimEnd()), ['Huella: 7', 'Tecla: #']);

  advance(sim, 1.2);
  assert.equal(mcu.levels.get('G7'), 'HIGH');
  assert.equal(sim.parts.get(zumbador.id).energized[0], false, 'sin dedo deja de sonar');
  assert.ok(fingerprint(sim, lector.id, '?'));
  advance(sim, 0.05);
  assert.equal(sim.parts.get(oled.id).text[2].trimEnd(), 'Huella: ?');
  assert.ok(sim.events.some((e) => e.text === 'reconoce la huella 7.'));
  assert.ok(sim.events.some((e) => e.text === 'lee una huella no registrada.'));
});

test('sin TX y RX el lector detecta el dedo pero el dato no llega', () => {
  const p = createProject();
  const mcu = addComponent(p, 'esp32-s3-supermini');
  const b = addComponent(p, 'huella-serial');
  wire(p, b, 'VCC', mcu, '3V3');
  wire(p, b, 'GND', mcu, 'GND');
  wire(p, b, 'WAKEUP', mcu, 'G4');
  const sim = createSim(p);
  assert.ok(fingerprint(sim, b.id, '7'));
  advance(sim, 0.05);
  assert.equal(sim.boards[0].levels.get('G4'), 'HIGH');
  assert.equal(sim.parts.get(b.id).finger, '');
  assert.ok(sim.events.some((e) => /sus datos no llegan/.test(e.text)));
});

test('el DS3231 también sirve con el Arduino Uno y su LCD en A4 y A5', () => {
  const p = createProject();
  const uno = addComponent(p, 'arduino-uno');
  const lcd = addComponent(p, 'lcd-i2c');
  const rtc = addComponent(p, 'rtc-ds3231');
  for (const m of [lcd, rtc]) {
    wire(p, m, 'VCC', uno, '5V');
    wire(p, m, 'GND', uno, 'GND');
    wire(p, m, 'SDA', uno, 'A4');
    wire(p, m, 'SCL', uno, 'A5');
  }
  lcd.config.lines = ['Hora {HORA}', ''];
  assert.deepEqual(review(p).filter((f) => f.level === 'error'), []);
  const sim = createSim(p, { start: START });
  advance(sim, 0.1);
  assert.equal(sim.parts.get(lcd.id).text[0], 'Hora 08:00:00   ');
  const code = generateSketch(p, uno.id);
  assert.match(code, /#include <RTClib\.h>/);
  assert.match(code, /Wire\.begin\(\);/);
  assert.match(code, /snprintf\(linea, sizeof linea, "Hora %s {3}", hora\);/);
});

test('el sketch del ESP32 usa sus pines, U8g2, RTClib, el teclado y la huella por serial', () => {
  const p = buildTemplate('esp32-reloj-checador');
  const code = generateSketch(p, byType(p, 'esp32-s3-supermini').id, new Date('2026-11-26'));
  assert.match(code, /Placa: ESP32-S3 Super Mini/);
  assert.match(code, /ESP32S3 Dev Module/);
  assert.match(code, /Wire\.begin\(8, 9\);/);
  assert.match(code, /U8G2_SH1106_128X64_NONAME_F_HW_I2C oled\(U8G2_R0, U8X8_PIN_NONE, 9, 8\);/);
  assert.match(code, /RTC_DS3231 rtc;/);
  assert.match(code, /pinMode\(PIN_TECLA_PRESIONADA, INPUT_PULLUP\);/);
  assert.match(code, /if \(tecla_presionada\) \{ {2}\/\/ INT en LOW/);
  assert.match(code, /const uint8_t PIN_DEDO_EN_EL_SENSOR = 4;/);
  assert.match(code, /zumbador = dedo_en_el_sensor;/);
  assert.match(code, /leerHuellaSerial\(\);/);
  assert.match(code, /"Huella: %-3s", huella\.c_str\(\)/);
  assert.match(code, /oled\.sendBuffer\(\);/);
  assert.doesNotMatch(code, /D0 y D1/);
});

test('con lecturas analógicas, el sketch del ESP32 baja la resolución a 10 bits', () => {
  const p = createProject();
  const mcu = addComponent(p, 'esp32-s3-supermini');
  const pot = addComponent(p, 'potenciometro');
  wire(p, pot, 'W', mcu, 'G1');
  assert.match(generateSketch(p, mcu.id), /analogReadResolution\(10\);/);
});

test('Rango reconoce el reloj checador por el enunciado y por la conversación', () => {
  const result = matchProblem('Necesito que los empleados registren su asistencia con su huella digital y que una pantalla muestre la hora.');
  assert.equal(result.best?.template.id, 'esp32-reloj-checador');
  const slots = extractSlots('Quiero un reloj checador con lector de huella');
  assert.deepEqual([slots.actuator, slots.trigger], ['pantalla', 'huella']);
  const p = proposal(slots);
  assert.equal(p.templateId, 'esp32-reloj-checador');
  assert.equal(p.exact, true);
});
