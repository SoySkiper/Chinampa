# Arquitectura

Motor de docking propio: paneles que se dividen, se agrupan en pestañas y se
mueven con drag & drop. El core es JS con JSDoc, sin dependencias y agnóstico
al framework.

## Requisitos de producto

Estos tres requisitos condicionan el diseño desde el primer paso.

| Id | Requisito | Ejemplo |
| --- | --- | --- |
| R1 | Paquete ligero y escalable | Core por debajo de 25 KB gzip; lo avanzado se carga como plugin. |
| R2 | Compartir estado y eventos entre ventanas | El usuario hace pick en un mapa que está en otra ventana y la ventana original recibe el punto para rellenar el campo de dirección. |
| R3 | Cabeceras y pestañas personalizables | Ocultar pestañas o cabeceras, o cambiarles el tamaño, para un mosaico de cámaras. |

"Ventana" cubre dos casos: otro panel del mismo documento y una ventana popout
del navegador (por ejemplo, en un segundo monitor). El diseño tiene que servir
para los dos.

## Capas

Cada capa solo usa las que tiene debajo.

| Capa | Contenido | Toca el DOM |
| --- | --- | --- |
| Adaptadores | React y Vue, cada uno en su paquete | Sí |
| API pública | `createDock()`, métodos y consultas del dock, eventos, `toJSON()` y `fromJSON()` | Sí |
| Plugins | Gestos de las ventanas flotantes, popout, maximize, teclado, deshacer y rehacer | Sí |
| Dock y drag & drop | Grupos, cabeceras, paneles, ventanas flotantes, drop targets y overlay | Sí |
| Grid | Dos dimensiones: un hueco por grupo, colocado según el modelo | Sí |
| Splitview | Una dimensión: sashes, tamaños, mínimos y máximos | Sí |
| Modelo | Árbol del layout, ventanas, comandos y JSON serializable | No |
| Base | `Emitter`, `Disposable`, bus de mensajes | No |

## Principios

1. **El modelo está separado de la vista.** El árbol del layout es JS puro y
   serializable; el DOM solo lo refleja.
2. **Todos los cambios pasan por comandos** (`split`, `move`, `close`,
   `resize`). Deshacer y rehacer se apoyan en esto.
3. **El core es agnóstico al framework.** El contenido entra por el contrato
   `PanelRenderer` (`element`, `update`, `layout`, `setVisible`, `dispose`).
4. **Cero dependencias en el core.** Solo ESM y CSS en un archivo aparte.
5. **Lo avanzado es un plugin**, para que quien no lo use no cargue esos bytes.
6. **Temas con variables CSS** `--dock-*`, sin estilos inline. El prefijo
   `dock-` de clases y variables es definitivo.

## Decisiones derivadas de R2: estado entre ventanas

1. **Las ventanas popout las dirige el JS de la ventana principal.** El nodo
   DOM del panel se mueve al documento del popout, pero su código sigue
   ejecutándose en la ventana principal. Todos los paneles comparten memoria,
   estén en la ventana que estén, y pasar un valor de uno a otro no necesita
   serialización ni `postMessage`.
2. **El core nunca usa `document` ni `window` globales.** Usa
   `element.ownerDocument` y `ownerDocument.defaultView`. Tampoco usa
   `instanceof HTMLElement`, que falla con nodos de otra ventana. Esta regla
   aplica desde el paso 1 y tiene un test en `dock.test.js`.
3. **Un bus de mensajes en la capa base** (`MessageBus`), construido sobre
   `Emitter`. Cada dock tiene el suyo en `dock.bus`, y también se puede crear
   uno independiente con `new MessageBus()`. Cubre dos patrones:
   - Aviso: `bus.emit('map:moved', payload)` y `bus.on('map:moved', listener)`.
   - Petición con respuesta, que es el caso del pick: el panel del mapa
     registra `bus.handle('map:pick', handler)` y el formulario llama a
     `await bus.request('map:pick')`. La promesa se resuelve cuando el usuario
     elige el punto.
4. **Un solo handler por tema.** Así quien pide sabe quién responde. Con
   varios mapas, cada uno usa su propio tema (por ejemplo,
   `map:pick:<id del panel>`).
5. **Una petición nunca queda colgada.** Se rechaza si no hay handler, si el
   handler se retira (por ejemplo, al cerrar la ventana del mapa) o si el dock
   se destruye. Quien pide puede cancelarla con un `AbortSignal`, y el handler
   recibe ese aviso para salir del modo pick.
6. **Los mensajes son datos planos** (compatibles con structured clone). Así
   el mismo bus puede usar más adelante un transporte `BroadcastChannel` para
   ventanas que son cargas de página independientes, sin cambiar la API. Es
   una convención: el bus no lo comprueba. Lo hará ese transporte, que no
   puede enviar otra cosa.
7. **El estado de negocio vive en la aplicación**, no en el dock. El dock
   aporta el canal y los parámetros de cada panel.

El bus está en `packages/core/src/bus/message-bus.js`. Sus nombres (`emit`,
`on`, `handle` y `request`) quedaron fijados con la API pública, en el paso 8.

## Decisiones derivadas de R3: personalización

1. **La cabecera de un grupo es opcional y reemplazable.** Se configura de
   forma global (opción `header` del dock) y por grupo (opción `header` del
   grupo, en el modelo): `tabs`, `none` o el nombre de una cabecera propia.
2. **Un grupo sin cabecera es una tesela.** El grid tiene que funcionar sin
   pestañas: un mosaico de cámaras es un grid de grupos de un solo panel.
3. **Los tamaños son variables CSS**: alto de cabecera, grosor del sash y
   separación entre grupos. Se pueden cambiar en todo el dock o en un grupo
   concreto. El dock mide en el DOM dónde queda el contenido (ver
   [Decisiones del dock](#decisiones-del-dock)): nunca usa una constante.
4. **El drag & drop no depende de las pestañas.** Cualquier elemento del
   contenido puede ser asa de arrastre, y la API permite iniciar un arrastre
   desde un evento de puntero: `dock.startDrag` (ver
   [Decisiones del drag & drop](#decisiones-del-drag--drop)).
5. **Los sashes se pueden bloquear u ocultar**, para mosaicos fijos. Se
   bloquean en todo el dock (`locked`) y se ocultan con CSS. Un grupo con su
   tamaño mínimo igual al máximo queda fijo, y los sashes que solo lo
   separan de otro grupo fijo dejan de moverse.
6. **El contenido no se mueve en el DOM.** Un `<iframe>` se recarga al cambiar
   de padre. Por eso ni los grupos ni el contenido de los paneles cambian de
   padre: todo se coloca con coordenadas (ver
   [Decisiones del grid](#decisiones-del-grid) y
   [Decisiones del dock](#decisiones-del-dock)). No hay modos de render que
   elegir por panel: el plan inicial preveía un modo `always` solo para el
   contenido delicado, y se descartó a favor de un único mecanismo. La
   excepción es el paso a una ventana popout, que es otro documento (ver
   [Decisiones de las ventanas popout](#decisiones-de-las-ventanas-popout)).

## Decisiones del splitview

1. **El cálculo de tamaños no toca el DOM.** Está en
   `packages/core/src/splitview/sizing.js`, como funciones puras, y la clase
   `Splitview` solo lleva el resultado al DOM.
2. **Reparto proporcional.** Al cambiar el tamaño del contenedor, las vistas
   mantienen sus proporciones dentro de sus mínimos y máximos. Los tamaños
   son píxeles enteros que suman exactamente el total.
3. **Arrastre en cascada y sin deriva.** Cuando una vista llega a su límite,
   sigue cediendo la siguiente. Cada movimiento se calcula desde el estado
   inicial del arrastre, así que volver al punto de partida restaura los
   tamaños exactos.
4. **Los límites se leen en cada cálculo.** `minimumSize` y `maximumSize`
   pueden ser getters. El grid hace lo mismo con los límites de las vistas de
   grupo.
5. **Los sashes no ocupan espacio.** Son zonas de agarre superpuestas a la
   frontera entre dos vistas. La línea visible y su grosor son solo CSS, así
   que cambiarlos no altera el reparto.
6. **Reordenar no mueve nodos del DOM.** Las vistas se posicionan en absoluto
   y `moveView` solo cambia sus coordenadas, para no recargar los iframes que
   contengan. El coste es que el orden de tabulación no sigue al visual;
   queda pendiente para el paso de accesibilidad.
7. **El splitview no observa su contenedor.** Quien lo usa llama a `layout`.
   Así habrá un solo `ResizeObserver` en la raíz del dock.

## Decisiones del modelo

El modelo está en `packages/core/src/model/`.

1. **El estado es inmutable.** Cada comando crea nodos nuevos para el camino
   afectado y comparte el resto. La vista sabe qué ha cambiado comparando con
   `===`, y deshacer es volver a un estado anterior.
2. **Un comando es un objeto de datos planos** y `applyCommand(state, command)`
   es una función pura. Así los comandos se pueden registrar o enviar a otra
   ventana. Un comando que no cambia nada devuelve el mismo estado.
3. **El árbol está siempre normalizado:** un grupo tiene al menos un panel,
   una rama tiene al menos dos hijos y ninguna rama contiene otra con su
   misma orientación.
4. **Las ramas guardan pesos, no píxeles.** Solo importa la proporción entre
   hermanos, así que un layout guardado sirve para cualquier tamaño de
   ventana.
5. **Los ids no se reutilizan.** Grupos y ramas reciben un id generado con un
   contador que forma parte del estado. La vista los usa para saber qué nodo
   es el mismo después de un cambio.
6. **Cargar es estricto con la estructura y tolerante con lo deducible.**
   `deserializeLayout` rechaza lo que no entiende y completa ids, pesos y
   foco. Por eso un layout inicial se puede escribir a mano.
7. **`LayoutModel` entrega los cambios en orden**, aunque un listener
   despache otro comando.

## Decisiones del grid

El grid está en `packages/core/src/grid/`.

1. **El grid es plano, no un árbol de splitviews.** El plan inicial era anidar
   un `Splitview` por cada rama del modelo. Se descartó porque mover un grupo
   de una rama a otra lo cambiaría de padre en el DOM, y eso recarga los
   iframes y corta los vídeos. En su lugar, el hueco de cada grupo es hijo
   directo del grid y se coloca con coordenadas. Mover un grupo cambia sus
   coordenadas y nada más.
2. **La geometría no toca el DOM.** `geometry.js` calcula, con funciones
   puras, el rectángulo de cada grupo y la posición de cada sash a partir del
   árbol del modelo. Los límites de una rama salen de los de sus hijos: en su
   eje se suman y en el otro manda el más exigente.
3. **El modelo es la única fuente de los tamaños.** El grid no guarda ninguno:
   en cada pintado reparte su hueco según los pesos del modelo. Arrastrar un
   sash despacha `setSizes` con los píxeles resultantes. Cambiar el tamaño
   del contenedor no despacha nada, así que el modelo no cambia.
4. **La vista se concilia por id.** Hay un hueco por id de grupo. Su vista se
   crea una vez con `createGroupView`, recibe `update` cuando su nodo deja
   de ser el mismo objeto y `dispose` cuando el grupo desaparece. Un sash se
   identifica por su rama y los dos hijos que separa.
5. **El grid no observa su contenedor.** Como el splitview, espera a que le
   llamen a `layout`.
6. **`Splitview` queda como pieza independiente**, para repartos de una
   dimensión dentro de un panel. El grid comparte con él el cálculo de tamaños
   (`sizing.js`) y el sash arrastrable (`sash.js`).
7. **El orden del DOM es el de creación, no el visual.** Reordenar los huecos
   los movería en el DOM. El coste es el mismo que en el splitview: el orden
   de tabulación no sigue al visual.

## Decisiones del dock

El dock está en `packages/core/src/dock/`.

1. **El contenido de los paneles vive en una capa plana, fuera de los
   grupos.** Cada panel tiene un envoltorio que es hijo directo de
   `.dock-panels` y se coloca con coordenadas encima de la zona de contenido
   de su grupo. Pasar un panel a otro grupo, mover su grupo o cambiarle la
   cabecera solo cambia esas coordenadas. Es el mismo principio que el grid
   plano, un nivel más abajo, y vale para todos los paneles.
2. **La vista de un grupo no contiene contenido.** Es la cabecera, si la
   tiene, y una zona vacía (`.dock-group-body`) que marca dónde va el panel.
3. **Los márgenes se miden, no se configuran.** El dock mide en el DOM cuánto
   le quitan al hueco de un grupo la cabecera, la separación y los bordes.
   Guarda la medida y la repite cuando el grupo cambia o cuando el navegador
   avisa de que su zona de contenido ha cambiado de tamaño. Así el alto de la
   cabecera y la separación son solo CSS, y una cabecera propia puede medir lo
   que quiera.
4. **La separación entre grupos es relleno del hueco** (`--dock-gap`), no
   parte de la geometría. El reparto no cambia y los sashes siguen centrados
   en la frontera.
5. **El contenido se crea la primera vez que se ve y se conserva oculto.** Al
   cambiar de pestaña se oculta con `display: none` y el renderer recibe
   `setVisible`. `layout` solo se llama mientras el panel se ve.
6. **La cabecera es una pieza con nombre.** `tabs` y `none` son del core; las
   demás se registran en `headers`. Un nombre desconocido se queda con las
   pestañas, para no dejar un grupo del que no se puede elegir ni cerrar
   nada.
7. **Un solo `ResizeObserver` por dock.** Observa el elemento raíz y la zona
   de contenido de cada grupo. Los tamaños se redondean hacia abajo, para que
   el layout no sobresalga medio píxel. Donde no hay `ResizeObserver`, el
   tamaño se da con `dock.layout`.
8. **El código ajeno no rompe el pintado.** Los renderers y las cabeceras
   propias se llaman a través de `safely`: si lanzan, el error va a `onError`
   y el resto se pinta. Un componente que no existe o que falla al crearse
   deja en su hueco el nombre que no se pudo pintar.
9. **El foco sigue a la interacción.** Pulsar o enfocar dentro de un grupo o
   de un panel despacha `setActiveGroup`. Un iframe no deja pasar esos
   eventos: el dock se entera porque la ventana pierde el foco y el elemento
   activo pasa a ser el iframe. De un iframe a otro no hay ningún evento, así
   que mientras la ventana no recupera el foco se mira el elemento activo
   cada 150 ms.

## Decisiones del drag & drop

El arrastre está en `packages/core/src/dnd/`: `drop-zones.js` son funciones
puras y `drag-controller.js` lleva el gesto.

1. **El gesto son pointer events, no el drag & drop de HTML.** El de HTML no
   funciona con el dedo, entrega sus eventos al documento del iframe cuando
   el puntero pasa sobre uno y deja al navegador decidir qué se enseña. Con
   pointer events el mismo código sirve para ratón y dedo. Mientras dura un
   arrastre, el del navegador se impide (`dragstart`).
2. **Una pulsación no es un arrastre hasta que el puntero se aleja 4 px.**
   Hasta entonces no se toca nada, así que pulsar una pestaña o un botón
   sigue funcionando. Al pasar a arrastre, el dock captura el puntero: sus
   eventos siguen llegando aunque pase sobre un iframe o salga de la ventana.
3. **Lo que se arrastra es un dato** (`DragSource`): un panel, un grupo o un
   panel nuevo. `dock.startDrag(event, source)` es la única entrada, y las
   cabeceras del core la usan igual que el código de la aplicación. Por eso
   un asa puede estar en una pestaña, dentro del contenido o fuera del dock.
4. **El destino sale de la geometría, no del DOM.** No se pregunta qué
   elemento hay bajo el puntero: se busca el punto en los rectángulos del
   último pintado del grid. No depende de `pointer-events`, de los iframes ni
   de la capa de paneles. Solo las pestañas se miden en el DOM, porque su
   ancho es CSS.
5. **Lo que se enseña es el resultado de simular el comando.** El comando del
   destino se aplica a una copia del estado (`applyCommand`) y el grid
   calcula sus rectángulos sin pintarlos (`grid.layoutOf`). El hueco que se
   ve es el que resultará, contando el sitio que deja libre lo que se
   arrastra. La simulación solo se repite cuando cambia el destino o cuando
   el dock se vuelve a pintar.
6. **Zonas, de mayor a menor preferencia:** la cabecera de un grupo (entra en
   él, entre las pestañas si las hay), una franja de 16 px junto a cada borde
   del dock (un lado del layout entero), la cuarta parte de cada lado del
   contenido de un grupo (un hueco nuevo a ese lado) y el centro (entra en el
   grupo).
7. **Un grupo sin cabecera no apila: intercambia.** Sin pestañas, los paneles
   apilados no se podrían elegir. En su centro, lo que se arrastra se
   intercambia con lo que hay: un panel con el panel a la vista
   (`swapPanels`) y un grupo con el grupo (`swapGroups`). Es lo que pide un
   mosaico de cámaras: al soltar una sobre otra, la cuadrícula no cambia. El
   intercambio es un comando del modelo, no un truco del arrastre, así que
   también se puede pedir por código. Un panel nuevo no tiene con qué
   intercambiarse y solo cabe a los lados. Una cabecera propia que tampoco
   deja elegir entre paneles lo declara con `swap`: su grupo se comporta
   igual, y soltar sobre la propia cabecera también intercambia.
8. **El layout solo cambia al soltar, con un único comando.** Durante el
   arrastre solo se mueven dos elementos de la raíz, que no reciben eventos:
   el sitio de destino (`.dock-drop-overlay`) y la etiqueta que acompaña al
   puntero (`.dock-drag-ghost`). Un arrastre es un solo paso para deshacer.
9. **Las cabeceras siguen una convención, no una API.** Arrastrar la cabecera
   mueve el grupo; un elemento suyo con `data-panel-id` mueve ese panel; los
   botones, enlaces y campos no arrastran; y un `preventDefault()` en el
   `pointerdown` lo impide. Vale igual para las pestañas del core que para una
   cabecera propia, que no tiene que llamar a nada.
10. **`dragAndDrop` es independiente de `locked`.** Un mosaico puede tener los
    tamaños fijos y dejar reordenar las cámaras, o al revés.
11. **Cancelar no deja nada a medias.** El arrastre termina sin cambios con
    Escape, si el navegador cancela el puntero o el dock pierde su captura,
    si el botón ya no está pulsado, si lo que se arrastra desaparece del
    layout, si se desactiva `dragAndDrop` y al destruir el dock.
12. **No se limita a un cálculo por frame.** El plan lo preveía, pero cada
    movimiento solo busca un punto entre unos pocos rectángulos; lo caro, la
    simulación, ya está acotado por el cambio de destino.
13. **La aplicación puede vetar un destino** con `canDrop`, que recibe lo que
    se arrastra y el comando que se despacharía. Se consulta después de
    comprobar que el modelo admite el comando y antes de calcular lo que se
    enseña. El arrastre recuerda el resultado del último destino, también
    cuando es «aquí no», así que la función se llama al cambiar de destino y
    no con cada movimiento.

## Decisiones de la API pública

Los métodos y los eventos están en `packages/core/src/dock/dock.js`; lo que
se exporta, en `packages/core/src/index.js`.

1. **El dock es la API y el modelo, la capa de debajo.** Cada comando tiene
   su método en el dock (`addPanel`, `movePanel`, `updateGroup`...), que lo
   despacha y nada más: no hay dos caminos con resultados distintos.
   `dock.model` sigue a la vista para quien quiera los cambios como datos.
   `setSizes` y `load` no tienen método propio: el primero es cosa de los
   sashes y el segundo es `fromJSON`.
2. **Las consultas devuelven datos del estado, no objetos vivos.**
   `dock.findPanel`, `dock.panels` o `dock.activeGroup` devuelven los nodos
   inmutables del modelo. No hay una clase «panel» con métodos que mantener
   al día: para cambiar algo se llama al dock con un id.
3. **Los eventos salen de comparar estados, no de cada comando.**
   `onDidAddPanel` y `onDidRemovePanel` se calculan con los ids de los
   paneles del estado anterior y del nuevo (`diffPanels`). Valen para
   cualquier comando, también para `load` y para los que se añadan. Se
   emiten después del pintado y con los estados de ese cambio, no con el del
   modelo, que puede ir por delante si un listener despacha otro comando.
4. **Cada evento entrega un objeto**, aunque hoy tenga una sola propiedad:
   se le pueden añadir datos sin romper a quien escucha.
5. **Las opciones de un grupo viajan en el modelo.** Los límites de tamaño
   (`minimumWidth`, `maximumWidth`, `minimumHeight` y `maximumHeight`) son
   opciones del grupo, como su cabecera: se guardan, se cambian con
   `updateGroup` y lo acompañan cuando se mueve. El modelo los valida y el
   dock se los da al grid, donde mandan sobre los mínimos del dock.
6. **El veto del arrastre es una función, no una lista de reglas.** `canDrop`
   recibe el comando que se despacharía: la aplicación decide con lo mismo
   que sabría al ejecutarlo. Solo afecta al arrastre; los métodos del dock
   no la consultan.
7. **Una cabecera declara cómo se comporta su grupo** (`swap`), en lugar de
   que el dock lo deduzca de si hay pestañas.
8. **Un solo canal para los errores ajenos.** Los de los renderers, las
   cabeceras propias, `canDrop`, los plugins y los listeners de los eventos
   van a `onError`.
9. **El formato del JSON tiene su propia versión** (`LAYOUT_VERSION`, hoy 1),
   que no es la del paquete. Añadir opciones opcionales no la cambia: un
   layout guardado se sigue cargando. Un cambio incompatible la subirá, y
   entonces `deserializeLayout` traerá la migración desde las anteriores. No
   hay código de migración mientras solo exista una versión. Una versión
   desconocida se rechaza.
10. **Nombres que se quedan como estaban:** los del bus, `Splitview` como
    pieza pública y los textos por defecto en español, que se cambian con
    `labels`.
11. **Versión 0.x.** La API pública es lo que exporta el paquete y describe
    el README, con las clases `dock-*`, las variables `--dock-*` y el formato
    del JSON. Mientras sea 0.x, el segundo número sube con un cambio
    incompatible o al cerrar un paso del plan que añade funciones. La 0.1.0
    fue la API de este paso; la 0.2.0 le añade lo del paso 10 (los plugins,
    las ventanas flotantes y popout, maximizar y el teclado) sin romperla.
    El paquete sigue marcado como privado hasta decidir con qué nombre se
    publica.
12. **Lo que queda fuera a propósito**, porque se puede añadir sin romper
    nada: eventos de grupo y de arrastre, el tamaño inicial de un grupo, las
    opciones del grupo que crea `addPanel` y la comprobación de datos planos
    en el bus. Está apuntado en [PENDIENTES.md](PENDIENTES.md).

## Decisiones del adaptador de React

El adaptador está en `packages/react/src`: `dock.js` es el componente,
`mounts.js` el almacén de lo que hay que pintar y `hooks.js` los hooks.

1. **El adaptador no reimplementa nada.** `<Dock>` crea el dock con
   `createDock` y lo entrega tal cual por la `ref`: no hay una API paralela ni
   una copia del layout en el estado de React. Manda el modelo del core;
   `defaultLayout` solo lo inicia, y React se entera de los cambios con los
   eventos y los hooks. La prop `layout` no lo contradice: ver la
   decisión 14.
2. **Los renderers del adaptador no pintan: apuntan su sitio.** El core pinta
   en mitad de un comando, fuera de React, y necesita el elemento en ese
   momento. Cada renderer que le da el adaptador crea un elemento vacío
   (`.dock-host`) y lo apunta en un almacén. `<Dock>` lee ese almacén con
   `useSyncExternalStore` y pinta un portal en cada sitio. React lo hace en la
   misma tarea, antes de que el navegador dibuje: el hueco no llega a verse
   vacío.
3. **Un solo árbol de React.** Portales, y no una raíz por panel: el contexto
   de la aplicación llega a los paneles, los eventos suben por el árbol y no
   hay raíces que crear y destruir.
4. **El estado sobrevive porque el core no cambia nada de padre.** Es la capa
   plana del paso 6 la que hace el trabajo. El sitio de un panel es el mismo
   elemento mientras el panel exista, así que su portal tampoco cambia y
   React no desmonta el componente.
5. **Lo que el core llama más tarde es siempre lo último que se le dio.**
   `canDrop`, `onError` y los callbacks de los eventos se leen de una
   referencia que se pone al día en cada pintado; el core recibe funciones
   que no cambian. `locked` y `dragAndDrop` se aplican con los setters del
   dock, igual que los mínimos de los grupos. Los componentes y las
   cabeceras se resuelven por nombre cada vez que hacen falta (decisión
   13). Lo que el core solo lee al crearse (el layout inicial, `header`,
   `labels` y los plugins) se lee al montar.
6. **El dock se crea en un efecto de layout**, y `<Dock>` vuelve a pintar
   desde ahí: el dock y el contenido de sus paneles aparecen en el mismo
   fotograma. La `ref` se rellena en ese efecto, antes de que corran los de
   quien monta `<Dock>`. En `StrictMode`, React monta, desmonta y vuelve a
   montar, y el primer dock se destruye entero.
7. **Cada sitio lleva su límite de errores y su `Suspense`.** Es la regla del
   core, que un fallo ajeno no deje el dock a medias, llevada a React, donde
   un error sin límite desmonta la aplicación entera.
8. **Los hooks leen del modelo, no de una copia.** `useLayoutState` usa
   `useSyncExternalStore` sobre `dock.model.state`, que es inmutable, y solo
   vuelve a pintar si lo que se selecciona cambia.
9. **Un panel no recibe su tamaño como prop.** Cambia con cada movimiento de
   un sash y volvería a pintar el componente otras tantas veces. El
   componente llena su hueco con CSS, y el que necesita las medidas las
   pide con `usePanelSize` (decisión 15).
10. **Sin JSX ni CSS propios.** El código usa `createElement`: unos pocos
    elementos no justifican otro paso en el build. La única regla de CSS que
    necesita, `.dock-host`, está en el tema del core y servirá a otros
    adaptadores.
11. **`document` global, una vez.** La regla de no usarlo es del core. El
    adaptador lo consulta al cargarse, solo para saber si está en un
    servidor, donde `useLayoutEffect` no tiene sentido.
12. **React y el core son `peerDependencies`.** El paquete pesa 2,55 KB
    gzip, con un presupuesto de 3. Funciona con React 18 y 19.
13. **Los nombres se resuelven tarde, y en el core.** `components` y
    `headers` de `createDock` son un `Registry`: un objeto, o una función
    `(nombre) => fábrica` que el core consulta cada vez que necesita una
    (`lookup`, en `group-view.js`), dentro de `safely`. El adaptador le da
    funciones: la de los paneles vale para cualquier nombre, porque solo
    apunta un sitio y es `<Dock>` quien busca el componente al pintar; la
    de las cabeceras lee los `headers` del último pintado. Así un
    componente que llega tarde pinta los paneles que esperaban, sin montar
    el dock de nuevo. Una cabecera que llega tarde no repinta sola: el
    grupo la coge en su siguiente cambio, que es cuando el core vuelve a
    mirar qué cabecera le toca. Los mínimos de los grupos tienen setters
    en el dock (`dock.minimumGroupWidth`, `dock.minimumGroupHeight`), que
    sirven también sin React: repasan la rejilla y las ventanas
    (`WindowLayer.refresh`). `header` y `labels` siguen leyéndose al
    crear el dock: cambiarlos obligaría a repintar todas las cabeceras.
14. **`layout` es una prop que se carga, no una copia que manda.** El dock
    carga el layout cuando la prop pasa a ser otro objeto, con
    `fromJSON`, que conserva los paneles que siguen. Antes compara su
    JSON con el de `dock.toJSON()`: lo normal es que la prop traiga de
    vuelta lo que el dock acaba de decir en `onLayoutChange`, y cargarlo
    sería otro cambio y otro aviso, sin fin. Entre dos cambios de la prop
    manda el modelo. Un modo controlado de verdad, en el que cada gesto
    espera a que la prop lo confirme, pediría parar los comandos del core
    a mitad de un arrastre y volver a pintar el layout entero en cada
    movimiento de un sash: no se hace. Quien quiera vetar algo tiene
    `canDrop`.
15. **El tamaño de un panel va en su propio almacén.** Cada sitio de panel
    lleva un `SizeStore`, que el renderer pone al día en `layout()`, y
    `PanelSlot` lo da por contexto. `usePanelSize` lo lee con
    `useSyncExternalStore`: solo se vuelve a pintar el componente que lo
    usa, y la lista de sitios, que es lo que pinta `<Dock>`, no cambia al
    mover un sash. No hay un `ResizeObserver`: el core ya sabe el tamaño
    y lo da en el mismo fotograma en que coloca el panel.
16. **La hidratación no tiene nada que casar.** En el servidor `<Dock>`
    pinta su contenedor vacío, y en el cliente el primer pintado es
    igual: el dock se crea en el efecto de layout y los paneles llegan
    por portales, que React no hidrata. Está probado con `renderToString`
    y `hydrateRoot`, sin avisos de diferencias.

## Decisiones de las ventanas y los plugins

Las ventanas están repartidas por las capas: los datos en `model/`, el pintado
en `dock/window-layer.js` y su parte del arrastre en `dnd/`. Los plugins están
en `packages/core/src/plugins/`.

1. **Una ventana es parte del modelo, no de un plugin.** El estado tiene,
   junto al árbol principal, una lista de ventanas, cada una con su árbol y
   sus medidas. Se guardan con el layout y se manejan con los mismos comandos:
   el destino `position: 'window'` abre una y `updateWindow` la mueve. El plan
   dejaba las ventanas enteras en un plugin; se descartó porque un layout
   guardado con ventanas no se podría cargar sin él.
2. **El core pinta las ventanas y el plugin pone los gestos.** Pintarlas lo
   necesita cualquiera que cargue un layout que las tenga. Moverlas y
   cambiarles el tamaño con el ratón no lo usa todo el mundo, y va en
   `floating`.
3. **El orden de la lista es el orden de apilado**, y la ventana del grupo con
   el foco es siempre la última. No hay un `z-index` que guardar ni un
   comando para traer al frente: basta con dar el foco.
4. **Las medidas del modelo son las que se pidieron.** El dock las ajusta al
   pintar (`fitWindow`) para que la ventana quepa entera, y no las cambia.
   Como los pesos de una rama, valen para cualquier tamaño del dock.
5. **Cada ventana es otro `Grid` sobre el mismo modelo**, con su árbol como
   raíz. Su marco es hijo directo de la raíz del dock. El contenido de sus
   paneles sigue en la capa plana de siempre: pasar un panel a una ventana
   solo cambia sus coordenadas y su nivel, así que un iframe no se recarga.
   La vista de un grupo, en cambio, es de su grid: una cabecera propia se
   crea de nuevo al cambiar de árbol.
6. **El apilado se resuelve con niveles, no con contenedores.** El marco no
   crea un contexto de apilado. Cada ventana ocupa tres niveles seguidos de la
   raíz: el fondo y los grupos, el contenido de sus paneles, y los sashes y
   las asas. Meter el contenido dentro del marco habría sido cambiarlo de
   padre.
7. **Las ventanas se sincronizan antes de que pinte el grid principal.** El
   dock escucha al modelo antes que el grid y crea o retira los marcos; cuando
   el grid principal avisa de su pintado, los huecos de todas las ventanas ya
   están listos y la capa de paneles se coloca una sola vez.
8. **Una ventana es un destino más del arrastre.** El destino se sigue
   buscando en la geometría: primero en la ventana de más arriba que hay bajo
   el puntero y, si no hay ninguna, en el layout principal. Una ventana que
   solo contiene lo que se arrastra no cuenta: se ve lo que tiene debajo.
9. **Un plugin es una función que recibe el dock y unos pocos puntos de
   extensión** (`PluginContext`): decorar el marco de las ventanas y proponer
   destinos al arrastre. No hay una clase que heredar ni acceso a las piezas
   internas. Cada punto se añade cuando un plugin lo necesita: el teclado
   trajo otros dos, y el popout, tres.
10. **Un plugin solo importa el core por su entrada pública** (`../index.js`)
    y es una entrada aparte del paquete (`@chinampa/core/floating`). Quien no
    lo importa no lo carga. El build mide cada entrada con su presupuesto: el
    core, 25 KB gzip; `floating`, 2; `maximize`, 1; `keyboard`, 4;
    `popout`, 3,5. Para que el core siga entero en
    `dist/index.js`, sin un trozo compartido, el build usa
    `preserveEntrySignatures: 'allow-extension'`.
11. **Los gestos de `floating` despachan comandos del modelo.** Mover una
    ventana o cambiarle el tamaño es un `updateWindow` por movimiento. Abrir
    una al soltar es el `movePanel` o el `moveGroup` de siempre con otro
    destino, y pasa por `canDrop`.
12. **Mayús elige entre acoplar y flotar.** Sin ella, todo se arrastra como
    antes y la cabecera de una ventana la mueve. Con ella, lo que se arrastra
    cae en una ventana nueva, y la cabecera de una ventana arrastra su grupo
    para acoplarlo. Es una tecla y no una zona porque cualquier punto del
    dock ya es un destino de acople.

## Decisiones de maximizar un grupo

Sigue el reparto de las ventanas: el dato en `model/`, el pintado en el grid
y en `dock/window-layer.js`, y el gesto en `plugins/maximize.js`.

1. **Qué grupo está maximizado es parte del modelo**, en `maximizedGroupId`.
   Se guarda con el layout y cambia con dos comandos, `maximizeGroup` y
   `restoreGroup`. Como con las ventanas, un layout guardado así se carga
   sin ningún plugin.
2. **Maximizar no cambia el árbol.** No se saca el grupo a otra raíz ni se
   tocan los pesos: solo se marca. Restaurar es quitar la marca, y no hay un
   layout anterior que recordar ni que pueda quedar desfasado.
3. **El grupo maximizado es siempre el que tiene el foco.** Es un invariante
   del estado, que `createState` impone: si el foco pasa a otro grupo, o el
   grupo desaparece, deja de estar maximizado. Así ningún comando tiene que
   acordarse de restaurar antes, y no existe el caso de un cambio en un grupo
   que no se ve.
4. **Mover el grupo maximizado lo restaura**, aunque conserve el foco:
   llevarlo a otro lado, a una ventana o intercambiarlo con otro. Sin esto,
   arrastrar su cabecera hasta un borde cambiaría el layout sin que se
   notara. Lo que no lo mueve, como reordenar sus pestañas o traerle un
   panel, lo deja maximizado.
5. **El grid lee la marca del estado.** Con un grupo maximizado, `layoutOf`
   da un solo hueco, el suyo, con todo el tamaño del grid, y ningún sash. Los
   demás grupos no se quitan: se ocultan con `visibility: hidden`, que
   conserva sus medidas y evita que el dock las vuelva a tomar al
   restaurar. El contenido de sus paneles se oculta como el de cualquier
   panel sin hueco.
6. **Ocupa todo el dock, también si está en una ventana.** El marco de esa
   ventana se pinta con el tamaño del dock y los demás se ocultan; si el
   grupo es del árbol principal, se ocultan todos. Las medidas de la ventana
   en el modelo no cambian, como al ajustarla con `fitWindow`. Maximizar
   solo dentro de la ventana se descartó: una ventana pequeña con un grupo
   maximizado dentro no es lo que se espera de «maximizar». Una ventana
   popout es otra cosa: tiene su ventana del navegador, y es eso lo que
   ocupa (ver
   [Decisiones de las ventanas popout](#decisiones-de-las-ventanas-popout)).
7. **El arrastre no necesita saber nada.** Busca el destino en la geometría
   pintada, donde solo está el grupo maximizado, y enseña la vista previa
   con el estado que resultaría: si soltar abre otro grupo, ese estado ya no
   tiene ninguno maximizado y la vista previa lo enseña así.
8. **El core pinta y el plugin pone el gesto**, como con las ventanas:
   `maximize` es el doble clic en la cabecera, y no ha necesitado ningún
   punto de extensión. Exige que los dos clics caigan en la misma cabecera,
   para que cerrar dos pestañas seguidas no maximice el grupo, y busca la
   cabecera bajo el puntero cuando otro elemento lo tiene capturado, como el
   marco de una ventana al pulsar su cabecera.
9. **Sin botón propio en la cabecera.** Un botón de maximizar en la tira de
   pestañas pide antes una forma general de añadir acciones a las cabeceras
   (T-62). Mientras tanto, la aplicación pone el suyo con el API. El atajo
   de teclado lo pone `keyboard`. Esa forma general llegó después, y con
   ella el botón: está en «Decisiones de las cabeceras y la barra de las
   ventanas».

## Decisiones de accesibilidad y teclado

Sigue el reparto de siempre. Lo que hace falta para llegar a todo sin puntero
va en el core: `dock/tabs-header.js`, `dock/panel-layer.js` y
`splitview/sash.js`. Los atajos que mueven paneles van en
`plugins/keyboard.js`. Los patrones son los de las WAI-ARIA Authoring
Practices para pestañas y para el separador entre dos zonas; el código es
propio.

1. **El core trae lo imprescindible y el plugin, los atajos.** Recorrer las
   pestañas, cerrarlas y mover un sash con el teclado lo necesita cualquiera:
   sin eso hay partes del dock que no se pueden usar. Mover paneles con
   atajos es el equivalente del arrastre y ocupa teclas que una aplicación
   puede querer para otra cosa: va en `keyboard`, y cada atajo se cambia o
   se quita.
2. **Cada tira de pestañas es una sola parada del tabulador:** la pestaña del
   panel a la vista. Las flechas mueven el foco y no cambian de panel; lo
   cambian Intro y Espacio. Activar al mover el foco se descartó porque
   enseñar un panel puede salir caro: una cámara empieza a reproducir.
3. **`Supr` cierra, y el botón de cerrar no es una parada.** Con el botón en
   el orden del tabulador, una tira de diez pestañas serían once paradas. La
   pestaña lo dice con `aria-keyshortcuts`. El foco pasa a la pestaña que
   ocupa su sitio y, si el grupo se va con ella, al grupo que queda activo: a
   su pestaña o, si no tiene, a su contenido.
4. **La tira no atiende las teclas con modificador.** Quedan para los atajos
   del plugin y de la aplicación, que así no tienen que adelantarse a ella.
5. **El contenido de un panel es el `tabpanel` de su pestaña, aunque viva en
   otra capa.** El envoltorio lleva un `id` propio (`dock.contentId`), que
   no se repite entre docks ni cambia al mover el panel. `aria-controls`
   solo lo lleva la pestaña a la vista: el contenido de las demás puede no
   existir todavía, y señalar un id que no está en la página es un error
   para quien audita la accesibilidad. El envoltorio admite el foco
   (`tabindex="-1"`), para que haya adónde llevarlo en un panel sin nada
   enfocable.
6. **Un sash es un `separator` con valor.** `aria-valuenow` va de 0 a 100
   entre sus topes, que cambian con cada reparto: los píxeles no dicen nada
   a quien no ve. Cada pulsación es un arrastre entero (empieza, mueve 16 px
   y termina), así que pasa por el mismo código que el puntero, despacha el
   mismo `setSizes` y respeta los mismos límites. Un sash que no se puede
   mover sale del orden del tabulador.
7. **El foco de un sash se ve en su línea**, como al pasar el ratón, y no con
   un contorno: su zona de agarre mide 8 px y monta sobre los dos grupos.
8. **Mover con el teclado es resolver un arrastre sin puntero.** El plugin no
   construye comandos: pide a `resolveDrop` el que resultaría de soltar el
   panel en un destino, y lo despacha. Así el teclado hace lo mismo que el
   puntero en los casos especiales, como intercambiar con un grupo que no
   apila, y respeta lo mismo (`canDrop`, `dragAndDrop`) sin repetir esas
   reglas.
9. **El vecino se busca en la geometría pintada** (`rectOf`), no en el
   árbol: «a la derecha» es lo que se ve a la derecha, el grupo más cercano
   por ese lado y, entre varios, con el que más linda. En el árbol, el
   hermano de una rama anidada no siempre es el que parece.
10. **`Mayús+flecha` hace lo más cercano que tenga sentido:** reordena la
    pestaña en su tira, la pasa al grupo vecino o abre un hueco. Con el
    puntero es un solo gesto, y aquí también. Abrir un hueco a propósito,
    habiendo vecino, es `Ctrl+Mayús+flecha`.
11. **Los atajos actúan sobre el panel que tiene el foco, no sobre el grupo
    activo.** Valen con el foco en una pestaña, en la cabecera o en el
    envoltorio del contenido. Con el foco dentro del contenido, no: esas
    teclas son suyas, y un campo de texto usa `Mayús+flecha` para
    seleccionar. Solo `F6`, que no escribe nada, vale en cualquier parte
    del dock. Al principio el plugin solo se quedaba una tecla
    (`preventDefault`) cuando hacía algo con ella; eso cambió con la
    decisión 19.
12. **El foco sigue al panel.** Después de cada atajo queda en la pestaña del
    panel o, si su grupo no tiene, en su contenido: el siguiente atajo actúa
    sobre el mismo. Lo que ha pasado lo dice una región aparte (decisión 18).
13. **`Tab` lleva de la pestaña a su contenido, con el plugin.** Sin él, el
    orden del tabulador es el del DOM: todas las cabeceras y después todos
    los contenidos. El DOM no se reordena porque eso recarga los iframes. El
    recorrido entero llegó después (decisión 17).
14. **Dos puntos de extensión nuevos**, `resolveDrop` y `rectOf`: los que ha
    pedido `keyboard`. Maximizar, flotar y mover las ventanas los hace con
    el API del dock, sin depender de los otros plugins. Su presupuesto era
    2,5 KB gzip, y pasó a 4 con lo que cerró los pendientes: el recorrido
    del tabulador, los anuncios, mover grupos y las teclas reenviadas son
    1,3 KB más. Es un plugin: quien no lo importa no lo carga.
15. **Un dock dentro de un panel atiende sus teclas.** La tira y el plugin
    comprueban que el elemento es de su dock antes de actuar.
16. **Los sashes de un grid son una sola parada del tabulador.** El
    tabulador para en uno, el último que tuvo el foco, y `AvPág` y `RePág`
    pasan al siguiente y al anterior en el orden en que se leen. Las flechas
    no sirven para eso, porque ya mueven el sash, y el patrón de WAI-ARIA no
    dice nada de varios separadores: se eligieron dos teclas que el sash no
    usaba. Sacarlos del todo del orden del tabulador se descartó: dejaría
    los tamaños sin teclado. Lo decide el grid y no el plugin, porque sin
    plugin el problema es el mismo. No llevan `aria-controls`: un sash
    separa dos hijos de una rama, que pueden ser ramas enteras y no tienen
    un elemento en el DOM.
17. **El plugin decide adónde va el tabulador al salir de cada tramo.** El
    recorrido de una raíz es, por cada grupo en el orden en que se leen, su
    cabecera y su contenido, y al final los sashes. Dentro de un contenido
    manda el navegador: el plugin solo actúa en su última parada, que busca
    con un selector. Si se equivoca, porque el contenido tiene algo que ese
    selector no ve, el foco sigue el orden del DOM: nunca queda atrapado.
    Para salir del dock no hay API: el plugin lleva el foco a un guarda que
    tiene en ese extremo de la raíz y no cancela la tecla, así que el
    navegador sigue desde ahí. Los mismos guardas reciben el foco que entra
    desde fuera y lo pasan al primer tramo o al último. Reordenar el DOM se
    había descartado ya, y poner guardas alrededor de cada contenido no
    resolvía la salida.
18. **Los anuncios van en una región `role="status"` por raíz**, que pone
    el plugin. Solo anuncia lo que hacen sus atajos: lo que se hace con el
    puntero ya se ve, y el botón de maximizar dice su estado con
    `aria-pressed`. Los textos son plantillas con marcas (`{panel}`,
    `{tab}`), y no funciones: se traducen sin escribir código. Están en las
    opciones del plugin y no en `labels` del dock, porque sin plugin no se
    usan.
19. **Sobre un panel, sus atajos son del plugin aunque no hagan nada.** Con
    el foco en una pestaña, una cabecera o el envoltorio de un contenido, el
    plugin cancela la tecla de cualquiera de sus atajos de mover, maximizar
    y ventanas. Antes, `Alt+←` movía la ventana de un panel y, en uno que no
    estaba en una ventana, era «atrás» en el navegador: la misma tecla hacía
    dos cosas según dónde estuviera el foco. `Tab`, `F6` y `Escape` se
    siguen dejando pasar cuando no hacen nada, porque sin ellas no se sale
    del dock ni se cierra lo que haya abierto fuera de él.
20. **Las teclas de un iframe llegan por el bus.** El dock no puede
    escucharlas, y el contenido sí puede reenviarlas: el tema `KEY_TOPIC`
    lleva la tecla y el id del panel, y el plugin la trata como si el foco
    estuviera en el envoltorio de ese panel. Es la decisión 1 de R2 otra
    vez: lo que cruza una frontera va por el bus, como datos. Un `Tab`
    reenviado sale del contenido sin comprobar nada, porque solo el iframe
    sabe si estaba en su última parada.
21. **El contenido de un grupo sin pestañas es un `group`, no un
    `tabpanel`.** Lo decide lo mismo que decide si el grupo intercambia en
    lugar de apilar: que no tenga cabecera o que la suya lo pida con
    `swap`. Una cabecera propia con pestañas sigue teniendo su `tabpanel`.
22. **Una ventana que flota es un `group` con nombre.** El rol va en el
    marco, que tiene las cabeceras de sus grupos; el contenido de los
    paneles sigue en la capa plana, fuera de él. `aria-owns` lo metería
    dentro para un lector de pantalla, pero habría que mantenerlo con cada
    cambio de pestaña y los lectores lo siguen de forma desigual: se dejó.
    Una ventana que se pinta fuera no lo lleva: ya es una ventana del
    sistema, con su título.
23. **Mover un grupo entero es otro atajo, y cerrar una ventana, otro.**
    `Ctrl+Alt+flecha` resuelve el mismo arrastre que la cabecera de un
    grupo: al otro lado del vecino o, sin vecino, al borde de su árbol.
    `Alt+Supr` cierra la ventana del panel, como `Supr` cierra una pestaña.

## Decisiones de las ventanas popout

Sigue el reparto de las ventanas flotantes: el dato en `model/`, el pintado
fuera del dock en `dock/dock.js` y `dock/window-layer.js`, el arrastre entre
ventanas en `dnd/drag-controller.js` y lo que toca al navegador en
`plugins/popout.js`. Es la decisión 1 de R2 llevada a código: la ventana del
navegador la dirige el JS de la página.

1. **Una popout es una ventana del modelo con `popout: true`.** No hay otra
   lista ni otro tipo de nodo. Se abre con el destino `position: 'window'` y
   `popout: true`, y `updateWindow` la saca o la devuelve: una ventana pasa
   de flotar a popout sin cambiar de id ni de árbol. Un layout con popout se
   carga sin el plugin, y entonces flotan.
2. **Sus medidas son de pantalla, y el modelo no las interpreta.** Son las
   que se le piden a `window.open`: la esquina de la ventana y el tamaño de
   su interior. Pueden ser negativas. Al dejar de ser popout no valen para
   el dock, y quien la devuelve le da otras.
3. **El core pinta una ventana donde le digan; el plugin decide dónde.**
   `hostWindow(windowId, container)` pinta la ventana en una raíz propia
   dentro de `container`, que puede ser de otro documento. El core no llama
   a `window.open` ni sabe qué es un navegador: eso, los estilos y el
   bloqueo de las ventanas emergentes son del plugin. Es el mismo corte que
   con las flotantes, y deja el core probado con dos documentos de jsdom.
4. **Cada raíz es un dock pequeño:** su `Grid`, su capa de paneles y su
   `ResizeObserver`, que sale de la ventana a la que pertenece. El contenido
   de un panel solo cambia de padre al cambiar de raíz, y entonces el
   renderer recibe `setDocument`. Ahí un iframe se recarga: no hay forma de
   llevar un nodo a otro documento sin que pase.
5. **Una ventana que cambia de raíz estrena marco.** Las vistas de sus
   grupos y sus cabeceras se crean de nuevo en el otro documento, como al
   pasar de un árbol a otro. `WindowFrame.hosted` no cambia mientras el
   marco exista, así que los decoradores no tienen que seguirlo.
6. **Un grupo maximizado ocupa la raíz en la que se pinta.** Sigue habiendo
   un solo `maximizedGroupId`, el del grupo con el foco. Si está en una
   popout, llena su ventana del navegador y el dock no oculta nada; si está
   en el dock, las popout siguen a la vista. Un grupo maximizado por raíz
   pediría otro estado en el modelo y romper el invariante de que el grupo
   maximizado es el que tiene el foco: se dejó (T-79).
7. **El arrastre se guía por la pantalla.** El puntero queda capturado en el
   documento en el que empezó, que recibe sus eventos también fuera de su
   ventana. Dónde cae en otra ventana sale de su posición en la pantalla y
   de dónde está la página de esa ventana, que se apunta cada vez que el
   puntero entra en una raíz (`calibrate`); hasta entonces se estima con el
   marco de la ventana. Donde dos ventanas se pisan gana la del arrastre,
   que es la última que se pulsó. El sitio se enseña en la raíz del destino.
8. **Soltar fuera de todo no es de nadie, salvo que un plugin lo pida.**
   `addDropResolver(resolver, { outside: true })` se consulta solo cuando el
   puntero no está en ninguna ventana del navegador en la que pinte el dock,
   que es donde el dock cancela. Es el aviso de «se soltó fuera» con la
   forma de un destino: pasa por `canDrop` y despacha el comando de siempre.
9. **El plugin reconcilia, no reacciona.** Con cada cambio del layout
   compara las ventanas con `popout` con las del navegador que tiene
   abiertas: cierra las que sobran y abre las que faltan. No le importa qué
   comando lo cambió, y vale igual para `fromJSON`.
10. **La ventana que no se puede abrir espera flotando.** El navegador solo
    deja abrir ventanas durante un gesto, y una por gesto. La que no se abre
    sigue en el layout como popout y el dock la pinta flotando, que es lo
    que hace sin plugin. Se reintenta en el siguiente `pointerup` o `keyup`
    de la página, una por gesto (`navigator.userActivation`). Se atiende al
    soltar y no al pulsar, porque abrirla cambia de documento lo que hay
    bajo el puntero. Si con un gesto en curso tampoco se abre, deja de ser
    popout: mejor a la vista en el dock que perdida.
11. **Cerrar la ventana del navegador no cierra los paneles.** Vuelven al
    dock en una ventana flotante, centrada: sus medidas eran de pantalla.
    Cerrar una ventana que tiene una cámara dentro no debe perder la cámara.
    Se detecta con `pagehide` y, por si no llega, mirando `closed` cada
    medio segundo.
12. **Las medidas van de la ventana al layout, no al revés.** El plugin mira
    cada medio segundo dónde está cada ventana, porque no hay evento que
    avise de que se ha movido, y apunta lo que cambia. Lo primero que dice
    una ventana recién abierta no se apunta: es lo que el navegador hizo con
    lo que se le pidió, y si no coincide por un borde o por el zoom, apuntarlo
    la iría desplazando en cada carga. Al principio, mover una popout
    abierta con `updateWindow` no movía la del navegador; ahora sí
    (decisión 17).
13. **Al salir de la página se cierran sin tocar el layout.** Lo que pintan
    es de la página, y sin ella quedarían en blanco. El layout guardado las
    conserva y, al volver, esperan al primer gesto.
14. **La ventana se viste copiando.** Se abre en blanco (`window.open('')`),
    que es del mismo origen, y el plugin le copia las hojas de estilo, los
    atributos de `<html>` y `<body>` y las clases y las variables del
    contenedor del dock, y sigue sus cambios con un `MutationObserver`.
    Abrir una página propia del paquete pediría a cada aplicación servirla,
    y se descartó.
15. **Tres puntos de extensión nuevos:** `hostWindow`, `decorateRoots` y la
    opción `outside` de `addDropResolver`. `decorateRoots` lo usan también
    `maximize` y `keyboard`: los eventos de otro documento no llegan a la
    raíz del dock, así que cada gesto se escucha en cada raíz. El
    presupuesto de `popout` era 3 KB gzip, y pasó a 3,5 con las decisiones
    17 a 21.
16. **El adaptador de React no cambia de forma.** Un portal sigue montado
    cuando su sitio pasa a otro documento, con su estado y su contexto. El
    componente de un panel recibe `ownerDocument` para lo que dependa del
    documento.
17. **Las medidas van también del layout a la ventana.** El plugin recuerda
    las últimas medidas que la ventana conoce: las que se le pidieron o las
    que ella dijo en un sondeo. Si las del layout son otras, es que las ha
    cambiado `updateWindow`, y el plugin llama a `moveTo` y a `resizeTo`.
    Lo que el navegador haga con eso no se apunta, igual que al abrirla: si
    no la deja salir de la pantalla, el layout conserva lo que se pidió y no
    entra en un tira y afloja. Traerla al frente no se hace sola: el grupo
    activo cambia por muchos motivos, como cerrar un panel, y una ventana
    que salta delante sin pedirlo molesta más de lo que ayuda.
18. **Lo que las hojas de estilo cambian sin avisar se repasa en el
    sondeo.** `insertRule` y `adoptedStyleSheets` no disparan ningún
    evento. El plugin ya mira cada medio segundo dónde está cada ventana, y
    en la misma pasada compara el texto de las hojas que se rellenan por
    código con el de su copia. Solo esas: las que tienen su texto en el DOM
    las sigue el `MutationObserver`.
19. **Una ventana recién abierta espera a sus hojas `<link>` sin verse.**
    El sitio en el que se pinta lleva `opacity: 0` hasta que cargan, o
    fallan, o pasa segundo y medio. `opacity` y no `visibility`, para que
    el foco pueda entrar en ella desde el primer momento.
20. **La que espera un gesto lo dice.** Su marco lleva
    `dock-window-blocked` y `onBlocked` avisa. El texto del aviso es de la
    aplicación: el plugin no pinta mensajes.
21. **Ocultar la cabecera de la que es un solo panel es una clase en su
    raíz** (`bare`). No cambia la cabecera del grupo en el modelo: si la
    ventana vuelve al dock, la tiene, y el layout guardado no depende de
    dónde se pintó.

## Decisiones de los pendientes de la API

Lo que se cerró después del plan, de la tabla «Mejoras de la API» de
[PENDIENTES.md](PENDIENTES.md).

1. **El tamaño de un hueco nuevo es una parte del destino, no píxeles.** El
   destino de un comando admite `size`, entre 0 y 1. El modelo no sabe de
   píxeles: los pesos de una rama solo valen por su proporción. Un ancho en
   píxeles se sigue pidiendo con los límites del grupo.
2. **Las opciones del grupo nuevo van en el destino** (`group`), porque es el
   destino el que decide si se estrena grupo. Si no se estrena, no cuentan:
   un grupo que ya existe solo cambia con `updateGroup`.
3. **Un gesto es un número, no un principio y un final.** `dispatch` admite
   un número de gesto y lo pasa a `onDidChange`. No hay estado de «gesto
   abierto» en el modelo: un arrastre que se queda a medias no deja nada que
   cerrar, y dos gestos a la vez no se mezclan. El modelo no guarda
   historial: con `previous` y `gesture`, quien lo quiera lo hace fuera.
4. **El único grupo de un layout sin ventanas no se maximiza.** Lo decide el
   modelo, que es quien sabe que no hay nada más que tapar. Así el estado no
   dice «maximizado» cuando no se nota.
5. **Los eventos del arrastre son del dock, no del modelo.** Un arrastre que
   se cancela no cambia el layout, y aun así hay que avisar de que terminó.
   `onDidEndDrag` trae el comando aplicado, o ninguno.
6. **Un grupo es el mismo mientras conserva su id,** como un panel: los
   eventos `onDidAddGroup` y `onDidRemoveGroup` no saltan cuando se mueve o
   cambian sus opciones.

## Decisiones de las cabeceras y la barra de las ventanas

Lo que cerró el segundo lote de pendientes: las pestañas que no caben, las
acciones de cabecera y de dónde se coge una ventana.

1. **La tira de pestañas se desplaza, y no hay menú propio.** La lista con
   todas las pestañas es un `select` del navegador: su desplegable no lo
   recorta ningún grupo, vale con teclado, con dedo y con lector de
   pantalla, y funciona igual en una ventana popout. Un menú hecho a mano
   habría pedido colocarlo, cerrarlo y recorrerlo, y habría pesado más.
2. **La cabecera se entera de su tamaño por el observador del dock.** Hay un
   `ResizeObserver` por raíz, que ya sigue la zona de contenido de cada
   grupo; cuando esta cambia, la cabecera recibe `resize()`. Un observador
   por cabecera no habría visto las que se pintan en otro documento.
3. **Las acciones van en una zona aparte de la cabecera,** a continuación
   de ella y dentro de su hueco. La cabecera, sea la de pestañas o una
   propia, no sabe qué botones lleva, y un plugin no sabe qué cabecera hay:
   `decorateHeaders` le da solo esa zona. La lista de pestañas vive ahí
   también, y deja a su lado el hueco del que se coge un grupo con la tira
   llena.
4. **El marco de una ventana puede reservar sitio arriba** (`inset`). Es lo
   único que el core sabe de la barra: los grupos se reparten lo que queda,
   y el mínimo y el máximo de la ventana lo cuentan. La barra y la regla de
   cuándo se enseña son del plugin `floating`.
5. **La barra sale en la ventana que no es un solo grupo con cabecera.** Con
   un grupo con cabecera, la cabecera ya mueve la ventana y una barra
   sobraría. Sin cabecera no hay de dónde cogerla. Y con varios grupos, que
   cada cabecera arrastre su grupo es lo que pasa en el layout principal:
   una ventana deja de ser un caso aparte.
6. **El botón de maximizar no viene puesto.** `maximize({ button: true })`
   lo pide. Una aplicación que ya pone el suyo en una cabecera propia no
   tiene que quitar otro.

## Orden de construcción

- [x] 1. Herramientas: monorepo, build, tipos, tests unitarios y e2e
- [x] 2. Base: `Emitter`, `Disposable` y bus de mensajes
- [x] 3. Splitview en una dimensión
- [x] 4. Modelo del árbol
- [x] 5. Grid
- [x] 6. Dock: grupos, cabeceras opcionales y paneles
- [x] 7. Drag & drop
- [x] 8. API pública, serialización y eventos
- [x] 9. Adaptador de React
- [x] 10. Plugins. Son cuatro trabajos distintos: cada uno va en su rama y
      su pull request.
  - [x] 10.1. Ventanas flotantes (`floating`) y sistema de plugins
  - [x] 10.2. Maximizar un grupo (`maximize`)
  - [x] 10.3. Accesibilidad y teclado (`keyboard`)
  - [x] 10.4. Ventanas popout (`popout`)

## Licencias

Este código es propio y se publica bajo licencia MIT (ver `LICENSE`). No se
copia código de dockview ni de otras librerías de docking. `dockview-enterprise` es software propietario: su código fuente no
se consulta al implementar funciones equivalentes (deshacer y rehacer,
pestañas fijadas, overflow avanzado, auto-hide, docking por teclado).
