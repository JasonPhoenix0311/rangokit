import test from 'node:test';
import assert from 'node:assert/strict';
import { createProject, addComponent, parseProject } from '../src/editor/project.js';
import { buildTemplate } from '../src/editor/rango.js';
import { PRICES, DEFAULT_SETTINGS, IVA, quoteOf, quoteText, setPrice, setSetting, settingsOf, estimatedHours, unpricedTypes, formatMoney } from '../src/editor/cotizacion.js';

const cents = (n) => Math.round(n * 100);

test('todo componente del catálogo tiene precio de referencia o se declara del entorno', () => {
  assert.deepEqual(unpricedTypes(), []);
  for (const [type, ref] of Object.entries(PRICES)) {
    assert.ok(['compra', 'prototipo', 'entorno'].includes(ref.kind), type);
    if (ref.kind === 'compra') assert.ok(ref.price > 0 || ref.per?.rate > 0, `${type} sin precio`);
  }
});

test('la cotización del reloj checador suma sus componentes y cuadra los totales', () => {
  const p = buildTemplate('esp32-reloj-checador');
  const q = quoteOf(p);
  const esperado = ['esp32-s3-supermini', 'huella-serial', 'oled-i2c', 'rtc-ds3231', 'teclado-4x4-i2c', 'resistencia', 'transistor-npn', 'zumbador']
    .reduce((sum, type) => sum + PRICES[type].price, 0);
  assert.equal(q.materiales, esperado);
  assert.equal(q.pieces, 8);
  assert.equal(cents(q.consumibles), cents(esperado * DEFAULT_SETTINGS.consumibles / 100));
  assert.equal(q.horasAuto, true);
  assert.equal(q.horas, estimatedHours(p));
  assert.equal(q.manoObra, q.horas * DEFAULT_SETTINGS.tarifa);
  assert.equal(cents(q.costo), cents(q.materiales + q.consumibles + q.manoObra));
  assert.equal(cents(q.utilidad), cents(q.costo * DEFAULT_SETTINGS.utilidad / 100));
  assert.equal(cents(q.iva), cents(q.subtotal * IVA));
  assert.equal(cents(q.total), cents(q.subtotal + q.iva));
  assert.ok(q.margen > 0 && q.margen < 100);
  assert.deepEqual(q.missing, []);
});

test('los componentes iguales se agrupan y los de energía se cotizan según su tamaño', () => {
  const p = createProject({ system: 'renovables' });
  const a = addComponent(p, 'panel-solar');
  addComponent(p, 'panel-solar');
  let q = quoteOf(p);
  assert.equal(q.items.length, 1);
  assert.equal(q.items[0].qty, 2);
  assert.equal(q.items[0].unit, 2000); // 400 W × $5
  assert.match(q.items[0].name, /400 W/);
  a.config.watts = 550;
  q = quoteOf(p);
  assert.equal(q.items.length, 2, 'un panel de otra potencia es otro renglón');
  assert.deepEqual(q.items.map((l) => l.unit).sort(), [2000, 2750]);
});

test('el material de prototipo y lo que ya existe en el sitio no entran en los materiales', () => {
  const p = createProject();
  addComponent(p, 'protoboard');
  addComponent(p, 'rio');
  addComponent(p, 'led');
  const q = quoteOf(p);
  assert.equal(q.materiales, PRICES.led.price);
  assert.deepEqual(q.prototype.map((l) => l.key), ['protoboard']);
  assert.deepEqual(q.environment.map((l) => l.key), ['rio']);
  assert.match(quoteText(p, q), /No incluye el material de prototipo: Protoboard/);
});

test('el precio editado de un renglón reemplaza al de referencia y vacío lo regresa', () => {
  const p = createProject();
  addComponent(p, 'arduino-uno');
  setPrice(p, 'arduino-uno', 650);
  let q = quoteOf(p);
  assert.equal(q.items[0].unit, 650);
  assert.equal(q.items[0].edited, true);
  setPrice(p, 'arduino-uno', '');
  q = quoteOf(p);
  assert.equal(q.items[0].unit, PRICES['arduino-uno'].price);
  assert.equal(q.items[0].edited, false);
});

test('los ajustes se limpian: valores fuera de rango, texto y horas vacías', () => {
  const p = createProject();
  p.quote = { consumibles: -5, tarifa: 'mucho', utilidad: 9999, horas: '', prices: { led: -3, servo: '80' } };
  const s = settingsOf(p);
  assert.equal(s.consumibles, 0);
  assert.equal(s.tarifa, DEFAULT_SETTINGS.tarifa);
  assert.equal(s.utilidad, 500);
  assert.equal(s.horas, null);
  assert.deepEqual(s.prices, { servo: 80 });
  setSetting(p, 'horas', 6);
  assert.equal(quoteOf(p).horas, 6);
  assert.equal(quoteOf(p).horasAuto, false);
  setSetting(p, 'horas', '');
  assert.equal(quoteOf(p).horasAuto, true);
  assert.throws(() => setSetting(p, 'descuento', 5), /desconocido/);
});

test('la cotización se guarda con el proyecto y sobrevive al importarlo', () => {
  const p = createProject();
  addComponent(p, 'servo');
  setPrice(p, 'servo', 70);
  setSetting(p, 'utilidad', 40);
  const copia = parseProject(JSON.parse(JSON.stringify(p)));
  assert.equal(quoteOf(copia).items[0].unit, 70);
  assert.equal(settingsOf(copia).utilidad, 40);
});

test('un proyecto vacío cotiza solo la mano de obra mínima y el texto lleva el aviso', () => {
  const p = createProject({ name: 'Vacío' });
  const q = quoteOf(p);
  assert.equal(q.materiales, 0);
  assert.equal(q.horas, 1);
  const text = quoteText(p, q);
  assert.match(text, /Cotización: Vacío/);
  assert.match(text, /sin IVA/);
  assert.match(text, new RegExp(`Total: \\${formatMoney(q.total).replace('.', '\\.')}`));
});
