// Cotización de un proyecto: cuánto cuestan sus componentes finales y cuánto cobrar por instalarlo.
//
// Sin DOM. Los precios son referencias aproximadas del mercado mexicano, en pesos y sin IVA. Cambian
// por marca, proveedor y volumen, así que la interfaz los muestra como referencia y cada proyecto puede
// reemplazarlos (project.quote.prices). Nada de esto sale del navegador.
import { CATALOG, definition, param } from './catalog.js';

export const PRICES_DATE = 'noviembre de 2026';
export const QUOTE_NOTICE = `Precios de referencia aproximados en pesos mexicanos, sin IVA (${PRICES_DATE}). `
  + 'Cambian por marca, proveedor y volumen: confírmalos con tu proveedor antes de cotizar a un cliente.';
export const IVA = 0.16;

// kind: 'compra' se compra e instala; 'prototipo' solo sirve para probar en la mesa y no va en la
// instalación final; 'entorno' ya existe en el sitio (un río, la red de CFE, el consumo de una casa).
// price: precio por pieza. per: precio que depende de un parámetro del componente
// (base + rate × valor del parámetro), redondeado a 10 pesos.
const c = (price, note = '') => ({ kind: 'compra', price, note });
const per = (key, rate, base = 0, note = '') => ({ kind: 'compra', per: { key, rate, base }, note });
const proto = (price, note) => ({ kind: 'prototipo', price, note });
const entorno = (note) => ({ kind: 'entorno', price: 0, note });

export const PRICES = Object.freeze({
  // Neumática (marcas genéricas; las de primera marca cuestan de 2 a 4 veces más)
  'fuente-aire': c(1100, 'Unidad de mantenimiento 1/4" con filtro, regulador y manómetro'),
  'cilindro-se': c(750, 'Ø20 mm, carrera de 100 mm'),
  'cilindro-de': c(1300, 'ISO Ø32 mm, carrera de 100 mm'),
  'valvula-32-boton': c(550),
  'valvula-32-rodillo': c(600),
  'valvula-52-palanca': c(700),
  'valvula-32-sol': c(750, 'Bobina de 24 V DC'),
  'valvula-52-mono': c(950, 'Bobina de 24 V DC'),
  'valvula-52-bi': c(1250, 'Dos bobinas de 24 V DC'),
  reguladora: c(220),
  // Mando eléctrico de 24 V
  'fuente-24': c(650, '24 V DC, 2.5 A, para riel DIN'),
  'pulsador-na': c(90, 'Botón de 22 mm'),
  'pulsador-nc': c(90, 'Botón de 22 mm'),
  'paro-emergencia': c(160, 'Hongo de 22 mm con enclavamiento'),
  'final-carrera': c(180),
  'sensor-magnetico': c(280, 'Para ranura de cilindro'),
  'sensor-inductivo': c(380, 'M12, PNP, 3 hilos'),
  'rele-24': c(220, 'Con base para riel DIN'),
  lampara: c(70, 'Piloto de 22 mm'),
  contactor: c(450, '9 A, bobina de 24 V'),
  'interruptor-potencia': c(160, '1 polo, 16 A'),
  ssr: c(280, '25 A'),
  // Arduino, ESP32 y electrónica
  'arduino-uno': c(230, 'Compatible; el original cuesta alrededor de $650'),
  'esp32-s3-supermini': c(140),
  'modulo-rele': c(45),
  optoacoplador: c(60),
  led: c(4),
  'led-solo': c(2),
  resistencia: c(1),
  potenciometro: c(12),
  'boton-tactil': c(2),
  interruptor: c(25),
  zumbador: c(15),
  'sensor-luz': c(5),
  'sensor-temperatura': c(45),
  'transistor-npn': c(3),
  'motor-dc': c(25),
  'led-rgb': c(6),
  'display-7seg': c(12),
  joystick: c(45),
  'sensor-inclinacion': c(15),
  'sensor-pir': c(35, 'HC-SR501'),
  'sensor-obstaculo': c(25, 'Módulo infrarrojo'),
  'sensor-sonido': c(30, 'Módulo con micrófono'),
  'sensor-llama': c(25),
  'sensor-hall': c(25),
  'sensor-agua': c(20),
  'sensor-humedad-suelo': c(25),
  'sensor-termistor': c(20, 'Módulo con termistor NTC'),
  servo: c(55, 'SG90'),
  ultrasonico: c(40, 'HC-SR04'),
  'lcd-i2c': c(110, '16×2 con módulo I2C'),
  'oled-i2c': c(130, '1.3", SH1106'),
  'teclado-4x4-i2c': c(90, 'Teclado de membrana y módulo PCF8574'),
  'rtc-ds3231': c(75, 'Con pila CR2032'),
  'huella-serial': c(420, 'R503'),
  protoboard: proto(60, 'Para probar en la mesa; en la instalación se usa placa soldada o borneras'),
  'fuente-5': proto(45, 'Fuente de protoboard; en la instalación se usa una fuente fija'),
  // Energías renovables, mecánica e hidráulica
  'panel-solar': per('watts', 5, 0, 'Monocristalino, por watt pico'),
  aerogenerador: per('watts', 12, 0, 'Por watt nominal, sin torre'),
  'rotor-eolico': per('radio', 2500, 1500, 'Aspas y eje, según el radio'),
  'turbina-hidraulica': per('caudal', 400, 8000, 'Pelton, según el caudal de diseño'),
  generador: per('watts', 2.5, 1500),
  'controlador-carga': per('watts', 2, 500, 'MPPT'),
  bateria: per('capacidad', 4, 0, 'LiFePO4, por Wh; las de plomo-ácido cuestan cerca de la mitad'),
  inversor: per('watts', 2.5, 0, 'Onda senoidal pura'),
  multiplicadora: c(3500),
  'motor-ca': per('watts', 3.6, 800),
  'motor-cd': per('watts', 4.7, 400),
  bomba: per('watts', 3.2, 600),
  compresor: per('watts', 5, 1000, 'Cabezal de compresor accionado por eje'),
  tanque: per('capacidad', 2.3, 0, 'Tinaco, por litro; sin torre ni base'),
  'valvula-agua': c(180),
  flotador: c(180),
  'foco-ca': per('watts', 0.75, 0, 'Focos LED, según la potencia total'),
  'lampara-cd': per('watts', 7.5, 0),
  rio: entorno('Recurso del sitio: no se compra'),
  'red-electrica': entorno('Contrato con CFE: no se cotiza aquí'),
  cisterna: entorno('Se considera existente en el sitio'),
  riego: entorno('Es el consumo de agua: no se compra'),
  'carga-casa': entorno('Es el consumo de la casa: no se compra'),
});

// Valores con los que empieza la cotización de un proyecto. Todos se pueden cambiar.
export const DEFAULT_SETTINGS = Object.freeze({
  consumibles: 10, // % de los materiales para cables, mangueras, conectores, tornillería y gabinete
  horas: null, // horas de armado e instalación; null = estimadas con el tamaño del proyecto
  tarifa: 250, // pesos por hora de técnico
  utilidad: 30, // % sobre el costo
});

const LIMITS = { consumibles: [0, 200], horas: [0, 10000], tarifa: [0, 100000], utilidad: [0, 500] };
const round10 = (n) => Math.round(n / 10) * 10;
const money = (n) => Math.round(n * 100) / 100;
const clamp = (n, [lo, hi]) => Math.min(hi, Math.max(lo, n));

/** Ajustes de cotización de un proyecto, limpios y con valores por omisión. */
export function settingsOf(project) {
  const saved = project?.quote && typeof project.quote === 'object' ? project.quote : {};
  const out = { ...DEFAULT_SETTINGS, prices: {} };
  for (const key of Object.keys(LIMITS)) {
    if (key === 'horas' && (saved.horas === null || saved.horas === undefined || saved.horas === '')) continue;
    const value = Number(saved[key]);
    if (Number.isFinite(value)) out[key] = clamp(value, LIMITS[key]);
  }
  for (const [key, value] of Object.entries(saved.prices && typeof saved.prices === 'object' ? saved.prices : {})) {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) out.prices[String(key)] = money(n);
  }
  return out;
}

/** Guarda un ajuste en el proyecto (horas vacías regresa a la estimación automática). */
export function setSetting(project, key, value) {
  if (!(key in LIMITS)) throw new Error(`Ajuste desconocido: ${key}`);
  project.quote = project.quote && typeof project.quote === 'object' ? project.quote : {};
  if (key === 'horas' && (value === '' || value === null || value === undefined)) project.quote.horas = null;
  else project.quote[key] = clamp(Number(value) || 0, LIMITS[key]);
}

/** Cambia el precio de un renglón (su clave) en este proyecto; vacío regresa al de referencia. */
export function setPrice(project, key, value) {
  project.quote = project.quote && typeof project.quote === 'object' ? project.quote : {};
  project.quote.prices = { ...(project.quote.prices ?? {}) };
  if (value === '' || value === null || value === undefined) delete project.quote.prices[key];
  else project.quote.prices[key] = Math.max(0, money(Number(value) || 0));
}

const UNITS = { watts: 'W', capacidad: '', radio: 'm', caudal: 'L/s' };

/** Renglón de un componente: clave para agrupar, nombre y precio de referencia. */
function lineOf(component) {
  const def = definition(component.type);
  const ref = PRICES[component.type];
  if (!ref) return { key: component.type, name: def.name, kind: 'sinprecio', ref: null, note: 'Sin precio de referencia: escribe el de tu proveedor.' };
  if (!ref.per) return { key: component.type, name: def.name, kind: ref.kind, ref: ref.price, note: ref.note };
  const value = param(component, ref.per.key);
  const unit = (def.energy?.params ?? []).find((p) => p.key === ref.per.key)?.unit ?? UNITS[ref.per.key];
  return {
    key: `${component.type}@${value}`,
    name: `${def.name} (${value.toLocaleString('es-MX')} ${unit})`.replace(' )', ')'),
    kind: ref.kind,
    ref: round10(ref.per.base + ref.per.rate * value),
    note: ref.note,
  };
}

/** Horas estimadas: armado de cada componente y de cada conexión, más pruebas. Mínimo 1 hora. */
export function estimatedHours(project) {
  const parts = project.components.filter((comp) => (PRICES[comp.type]?.kind ?? 'compra') === 'compra').length;
  const hours = 0.5 + parts * 0.25 + project.links.length * 0.1;
  return Math.max(1, Math.round(hours * 2) / 2);
}

/**
 * Cotización completa del proyecto.
 * Devuelve los renglones de compra, los de prototipo y los del entorno (separados), y los totales:
 * materiales, consumibles, mano de obra, costo, utilidad, subtotal, IVA y total al cliente.
 */
export function quoteOf(project) {
  const s = settingsOf(project);
  const groups = new Map();
  for (const component of project.components) {
    const line = lineOf(component);
    const g = groups.get(line.key) ?? { ...line, qty: 0, labels: [] };
    g.qty += 1;
    g.labels.push(component.label);
    groups.set(line.key, g);
  }
  const lines = [...groups.values()].map((g) => {
    const edited = Object.hasOwn(s.prices, g.key);
    const unit = edited ? s.prices[g.key] : g.ref ?? 0;
    return { ...g, unit, edited, total: money(unit * g.qty) };
  });
  const order = (a, b) => b.total - a.total || a.name.localeCompare(b.name, 'es');
  const items = lines.filter((l) => l.kind === 'compra' || l.kind === 'sinprecio').sort(order);
  const prototype = lines.filter((l) => l.kind === 'prototipo').sort(order);
  const environment = lines.filter((l) => l.kind === 'entorno').sort(order);

  const materiales = money(items.reduce((sum, l) => sum + l.total, 0));
  const consumibles = money(materiales * s.consumibles / 100);
  const horasAuto = s.horas === null;
  const horas = horasAuto ? estimatedHours(project) : s.horas;
  const manoObra = money(horas * s.tarifa);
  const costo = money(materiales + consumibles + manoObra);
  const utilidad = money(costo * s.utilidad / 100);
  const subtotal = money(costo + utilidad);
  const iva = money(subtotal * IVA);
  const total = money(subtotal + iva);
  return {
    settings: s, items, prototype, environment,
    missing: items.filter((l) => l.kind === 'sinprecio' && !l.edited).map((l) => l.name),
    materiales, consumibles, horas, horasAuto, manoObra, costo, utilidad, subtotal, iva, total,
    // Proporción de la ganancia en el precio sin IVA: lo que gana quien vende e instala.
    margen: subtotal > 0 ? Math.round(utilidad / subtotal * 1000) / 10 : 0,
    pieces: items.reduce((sum, l) => sum + l.qty, 0),
  };
}

export const formatMoney = (n) => `$${Number(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Cotización en texto plano, para copiarla a un correo o a WhatsApp. */
export function quoteText(project, q = quoteOf(project)) {
  const lines = [
    `Cotización: ${project.name}`,
    '',
    'Materiales',
    ...q.items.map((l) => `- ${l.qty} × ${l.name}: ${formatMoney(l.unit)} c/u = ${formatMoney(l.total)}`),
    '',
    `Materiales: ${formatMoney(q.materiales)}`,
    `Cables, conectores y consumibles (${q.settings.consumibles} %): ${formatMoney(q.consumibles)}`,
    `Mano de obra (${q.horas} h × ${formatMoney(q.settings.tarifa)}): ${formatMoney(q.manoObra)}`,
    `Utilidad (${q.settings.utilidad} %): ${formatMoney(q.utilidad)}`,
    `Subtotal: ${formatMoney(q.subtotal)}`,
    `IVA (16 %): ${formatMoney(q.iva)}`,
    `Total: ${formatMoney(q.total)}`,
    '',
  ];
  if (q.prototype.length) lines.push(`No incluye el material de prototipo: ${q.prototype.map((l) => l.name).join(', ')}.`);
  if (q.environment.length) lines.push(`No incluye lo que ya existe en el sitio: ${q.environment.map((l) => l.name).join(', ')}.`);
  lines.push(QUOTE_NOTICE);
  return lines.join('\n');
}

/** Tipos del catálogo sin precio de referencia (la prueba exige que no haya). */
export const unpricedTypes = () => CATALOG.map((d) => d.type).filter((type) => !PRICES[type]);
