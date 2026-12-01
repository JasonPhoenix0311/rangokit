import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, addComponent, connect, reviewWiring } from '../src/editor/project.js';
import { reviewArduino } from '../src/editor/arduino.js';
import { buildTemplate } from '../src/editor/rango.js';
import { SYMPTOMS, TIPOS, roleOf, treeOf, treeKeys, startDiagnosis, currentQuestion, answer } from '../src/editor/diagnostico.js';

const wire = (p, a, pa, b, pb) => {
  const r = connect(p, { c: a.id, p: pa }, { c: b.id, p: pb });
  assert.ok(r.ok, r.error);
};

/** Uno con LED en D13 (por una resistencia) y botón en D2. */
function ledProject({ rule = true } = {}) {
  const p = createProject({ system: 'arduino' });
  const uno = addComponent(p, 'arduino-uno');
  const s = addComponent(p, 'pulsador-na');
  const r = addComponent(p, 'resistencia');
  const led = addComponent(p, 'led-solo');
  wire(p, uno, 'D2', s, '13');
  wire(p, s, '14', uno, 'GND');
  wire(p, uno, 'D13', r, '1');
  wire(p, r, '2', led, 'A');
  wire(p, led, 'K', uno, 'GND');
  if (rule) uno.config.rules = [{ input: 'D2', cond: 'activa', output: 'D13', action: 'seguir' }];
  return { p, uno, s, r, led };
}

/** Responde en orden buscando la opción que contiene cada texto. */
function walk(p, state, picks) {
  for (const pick of picks) {
    const q = currentQuestion(p, state);
    assert.ok(q, `esperaba una pregunta para «${pick}»`);
    const i = q.options.findIndex((o) => o.includes(pick));
    assert.ok(i >= 0, `no hay opción «${pick}» en: ${q.options.join(' | ')}`);
    state = answer(p, state, i);
  }
  return state;
}

test('reconoce el papel de cada componente: salida, entrada, bus, tarjeta y sin tarjeta', () => {
  const { p, uno, s, led } = ledProject();
  const salida = roleOf(p, led);
  assert.equal(salida.role, 'salida');
  assert.equal(salida.row.id, 'D13', 'el LED llega al pin a través de la resistencia');
  assert.equal(roleOf(p, s).role, 'entrada');
  assert.equal(roleOf(p, s).row.id, 'D2');
  assert.equal(roleOf(p, uno).role, 'placa');

  const reloj = buildTemplate('esp32-reloj-checador');
  const by = (type) => reloj.components.find((c) => c.type === type);
  assert.equal(roleOf(reloj, by('oled-i2c')).role, 'i2c');
  assert.equal(roleOf(reloj, by('rtc-ds3231')).role, 'i2c');
  assert.equal(roleOf(reloj, by('huella-serial')).role, 'uart');
  assert.equal(roleOf(reloj, by('zumbador')).role, 'salida', 'el zumbador llega a G3 por el transistor y la resistencia');
  assert.equal(roleOf(reloj, by('zumbador')).row.id, 'G3');

  const neu = createProject({ system: 'neumatica' });
  assert.equal(roleOf(neu, addComponent(neu, 'cilindro-se')).role, 'sin-tarjeta');
  const suelto = ledProject().p;
  assert.equal(roleOf(suelto, addComponent(suelto, 'zumbador')).role, 'sin-conexion');
});

test('cada árbol de mediciones está completo: toda opción lleva a un nodo que existe o a un resultado', () => {
  for (const key of treeKeys()) {
    const [role, symptom] = key.split('/');
    assert.ok(SYMPTOMS[role].some((s) => s.id === symptom), `${key} no es un síntoma declarado`);
    const tree = treeOf(role, symptom);
    assert.ok(tree.nodes[tree.start], `${key}: falta el inicio`);
    for (const [id, node] of Object.entries(tree.nodes)) {
      assert.ok(node.options.length >= 2, `${key}/${id}: al menos dos respuestas`);
      for (const o of node.options) {
        if (o.result) assert.ok(TIPOS[o.result.tipo], `${key}/${id}: tipo ${o.result.tipo}`);
        else if (o.next) assert.ok(tree.nodes[o.next], `${key}/${id} → ${o.next} no existe`);
        else assert.ok(tree.after === null || tree.nodes[tree.after], `${key}/${id}: sin siguiente`);
      }
    }
  }
  for (const [role, list] of Object.entries(SYMPTOMS)) for (const s of list) assert.ok(treeOf(role, s.id), `${role}/${s.id} sin árbol`);
});

test('antes de medir avisa lo seguro: una salida que ningún programa activa', () => {
  const { p, led } = ledProject({ rule: false });
  const state = startDiagnosis(p, led.id, 'no-enciende');
  assert.ok(state.checks.some((c) => c.tipo === 'programa' && c.segura && /Ninguna regla/.test(c.text)));
  const ok = ledProject();
  assert.equal(startDiagnosis(ok.p, ok.led.id, 'no-enciende').checks.filter((c) => c.tipo === 'programa').length, 0);
});

test('los errores del diagrama sobre el componente salen como causas externas seguras', () => {
  const { p, led } = ledProject();
  const findings = [...reviewWiring(p), ...reviewArduino(p)];
  const fake = [{ level: 'error', text: 'Falta la resistencia del LED', where: [led.id] }, ...findings];
  const state = startDiagnosis(p, led.id, 'no-enciende', fake);
  assert.ok(state.checks.some((c) => c.tipo === 'externa' && c.segura && c.text === 'Falta la resistencia del LED'));
});

test('LED que no enciende: el pin da voltaje → la falla es externa', () => {
  const { p, led } = ledProject();
  const end = walk(p, startDiagnosis(p, led.id, 'no-enciende'), ['cerca de 5 V', 'cerca de 5 V']);
  assert.equal(end.result.tipo, 'externa');
  assert.match(end.result.titulo, /después del pin D13/);
  assert.match(end.result.detalle, /polaridad del LED/);
  assert.equal(end.history.length, 2);
});

test('LED que no enciende: el pin no da voltaje ni al aire, con programa correcto, y otro pin sí → pin dañado (interna)', () => {
  const { p, led } = ledProject();
  const end = walk(p, startDiagnosis(p, led.id, 'no-enciende'), ['cerca de 5 V', 'Marca 0 V', 'Sigue en 0 V', 'sigue en 0 V', 'otro pin sí']);
  assert.equal(end.result.tipo, 'interna');
  assert.match(end.result.titulo, /El pin D13 de .* está dañado/);
  assert.match(end.result.detalle, /por eliminación/);
});

test('el pin recupera su voltaje al desconectar la carga → corto externo', () => {
  const { p, led } = ledProject();
  const end = walk(p, startDiagnosis(p, led.id, 'no-enciende'), ['cerca de 5 V', 'Marca 0 V', 'Ahora marca 5 V']);
  assert.equal(end.result.tipo, 'externa');
});

test('sin alimentación en la tarjeta: con todo desconectado vuelve → corto externo; si no → regulador (interna)', () => {
  const { p, led } = ledProject();
  let end = walk(p, startDiagnosis(p, led.id, 'no-enciende'), ['0 V o casi nada', 'Sí llega', 'Ahora marca']);
  assert.equal(end.result.tipo, 'externa');
  end = walk(p, startDiagnosis(p, led.id, 'no-enciende'), ['0 V o casi nada', 'Sí llega', 'Sigue en 0 V']);
  assert.equal(end.result.tipo, 'interna');
  assert.match(end.result.titulo, /regulador/);
});

test('en el ESP32 las mediciones hablan de 3.3 V y del pin 3V3', () => {
  const reloj = buildTemplate('esp32-reloj-checador');
  const zumbador = reloj.components.find((c) => c.type === 'zumbador');
  const q = currentQuestion(reloj, startDiagnosis(reloj, zumbador.id, 'no-enciende'));
  assert.match(q.ask, /3V3/);
  assert.ok(q.options.some((o) => o.includes('3.3 V')));
});

test('pantalla I2C: otro módulo sí aparece → el módulo está dañado (externa); ninguno → bus de la tarjeta (interna)', () => {
  const reloj = buildTemplate('esp32-reloj-checador');
  const oled = reloj.components.find((c) => c.type === 'oled-i2c');
  let end = walk(reloj, startDiagnosis(reloj, oled.id, 'no-responde'), ['cerca de 3.3 V', 'No aparece nada', 'Están bien', 'El otro módulo sí']);
  assert.equal(end.result.tipo, 'externa');
  end = walk(reloj, startDiagnosis(reloj, oled.id, 'no-responde'), ['cerca de 3.3 V', 'No aparece nada', 'Están bien', 'Tampoco']);
  assert.equal(end.result.tipo, 'interna');
  end = walk(reloj, startDiagnosis(reloj, oled.id, 'no-responde'), ['cerca de 3.3 V', 'Sí aparece']);
  assert.equal(end.result.tipo, 'programa');
  assert.match(end.result.accion, /SH1106/);
});

test('lector de huella con TX y RX invertidos es una falla externa', () => {
  const reloj = buildTemplate('esp32-reloj-checador');
  const huella = reloj.components.find((c) => c.type === 'huella-serial');
  const end = walk(reloj, startDiagnosis(reloj, huella.id, 'no-lee'), ['cerca de 3.3 V', 'Sí se enciende', 'Ya funciona']);
  assert.equal(end.result.tipo, 'externa');
  assert.match(end.result.titulo, /TX y RX/);
});

test('un sistema sin tarjeta no puede tener falla interna y lo dice', () => {
  const p = createProject({ system: 'neumatica' });
  const cil = addComponent(p, 'cilindro-se');
  const state = startDiagnosis(p, cil.id, 'no-funciona');
  assert.equal(state.result.tipo, 'externa');
  assert.match(state.result.titulo, /no tiene tarjeta/);
  assert.equal(currentQuestion(p, state), null);
});

test('una respuesta que no existe se rechaza y no cambia nada después del resultado', () => {
  const { p, led } = ledProject();
  const state = startDiagnosis(p, led.id, 'no-enciende');
  assert.throws(() => answer(p, state, 9), /no existe/);
  const end = walk(p, state, ['cerca de 5 V', 'cerca de 5 V']);
  assert.equal(answer(p, end, 0), end);
});
