// Diagnóstico de fallas en el circuito real, a partir del síntoma que ve el usuario.
//
// Sin DOM. Primero junta lo que es seguro: errores del diagrama (reglas fijas) y salidas que ningún
// programa activa. Después guía mediciones con multímetro, una pregunta a la vez, hasta clasificar
// la causa en una de tres:
//   - externa: cableado, alimentación o un componente fuera de la tarjeta;
//   - programa: lo que corre en la tarjeta no es lo que se necesita;
//   - interna: la tarjeta misma (un pin o su regulador). Nunca se afirma con el diagrama: solo se
//     concluye por eliminación, cuando las mediciones descartan lo externo y el programa.
// Si las respuestas no alcanzan, lo dice y sugiere qué medir. No usa IA.
import { definition } from './catalog.js';
import { nets, netOf, members } from './project.js';
import { boards, boardSpec, pinRows, busModules } from './arduino.js';

export const TIPOS = {
  externa: { label: 'Externa', text: 'Fuera de la tarjeta: cableado, alimentación o un componente.' },
  programa: { label: 'Programa', text: 'La tarjeta funciona, pero no corre lo que se necesita.' },
  interna: { label: 'Interna de la tarjeta', text: 'Un pin o el regulador de la tarjeta, por eliminación de lo demás.' },
  indeterminada: { label: 'Sin determinar', text: 'Las mediciones no alcanzan para decidirlo.' },
};

// Síntomas por papel del componente en el circuito.
export const SYMPTOMS = {
  salida: [
    { id: 'no-enciende', label: 'No enciende o no se activa' },
    { id: 'siempre', label: 'Se queda encendido todo el tiempo' },
    { id: 'debil', label: 'Enciende débil, parpadea o se apaga solo' },
  ],
  entrada: [
    { id: 'no-detecta', label: 'La tarjeta no detecta cuando lo accionas' },
    { id: 'falso', label: 'La tarjeta lo detecta sin accionarlo' },
  ],
  i2c: [
    { id: 'no-responde', label: 'No muestra nada o no responde' },
  ],
  uart: [
    { id: 'no-lee', label: 'No lee o no responde' },
  ],
  placa: [
    { id: 'no-enciende', label: 'La tarjeta no enciende' },
    { id: 'no-carga', label: 'No se puede cargar el programa' },
  ],
};

// ── Papel del componente: qué pin de qué tarjeta lo mueve o lo lee ──

const RAIL = new Set(['GND', '0V', 'VCC', '5V', '3V3', '+24', '+5', 'VIN']);
const isRail = (port) => port.role === 'gnd' || port.role === 'supply+' || RAIL.has(port.id);
const isBoard = (component) => Boolean(definition(component.type).board);

/** Pines de la tarjeta alcanzables desde el componente sin pasar por GND, alimentación ni otra tarjeta (hasta 3 componentes). */
function pinsReaching(project, board, component) {
  const groups = nets(project, 'elec');
  const seen = new Set([component.id]);
  let frontier = [component];
  const found = new Set();
  for (let depth = 0; depth < 4 && frontier.length; depth += 1) {
    const next = [];
    for (const comp of frontier) {
      for (const port of definition(comp.type).ports.filter((p) => p.kind === 'elec' && !isRail(p))) {
        const group = netOf(groups, { c: comp.id, p: port.id });
        const items = members(project, group);
        if (items.some((m) => isRail(m.port) && m.component.id !== comp.id)) continue;
        for (const { component: other, port: op } of items) {
          if (other.id === board.id) found.add(op.id);
          else if (!seen.has(other.id) && !isBoard(other)) {
            seen.add(other.id);
            next.push(other);
          }
        }
      }
    }
    if (found.size) break;
    frontier = next;
  }
  return [...found];
}

const OUT_MODES = new Set(['output', 'servo', 'trig']);
const IN_MODES = new Set(['input', 'input_pullup', 'analog', 'distance']);

/**
 * Papel del componente: 'placa' (es la tarjeta), 'i2c' o 'uart' (módulo de un bus), 'salida' o 'entrada'
 * (lo mueve o lo lee un pin), 'sin-tarjeta' (no depende de ninguna tarjeta) o 'sin-conexion'.
 */
export function roleOf(project, component) {
  if (isBoard(component)) return { role: 'placa', board: component, volts: boardSpec(component).volts };
  for (const board of boards(project)) {
    const rows = pinRows(project, board);
    const volts = boardSpec(board).volts;
    if (busModules(project, board, rows, 'i2c').some((c) => c.id === component.id)) return { role: 'i2c', board, rows, volts };
    if (busModules(project, board, rows, 'uart').some((c) => c.id === component.id)) return { role: 'uart', board, rows, volts };
    const pins = pinsReaching(project, board, component);
    const row = pins.map((id) => rows.find((r) => r.id === id)).find((r) => r && (OUT_MODES.has(r.mode) || IN_MODES.has(r.mode)));
    if (row) return { role: OUT_MODES.has(row.mode) ? 'salida' : 'entrada', board, row, rows, volts };
  }
  if (!boards(project).length) return { role: 'sin-tarjeta' };
  return { role: 'sin-conexion' };
}

// ── Árboles de mediciones ──
// Cada nodo pregunta algo que se mide o se prueba; cada opción lleva a otro nodo o a un resultado.
// Los textos son funciones del contexto: { n: componente, b: tarjeta, p: pin, v: '5 V' o '3.3 V', sup: pin de alimentación }.
const go = (label, next) => ({ label, next });
const fin = (label, tipo, titulo, detalle, accion) => ({ label, result: { tipo, titulo, detalle, accion } });

const ENERGIA = {
  energia: {
    ask: (x) => `¿${x.b} tiene alimentación? Con el multímetro en voltaje de CD, mide entre ${x.sup} y GND de la tarjeta.`,
    options: [go((x) => `Marca cerca de ${x.v}`, null), go(() => 'Marca 0 V o casi nada', 'llega')],
  },
  llega: {
    ask: (x) => `Mide lo que le llega a la tarjeta: ${x.entrada}.`,
    options: [
      go(() => 'Sí llega la alimentación', 'aislar'),
      fin(() => 'Tampoco llega', 'externa', (x) => `La alimentación no llega a ${x.b}`,
        () => 'La tarjeta no recibe energía, así que no puede funcionar nada de lo que tiene conectado.',
        () => 'Revisa el cable USB o la fuente y su conector. Prueba con otro cable o puerto.'),
    ],
  },
  aislar: {
    ask: (x) => `Desconecta todo lo que va a los pines de ${x.b} (deja solo la alimentación) y vuelve a medir entre ${x.sup} y GND.`,
    options: [
      fin((x) => `Ahora marca ${x.v}`, 'externa', () => 'Hay un corto en el circuito externo',
        (x) => `Sin el circuito externo la tarjeta da ${x.v}: algo de lo que tenías conectado jala la alimentación a 0 V.`,
        () => 'Reconecta los componentes uno por uno y mide después de cada uno para encontrar el que provoca el corto.'),
      fin(() => 'Sigue en 0 V', 'interna', (x) => `El regulador de ${x.b} no entrega ${x.v}`,
        (x) => `Le llega alimentación, no tiene nada conectado y aun así no sale ${x.v}: por eliminación, el regulador o la tarjeta están dañados.`,
        () => 'Cambia la tarjeta. Antes de conectar la nueva, corrige el corto o la sobretensión que pudo dañarla.'),
    ],
  },
};

const TREES = {
  'salida/no-enciende': {
    start: 'energia', after: 'pin',
    nodes: {
      ...ENERGIA,
      pin: {
        ask: (x) => `Haz que se cumpla la condición que activa ${x.n} y mide entre ${x.p} y GND.`,
        options: [
          fin((x) => `Marca cerca de ${x.v}`, 'externa', (x) => `${x.b} sí entrega la señal: la falla está después del pin ${x.p}`,
            (x) => `El pin da ${x.v} cuando debe, así que la tarjeta y el programa cumplen. ${x.despues}`,
            () => 'Revisa el cableado entre el pin y el componente, y el componente mismo.'),
          go(() => 'Marca 0 V', 'sin-carga'),
        ],
      },
      'sin-carga': {
        ask: (x) => `Desconecta el cable que sale de ${x.p} (deja el pin al aire) y vuelve a medir con la condición activa.`,
        options: [
          fin((x) => `Ahora marca ${x.v}`, 'externa', (x) => `El circuito externo jala el pin ${x.p} a 0 V`,
            () => 'Sin nada conectado el pin funciona: lo que va conectado tiene un corto a GND o pide más corriente de la que el pin puede dar.',
            () => 'Busca un cable a GND o una resistencia faltante. Un motor, relé o zumbador grande necesita transistor o módulo de relé.'),
          go(() => 'Sigue en 0 V', 'programa'),
        ],
      },
      programa: {
        ask: (x) => `¿${x.b} tiene cargado el programa que generó Rangokit para este proyecto? Si no estás seguro, cárgalo otra vez y repite la medición con el pin al aire.`,
        options: [
          fin(() => 'Con el programa nuevo ya funciona', 'programa', () => 'La tarjeta tenía otro programa',
            () => 'Con el programa correcto el pin responde: la tarjeta estaba corriendo una versión anterior o un programa distinto.',
            () => 'Cada vez que cambies las reglas o la tabla de pines, vuelve a cargar el programa.'),
          go(() => 'Lo cargué y sigue en 0 V', 'otro-pin'),
        ],
      },
      'otro-pin': {
        ask: (x) => `Cambia el cable a otro pin libre, ajústalo en la tabla de pines, carga el programa y mide en el pin nuevo.`,
        options: [
          fin(() => 'En el otro pin sí funciona', 'interna', (x) => `El pin ${x.p} de ${x.b} está dañado`,
            (x) => `Con el programa correcto y sin nada conectado, ${x.p} no entrega voltaje y otro pin sí: por eliminación, el pin quedó dañado. Suele pasar por un corto o por conectarle más de ${x.v}.`,
            () => 'Usa el otro pin. Protege los pines con resistencia y usa transistor o módulo de relé para las cargas grandes.'),
          fin(() => 'Tampoco funciona', 'interna', (x) => `${x.b} no está ejecutando el programa`,
            () => 'Ningún pin responde aunque el programa se cargó: la tarjeta podría estar dañada, o el programa no se está grabando de verdad.',
            (x) => `Carga el ejemplo Blink (Archivo → Ejemplos → Basics). Si tampoco funciona y el IDE no marca error, cambia la tarjeta.`),
        ],
      },
    },
  },
  'salida/siempre': {
    start: 'pin',
    nodes: {
      pin: {
        ask: (x) => `Haz que NO se cumpla la condición que activa ${x.n} y mide entre ${x.p} y GND.`,
        options: [
          fin(() => 'Marca 0 V', 'externa', (x) => `${x.n} recibe energía por otro camino`,
            (x) => `El pin ${x.p} está apagado y ${x.n} sigue encendido: le llega voltaje sin pasar por el pin.`,
            () => 'Busca un cable directo a 5 V, 24 V o 3.3 V, un transistor en corto o un relé con los contactos pegados.'),
          go((x) => `Marca cerca de ${x.v}`, 'al-aire'),
        ],
      },
      'al-aire': {
        ask: (x) => `Desconecta el cable de ${x.p} y vuelve a medir con la condición sin cumplirse.`,
        options: [
          fin(() => 'Ahora marca 0 V', 'externa', (x) => `El circuito externo mete voltaje al pin ${x.p}`,
            () => 'Sin nada conectado el pin queda apagado: algo del circuito externo lo alimenta.',
            () => 'Revisa que ningún cable de alimentación llegue a ese pin.'),
          go((x) => `Sigue en ${x.v}`, 'regla'),
        ],
      },
      regla: {
        ask: (x) => `Revisa la regla que mueve ${x.p} en la tabla de pines: la condición, si la salida es activa en HIGH o en LOW, y carga el programa otra vez.`,
        options: [
          fin(() => 'Corregí la regla y ya funciona', 'programa', () => 'La regla del programa estaba al revés',
            () => 'La condición o el nivel activo dejaban la salida encendida.', () => 'Prueba cada regla en la simulación antes de cargarla.'),
          fin((x) => `La regla está bien y el pin sigue en ${x.v} sin nada conectado`, 'interna', (x) => `El pin ${x.p} de ${x.b} se quedó encendido`,
            () => 'Con el programa correcto y sin nada conectado no se apaga: por eliminación, el pin está dañado.',
            () => 'Usa otro pin y revisa qué pudo dañarlo.'),
        ],
      },
    },
  },
  'salida/debil': {
    start: 'energia', after: 'pin',
    nodes: {
      ...ENERGIA,
      pin: {
        ask: (x) => `Con la condición activa, mide entre ${x.p} y GND.`,
        options: [
          fin((x) => `Marca cerca de ${x.v}`, 'externa', (x) => `El pin da ${x.v}: ${x.n} no recibe lo que necesita`,
            (x) => `La señal está bien; el problema está en lo que alimenta a ${x.n}.`,
            () => 'Revisa que la resistencia no sea demasiado alta, que el componente tenga su propia alimentación si la necesita y que no haya falsos contactos en la protoboard.'),
          go((x) => `Marca menos de ${x.v}`, 'al-aire'),
        ],
      },
      'al-aire': {
        ask: (x) => `Desconecta el cable de ${x.p} y vuelve a medir con la condición activa.`,
        options: [
          fin((x) => `Ahora marca ${x.v}`, 'externa', () => 'El componente pide más corriente de la que da el pin',
            (x) => `Sin carga el pin da ${x.v}; con ${x.n} conectado el voltaje cae.`,
            () => 'Agrega un transistor o un módulo de relé, o revisa que la resistencia no sea demasiado baja.'),
          fin(() => 'Sigue bajo', 'interna', (x) => `El pin ${x.p} de ${x.b} entrega menos voltaje del normal`,
            () => 'Sin nada conectado y con la tarjeta bien alimentada no alcanza su voltaje: por eliminación, el pin está dañado.',
            () => 'Usa otro pin.'),
        ],
      },
    },
  },
  'entrada/no-detecta': {
    start: 'energia', after: 'pin',
    nodes: {
      ...ENERGIA,
      pin: {
        ask: (x) => `Mide entre ${x.p} y GND primero sin accionar ${x.n} y después accionándolo. ¿Cambia el voltaje?`,
        options: [
          go(() => 'Sí cambia (de un valor a otro)', 'programa'),
          fin(() => 'No cambia', 'externa', (x) => `La señal de ${x.n} no llega al pin ${x.p}`,
            (x) => `Accionar ${x.n} no cambia el voltaje del pin, así que la tarjeta no tiene nada que leer.`,
            (x) => `Revisa el cable y ${x.n}. Si es un sensor, que tenga VCC y GND. Si es un botón a GND, el pin necesita pull-up (Entrada con pull-up).`),
        ],
      },
      programa: {
        ask: (x) => `La señal sí llega. Revisa que la regla use ${x.p} con el nivel correcto (con pull-up, presionado es LOW) y carga el programa de Rangokit otra vez.`,
        options: [
          fin(() => 'Ya lo detecta', 'programa', () => 'El programa leía otro pin o el nivel al revés',
            () => 'La señal llegaba bien; el programa no la interpretaba como activa.', () => 'Prueba la regla en la simulación antes de cargarla.'),
          go(() => 'Sigue sin detectarlo', 'otro-pin'),
        ],
      },
      'otro-pin': {
        ask: () => 'Pasa la señal a otro pin libre, ajústalo en la tabla de pines y carga el programa.',
        options: [
          fin(() => 'En el otro pin sí lo detecta', 'interna', (x) => `La entrada ${x.p} de ${x.b} no lee`,
            (x) => `El voltaje cambia en ${x.p}, el programa es correcto y otro pin sí lee: por eliminación, la entrada está dañada.`,
            () => 'Usa el otro pin. Nunca le conectes más voltaje del que soporta la tarjeta.'),
          fin(() => 'Tampoco', 'indeterminada', () => 'No se pudo decidir con estas mediciones',
            () => 'La señal cambia, pero ningún pin la lee: puede ser el programa cargado o la tarjeta.',
            () => 'Carga un programa mínimo que solo lea el pin y lo muestre en el monitor serie. Si tampoco cambia, la tarjeta está dañada.'),
        ],
      },
    },
  },
  'entrada/falso': {
    start: 'pin',
    nodes: {
      pin: {
        ask: (x) => `Sin accionar ${x.n}, mide entre ${x.p} y GND durante unos segundos.`,
        options: [
          fin(() => 'Varía o marca valores intermedios', 'externa', (x) => `El pin ${x.p} está flotando`,
            () => 'Sin una resistencia que lo fije, el pin capta ruido y la tarjeta lee pulsos que no existen.',
            () => 'Usa Entrada con pull-up (botón a GND) o agrega una resistencia de 10 kΩ a GND o a la alimentación.'),
          fin(() => 'Se queda fijo', 'programa', () => 'El programa espera el nivel contrario',
            () => 'El pin está estable en reposo, pero la regla lo toma como activo.', () => 'Cambia el nivel activo de la entrada o la condición de la regla.'),
        ],
      },
    },
  },
  'i2c/no-responde': {
    start: 'vcc',
    nodes: {
      vcc: {
        ask: (x) => `Mide entre VCC y GND de ${x.n}, en el propio módulo.`,
        options: [
          go((x) => `Marca cerca de ${x.v}`, 'scanner'),
          fin(() => 'Marca 0 V', 'externa', (x) => `${x.n} no tiene alimentación`,
            () => 'Sin VCC y GND el módulo no responde, aunque SDA y SCL estén bien.', () => 'Revisa los cables de VCC y GND del módulo.'),
        ],
      },
      scanner: {
        ask: () => 'Carga el ejemplo «I2C scanner» (búscalo como i2c_scanner) con los mismos pines SDA y SCL y abre el monitor serie. ¿Aparece alguna dirección?',
        options: [
          fin(() => 'Sí aparece la dirección del módulo', 'programa', (x) => `${x.b} sí ve a ${x.n}: falla el programa`,
            () => 'El bus funciona y el módulo contesta, así que el problema está en el programa.',
            (x) => `Revisa la dirección del módulo en el programa y los pines de Wire.begin.${x.extra}`),
          go(() => 'No aparece nada', 'cruzados'),
        ],
      },
      cruzados: {
        ask: () => 'Revisa que SDA vaya a SDA y SCL a SCL (es común invertirlos). Corrige si hace falta y repite el scanner.',
        options: [
          fin(() => 'Estaban invertidos; ya aparece', 'externa', () => 'SDA y SCL estaban invertidos', () => 'Con los cables al revés el bus no funciona.', () => 'Deja una etiqueta en cada cable del bus.'),
          go(() => 'Están bien y sigue sin aparecer', 'otro-modulo'),
        ],
      },
      'otro-modulo': {
        ask: () => 'Conecta en los mismos pines otro módulo I2C que sepas que funciona y repite el scanner.',
        options: [
          fin(() => 'El otro módulo sí aparece', 'externa', (x) => `${x.n} está dañado`,
            () => 'Con los mismos pines y el mismo programa otro módulo contesta: el problema es el módulo, que es un componente externo.', () => 'Cambia el módulo.'),
          fin(() => 'Tampoco aparece', 'interna', (x) => `Los pines del bus I2C de ${x.b} no responden`,
            () => 'Ningún módulo contesta con el cableado y la alimentación correctos: por eliminación, los pines del bus o la tarjeta están dañados.',
            () => 'En un ESP32, prueba otros dos pines para SDA y SCL (se eligen en el programa). En un Uno, cambia la tarjeta.'),
        ],
      },
    },
  },
  'uart/no-lee': {
    start: 'vcc',
    nodes: {
      vcc: {
        ask: (x) => `Mide entre VCC y GND de ${x.n}.`,
        options: [
          go((x) => `Marca cerca de ${x.v}`, 'luz'),
          fin(() => 'Marca 0 V', 'externa', (x) => `${x.n} no tiene alimentación`, () => 'Sin alimentación no puede leer.', () => 'Revisa los cables de VCC y GND.'),
        ],
      },
      luz: {
        ask: (x) => `Pon un dedo en ${x.n}. ¿Se enciende su luz o su anillo?`,
        options: [
          go(() => 'Sí se enciende', 'txrx'),
          fin(() => 'No se enciende', 'externa', (x) => `${x.n} no despierta`,
            () => 'Tiene alimentación pero no reacciona al dedo: el lector o su cable de WAKEUP pueden estar dañados.', () => 'Prueba con otro lector.'),
        ],
      },
      txrx: {
        ask: (x) => `El TX del lector debe ir al pin que recibe en ${x.b}, y su RX al que transmite. Intercambia TX y RX y prueba de nuevo.`,
        options: [
          fin(() => 'Ya funciona', 'externa', () => 'TX y RX estaban invertidos', () => 'Lo que uno transmite lo debe recibir el otro.', () => 'Etiqueta los cables de la comunicación serie.'),
          go(() => 'Sigue sin leer', 'ejemplo'),
        ],
      },
      ejemplo: {
        ask: () => 'Carga el ejemplo de la librería del lector (por ejemplo, Adafruit Fingerprint) con los mismos pines. ¿Encuentra el sensor?',
        options: [
          fin(() => 'Sí lo encuentra', 'programa', () => 'El lector funciona: falla el programa',
            () => 'Con el ejemplo de la librería el lector responde.', () => 'Revisa los pines y la velocidad del puerto serie en tu programa.'),
          go(() => 'No lo encuentra', 'otros-pines'),
        ],
      },
      'otros-pines': {
        ask: () => 'Pasa TX y RX a otros dos pines libres, ajústalos en el ejemplo y prueba de nuevo.',
        options: [
          fin(() => 'Con otros pines sí funciona', 'interna', (x) => `Los pines serie que usabas en ${x.b} están dañados`,
            () => 'El mismo lector funciona en otros pines: por eliminación, los pines anteriores están dañados.', () => 'Usa los pines nuevos.'),
          fin(() => 'Tampoco', 'externa', (x) => `${x.n} probablemente está dañado`,
            () => 'Tiene alimentación, despierta, y no contesta en ningún par de pines: lo más probable es el lector.', () => 'Prueba con otro lector antes de cambiar la tarjeta.'),
        ],
      },
    },
  },
  'placa/no-enciende': { start: 'energia', after: null, nodes: { ...ENERGIA } },
  'placa/no-carga': {
    start: 'puerto',
    nodes: {
      puerto: {
        ask: () => 'Al conectar la tarjeta, ¿la computadora la reconoce? (en el IDE de Arduino aparece un puerto nuevo en Herramientas → Puerto)',
        options: [go(() => 'Sí aparece el puerto', 'ide'), go(() => 'No aparece', 'cable')],
      },
      cable: {
        ask: () => 'Prueba con otro cable USB que sea de datos (muchos solo cargan) y otro puerto de la computadora.',
        options: [
          fin(() => 'Con otro cable ya aparece', 'externa', () => 'El cable USB solo carga o está dañado', () => 'Sin las líneas de datos la computadora no ve la tarjeta.', () => 'Marca el cable bueno para no confundirlo.'),
          go(() => 'Sigue sin aparecer', 'driver'),
        ],
      },
      driver: {
        ask: (x) => x.esp32
          ? 'Mantén presionado BOOT mientras conectas el ESP32 y suéltalo después. ¿Aparece el puerto?'
          : 'Las tarjetas compatibles suelen usar el chip CH340: instala su controlador y conecta otra vez. ¿Aparece el puerto?',
        options: [
          fin(() => 'Sí aparece', 'programa', () => 'Faltaba el controlador o el modo de carga',
            () => 'La tarjeta funciona; la computadora necesitaba el controlador o el modo de carga.', () => 'Repite el mismo paso si vuelve a pasar.'),
          fin(() => 'Tampoco', 'interna', (x) => `El puerto USB de ${x.b} no responde`,
            () => 'Con otro cable, otro puerto y el controlador correcto no la reconoce: por eliminación, el conector o el chip USB de la tarjeta están dañados.', () => 'Cambia la tarjeta.'),
        ],
      },
      ide: {
        ask: () => 'En el IDE, revisa que la tarjeta y el puerto seleccionados sean los correctos e intenta cargar otra vez.',
        options: [
          fin(() => 'Ya carga', 'programa', () => 'Estaba seleccionada otra tarjeta o puerto', () => 'El IDE intentaba cargar con una configuración distinta.', () => 'Revisa tarjeta y puerto cada vez que cambies de computadora.'),
          go(() => 'Sigue fallando', 'serie'),
        ],
      },
      serie: {
        ask: (x) => x.esp32
          ? 'Desconecta todo lo que va a los pines de la tarjeta e intenta cargar con solo el cable USB.'
          : 'Desconecta lo que va a D0 y D1 (el puerto serie que usa la carga) e intenta otra vez.',
        options: [
          fin(() => 'Así sí carga', 'externa', () => 'Algo conectado interfiere con la carga', () => 'Sin los componentes externos la carga funciona.', () => 'Desconecta esos componentes al cargar o muévelos a otros pines.'),
          fin(() => 'Tampoco carga', 'interna', (x) => `${x.b} no acepta programas`,
            () => 'Se reconoce el puerto, la configuración es correcta y no hay nada conectado: por eliminación, la tarjeta o su cargador de arranque están dañados.', () => 'Cambia la tarjeta o regraba su cargador de arranque.'),
        ],
      },
    },
  },
};

export const treeOf = (role, symptom) => TREES[`${role}/${symptom}`] ?? null;
export const treeKeys = () => Object.keys(TREES);

// Qué revisar después del pin, según el componente.
const DESPUES = {
  led: 'Revisa la polaridad del LED (la pata larga hacia el pin) y que no esté quemado.',
  'led-solo': 'Revisa la polaridad del LED (la pata larga hacia el pin), su resistencia y que no esté quemado.',
  'led-rgb': 'Revisa que el cátodo común vaya a GND y que cada color tenga su resistencia.',
  zumbador: 'Revisa el transistor, la resistencia de su base y que el zumbador llegue a su alimentación.',
  'modulo-rele': 'Revisa que el módulo tenga VCC y GND, y lo que conecta el contacto del relé.',
  servo: 'Revisa que el servo tenga su propia alimentación de 5 V con GND común a la tarjeta.',
  'motor-dc': 'Un motor necesita transistor o módulo: revisa ese circuito y su alimentación.',
};

function context(project, component, info) {
  const b = info.board;
  const spec = b ? boardSpec(b) : null;
  const v = spec ? `${spec.volts === 3.3 ? '3.3' : spec.volts} V` : '';
  return {
    n: component.label,
    b: b?.label ?? '',
    p: info.row?.id ?? '',
    v,
    sup: spec?.esp32 ? '3V3' : '5V',
    esp32: Boolean(spec?.esp32),
    entrada: spec?.esp32 ? 'en el pin 5V del Super Mini o en el cable USB' : 'en el conector USB o, si usas fuente, en VIN',
    despues: DESPUES[component.type] ?? 'Revisa el cable y el componente, y que tenga su alimentación si la necesita.',
    extra: definition(component.type).oled ? ' Las pantallas de 1.3" usan el controlador SH1106 y las de 0.96" el SSD1306.'
      : component.type === 'lcd-i2c' ? ' Si la LCD enciende pero no se ven letras, gira el potenciómetro de contraste de su módulo.' : '',
  };
}

const textOf = (value, x) => (typeof value === 'function' ? value(x) : value);

/** Hallazgos seguros antes de medir: errores del diagrama sobre este componente y su tarjeta, y el programa. */
export function staticChecks(project, component, info, findings = []) {
  const ids = new Set([component.id]);
  const out = findings
    .filter((f) => (f.where ?? []).some((id) => ids.has(id)))
    .map((f) => ({ tipo: 'externa', segura: f.level === 'error', text: f.text }));
  if (info.role === 'salida' && info.row?.mode === 'output') {
    const rules = info.board.config.rules ?? [];
    if (!rules.some((r) => r.output === info.row.id)) {
      out.push({ tipo: 'programa', segura: true, text: `Ninguna regla del programa activa ${info.row.id}: ${component.label} nunca se va a encender. Agrega una regla en la tabla de pines.` });
    }
  }
  if (info.role === 'entrada' && ['input', 'input_pullup'].includes(info.row?.mode)) {
    const rules = info.board.config.rules ?? [];
    if (!rules.some((r) => r.input === info.row.id)) {
      out.push({ tipo: 'programa', segura: false, text: `Ninguna regla usa ${info.row.id}: la tarjeta lo lee, pero no hace nada con él.` });
    }
  }
  return out;
}

/**
 * Empieza el diagnóstico de un componente con un síntoma. `findings` son los de la revisión del proyecto.
 * Devuelve el estado: { componentId, symptom, role, checks, node, history, result }.
 */
export function startDiagnosis(project, componentId, symptom, findings = []) {
  const component = project.components.find((c) => c.id === componentId);
  if (!component) throw new Error('No encontré ese componente en el proyecto.');
  const info = roleOf(project, component);
  const checks = info.role === 'sin-tarjeta' || info.role === 'sin-conexion' ? [] : staticChecks(project, component, info, findings);
  const tree = treeOf(info.role, symptom);
  const state = { componentId, symptom, role: info.role, checks, node: tree?.start ?? null, history: [], result: null };
  if (!tree) {
    state.result = info.role === 'sin-tarjeta'
      ? { tipo: 'externa', titulo: 'Este sistema no tiene tarjeta', detalle: 'Sin Arduino ni ESP32 no hay falla interna de tarjeta posible: la causa está en el cableado, la alimentación o un componente.', accion: 'Corrige lo que marca la revisión y mide la alimentación de cada componente.' }
      : info.role === 'sin-conexion'
        ? { tipo: 'externa', titulo: `${component.label} no está conectado a ningún pin de la tarjeta`, detalle: 'Sin conexión a la tarjeta, ella no lo puede mover ni leer.', accion: 'Conéctalo a un pin libre y revisa la tabla de pines.' }
        : { tipo: 'indeterminada', titulo: 'Todavía no tengo guía para este síntoma', detalle: 'Rangokit aún no tiene mediciones para este caso.', accion: 'Mide la alimentación del componente y revisa lo que marca la revisión.' };
  }
  return state;
}

/** Pregunta actual con sus opciones ya redactadas, o null si ya hay resultado. */
export function currentQuestion(project, state) {
  if (state.result || !state.node) return null;
  const component = project.components.find((c) => c.id === state.componentId);
  const info = roleOf(project, component);
  const x = context(project, component, info);
  const node = treeOf(state.role, state.symptom).nodes[state.node];
  return { ask: textOf(node.ask, x), options: node.options.map((o) => textOf(o.label, x)) };
}

/** Responde la pregunta actual con el índice de la opción. Devuelve el estado nuevo. */
export function answer(project, state, index) {
  if (state.result || !state.node) return state;
  const component = project.components.find((c) => c.id === state.componentId);
  const info = roleOf(project, component);
  const x = context(project, component, info);
  const tree = treeOf(state.role, state.symptom);
  const node = tree.nodes[state.node];
  const option = node.options[index];
  if (!option) throw new Error('Esa respuesta no existe.');
  const history = [...state.history, { ask: textOf(node.ask, x), answer: textOf(option.label, x) }];
  if (option.result) {
    const r = option.result;
    return { ...state, history, node: null, result: { tipo: r.tipo, titulo: textOf(r.titulo, x), detalle: textOf(r.detalle, x), accion: textOf(r.accion, x) } };
  }
  // next: null en el árbol de energía significa "seguir con el árbol del síntoma".
  const next = option.next ?? tree.after;
  if (!next) {
    return { ...state, history, node: null, result: { tipo: 'indeterminada', titulo: `${x.b} sí tiene alimentación`, detalle: `La tarjeta recibe ${x.v}, así que el problema no es su alimentación.`, accion: 'Si aun así no hace nada, revisa que tenga cargado el programa y su LED de encendido.' } };
  }
  return { ...state, history, node: next };
}
