# Rangokit

Simulador abierto de electroneumática para estudiantes. Simula el circuito, detecta la falla y da pistas graduales. Usa español de México en la interfaz, documentación y mensajes.

## Comandos

- `npm test`: pruebas del motor.
- `npm run build`: genera `dist/index.html`.

Ejecuta ambos antes de dar un cambio por terminado.

## Estructura

- `src/engine.js`: motor genérico. No debe conocer prácticas específicas.
- `src/practices/`: circuito, simulación y diagnóstico de cada práctica.
- `src/ui.js`, `src/styles.css`, `src/index.template.html`: interfaz de la práctica guiada.
- `src/editor/`: editor de proyectos libres. `catalog.js` (componentes y filtros), `project.js` (modelo y revisión del cableado), `arduino.js` (tabla de pines, revisión y generación del sketch), `calc.js` (ley de Ohm y valores comerciales), `rango.js` (Rango: análisis del proyecto, reconocimiento de problemas y ejemplos verificados), `learn.js` (clasificador Naive Bayes local), `web.js` (búsqueda opcional en GitHub), `sim.js` (simulación en tiempo real de los proyectos libres), `dialog.js` (conversación guiada con Rango) y `ui.js` (interfaz). Estilos en `src/editor.css`.
- Los módulos con librería o protocolo propio usan modos de pin automáticos (`servo`, `trig`, `distance`, `i2c`, `uart`) declarados en `PIN_MODES` con `auto: true`; `generateSketch` agrega sus librerías.
- Placas: `BOARDS` en `arduino.js` (Uno y ESP32-S3 Super Mini) define pines, I2C fijo o libre, puerto serie y tensión; `boardSpec(board)` la obtiene. Los pines de 3.3 V llevan `v33` y la revisión los protege de 5 V. Un bus I2C o serie suele tener varios módulos: usa `busModules` y no el componente deducido de un pin. Las pantallas muestran datos de módulos con `TOKENS`/`tokensOf` (`{HORA}`, `{FECHA}`, `{HUELLA}`, `{TECLA}`). El lector de huella (`fingerprint`) y el teclado (`keypad`) se accionan con `fingerprint()` y `pressKey()` de `sim.js`.
- Las uniones internas de un componente (columnas y rieles de la protoboard, patas del botón táctil) se declaran con `bus` en `catalog.js`; `internalEdges` (`project.js`) las agrega a las redes y a la simulación.
- Laboratorio de energías renovables: `catalog-energia.js` (componentes, parámetros editables en `energy.params` y tipos de conexión `pot`, `eje` y `agua`) y `energia.js` (balance de potencia por bus, ejes con multiplicadoras, agua con tanques, ambiente, tablero y revisión `reviewEnergy`). `sim.js` llama a `createEnergy` y `stepEnergy`; las simplificaciones están en `ENERGY_SIMPLIFICATIONS` y se muestran en la interfaz. `param(component, key)` en `catalog.js` lee un parámetro con su valor por omisión y sus límites.
- Tutoriales: `tutorial.js` define un proyecto de prueba por sistema con pasos declarativos (agregar, conectar, ajustar, regla, revisar, ejecutar, probar, ambiente y 3D). Cada paso se revisa con una regla (`stepDone`) y los de armado tienen `applyStep` («Hazlo por mí»). Un sistema nuevo necesita su tutorial; la prueba en `test/tutorial.test.js` lo recorre completo, incluida la simulación.
- Prácticas para empresas: tutoriales con `audience: 'empresa'` y un `context` que explica para quién son; la interfaz los lista aparte («Para empresas: verifica el sistema antes de instalarlo»). El paso `quote` se cumple al abrir la pestaña Cotización (`ctx.quoteSeen`).
- Cotización: `cotizacion.js` (sin DOM, con pruebas) tiene `PRICES`, precios de referencia en pesos sin IVA por tipo de componente (`compra`, `prototipo` o `entorno`; los de energía con `per`, según un parámetro), y `quoteOf(project)` arma materiales, consumibles, mano de obra, utilidad, IVA y total. Los ajustes y precios editados viven en `project.quote` y se limpian con `settingsOf`. Todo componente nuevo necesita su precio en `PRICES` (la prueba lo exige). Está en todos los planes (`cotizacion` en `ALWAYS_FREE`).
- Diagnóstico del circuito real: `diagnostico.js` (sin DOM, con pruebas). `roleOf` deduce el papel del componente (salida, entrada, módulo I2C o serie, tarjeta, sin tarjeta) siguiendo las redes hasta un pin sin pasar por GND ni alimentación. `staticChecks` junta lo seguro (errores de la revisión sobre el componente y salidas que ninguna regla activa). Los árboles `TREES` (uno por papel y síntoma de `SYMPTOMS`) guían mediciones con multímetro y terminan en `externa`, `programa`, `interna` o `indeterminada`. La pestaña Diagnóstico del editor los recorre. Todo síntoma nuevo necesita su árbol (la prueba lo exige).
- Vista 3D: `escena3d.js` describe la escena sin WebGL (modelos de cada componente con figuras básicas, acomodo desde el plano, recorrido de conexiones y `pose` a partir de `view(sim)`) y tiene pruebas; `vista3d.js` la dibuja con Three.js y solo lee el estado de la simulación, nunca simula por su cuenta. Todo componente nuevo necesita su caso en `model()` (si no, sale como caja). Three.js es la única dependencia: está copiada en `vendor/` (no se instala con npm), el build la copia a `dist/vendor/` y se carga con `import()` solo al abrir la vista 3D. El build no entiende `import { a as b }`.
- Atlas: `atlas.js` (sin DOM, con pruebas) convierte lo dicho en acciones (`parseCommand`), arma los consejos con reglas sobre el proyecto y la simulación (`advise`, `pickTip` con tiempo de espera) y adapta el texto para la voz (`speakable`). La interfaz (`ui.js`, funciones `atlas*`) solo maneja el micrófono (`SpeechRecognition`), la voz (`speechSynthesis`) y ejecuta las acciones con las funciones del editor. Cada paso de tutorial tiene su frase de voz (`voiceHint`) y la prueba confirma que Atlas la entiende como ese paso: un tutorial nuevo debe pasarla.
- `src/account.js` (cliente de la cuenta de docente, sin DOM) y `src/account-ui.js` (botón y diálogo). El servidor es el de Phoenix Office: rutas `/fenix/v1/rangokit/*` en el repositorio Phoenix-Office.
- `src/plans.js`: configuración central de planes, consulta del plan de una cuenta (`planOf`, `includes`, `canUse`) y migración del campo `plan`. `src/plans-page.js` y `src/plans.css` generan la página estática `/planes`. No hay cobros: toda función nueva de pago se declara con `available: false`.
- `scripts/build.mjs`: une todo en un solo HTML y genera `dist/planes/index.html`. Cada módulo queda en su propio ámbito; un archivo nuevo se agrega a `MODULES` después de sus dependencias.
- `src/marca/`: logo de Rangokit. `rangokit-logo.png` (512 px, fondo transparente) es la versión de trabajo y `rangokit-logo-original.png` el archivo original. El build incrusta `favicon.png` y `logo-encabezado.png` en el HTML (página principal y `/planes`) y copia a `dist/` `apple-touch-icon.png` y `og-rangokit.png` (vista previa al compartir, con dirección absoluta tomada de `homepage` en `package.json`).
- `test/`: pruebas del motor y del editor.

## Reglas del proyecto

- La detección de fallas sale de reglas verificables sobre el estado del simulador.
- La IA, cuando exista, solo explicará hallazgos del simulador. Nunca decidirá por sí sola la falla.
- Rango reconoce el tipo de problema con un clasificador Naive Bayes que corre en el navegador (`learn.js`), entrenado con `TRAINING` y con lo que el estudiante confirma. El modelo solo reconoce y ordena; los errores de cableado los deciden reglas fijas. Si la evidencia es poca, Rango dice que no reconoce el problema y hace preguntas.
- Todo ejemplo nuevo de Rango lleva enunciados de entrenamiento, palabras de búsqueda y pruebas que confirmen que se arma sin errores y que funciona en la simulación.
- Privacidad: el enunciado y los proyectos nunca salen del navegador. La cuenta es solo para docentes y opcional: envía únicamente correo, contraseña y códigos de verificación al servidor de DDTEC. El simulador, las prácticas y las pistas nunca piden cuenta. Atlas no graba audio ni lo envía a DDTEC: el micrófono solo se abre cuando el usuario lo pide y la transcripción la hace el navegador (Chrome y Edge usan su servicio en línea, y la interfaz lo dice). La búsqueda en GitHub es opcional, la inicia el estudiante y solo envía las palabras de búsqueda visibles y editables. Los resultados externos se muestran como enlaces sin verificar.
- Si no se puede determinar la causa, el sistema debe decirlo y sugerir qué medir.
- Una falla interna de la tarjeta nunca se afirma con el diagrama: solo se concluye por eliminación, cuando las mediciones descartan lo externo y el programa, y el texto lo dice.
- Toda regla de falla nueva lleva una prueba.
- Las ayudas son graduales: pista, componente y corrección.
- Mantén el proyecto sin dependencias mientras sea posible. La excepción es Three.js para la vista 3D, copiado en `vendor/` y cargado solo al abrirla.
- La simulación debe declarar sus simplificaciones. No prometas que un circuito real funcionará.
- La cotización usa precios de referencia aproximados, declarados como tales con su fecha (`PRICES_DATE`). No los presentes como precios exactos ni como oferta de venta.

## Alcance actual

Versión 0.1: demo de una sola práctica, más un editor de proyectos libres en beta. El editor arma circuitos neumáticos, electroneumáticos, con Arduino Uno (incluidos servo, ultrasónico y pantalla LCD I2C) o ESP32-S3 (pantalla OLED, teclado 4×4, reloj DS3231 y lector de huella simulado por serial), electrónicos en protoboard y sistemas de energías renovables (potencia, ejes y agua), revisa el cableado con reglas fijas, genera el sketch y simula el proyecto en tiempo real con simplificaciones declaradas en `sim.js` y en la interfaz. El resto del prototipo funcional (diagnóstico de fallas en proyectos libres, 10 a 15 fallas reales y 3 prácticas) depende de la validación con estudiantes y docentes.
