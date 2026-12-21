# Pendientes

Bitácora del proyecto: en qué punto está, qué falta por decidir y qué detalles
se dejaron para más adelante. Sirve para retomar el trabajo en otra sesión, o
con otra persona, sin depender de la memoria de nadie.

El diseño y sus motivos no van aquí, sino en [ARCHITECTURE.md](ARCHITECTURE.md).

## Cómo se usa

- Se lee antes de empezar a trabajar.
- Lo que surge y no se resuelve en el momento se apunta aquí, en el mismo
  commit que lo origina. Cada entrada dice qué falta, por qué importa y cuándo
  toca.
- Lo resuelto se mueve a [Resueltos](#resueltos) con su fecha.
- [Estado](#estado) se actualiza al terminar cada paso del plan.
- Los ids (`D-01`, `T-01`) no se reutilizan.

## Estado

Actualizado el 21 de diciembre de 2026.

- **Hecho:** pasos 1 a 9 del plan (herramientas, base y bus, splitview,
  modelo del árbol, grid, dock, drag & drop, API pública y adaptador de
  React) y pasos 10.1 (ventanas flotantes y sistema de plugins) y 10.2
  (maximizar un grupo), fusionados en `main`. Entraron con los pull requests
  1 a 10 de GitHub.
  `@chinampa/core` y `@chinampa/react` siguen marcados como privados (D-04).
- **El paso 10 va por partes**, cada una en su rama y con su pull request:
  ventanas flotantes (10.1), maximizar (10.2), accesibilidad y teclado
  (10.3) y popout (10.4). Son cuatro trabajos distintos, y juntos no se
  podrían revisar.
- **Hecho:** paso 10.3, accesibilidad y teclado, en la rama `feature/a11y`,
  subida a GitHub y a la espera de que el usuario abra y fusione su pull
  request. El core trae lo que hace falta para llegar a todo sin puntero:
  cada tira de pestañas es una sola parada del tabulador y se
  recorre con las flechas, `Supr` cierra una pestaña, los sashes se mueven
  con las flechas y el contenido de cada panel es el `tabpanel` de su
  pestaña (`dock.contentId`). El plugin `@chinampa/core/keyboard` pone los
  atajos de lo que el puntero hace arrastrando: `F6` cambia de grupo,
  `Mayús+flecha` mueve el panel, y hay atajos para maximizar, flotar y
  manejar las ventanas. Para él, `PluginContext` tiene dos puntos más:
  `resolveDrop` y `rectOf`. El adaptador de React no ha cambiado. Hay 1210
  tests unitarios (1171 del core y 39 del adaptador) y 142 e2e; el core pesa
  19,52 KB gzip de 25, `floating` 1,51 de 2, `maximize` 0,46 de 1,
  `keyboard` 2,16 de 2,5 y el adaptador 2,17 de 3. Lo que se decidió y por
  qué está en «Decisiones de accesibilidad y teclado» de
  [ARCHITECTURE.md](ARCHITECTURE.md), y lo que quedó abierto, en la tabla
  «Accesibilidad y teclado» de más abajo. No se ha probado con un lector de
  pantalla (T-75).
- **Hecho:** paso 10.4, ventanas popout, el último del plan, en la rama
  `feature/popout`, subida a GitHub y a la espera de que el usuario abra y
  fusione su pull request. Sale de `feature/a11y`, así que su pull request
  va después del 10.3: hasta que ese se fusione, enseña también sus commits.
  Una ventana del layout con `popout: true` se
  pinta en una ventana propia del navegador, para llevarla a otra pantalla.
  El core sabe pintar una ventana en una raíz de otro documento
  (`hostWindow`) y arrastrar entre raíces guiándose por la pantalla; el
  plugin `@chinampa/core/popout` abre la ventana del navegador, la viste
  como la página, saca lo que se suelta fuera de todas las ventanas, apunta
  en el layout dónde la deja el usuario y devuelve sus paneles al dock
  cuando se cierra. `floating`, `maximize` y `keyboard` valen también dentro
  de una popout, y en React el componente de un panel recibe
  `ownerDocument`. Para todo ello, `PluginContext` tiene tres puntos más:
  `hostWindow`, `decorateRoots` y la opción `outside` de `addDropResolver`.
  Hay 1435 tests unitarios (1390 del core y 45 del adaptador) y 155 e2e; el
  core pesa 21,83 KB gzip de 25, `floating` 1,62 de 2, `maximize` 0,48 de
  1, `keyboard` 2,25 de 2,5, `popout` 2,43 de 3 y el adaptador 2,22 de 3.
  Con el plan completo, `@chinampa/core` y `@chinampa/react` pasan a la
  versión 0.2.0.
  Lo que se decidió y por qué está en «Decisiones de las ventanas popout»
  de [ARCHITECTURE.md](ARCHITECTURE.md), y lo que quedó abierto, en la tabla
  «Ventanas popout» de más abajo. Solo se ha probado en Edge (T-82).
- **Hecho:** los pasos 10.3 y 10.4 ya están en `main`, con los pull
  requests 12 y 13.
- **En curso: los pendientes de este documento, por lotes,** cada uno en su
  rama y con su pull request. El primero, `feature/pendientes-api`, sale de
  `main` y está subido, a la espera de su pull request: opciones del grupo nuevo y su tamaño al añadir un
  panel (T-40, T-16), `removeWindow` y `windowOf` (T-59), `minimumSize`
  (T-22), eventos de los grupos (T-41) y del arrastre (T-31), gestos que se
  deshacen como un paso (T-20, T-52, T-89), el máximo de las ventanas
  (T-50), el foco al cerrar el último panel (T-77), el grupo único que no
  se maximiza (T-67) y la integración continua (T-11, T-42). Hay 1485 tests
  unitarios (1440 del core y 45 del adaptador) y 155 e2e; el core pesa
  22,45 KB gzip de 25, `floating` 1,71 de 2, `keyboard` 2,27 de 2,5 y
  `popout` 2,48 de 3. Lo que se decidió está en «Decisiones de los
  pendientes de la API» de [ARCHITECTURE.md](ARCHITECTURE.md).
- **Hecho, sin subir:** el segundo lote, `feature/pendientes-cabecera`, que
  sale de `feature/pendientes-api`: hasta que esa se fusione, su pull
  request enseña también sus commits. Las pestañas que no caben se
  desplazan y tienen una lista con todas (T-27), con la tira llena queda de
  dónde coger el grupo (T-33), las cabeceras tienen una zona de acciones y
  `PluginContext` el punto `decorateHeaders` para llenarla (T-62), con el
  botón de maximizar como primer uso, y las ventanas que no son un solo
  grupo con cabecera llevan una barra que las mueve (T-48, T-57). Hay 1513
  tests unitarios (1468 del core y 45 del adaptador) y 161 e2e; el core
  pesa 23,13 KB gzip de 25, `floating` 1,92 de 2 y `maximize` 0,78 de 1. Lo
  que se decidió está en «Decisiones de las cabeceras y la barra de las
  ventanas» de [ARCHITECTURE.md](ARCHITECTURE.md). `floating` está casi en
  su presupuesto: lo siguiente que se le añada pide subirlo o sacar algo.
- **Hecho, sin subir:** el tercer lote, `feature/pendientes-a11y`, que sale
  de `feature/pendientes-cabecera`. Los sashes de un layout son una sola
  parada del tabulador (T-71), el contenido de un grupo sin pestañas es un
  `group` (T-72) y una ventana que flota tiene rol y nombre (T-76). El
  plugin `keyboard` recorre el dock con el tabulador en el orden en que se
  lee (T-09), dice a un lector de pantalla lo que hacen sus atajos (T-70),
  mueve grupos enteros (T-69), cierra ventanas (T-76), se queda sus atajos
  sobre un panel aunque no hagan nada (T-74) y atiende las teclas que un
  iframe le reenvía por el bus (T-73). Hay 1554 tests unitarios (1509 del
  core y 45 del adaptador) y 168 e2e; el core pesa 23,50 KB gzip de 25 y
  `keyboard` 3,61 de 4: su presupuesto ha subido de 2,5. Lo que se decidió
  está en las decisiones 16 a 23 de «Decisiones de accesibilidad y teclado»
  de [ARCHITECTURE.md](ARCHITECTURE.md). Sigue sin probarse con un lector
  de pantalla (T-75).
- **Hecho, sin subir:** el cuarto lote, `feature/pendientes-popout`, que
  sale de `feature/pendientes-a11y`. `updateWindow` mueve la ventana del
  navegador de una popout abierta y le cambia el tamaño (T-80), el plugin
  repasa las hojas de estilo que cambian sin avisar (T-83), la ventana
  recién abierta no se ve hasta que cargan sus hojas `<link>` (T-84), la que
  espera un gesto lo dice con `dock-window-blocked` y `onBlocked` (T-85),
  `Ctrl+Alt+Intro` saca un panel a una popout (T-86) y la opción `bare`
  oculta la cabecera de la que es un solo panel (T-88). Hay 1572 tests
  unitarios (1527 del core y 45 del adaptador) y 171 e2e; `keyboard` pesa
  3,66 KB gzip de 4 y `popout` 3,11 de 3,5: su presupuesto ha subido de 3.
  Lo que se decidió está en las decisiones 17 a 21 de «Decisiones de las
  ventanas popout» de [ARCHITECTURE.md](ARCHITECTURE.md). No entraron un
  grupo maximizado por ventana (T-79), que cambia el modelo y espera a que
  el usuario diga si lo quiere; el zoom (T-81), ni lo que solo se puede
  probar a mano o con otros navegadores (T-82, T-87).
- **Hecho, sin subir:** el quinto lote, `feature/pendientes-react`, que
  sale de `feature/pendientes-popout`. `components` y `headers` se
  resuelven por nombre cada vez que hacen falta, así que en `<Dock>` se
  pueden cambiar, y los mínimos de los grupos también (T-43); un
  componente pide el tamaño de su panel con `usePanelSize` (T-44); la prop
  `layout` lleva el layout en un almacén o en la URL (T-45), y la
  hidratación está probada (T-46). Hay 1595 tests unitarios (1536 del core
  y 59 del adaptador) y 172 e2e; el core pesa 23,59 KB gzip de 25 y el
  adaptador 2,55 de 3. Lo que se decidió está en las decisiones 13 a 16 de
  «Decisiones del adaptador de React» de
  [ARCHITECTURE.md](ARCHITECTURE.md). Quedan `header` y `labels`, que
  siguen leyéndose al montar (T-99), la cabecera que llega tarde (T-100)
  y probarlo en un framework de verdad (T-101).
- **Siguiente:** los lotes de pendientes están hechos; falta subirlos y
  abrir sus PR, en orden: `feature/pendientes-cabecera`,
  `feature/pendientes-a11y`, `feature/pendientes-popout` y
  `feature/pendientes-react`, cada una sale de la anterior. Lo que queda
  abierto espera a una persona: probar con un lector de pantalla (T-75),
  con dos pantallas y otros navegadores (T-82, T-87) y con las cámaras de
  verdad (T-04), y decidir si se quiere un grupo maximizado por ventana
  (T-79). Las
  decisiones del usuario siguen abiertas: publicar en npm (D-04) y el
  adaptador de Vue (D-08). Antes de usar las popout en producción conviene
  probarlas a mano con dos pantallas, en los navegadores que se vayan a usar
  (T-82) y con las cámaras de verdad (T-04).
- **Comprobar que todo pasa:** `npm run check` y, para los e2e,
  `PW_CHANNEL=msedge npm run e2e`. Si hay un servidor de desarrollo abierto
  desde hace tiempo, añadir `PW_PORT=5274` para que los e2e levanten el suyo:
  uno que lleva horas abierto puede servir una versión antigua de un módulo.
  Pasó en el paso 6 y otra vez en el 8, con `serialize.js`: la demo enseñaba
  pestañas donde el layout pedía otra cabecera. Se arregla reiniciándolo.
- **Ver qué hay sin subir:** `git status -sb` y `git log --oneline origin/main..HEAD`.

## Decisiones que esperan al usuario

| Id | Decisión | Por qué importa |
| --- | --- | --- |
| D-06 | Qué hacer con los commits originales que GitHub conserva en el pull request 1. | La reescritura de D-01 limpió las ramas, pero `refs/pull/1/head` sigue apuntando a los commits antiguos, con el correo de empresa a la vista en la pestaña de commits de ese PR. Un PR no se puede borrar: solo lo quita el soporte de GitHub, o borrar el repositorio y volver a crearlo. |
| D-04 | Publicación en npm: comprobar que el scope `@chinampa` está libre y decidir cuándo quitar `"private": true`. | Si el scope está ocupado hay que renombrar los paquetes, que ya son dos (`core` y `react`), y el nombre es parte de la API: conviene saberlo antes de que nadie los instale. |
| D-08 | Si hace falta un adaptador de Vue. | El plan lo deja para cuando se necesite. Sería otro paquete del tamaño del de React, con la misma idea: apuntar sitios (`.dock-host`) y pintarlos con el framework. No bloquea nada. |
| D-05 | Borrar la carpeta antigua `proyects\dock-engine` y la rama remota `feature/splitview`, ya fusionada. | Solo limpieza. |

## Pendientes técnicos

### Mejoras de la API

Se pueden añadir sin romper la API de la versión 0.2.0. T-15, T-17 y T-32
son preguntas de producto: esperan a que el usuario diga qué quiere.

| Id | Pendiente |
| --- | --- |
| T-15 | El modelo no admite grupos vacíos: al quedarse sin paneles, el grupo desaparece. Para soltar una cámara sobre otra ya no hace falta (D-07 se resolvió con el intercambio). Queda el caso de cerrar una cámara de un mosaico: su hueco desaparece y los demás se reparten el sitio. Decidir si tiene que quedar un hueco vacío. Es una pregunta de producto. |
| T-24 | Los sashes se bloquean en todo el dock (`locked`). Un grupo se fija dándole el mínimo igual al máximo (T-25), pero eso exige saber sus píxeles. Falta bloquear los sashes de una parte del layout conservando su reparto proporcional, para un mosaico fijo dentro de un layout que sí se redimensiona. |
| T-17 | Al cerrar el panel a la vista se activa el que ocupa su sitio. Valorar activar el último que se usó. Cambia el comportamiento, no la API. |
| T-32 | El borde superior del dock no se alcanza arrastrando si los grupos de arriba tienen cabecera: ahí manda la cabecera. Los otros tres bordes sí. Valorar una franja fina por encima de la cabecera. |

### Adaptador de React

| Id | Pendiente |
| --- | --- |
| T-99 | Las props `header` y `labels` de `<Dock>` solo se leen al montar, igual que las opciones del core: cambiarlas pide repintar todas las cabeceras, y el core no tiene con qué. Para darles otro valor hay que montar el dock de nuevo, con otra `key`. |
| T-100 | Una cabecera propia cuyo nombre se registra tarde, en `headers`, no repinta sola los grupos que la pedían: cada uno la coge en su siguiente cambio. Con los componentes de los paneles no pasa. Haría falta que el dock supiera repasar sus cabeceras a petición. |
| T-101 | El adaptador no se ha probado dentro de un framework real con render en servidor, como Next.js: lo probado es `renderToString` y `hydrateRoot` en los tests. |

### Lo que el paso 10 dejó fuera

Venían apuntados para el paso 10 y no entraron en ninguna de sus cuatro
partes.

| Id | Pendiente |
| --- | --- |
| T-91 | Al arrastrar una pestaña sobre una tira que no cabe, la tira no se desplaza sola al acercarse a sus bordes: para soltar entre pestañas que no se ven hay que soltar y reordenar después, o desplazarla antes con la rueda. Con el dedo, la tira no se desplaza arrastrándola, porque ese gesto mueve la pestaña: se usa la lista. |
| T-78 | No se puede arrastrar de un dock a otro: cada dock solo conoce sus raíces, y lo que se suelta sobre otro dock de la misma página se cancela. Haría falta que dos docks compartieran el arrastre, o que un destino de fuera recibiera el panel como datos. |
| T-04 | Probar cada reproductor de cámara (`<video>`, WebRTC, HLS, iframe) en los dos casos que quedan: oculto con `display: none` al cambiar de pestaña (el renderer recibe `setVisible`) y al pasar a una ventana popout, que cambia el nodo de documento. Ahí un iframe se recarga seguro, y lo demás depende del reproductor: el renderer recibe `setDocument` para volver a arrancar lo que haga falta. Dentro del dock ya no cambia de padre. |
| T-10 | Transporte `BroadcastChannel` para que el bus cruce páginas cargadas por separado. Las ventanas popout no lo han necesitado: sus paneles se ejecutan en la página y comparten el bus. |

### Ventanas flotantes y plugins

Lo que dejó abierto el paso 10.1.

| Id | Pendiente |
| --- | --- |
| T-47 | En una pantalla táctil no hay Mayús: las ventanas flotantes solo se abren por código, con un botón. Falta un gesto, como una pulsación larga. Soltar fuera de la ventana del navegador ya tiene dueño: con el plugin `popout`, saca a una ventana popout. |
| T-49 | La cabecera propia de un grupo se crea de nuevo cuando el grupo entra en una ventana o sale de ella: cada ventana tiene su `Grid`, y la vista del grupo es de su grid. El contenido de los paneles no se toca. En React, el componente de la cabecera se monta de nuevo y pierde su estado. Arreglarlo es dejar que la vista de un grupo cambie de grid sin destruirse. Pasa lo mismo cuando una ventana sale a una popout o vuelve: sus cabeceras se crean en el otro documento. |
| T-53 | Las ventanas no tienen esquinas redondeadas. El contenido de los paneles no está dentro del marco, sino en la capa plana, y un `border-radius` en el marco no lo recorta. Haría falta recortar también el envoltorio de cada panel de la ventana. |
| T-54 | La vista previa de una ventana nueva, al arrastrar con Mayús, no conoce el mínimo de un grupo que todavía no existe. Si el tamaño que se le dio a `floating` es menor que ese mínimo, la ventana sale algo más grande de lo que se enseñó. Es T-35 en las ventanas. |
| T-55 | Las asas de tamaño montan 4 px sobre el borde de dentro de la ventana, también sobre lo alto de las pestañas: en esos 4 px manda el asa. Valorar sacarlas del todo si estorban al pulsar una pestaña. |
| T-56 | `.dock-window-active` no tiene estilo por defecto: la ventana con el foco solo se distingue por la marca de su pestaña y por estar encima. Valorar un borde o una sombra más marcados. |
| T-60 | Los puntos de extensión de los plugins son siete: `decorateWindows` y `addDropResolver`, los que necesitó `floating`; `resolveDrop` y `rectOf`, los de `keyboard`; `hostWindow` y `decorateRoots`, los de `popout`, que además le añadió la opción `outside` a `addDropResolver`, y `decorateHeaders`, el de las acciones de cabecera. Se añaden a `PluginContext` cuando haga falta, no antes. |
| T-93 | La barra de una ventana está vacía: ni título ni botón de cerrar (`dock.removeWindow` ya existe). `floating` pesa 1,92 KB de 2, así que añadirlos pide subirle el presupuesto. Tampoco se enseña en una popout, que tiene la barra del sistema. |
| T-94 | La cabecera de un grupo se mide para saber si la ventana lleva barra leyendo el DOM (`.dock-group-header`), porque el dock no dice cuál es la cabecera por defecto. Si hiciera falta en más sitios, exponer `dock.header`. |

### Maximizar un grupo

Lo que dejó abierto el paso 10.2.

| Id | Pendiente |
| --- | --- |
| T-92 | Solo maximizar tiene botón de cabecera. Flotar, sacar a una popout y cerrar el grupo se pueden añadir con `decorateHeaders`, pero ningún plugin los trae. En la demo de React, la cabecera de cámara sigue con su propio botón. |
| T-64 | Un grupo sin cabecera, como cada cámara de un mosaico, no tiene dónde recibir el doble clic, y es el caso que más lo va a pedir: doble clic en una cámara para verla grande. El plugin no puede escuchar el contenido de los paneles sin más, porque si es un iframe el doble clic no sale de él. Hoy lo resuelve la aplicación: un botón en el contenido, o el panel que lo pide por el bus. Valorar una opción del plugin para el contenido que no es un iframe. |
| T-65 | Al arrastrar desde el grupo maximizado solo se puede soltar en él y en sus lados, porque los demás grupos no se ven. La vista previa enseña el hueco tal como quedará con el layout entero, que aparece al soltar. Valorar que el layout se restaure al empezar el arrastre, para poder soltar en cualquier grupo. |
| T-66 | Con `floating`, la ventana que ocupa todo el dock no se mueve ni cambia de tamaño: hay que restaurarla antes. Valorar que arrastrar su cabecera la restaure y la mueva, como en un escritorio. |

### Accesibilidad y teclado

Lo que dejó abierto el paso 10.3.

| Id | Pendiente |
| --- | --- |
| T-75 | Está probado con Playwright, que manda las teclas a la página. No está probado con un lector de pantalla (NVDA, JAWS, VoiceOver) ni con las teclas del navegador de verdad: falta saber si `F6` llega a la página en todos, cómo se oyen los anuncios del plugin y si `Ctrl+Alt+flecha` choca con el sistema en las máquinas que se vayan a usar. Es una prueba a mano. |
| T-95 | El recorrido del tabulador del plugin `keyboard` no ve dentro de un iframe: al salir de uno con `Tab`, el foco sigue el orden del DOM, salvo que el contenido reenvíe la tecla por el bus (`KEY_TOPIC`). Tampoco ve las paradas que estén en un shadow root ni las que tengan un `tabindex` mayor que cero: ahí el foco también sigue el DOM. Y un dock metido en un panel de otro sale por su guarda al DOM del de fuera. |
| T-96 | El plugin `keyboard` solo anuncia lo que hacen sus atajos, y de las ventanas, que se abren y se cierran: mover una o cambiarle el tamaño con `Alt+flecha` no se anuncia, ni lo que se hace con el puntero. El marco de una ventana no contiene, para un lector de pantalla, el contenido de sus paneles, que está en otra capa: valorar `aria-owns` si al probar con uno (T-75) se echa de menos. |

### Ventanas popout

Lo que dejó abierto el paso 10.4.

| Id | Pendiente |
| --- | --- |
| T-79 | Solo hay un grupo maximizado en todo el dock, el que tiene el foco. Maximizar uno en una popout restaura el que estuviera maximizado en el dock, y al revés, y basta con pulsar en otra ventana para que deje de estarlo. Con dos pantallas se espera poder tener una cámara maximizada en cada una: haría falta un grupo maximizado por raíz, que es otro estado en el modelo y rompe el invariante de que el grupo maximizado es el que tiene el foco (decisión 3 de maximizar). Es una pregunta de producto: espera a que el usuario diga si lo quiere. |
| T-97 | No hay forma de traer una popout al frente desde el dock, salvo llevándole el foco con `F6`. No se hace sola al cambiar el grupo activo, porque cambia por muchos motivos. Haría falta algo explícito, como un método del plugin o un mensaje por el bus. |
| T-98 | `updateWindow` pide a la ventana del navegador que se mueva y cambie de tamaño, pero no comprueba si lo ha hecho: si el navegador la deja en otro sitio, el layout dice una cosa y la pantalla otra hasta que el usuario la mueva. Y los e2e solo comprueban el tamaño de la ventana entera, porque Playwright fija el de su página. |
| T-81 | Entre ventanas, el arrastre supone un zoom del 100 %: con otro, las coordenadas de pantalla y las de la página no cuadran y el destino sale desplazado. Tampoco cuadran del todo las medidas que se apuntan cuando el usuario mueve una popout. Es T-36 entre ventanas. |
| T-82 | Solo está probado en Edge, que es Chromium, con Playwright. Faltan Firefox y Safari, donde `window.open('')`, el bloqueo de las ventanas emergentes, los gestos que dejan abrirlas y `moveTo` y `resizeTo` pueden portarse distinto. Para probarlos con los e2e hay que instalar sus navegadores (`npx playwright install firefox webkit`) y añadirlos a `playwright.config.js`. Y falta probarlo a mano con dos pantallas de verdad: los e2e corren con una sola, y para arrastrar entre ventanas colocan la popout donde asoma por encima de la página. |
| T-87 | En React, lo que una librería monta en `document.body`, como un menú o un diálogo, sale en la página y no en la popout: hay que darle `ownerDocument.body`. Y los eventos que React escucha en el documento y no en su contenedor, como `selectionchange`, puede que no lleguen desde una popout. No está probado con ninguna librería de componentes. |
| T-90 | Al recargar la página, las popout se cierran y se vuelven a abrir con el primer gesto. Para que sigan abiertas entre cargas, cada una tendría que ser una página por su cuenta, con el bus entre páginas (T-10). |

### Sin paso asignado

| Id | Pendiente |
| --- | --- |
| T-12 | El arrastre de paneles se prueba con ratón y con el dedo (dos e2e con eventos táctiles). Los sashes, solo con ratón. Falta el lápiz en los dos, aunque el código usa pointer events. |
| T-34 | Escape no cancela un arrastre si el foco está dentro de un iframe: la tecla no llega al documento del dock. Soltar fuera del dock sí lo cancela. Las teclas que el contenido reenvía por el bus (`KEY_TOPIC`) llegan al plugin `keyboard`, no al arrastre. |
| T-35 | El hueco que se enseña al arrastrar no cuenta el tamaño mínimo de un grupo que todavía no existe: no hay vista de la que leerlo, y los mínimos del dock los pone la vista. Si los mínimos aprietan, el hueco real puede diferir unos píxeles del que se enseñó. |
| T-36 | El arrastre supone que un píxel de CSS del dock es un píxel de la ventana. Dentro de un ancestro con `transform: scale()`, el destino se calcularía desplazado. |
| T-28 | Solo hay tema claro. Un tema oscuro es otro juego de valores para las variables `--dock-*`; falta decidir si el paquete lo incluye o solo lo documenta. |
| T-30 | `.dock-root` no admite `padding`: la capa de paneles se coloca desde el borde de relleno y el grid desde el de contenido, así que el contenido quedaría desplazado. Hoy está documentado (el relleno va en el contenedor). Si hiciera falta, el dock tendría que medir dónde empieza el grid. |

## Resueltos

| Id | Qué | Cuándo |
| --- | --- | --- |
| T-43 | `components` y `headers` de `createDock` aceptan una función que resuelve cada nombre cuando hace falta, y `<Dock>` la usa: un componente que llega tarde pinta los paneles que lo esperaban. Los mínimos de los grupos se cambian con `dock.minimumGroupWidth` y `dock.minimumGroupHeight`, y con sus props. Lo que sigue leyéndose al montar queda en T-99, y la cabecera que llega tarde, en T-100. | 21 de diciembre de 2026 |
| T-44 | `usePanelSize()` da a un componente el tamaño de su panel, y solo lo vuelve a pintar a él. Lo da el core al colocar el panel, sin `ResizeObserver`. | 21 de diciembre de 2026 |
| T-45 | La prop `layout` de `<Dock>`: el dock carga cada objeto nuevo que le llega, salvo que ya sea lo que enseña. Entre dos cambios manda el dock: no es un modo controlado en el que cada gesto espera a la prop, y se explica por qué en la decisión 14 del adaptador. | 21 de diciembre de 2026 |
| T-46 | La hidratación está probada con `renderToString` y `hydrateRoot`: no hay diferencias que avisar y el dock se crea en el cliente. Un framework real queda en T-101. | 21 de diciembre de 2026 |
| T-80 | `dock.updateWindow` con otras medidas mueve la ventana del navegador de una popout abierta y le cambia el tamaño (`moveTo`, `resizeTo`). Lo que el navegador haga con ello no se apunta de vuelta. Traerla al frente queda en T-97, y comprobar que se ha movido, en T-98. | 21 de diciembre de 2026 |
| T-83 | El plugin `popout` repasa en su sondeo, cada medio segundo, las hojas que cambian sin avisar: los `<style>` que se rellenan con `insertRule` y las hojas adoptadas, también las que llegan o se van con la ventana abierta. | 21 de diciembre de 2026 |
| T-84 | El sitio en el que pinta una popout recién abierta no se ve (`opacity: 0`) hasta que cargan sus hojas `<link>`, o fallan, o pasa segundo y medio. | 21 de diciembre de 2026 |
| T-85 | La ventana que el navegador no deja abrir lleva `dock-window-blocked` en su marco mientras espera un gesto, con una línea discontinua por defecto, y la opción `onBlocked` del plugin avisa para que la aplicación se lo diga al usuario. Que un arrastre largo gaste el gesto no tiene arreglo desde la página. | 21 de diciembre de 2026 |
| T-86 | `Ctrl+Alt+Intro`, el atajo `popout` del plugin `keyboard`, saca a una popout el panel de la pestaña con el foco y, si ya está en una, lo deja flotando sobre el layout. | 21 de diciembre de 2026 |
| T-88 | Con `popout({ bare: true })`, la popout que es un solo grupo con un solo panel no enseña la cabecera de ese grupo. Es una clase en su raíz (`dock-popout-bare`): el layout no cambia. | 21 de diciembre de 2026 |
| T-09 | Con el plugin `keyboard`, el tabulador recorre el dock en el orden en que se lee: de cada grupo, su cabecera y su contenido, y al final los sashes. El plugin decide adónde va el foco al salir de cada tramo, y dos guardas en los extremos de cada raíz lo dejan entrar y salir. Sin el plugin, el orden sigue siendo el del DOM. Queda T-95. | 21 de diciembre de 2026 |
| T-69 | `Ctrl+Alt+flecha` mueve el grupo entero del panel con el foco: al otro lado de su vecino o, si no lo tiene, al borde del layout o de su ventana. Es el atajo `moveGroup`. | 21 de diciembre de 2026 |
| T-70 | El plugin `keyboard` pone en cada raíz una región `role="status"` y dice en ella lo que hacen sus atajos: dónde queda lo que se mueve, y que un grupo se maximiza, vuelve a su sitio, sale a una ventana o se cierra con ella. Los textos se cambian con la opción `labels`. Queda T-96. | 21 de diciembre de 2026 |
| T-71 | Los sashes de un grid son una sola parada del tabulador: `AvPág` y `RePág` pasan el foco de uno a otro. El paso sigue en 16 px, con Inicio y Fin para los topes, y no llevan `aria-controls`: un sash separa dos partes del layout que no tienen un elemento propio. | 21 de diciembre de 2026 |
| T-72 | El contenido de un grupo sin pestañas (sin cabecera, o con una que intercambia en lugar de apilar) es un `group` y no un `tabpanel`. | 21 de diciembre de 2026 |
| T-73 | El contenido de un panel puede reenviar por el bus, con el tema `KEY_TOPIC` de `@chinampa/core/keyboard`, las teclas que el dock no oye: valen como si el foco estuviera en el envoltorio de su panel. La cámara de la demo lo hace desde su iframe. | 21 de diciembre de 2026 |
| T-74 | Con el foco en una pestaña, una cabecera o el envoltorio de un contenido, el plugin se queda sus atajos de mover, maximizar y ventanas aunque no tengan nada que hacer. `Tab`, `F6` y `Escape` pasan al navegador cuando no hacen nada. Los atajos por defecto no han cambiado. | 21 de diciembre de 2026 |
| T-76 | El marco de una ventana que flota es un `group` con el nombre de `labels.window`, y `Alt+Supr` la cierra entera (`closeWindow`). Queda T-96. | 21 de diciembre de 2026 |
| T-27 | Las pestañas que no caben ya no se recortan: no bajan de 80 px (`--dock-tab-min-width`), la tira se desplaza con la rueda o con el foco, la del panel a la vista queda siempre visible y la cabecera enseña una lista con todas (`labels.tabs`). Queda T-91. | 21 de diciembre de 2026 |
| T-33 | Con la tira llena, junto a la lista de pestañas queda un hueco libre (`--dock-header-grip`) del que se coge el grupo. | 21 de diciembre de 2026 |
| T-62 | Toda cabecera tiene una zona de acciones. Un plugin les añade botones con `decorateHeaders`, y una cabecera propia la recibe en `actions`. `maximize({ button: true })` pone el botón de maximizar. Flotar y cerrar el grupo no tienen botón propio: T-92. | 21 de diciembre de 2026 |
| T-48 | La ventana cuyos grupos no tienen cabecera lleva una barra, del plugin `floating`, y se mueve por ella. El marco le reserva su alto (`inset`). Queda T-93. | 21 de diciembre de 2026 |
| T-57 | En una ventana con varios grupos, la mueve su barra, y la cabecera de cada grupo arrastra ese grupo como en el layout principal. Con `floating({ barHeight: 0 })` sigue como antes. | 21 de diciembre de 2026 |
| T-11 | Hay integración continua con GitHub Actions (`.github/workflows/ci.yml`): `npm run check`, los tests del adaptador con React 18 y los e2e con el Chromium de Playwright, en cada pull request y en `main`. No ha corrido todavía en GitHub: lo hará al subir la rama. | 20 de diciembre de 2026 |
| T-42 | La integración continua repite los tests del adaptador con React 18.3, instalado sin tocar el `package.json`. En local pasan los 45 (20 de diciembre de 2026). | 20 de diciembre de 2026 |
| T-31 | El dock avisa del arrastre con `onDidStartDrag` (`{ source }`) y `onDidEndDrag` (`{ source, command }`, sin `command` si se cancela o se suelta donde no se puede). Con ellos una aplicación resalta su papelera mientras dura y recoge lo que se suelta en ella. | 20 de diciembre de 2026 |
| T-20 | Los comandos de un mismo gesto se despachan con el mismo número (`model.createGesture()` y `model.dispatch(command, gesture)`), que llega a `onDidChange` en `gesture`: quien deshace los cuenta como un paso. El grid lo hace al arrastrar un sash. No hay principio ni final que marcar, así que un gesto que se queda a medias no deja nada abierto. | 20 de diciembre de 2026 |
| T-52 | Mover una ventana flotante, o tirar de una de sus asas, despacha todos sus `updateWindow` con el mismo gesto. Ver T-20. | 20 de diciembre de 2026 |
| T-89 | Lo que el plugin `popout` apunta mientras el usuario mueve una ventana, sondeo tras sondeo, va con el mismo gesto hasta que la ventana se queda quieta. Ver T-20. El sondeo cada medio segundo sigue: no hay evento que avise de que una ventana se ha movido. | 20 de diciembre de 2026 |
| T-77 | Al cerrar con `Supr` el último panel del dock, el foco pasa a su elemento raíz en lugar de volver a `body`. La raíz recibe entonces `tabindex="-1"`: no es una parada del tabulador. | 20 de diciembre de 2026 |
| T-50 | Una ventana flotante no pasa del máximo de sus grupos: se pinta con él aunque sus medidas pidan más, y las asas de `floating` y los atajos de `keyboard` paran ahí. El marco lo expone en `maximumSize`, junto a `minimumSize`. | 20 de diciembre de 2026 |
| T-59 | El comando `removeWindow` y `dock.removeWindow(windowId)` quitan una ventana con todo lo que tiene, y `dock.windowOf(groupId)` dice en cuál está un grupo. | 20 de diciembre de 2026 |
| T-67 | El único grupo de un layout sin ventanas no se maximiza: `maximizeGroup` le da el foco y nada más, porque ya ocupa todo el dock. Lo decide el modelo. El único grupo de una ventana popout sí se puede seguir maximizando sin que se note: el modelo no sabe si esa ventana se pinta fuera o flota, y flotando sí se nota. | 20 de diciembre de 2026 |
| T-22 | `dock.minimumSize` da el tamaño por debajo del cual el layout principal ya no cabe, para el `min-width` y el `min-height` del contenedor. Las ventanas flotantes no cuentan: se ajustan al dock. Una popout no tiene arreglo: el navegador no deja fijar el tamaño mínimo de una ventana. | 20 de diciembre de 2026 |
| T-41 | El dock avisa de los grupos: `onDidAddGroup`, `onDidRemoveGroup` y `onDidActiveGroupChange`. Un grupo es el mismo mientras conserva su id: moverlo, o cambiar sus opciones, no avisa. El adaptador de React no les ha puesto props: `useLayoutState` cubre el caso. | 20 de diciembre de 2026 |
| T-40 | El destino de un comando admite `group`, las opciones del grupo que estrena: `addPanel(panel, { position: 'right', group: { header: 'none' } })` añade una cámara a un mosaico sin cabeceras en una sola llamada, con un pintado y un aviso. Vale también para `movePanel` cuando el panel estrena grupo; un grupo que se mueve conserva las suyas. | 20 de diciembre de 2026 |
| T-16 | El destino admite `size` con un borde: la parte del destino (un grupo, el layout entero o una ventana) que se queda el hueco nuevo, entre 0 y 1. Es una proporción y no píxeles porque el modelo no sabe de píxeles; un ancho fijo se sigue pidiendo con los límites del grupo. | 20 de diciembre de 2026 |
| T-61 | `@chinampa/core` y `@chinampa/react` pasan a la versión 0.2.0 al cerrar el paso 10: es la 0.1.0 más los plugins, las ventanas flotantes y popout, maximizar y el teclado. Nada de lo añadido rompe la API, aunque el teclado cambia cómo se recorre una tira de pestañas. El adaptador pide ya `@chinampa/core` 0.2. | 9 de diciembre de 2026 |
| T-38 | El arrastre ya no acaba en el borde del dock. Pasa a las ventanas popout y vuelve, y lo que se suelta fuera de todas las ventanas del navegador lo recoge quien lo pida con `addDropResolver(resolver, { outside: true })`: así lo saca el plugin `popout` a una ventana nueva. Soltar en otro dock queda en T-78. | 9 de diciembre de 2026 |
| T-58 | Una popout es una ventana del modelo con `popout: true`: ni otra lista ni otro tipo. Sus medidas son de pantalla, las que se piden a `window.open`, y el modelo no las interpreta. Sin el plugin, flota como las demás. | 9 de diciembre de 2026 |
| T-68 | Un grupo maximizado que está en una popout ocupa su ventana del navegador, y el dock sigue a la vista. Sigue habiendo un solo grupo maximizado, el que tiene el foco; uno por ventana queda en T-79. | 9 de diciembre de 2026 |
| T-37 | Los paneles se mueven con el teclado: el plugin `keyboard` pone los atajos (`Mayús+flecha`, `Ctrl+Mayús+flecha`, `Alt+Intro`) y pide el comando a `resolveDrop`, así que respeta `canDrop` y `dragAndDrop` como el puntero. Quedan mover grupos enteros (T-69) y anunciarlo a los lectores de pantalla (T-70). | 8 de diciembre de 2026 |
| T-26 | Cada tira de pestañas es una sola parada del tabulador, con las flechas, Inicio y Fin para recorrerla y `Supr` para cerrar. El contenido de cada panel es un `tabpanel` con `id`, y la pestaña a la vista lo señala con `aria-controls`. | 8 de diciembre de 2026 |
| T-08 | Los sashes se manejan con el teclado: son paradas del tabulador, dicen su posición en `aria-valuenow`, tienen nombre (`labels.resize`) y se mueven con las flechas, Inicio y Fin. Quedan los detalles de T-71. | 8 de diciembre de 2026 |
| T-51 | Las ventanas se manejan con el teclado desde el plugin `keyboard`: `Alt+flecha` las mueve, `Alt+Mayús+flecha` les cambia el tamaño y `F6` llega a sus grupos, lo que las trae al frente. Que el tabulador llegue a ellas al final es T-09. | 8 de diciembre de 2026 |
| T-63 | Maximizar tiene teclado, en el plugin `keyboard`: `Mayús+Intro` maximiza el grupo del panel con el foco o lo devuelve a su sitio, y `Escape` lo devuelve. | 8 de diciembre de 2026 |
| T-25 | Cada grupo puede tener sus límites de tamaño: `minimumWidth`, `maximumWidth`, `minimumHeight` y `maximumHeight`. Son opciones del grupo en el modelo, como su cabecera, y no del renderer del panel: se guardan con el layout y se cambian con `updateGroup`. Con el mínimo igual al máximo, el grupo queda fijo. | 5 de diciembre de 2026 |
| T-39 | Una cabecera propia devuelve `swap: true` para que su grupo intercambie en lugar de apilar, como uno sin cabecera. Soltar sobre esa cabecera también intercambia. Es de la cabecera y no del grupo porque depende de si deja elegir entre varios paneles. | 5 de diciembre de 2026 |
| T-06 | Los nombres del bus (`emit`, `on`, `handle`, `request`) se quedan como están: son los habituales y dicen qué patrón es cada uno. | 5 de diciembre de 2026 |
| T-07 | El bus no valida que los mensajes sean datos planos. Recorrer cada mensaje cuesta más de lo que evita mientras todo viaja en memoria; cuando exista el transporte entre páginas (T-10), structured clone lo impondrá solo. | 5 de diciembre de 2026 |
| T-29 | Los textos por defecto del dock siguen en español (`close: 'Cerrar'`), el idioma del proyecto, y se cambian con `labels`. | 5 de diciembre de 2026 |
| T-23 | `Splitview` sigue en la API pública como pieza suelta, para repartos de una dimensión dentro de un panel. Con un bundler no cuesta bytes a quien no lo importe. | 5 de diciembre de 2026 |
| D-07 | Al soltar una cámara sobre otra en un mosaico, se intercambian. Lo decidió el usuario, frente a sustituir la que estaba o tener huecos vacíos. En el centro de un grupo sin cabecera, lo que se arrastra se intercambia con lo que hay, con los comandos nuevos `swapPanels` y `swapGroups`; el iframe de ninguna de las dos se recarga. Quedan T-39 (mosaicos con cabecera propia) y T-31 (que los lados no partan el hueco). | 5 de diciembre de 2026 |
| T-18 | Pasar un panel a otro grupo ya no recarga su iframe. El contenido de todos los paneles vive en una capa plana (`.dock-panels`) y se coloca con coordenadas encima de su grupo: no cambia de padre en el DOM. No hay modos de render que elegir. Hay e2e que lo comprueban. | 5 de diciembre de 2026 |
| T-05 | `createDock` crea el `LayoutModel`, el `Grid` y la capa de paneles, y pinta cada panel con su componente. | 5 de diciembre de 2026 |
| T-14 | `GroupNode` tiene la opción `header` (`tabs`, `none` o una cabecera propia) y existe el comando `updateGroup`. El bloqueo de sashes por grupo queda en T-24. | 5 de diciembre de 2026 |
| T-03 | El dock tiene un solo `ResizeObserver`, que sigue su elemento raíz y la zona de contenido de cada grupo, y redondea los tamaños hacia abajo. | 5 de diciembre de 2026 |
| T-19 | Pulsar dentro de un iframe da el foco a su grupo: el dock lo detecta con el `blur` de la ventana y `document.activeElement`. | 5 de diciembre de 2026 |
| T-21 | `--dock-gap` separa los grupos. Es relleno dentro de cada hueco, no parte de la geometría: el reparto no cambia y el dock mide dónde queda el contenido. | 5 de diciembre de 2026 |
| D-02 | El prefijo de las clases y variables CSS se queda en `dock-`. Lo decidió el usuario antes de empezar el paso 6. | 5 de diciembre de 2026 |
| T-13 | El grid despacha `setSizes` con píxeles al arrastrar un sash, y nada al cambiar el tamaño del contenedor. | 5 de diciembre de 2026 |
| T-02 | Mover un grupo ya no lo cambia de padre en el DOM: el grid es plano y solo cambia coordenadas. Hay un e2e que lo comprueba con un iframe. Lo que falta, el panel que cambia de grupo, es T-18. | 5 de diciembre de 2026 |
| T-01 | Descartado: el grid no usa `Splitview`, calcula los tamaños con `geometry.js` a partir de los pesos del modelo. | 5 de diciembre de 2026 |
| D-03 | Cada paso se integra con un pull request en GitHub que revisa y fusiona el usuario. No lo ha dicho con palabras, pero así entraron los pasos 3 y 4. Cada paso se deja en su rama y se sube cuando el usuario lo pide. | 5 de diciembre de 2026 |
| D-01 | Autor de los commits antiguos. Los 10 commits subidos con el correo de empresa se reescribieron con `soyskiper@gmail.com` (ahora van de `5b832d4` a `7c91614`) y se subieron con `push --force`. El contenido, los mensajes y las fechas no cambiaron. Queda D-06. | 5 de diciembre de 2026 |
