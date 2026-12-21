# chinampa

Motor de docking propio: paneles que se dividen, se agrupan en pestañas y se
mueven con drag & drop.

Estado: los 10 pasos del plan están hechos, versión 0.2.0. `createDock` monta
un dock completo:
reparte el espacio entre grupos con separadores arrastrables, pone a cada
grupo sus pestañas (o la cabecera que elijas, o ninguna) y pinta cada panel
con tu componente. Los paneles y los grupos se mueven arrastrándolos, con
ratón o con el dedo, y un grupo puede salir a una
[ventana que flota](#ventanas-flotantes) sobre los demás,
[maximizarse](#maximizar-un-grupo) para ocupar todo el dock o salir a una
[ventana popout](#ventanas-popout) del navegador, para llevarlo a otra
pantalla. Todo se maneja
también [con el teclado](#teclado-y-accesibilidad). El layout se cambia
con los métodos del dock, avisa de sus cambios con eventos y se guarda como
JSON. Con [React](#react), el dock es un componente y los paneles también. El
diseño y el orden de construcción están en
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

Son dos paquetes: `@chinampa/core`, sin dependencias y sin framework, y
`@chinampa/react`, que lo envuelve. Lo avanzado del core va en
[plugins](#plugins), que solo carga quien los importa:
`@chinampa/core/floating`, `@chinampa/core/maximize`,
`@chinampa/core/keyboard` y `@chinampa/core/popout`. La API pública es lo que
exportan y describe este
documento, junto con las clases `dock-*`, las variables `--dock-*` y el
formato del JSON. Mientras la versión sea 0.x, un cambio incompatible sube el
segundo número.

## Requisitos

- Node 22 o superior
- npm 10 o superior

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm install` | Instala las dependencias de todo el monorepo. |
| `npm run dev` | Abre el playground en `http://localhost:5273`: el dock en `/`, el dock con React en `/react.html` y el splitview en `/splitview.html`. |
| `npm run typecheck` | Comprueba los tipos JSDoc de los dos paquetes con `tsc`. |
| `npm run test` | Tests unitarios de los dos paquetes con Vitest y jsdom. |
| `npm run build` | Genera el `dist` de cada paquete: JS, tipos `.d.ts` y, en el core, el CSS. |
| `npm run size` | Falla si el `dist/index.js` del core supera 25 KB gzip, sus plugins `dist/floating.js`, `dist/maximize.js`, `dist/keyboard.js` y `dist/popout.js`, 2 KB, 1 KB, 4 KB y 3,5 KB, o el `dist/index.js` de React, 3 KB. |
| `npm run check` | Ejecuta typecheck, test, build y size, en ese orden. |
| `npm run e2e` | Tests e2e con Playwright contra el playground. |

Los tests e2e necesitan un navegador. Hay dos opciones:

- Descargar el Chromium de Playwright una vez: `npx playwright install chromium`.
- Usar un navegador ya instalado: `PW_CHANNEL=msedge npm run e2e`
  (en PowerShell: `$env:PW_CHANNEL = 'msedge'; npm run e2e`).

Si hay un servidor de desarrollo abierto, los e2e lo reutilizan. Con
`PW_PORT=5274` levantan el suyo en ese puerto, recién arrancado, y lo cierran
al terminar.

## Estructura

```text
packages/core/   Core sin dependencias. Código en src/, tests junto al código.
packages/react/  Adaptador de React. Solo depende del core y de React.
playground/      Páginas de pruebas manuales; los tests e2e corren contra ellas.
e2e/             Tests de Playwright.
scripts/         Utilidades de build.
docs/            Arquitectura, decisiones y bitácora de pendientes.
```

Lo que queda por decidir o por hacer se apunta en
[docs/PENDIENTES.md](docs/PENDIENTES.md).

## Uso

```js
import { createDock } from '@chinampa/core';
import '@chinampa/core/styles.css';

const dock = createDock(document.getElementById('app'), {
  // Layout inicial: escrito a mano, o el que devolvió `dock.toJSON()`.
  layout: {
    version: 1,
    root: {
      type: 'branch',
      orientation: 'horizontal',
      sizes: [1, 3],
      children: [
        { type: 'group', panels: [{ id: 'lista', component: 'list', title: 'Lista' }] },
        {
          type: 'group',
          panels: [
            { id: 'mapa', component: 'map', title: 'Mapa' },
            { id: 'camara-7', component: 'camera', title: 'Cámara 7', params: { cameraId: 7 } },
          ],
        },
      ],
    },
  },
  // Qué pinta cada panel, por el nombre que lleva en `component`.
  components: {
    list: () => ({ element: createList() }),
    map: ({ panel, dock }) => createMapPanel(panel, dock),
    camera: ({ panel }) => {
      const element = document.createElement('iframe');
      element.src = `/camaras/${panel.params.cameraId}`;
      return { element };
    },
  },
});

// El layout se cambia con los métodos del dock...
dock.addPanel({ id: 'eventos', component: 'list', title: 'Eventos' }, { position: 'bottom' });

// ...y se guarda como JSON cada vez que cambia.
dock.onDidLayoutChange(() => localStorage.setItem('layout', JSON.stringify(dock)));

dock.dispose();
```

El dock ocupa todo su contenedor, que tiene que tener un tamaño, y sigue sus
cambios por su cuenta.

### API del dock

Cada método aplica un cambio al layout y lo pinta. Si no se puede aplicar,
por ejemplo porque el panel no existe, lanza `LayoutError` y no cambia nada.

| Método | Qué hace |
| --- | --- |
| `addPanel(panel, options?)` | Añade un panel y lo devuelve, con el id que se le haya generado si no traía uno. Sin opciones va al grupo activo. |
| `removePanel(panelId)` | Quita un panel. Si era el único de su grupo, el grupo desaparece. |
| `movePanel(panelId, target?)` | Mueve un panel a otro grupo, a otra posición o a un hueco nuevo. |
| `swapPanels(panelId, withPanelId)` | Intercambia dos paneles: cada uno ocupa el sitio del otro. |
| `updatePanel(panelId, changes)` | Cambia el título, el componente o los parámetros de un panel. |
| `setActivePanel(panelId)` | Pone un panel a la vista y da el foco a su grupo. |
| `moveGroup(groupId, target?)` | Mueve un grupo entero, o pasa sus paneles a otro grupo. |
| `swapGroups(groupId, withGroupId)` | Intercambia dos grupos de sitio, sin cambiar el reparto del espacio. |
| `updateGroup(groupId, changes)` | Cambia la cabecera o los límites de tamaño de un grupo. |
| `removeGroup(groupId)` | Quita un grupo con todos sus paneles. |
| `setActiveGroup(groupId)` | Da el foco a un grupo. |
| `maximizeGroup(groupId)` | [Maximiza un grupo](#maximizar-un-grupo): le da el foco y todo el dock. |
| `restoreGroup()` | Devuelve a su sitio el grupo maximizado. Si no hay ninguno, no hace nada. |
| `updateWindow(windowId, changes)` | Mueve una [ventana flotante](#ventanas-flotantes) o le cambia el tamaño, o la saca a una [ventana popout](#ventanas-popout) y la devuelve. |
| `removeWindow(windowId)` | Quita una ventana, flotante o popout, con todos sus grupos. |
| `fromJSON(layout)` | Sustituye el layout entero por uno guardado o escrito a mano. |

El destino de `addPanel`, `movePanel` y `moveGroup` es
`{ groupId, position, index }`:

- `position` es `center` (por defecto), `left`, `right`, `top`, `bottom` o
  `window`. Con `center` el panel entra en el grupo; con un borde, ocupa un
  hueco nuevo a ese lado; con `window`, sale a una
  [ventana flotante](#ventanas-flotantes) o, si además lleva `popout: true`,
  a una [ventana popout](#ventanas-popout).
- Sin `groupId`, `center` se refiere al grupo con el foco y un borde se
  refiere al layout entero.
- `index` es la posición entre los paneles del grupo, solo con `center`.
- `group` son las opciones del grupo que se estrena, cuando el panel va a un
  hueco nuevo, a una ventana o a un dock vacío: su
  [cabecera](#cabeceras) y sus [límites](#tamaño-de-los-grupos). Un grupo que
  se mueve conserva las suyas.
- `size`, solo con un borde, es la parte del destino que se queda el hueco
  nuevo, mayor que 0 y menor que 1. Sin ella es la mitad de un grupo.
- `addPanel` admite además `activate: false`, para añadir el panel sin
  ponerlo a la vista ni mover el foco.

```js
// Una cámara más en un mosaico sin cabeceras, con un tercio del hueco de la otra.
dock.addPanel(
  { component: 'camera', params: { cameraId: 9 } },
  { groupId, position: 'right', size: 1 / 3, group: { header: 'none' } },
);
```

| Consulta | Qué devuelve |
| --- | --- |
| `findPanel(panelId)` | `{ panel, group, index }`, o `undefined` si no existe. |
| `findGroup(groupId)` | El grupo, o `undefined`. |
| `findWindow(windowId)` | La ventana, flotante o popout, o `undefined`. |
| `windowOf(groupId)` | La ventana en la que está un grupo, o `undefined` si está en el layout principal. |
| `panels` | Todos los paneles, en el orden de sus grupos. |
| `groups` | Los grupos, de izquierda a derecha y de arriba abajo, y después los de las ventanas. |
| `windows` | Las ventanas, flotantes y popout, de la que queda más abajo a la que queda más arriba. |
| `activePanel` | El panel a la vista en el grupo con el foco. Solo falta si el dock está vacío. |
| `activeGroup` | El grupo con el foco. |
| `maximizedGroup` | El grupo maximizado, o `undefined`. |
| `minimumSize` | `{ width, height }`: el [tamaño por debajo del cual](#tamaño-de-los-grupos) el layout principal ya no cabe. |
| `contentId(panelId)` | El `id` del elemento que envuelve el contenido de un panel, exista ya o no. Sirve para señalarlo desde fuera del dock, por ejemplo con `aria-controls`. |
| `toJSON()` | El layout listo para guardar. Es lo que usa `JSON.stringify(dock)`. |

Los paneles y los grupos que devuelven son datos inmutables: una foto del
layout en ese momento. Para cambiarlos se usan los métodos.

| Evento | Cuándo se emite | Recibe |
| --- | --- | --- |
| `onDidAddPanel` | Un panel entra en el dock: se añade, se suelta desde fuera o llega con un layout cargado. | `{ panel }` |
| `onDidRemovePanel` | Un panel sale del dock. Moverlo de grupo no lo saca. | `{ panel }` |
| `onDidActivePanelChange` | El panel activo es otro: cambia la pestaña a la vista o el grupo con el foco. | `{ panel, previous }` |
| `onDidAddGroup` | Aparece un grupo, en el layout principal o en una ventana. | `{ group }` |
| `onDidRemoveGroup` | Desaparece un grupo: se queda sin paneles o se funde con otro. Moverlo no lo quita. | `{ group }` |
| `onDidActiveGroupChange` | El foco pasa a otro grupo. | `{ group, previous }` |
| `onDidStartDrag` | Una pulsación pasa a ser un [arrastre](#arrastrar-y-soltar). | `{ source }` |
| `onDidEndDrag` | El arrastre termina, soltado o cancelado. | `{ source, command }` |
| `onDidLayoutChange` | Cambia cualquier cosa del layout. Es el momento de guardarlo. | `{ state, previous, command, gesture }` |

```js
const subscription = dock.onDidActivePanelChange(({ panel, previous }) => {
  if (previous?.component === 'camera') pause(previous.params.cameraId);
  if (panel?.component === 'camera') play(panel.params.cameraId);
});

subscription.dispose(); // deja de escuchar
```

- Los eventos llegan con el cambio ya pintado, y en este orden: los paneles
  que salen, los grupos que desaparecen, los que aparecen, los paneles que
  entran, el grupo con el foco, el panel activo y el cambio de layout.
- Al cargar otro layout solo salen y entran los paneles que no están en los
  dos: los que siguen, por su id, conservan su contenido.
- Desmontar el dock con `dispose()` no emite nada.

El resto del dock: `element`, `model`, `bus`, `labels`, `locked`,
`dragAndDrop`, `startDrag()`, `use()` y `dispose()`. Donde no hay
`ResizeObserver`, su tamaño se da con `dock.layout(width, height)`.

`dock.model` es la capa de debajo, para quien la necesite: el estado inmutable
del layout y los mismos cambios escritos como datos. Está en
[Modelo del layout](#modelo-del-layout).

### Paneles

Un componente es una función que recibe `{ panel, dock }` y devuelve el
contenido del panel:

| Propiedad | Cuándo se usa |
| --- | --- |
| `element` | Obligatoria. Ocupa todo el hueco del panel. |
| `update(panel)` | Cambian el título o los parámetros del panel (`updatePanel`). |
| `layout(width, height)` | El panel está a la vista y cambia de tamaño. |
| `setVisible(visible)` | El panel pasa a verse o deja de verse: al cambiar de pestaña, o cuando un grupo maximizado lo tapa. |
| `setDocument(document)` | `element` ya está en otro documento: el panel ha salido a una [ventana popout](#ventanas-popout) o ha vuelto de ella. |
| `dispose()` | El panel se cierra. |

- El contenido se crea la primera vez que el panel se ve. Al cambiar de
  pestaña se oculta, pero sigue en el DOM.
- El contenido no cambia de sitio en el DOM aunque el panel pase a otro
  grupo, se mueva su grupo o cambie su cabecera: solo cambian sus
  coordenadas. Un `<iframe>` no se recarga y un vídeo no se corta. La
  excepción es una [ventana popout](#ventanas-popout), que es otro documento.
- Un panel cuyo `component` no está registrado enseña ese nombre en su hueco.
- Pulsar dentro de un panel da el foco a su grupo, también si el contenido es
  un iframe.

### Cabeceras

Cada grupo tiene una cabecera: `tabs` (pestañas, por defecto), `none`
(ninguna) o una propia, registrada con un nombre en `headers`.

```js
const dock = createDock(container, {
  header: 'none', // la de los grupos que no pidan otra
  headers: {
    camera: ({ group, dock, actions }) => {
      const element = document.createElement('div');
      const render = (current) => {
        const active = current.panels.find((panel) => panel.id === current.activePanelId);
        element.textContent = active.title;
      };
      render(group);
      return { element, update: render };
    },
  },
});

// Un grupo elige la suya en el layout (`{ type: 'group', header: 'camera', ... }`)
// o después:
dock.updateGroup(groupId, { header: 'camera' });
```

- Con `tabs`, pulsar una pestaña pone su panel a la vista. Su botón, o el
  botón central del ratón, lo cierra. Con el teclado, las flechas recorren
  la tira y `Supr` cierra: está en
  [Teclado y accesibilidad](#teclado-y-accesibilidad).
- Con `none`, el contenido ocupa todo el hueco del grupo: es lo que pide un
  mosaico de cámaras.
- Las pestañas que no caben no se recortan ni encogen hasta no leerse: no
  bajan de `--dock-tab-min-width` (80 px) y, a partir de ahí, la tira se
  desplaza, con la rueda del ratón o con las flechas del teclado. La pestaña
  del panel a la vista queda siempre visible. Mientras no caben, la cabecera
  enseña una lista con todas (`labels.tabs`), para ir a cualquiera, y a su
  lado queda un hueco libre (`--dock-header-grip`) del que coger el grupo.
- Una cabecera propia devuelve `element` y, si los necesita, `update(group)`,
  `resize()`, que se llama cuando el grupo cambia de tamaño, y `dispose()`.
- Toda cabecera tiene al final una zona de acciones, `.dock-group-actions`,
  para los botones del grupo: maximizar, flotar, un menú. Los añade un
  plugin con [`decorateHeaders`](#plugins), a todas las cabeceras, o la
  propia cabecera, que la recibe en `actions`. Un botón con la clase
  `dock-group-action` sale con el aspecto de los del dock. Pulsar un botón
  no arrastra el grupo; lo que queda libre en la zona, sí.
- Con `swap: true`, una cabecera propia hace que su grupo intercambie en
  lugar de apilar, como uno sin cabecera. Es lo que conviene a una cabecera
  que no deja elegir entre varios paneles, como la barra de título de una
  cámara: `return { element, swap: true, update: render }`.
- El alto de la cabecera es CSS (`--dock-header-height`, o una regla sobre
  `.dock-group-header`). El dock mide dónde queda el contenido: no hay que
  decírselo.
- La cabecera de un grupo se guarda con el layout.

### Tamaño de los grupos

Cada grupo mide al menos `minimumGroupWidth` × `minimumGroupHeight`, las
opciones del dock. Un grupo puede tener sus propios límites, en píxeles, que
cuentan todo su hueco, cabecera incluida:

```js
// En el layout: una barra lateral que no baja de 200 px ni pasa de 400.
{ type: 'group', minimumWidth: 200, maximumWidth: 400, panels: [/* ... */] }

// O después. Con el mínimo igual al máximo, el ancho queda fijo.
dock.updateGroup(groupId, { minimumWidth: 280, maximumWidth: 280 });

// `undefined` quita el límite: el grupo vuelve a los del dock.
dock.updateGroup(groupId, { minimumWidth: undefined, maximumWidth: undefined });
```

- Las opciones son `minimumWidth`, `maximumWidth`, `minimumHeight` y
  `maximumHeight`. Se guardan con el layout y acompañan al grupo cuando se
  mueve.
- Un grupo de tamaño fijo no cambia al arrastrar sus sashes ni al cambiar el
  tamaño del dock: el espacio se lo reparten los demás.
- Los límites mandan sobre el tamaño del dock. Si no da para los mínimos de
  todos, los grupos se salen por la derecha o por abajo: conviene que su
  contenedor tenga un tamaño mínimo, que el dock calcula en `minimumSize`. Y
  si todos los grupos de una fila tienen máximo y sobra sitio, el resto queda
  vacío.

```js
// El contenedor no baja de lo que piden los grupos.
const fit = () => {
  const { width, height } = dock.minimumSize;
  container.style.minWidth = `${width}px`;
  container.style.minHeight = `${height}px`;
};
fit();
dock.onDidLayoutChange(fit);
```

### Arrastrar y soltar

Los paneles y los grupos se mueven arrastrándolos, con ratón o con el dedo.
Mientras dura el arrastre, el dock enseña el hueco exacto que ocuparía lo que
se arrastra. El layout solo cambia al soltar, con un único comando.

| Se arrastra | Qué se mueve |
| --- | --- |
| Una pestaña | Su panel. |
| El resto de la cabecera | El grupo entero, con todos sus paneles. |
| Un elemento tuyo, con `dock.startDrag` | Lo que le digas: un panel, un grupo o un panel nuevo. |

| Se suelta | Qué pasa |
| --- | --- |
| Sobre una cabecera | Entra en ese grupo. Entre dos pestañas, en esa posición. |
| En el centro de un grupo | Entra en ese grupo, detrás de sus paneles. |
| En el centro de un grupo sin cabecera, o con una cabecera que pide `swap` | Se intercambia con lo que hay: cada uno ocupa el sitio del otro. |
| Sobre una cabecera que pide `swap` | Lo mismo: se intercambia con lo que hay en ese grupo. |
| Cerca de un lado de un grupo (la cuarta parte de su ancho o de su alto) | Ocupa un hueco nuevo a ese lado. |
| A menos de 16 px de un borde del dock | Ocupa un hueco nuevo a ese lado del layout entero. |
| Fuera del dock, o después de pulsar Escape | Nada: el arrastre se cancela. Con el plugin [`popout`](#ventanas-popout), lo que se suelta fuera de la ventana del navegador sale a una propia. |

- Un grupo sin cabecera no apila paneles, porque sin pestañas no habría forma
  de elegir entre ellos. Por eso en un mosaico, al soltar una cámara sobre
  otra, las dos se intercambian y la cuadrícula no cambia. Un panel nuevo no
  tiene con qué intercambiarse: solo cabe a los lados.
- Una cabecera propia que tampoco deja elegir entre paneles consigue lo mismo
  devolviendo `swap: true`. Las pestañas siempre apilan.
- Sobre una cabecera manda la cabecera, también junto al borde del dock.
- El contenido no se recarga al soltarlo, y el arrastre pasa por encima de
  los iframes sin perderse.
- Una pulsación sin movimiento sigue siendo una pulsación: el arrastre
  empieza cuando el puntero se aleja 4 px.

`dock.startDrag(event, source)` empieza un arrastre desde el `pointerdown` de
cualquier elemento, esté o no dentro del dock. Es lo que necesita un mosaico
sin cabeceras, o una lista de la que se arrastran paneles nuevos:

```js
const dock = createDock(container, {
  header: 'none',
  components: {
    camera: ({ panel, dock }) => {
      const element = document.createElement('div');
      const grip = document.createElement('div');
      grip.className = 'camera-grip';
      // El asa mueve el panel en el que está.
      grip.addEventListener('pointerdown', (event) => dock.startDrag(event, { panelId: panel.id }));
      element.append(createPlayer(panel.params.cameraId), grip);
      return { element };
    },
  },
});

// Un elemento de fuera del dock: al soltarlo, añade un panel nuevo.
cameraList.addEventListener('pointerdown', (event) => {
  const item = event.target.closest('[data-camera-id]');
  if (!item) return;
  const cameraId = Number(item.dataset.cameraId);
  dock.startDrag(event, { panel: { component: 'camera', title: item.textContent, params: { cameraId } } });
});
```

| `source` | Qué hace al soltar |
| --- | --- |
| `{ panelId }` | Mueve ese panel (`movePanel`) o lo intercambia con otro (`swapPanels`). |
| `{ groupId }` | Mueve ese grupo (`moveGroup`) o lo intercambia con otro (`swapGroups`). |
| `{ panel }` | Añade un panel nuevo (`addPanel`). También sirve con el layout vacío. |

- `startDrag` devuelve `false` si no hay nada que arrastrar: el arrastre está
  desactivado, ya hay otro en curso, no es el botón principal o lo que se
  pide mover no está en el layout.
- Un asa propia necesita dos reglas CSS: `touch-action: none`, para que el
  dedo arrastre en lugar de desplazar la página, y `user-select: none`.
- En una cabecera propia no hay que llamar a `startDrag`: arrastrarla mueve
  el grupo, y un elemento suyo con `data-panel-id` mueve ese panel. Los
  botones, enlaces y campos de formulario no empiezan un arrastre. Para que
  otro elemento tampoco lo haga, llama a `event.preventDefault()` en su
  `pointerdown`.
- `dragAndDrop: false` desactiva todo el arrastre, también `startDrag`. Se
  puede cambiar después con `dock.dragAndDrop`. No depende de `locked`, que
  solo bloquea los sashes.

`canDrop` decide dónde se puede soltar. Recibe lo que se arrastra y el
comando que se aplicaría al soltarlo; si no devuelve `true`, ese destino ni se
enseña ni admite soltar. Un mosaico fijo, en el que las cámaras cambian de
sitio pero no abren huecos nuevos ni se añaden desde fuera:

```js
const dock = createDock(container, {
  header: 'none',
  canDrop: ({ command }) => command.type === 'swapPanels' || command.type === 'swapGroups',
});
```

- `source` es lo que se arrastra: `{ panelId }`, `{ groupId }` o `{ panel }`.
- `command` es uno de los [comandos del modelo](#modelo-del-layout):
  `movePanel`, `moveGroup` y `addPanel` llevan el destino en `command.target`,
  y `swapPanels` y `swapGroups`, los dos ids.
- Se consulta cuando cambia el destino, no con cada movimiento del puntero,
  así que puede hacer sus cuentas sin miedo. Si lanza, el error va a `onError`
  y ese destino queda vetado.
- Solo afecta al arrastre: los métodos del dock no la consultan.

El dock avisa de cuándo empieza y cuándo termina un arrastre, por ejemplo
para resaltar una papelera mientras dura:

```js
dock.onDidStartDrag(({ source }) => trash.classList.toggle('armed', 'panelId' in source));
dock.onDidEndDrag(({ source, command }) => {
  trash.classList.remove('armed');
  // Sin `command`, se ha cancelado o se ha soltado donde no se puede.
  if (!command && 'panelId' in source && trash.matches(':hover')) dock.removePanel(source.panelId);
});
```

- `onDidStartDrag` se emite cuando la pulsación pasa a ser un arrastre, no al
  pulsar.
- `onDidEndDrag` se emite siempre que el arrastre termina. Si se ha soltado en
  un destino, `command` es el comando que se ha aplicado, y llega después de
  los eventos de ese cambio.

### Ventanas flotantes

Una ventana es un trozo de layout que flota sobre el resto, dentro del dock.
Tiene su propio árbol de grupos, con sus sashes, y un sitio y un tamaño en
píxeles. Es parte del layout: se guarda con él y se maneja con los mismos
métodos.

```js
// Saca un grupo, o un panel, a una ventana nueva.
dock.moveGroup(groupId, { position: 'window' });
dock.movePanel('camara-7', { position: 'window', bounds: { x: 80, y: 60, width: 480, height: 320 } });

// Un panel nuevo, directamente en su ventana.
dock.addPanel({ component: 'list', title: 'Eventos' }, { position: 'window' });

// Mueve una ventana o le cambia el tamaño. Lo que no se nombra no cambia.
const [first] = dock.windows;
dock.updateWindow(first.id, { x: 200, width: 600 });

// Un panel a un lado de todo lo que hay en una ventana.
dock.movePanel('mapa', { windowId: first.id, position: 'right' });

// De vuelta al layout: cualquier destino que no sea una ventana.
dock.moveGroup(groupId, { position: 'right' });
```

- `bounds` es `{ x, y, width, height }`, en píxeles desde la esquina superior
  izquierda del dock. Lo que falte se elige solo: 400 × 300, y cada ventana
  un poco más abajo y a la derecha que la anterior.
- Una ventana es `{ id, root, x, y, width, height }`. `dock.windows` las da
  de la que queda más abajo a la que queda más arriba. La del grupo con el
  foco es siempre la última: pulsar una ventana la trae al frente.
- Dentro de una ventana todo funciona igual: admite que le suelten paneles,
  se parte en varios grupos y sus sashes se arrastran. Cuando se queda sin
  grupos, desaparece.
- Al arrastrar, una ventana es un destino más: sus grupos y, a menos de 16 px
  de sus bordes, un lado de la ventana entera.
- El dock pinta cada ventana entera dentro de él. Si el dock encoge, la
  ventana se recoloca y, si hace falta, encoge, sin bajar del tamaño mínimo
  de sus grupos. Sus medidas guardadas no cambian: cuando el dock vuelve a
  crecer, la ventana recupera su sitio.
- El contenido de un panel no se recarga al pasar a una ventana ni al volver:
  sigue en la misma capa, con otras coordenadas.
- El JSON del layout lleva las ventanas en `windows`, solo cuando hay alguna.
- Una ventana con `popout: true` es una [ventana popout](#ventanas-popout):
  con su plugin, se pinta en una ventana propia del navegador.

Hasta aquí, el core: pinta las ventanas y deja manejarlas por código. Los
gestos los pone el plugin `floating`, que pesa 1,9 KB gzip y solo carga quien
lo importa:

```js
import { createDock } from '@chinampa/core';
import { floating } from '@chinampa/core/floating';

const dock = createDock(container, {
  plugins: [floating()],
  // ...
});
```

| Gesto | Qué pasa |
| --- | --- |
| Arrastrar la cabecera de una ventana, fuera de sus pestañas | La ventana se mueve, sin salir del dock. |
| Arrastrar la barra de una ventana que la lleva | Lo mismo. |
| Arrastrar un borde o una esquina de una ventana | Cambia de tamaño, sin bajar del mínimo de sus grupos ni salir del dock. |
| Arrastrar con Mayús una pestaña o una cabecera | Al soltar, cae en una ventana nueva, bajo el puntero. |
| Arrastrar con Mayús la cabecera de una ventana | Arrastra su grupo como cualquier otro, para acoplarlo otra vez. |
| Arrastrar una pestaña de una ventana | Lo de siempre: su panel va a donde se suelte. |

- `floating({ width, height })` fija el tamaño de las ventanas que abre el
  arrastre. Por defecto, 400 × 300.
- Mientras se arrastra con Mayús, el dock enseña la ventana que se abriría,
  y esa vista previa sigue al puntero.
- `locked` quita las asas de tamaño, igual que bloquea los sashes, y
  `dragAndDrop: false` impide mover las ventanas.
- `canDrop` también decide sobre las ventanas nuevas: el comando que recibe
  lleva `target.position === 'window'`.
- Donde no hay tecla Mayús, como en una pantalla táctil, las ventanas se
  abren por código: un botón que llame a
  `dock.moveGroup(id, { position: 'window' })`.
- La ventana que no es un solo grupo con cabecera lleva arriba una barra de
  20 px, y es la barra la que la mueve. Si sus grupos no tienen cabecera,
  como un mosaico de cámaras que flota, no habría de dónde cogerla. Y si
  tiene varios grupos, la cabecera de cada uno arrastra ese grupo, como en
  el layout principal: sin Mayús se acopla donde se suelte, y con Mayús cae
  en una ventana nueva.
- La barra cuenta dentro del tamaño de la ventana: sus grupos se reparten lo
  que queda. `floating({ barHeight })` le cambia el alto, y con `0` no hay
  barra: cualquier cabecera mueve la ventana entera. Su fondo es
  `--dock-window-bar-bg`.

### Ventanas popout

Una ventana popout es una ventana del layout que se pinta en una ventana
propia del navegador en lugar de flotar sobre el dock: es la forma de llevar
un mapa, o un mosaico de cámaras, a otra pantalla. Sigue siendo parte del
mismo dock. El código de sus paneles se ejecuta en la página, así que
comparten memoria, bus y estado con todos los demás, y lo que se arrastra
pasa entre ella y el dock como entre dos zonas del mismo layout.

En el layout es una ventana más, con `popout: true`. Abrir la ventana del
navegador y pintarla allí lo hace el plugin `popout`, que pesa 3,1 KB gzip:

```js
import { createDock } from '@chinampa/core';
import { popout } from '@chinampa/core/popout';

const dock = createDock(container, {
  plugins: [popout()],
  // ...
});

// Saca un grupo, o un panel, a una ventana del navegador.
dock.moveGroup(groupId, { position: 'window', popout: true });
dock.movePanel('camara-7', {
  position: 'window',
  popout: true,
  bounds: { x: 1980, y: 80, width: 800, height: 600 },
});

// Una ventana que flota sale del dock y, después, vuelve.
const [first] = dock.windows;
dock.updateWindow(first.id, { popout: true });
dock.updateWindow(first.id, { popout: false, x: 40, y: 40 });
```

| Gesto | Qué pasa |
| --- | --- |
| Soltar una pestaña o una cabecera fuera de la ventana del navegador | Sale a una popout, bajo el puntero, con el tamaño que tenía su grupo. |
| Arrastrar una pestaña o una cabecera de una popout hasta el dock, o al revés | Lo de siempre: va a donde se suelte, y la ventana en la que caería enseña el sitio. |
| Cerrar la ventana del navegador | Sus paneles no se cierran: vuelven al dock, en una ventana flotante. |
| Mover la ventana del navegador, o cambiarle el tamaño | El layout apunta dónde ha quedado. |
| `Ctrl+Alt+Intro`, con el plugin [`keyboard`](#teclado-y-accesibilidad) | Saca a una popout el panel de la pestaña con el foco o, si ya está en una, lo deja flotando sobre el dock. |

- Las medidas de una popout son de pantalla: `x` e `y` son la esquina de la
  ventana del navegador, y `width` y `height`, el tamaño de su interior.
  Pueden ser negativas, como en una pantalla a la izquierda de la principal.
  El navegador las ajusta si la ventana no cabe donde se pide, y el layout
  conserva las que se pidieron.
- El plugin apunta en el layout dónde deja el usuario cada ventana cuando la
  mueve o le cambia el tamaño, así que al guardarlo y cargarlo se abren donde
  estaban. `onDidLayoutChange` avisa de esos cambios como de cualquier otro.
- Y al revés: `dock.updateWindow(id, { x, y, width, height })` sobre una
  popout abierta mueve la ventana del navegador y le cambia el tamaño
  (`moveTo` y `resizeTo`). Si el navegador no la deja donde se pide, porque
  no cabe en la pantalla, el layout conserva lo que se pidió, como al
  abrirla.
- El navegador solo deja abrir una ventana durante un gesto del usuario, un
  clic o una tecla, y una por gesto. La que no se puede abrir espera flotando
  en el dock y sale con el siguiente gesto en la página: es lo que pasa con
  las de un layout que se carga al arrancar. Si ni con un gesto se abre,
  porque el navegador bloquea las ventanas emergentes de la página, deja de
  ser popout y se queda flotando. Mientras espera, su marco lleva la clase
  `dock-window-blocked`, que la rodea con una línea discontinua, y
  `onBlocked` avisa: es el momento de decirle al usuario que haga clic.
- Cerrar la ventana del navegador devuelve lo que tenía a una ventana
  flotante, centrada en el dock. Para cerrar sus paneles están los métodos
  de siempre: `removePanel` y `removeGroup`.
- Al salir de la página, o al recargarla, sus popout se cierran: lo que
  pintan es de la página. El layout no cambia, así que el que se haya
  guardado las vuelve a abrir.
- Sin el plugin, una ventana con `popout: true` flota sobre el dock como las
  demás: un layout guardado con popout se carga en cualquier parte.
- Dentro de una popout todo funciona igual: se parte en varios grupos, sus
  sashes se arrastran y sus pestañas se manejan con el teclado. Un
  [grupo maximizado](#maximizar-un-grupo) ocupa su ventana del navegador, sin
  tapar el dock.
- Lo que ya es todo lo que hay en una popout no sale a otra al soltarlo
  fuera: esa ventana se mueve por su barra de título.
- `canDrop` también decide sobre las popout nuevas: el comando que recibe
  lleva `target.popout === true`.
- Con el plugin `floating`, una popout no lleva asas y su cabecera arrastra
  el grupo en lugar de mover la ventana. Lo que se arrastra con Mayús desde
  una popout hasta el dock se queda flotando en él.

| Opción | Qué hace | Por defecto |
| --- | --- | --- |
| `width`, `height` | Tamaño de la ventana que se abre al soltar fuera algo que aún no está pintado, como un panel nuevo. | `600`, `400` |
| `title` | Función que recibe la ventana del layout y devuelve el título de la del navegador. | El título del panel a la vista en su primer grupo |
| `onOpen` | Se llama con cada ventana del navegador recién abierta, ya con sus estilos y sus paneles, y con la ventana del layout. | Nada |
| `onBlocked` | Se llama con la ventana del layout que el navegador no ha dejado abrir y que espera flotando en el dock. | Nada |
| `bare` | Con `true`, la popout que es un solo grupo con un solo panel no enseña la cabecera de ese grupo: su título ya está en la barra de la ventana. | `false` |

```js
popout({
  title: (layoutWindow) => `Cámaras · ${layoutWindow.id}`,
  onOpen: (popup) => {
    popup.document.body.classList.add('segunda-pantalla');
  },
  onBlocked: () => toast('Haz clic en la página para abrir la ventana'),
  bare: true,
});
```

- Con `bare`, la cabecera vuelve en cuanto la ventana tiene más de un
  panel. Mientras no la tiene, no hay de dónde arrastrar el panel de vuelta
  al dock ni botón que lo cierre: vuelve al cerrar la ventana del navegador,
  con `Alt+Intro` desde su contenido si está el plugin `keyboard`, o con
  el API. La clase que la oculta es `dock-popout-bare`, en la raíz de la
  ventana.

El contenido de un panel no se crea de nuevo al salir a una popout ni al
volver: su elemento pasa al documento de esa ventana con todo su estado, y el
componente se entera con `setDocument(document)`. Pero cambia de documento, y
hay contenido que lo nota:

- Un `<iframe>` se recarga y un `<video>` puede cortarse: lo hace el
  navegador al cambiar un nodo de documento.
- El código que busca en `document`, o que añade algo a `document.body`,
  como un menú o un diálogo, sigue trabajando en la página. Dentro de un
  panel hay que usar `element.ownerDocument` y su `defaultView`.
- Las cabeceras, las pestañas y las propias, se crean de nuevo en la
  ventana, como al pasar a una flotante.

La ventana se abre en blanco. El plugin la viste como la página y la mantiene
así mientras está abierta:

| Qué lleva | De dónde sale |
| --- | --- |
| Las hojas de estilo | Una copia de cada `<link rel="stylesheet">` y cada `<style>` de la página, de los del shadow root en el que esté el dock y de las hojas adoptadas (`adoptedStyleSheets`). |
| Los atributos de `<html>` y de `<body>` | Los de la página: `class`, `lang`, `dir`, `data-theme`... Los que atienden eventos (`onload`), no. |
| El elemento en el que se pinta | Las clases del contenedor del dock y las variables CSS de su `style`. Ocupa la ventana entera. |
| La raíz | `dock-root`, la `className` del dock y, además, `dock-popout`. |

- Las variables `--dock-*` llegan a la popout si están en `:root`, en
  `<body>`, en el contenedor del dock o en la `className` del dock. Las que
  se definen en otro ancestro no llegan: ese elemento no existe allí. Lo
  mismo pasa con los selectores que dependen de él.
- Las reglas que se añaden por código a un `<style>` vacío (`insertRule`,
  como hacen en producción algunas librerías de CSS-in-JS) y las hojas que
  se adoptan con la ventana ya abierta no avisan de que cambian: el plugin
  las repasa cada medio segundo, así que pueden tardar eso en llegar.
- Mientras cargan las hojas `<link>` con las que se abre, lo que pinta no se
  ve (`opacity: 0`): así no sale un instante sin estilos. Si alguna no
  carga, se enseña igual al cabo de segundo y medio.
- Lo que falte se le añade en `onOpen`.

Lo que conviene saber:

- Está probado en Edge, que es Chromium. En Firefox y en Safari no está
  probado.
- Mientras se arrastra, el puntero es de la ventana en la que se pulsó: donde
  dos ventanas se pisan en la pantalla, gana esa.
- El arrastre entre ventanas se guía por la posición del puntero en la
  pantalla. Con el zoom del navegador distinto del 100 %, el sitio puede
  quedar desplazado.
- No hay forma de traer una popout al frente desde el dock, salvo llevarle
  el foco con `F6`.
- El navegador decide hasta dónde deja mover una ventana y cuánto puede
  encoger: `updateWindow` pide, no manda.

### Maximizar un grupo

Un grupo maximizado ocupa todo el dock y tapa lo demás: los otros grupos, los
sashes y las ventanas flotantes. El layout no cambia: al devolverlo a su
sitio, todo sigue donde estaba.

```js
dock.maximizeGroup(groupId); // le da el foco y todo el dock
dock.maximizedGroup; // el grupo maximizado, o undefined
dock.restoreGroup(); // lo devuelve a su sitio
```

- El grupo maximizado es siempre el que tiene el foco. Deja de estarlo por
  su cuenta, sin llamar a `restoreGroup`, cuando el foco pasa a otro grupo:
  al abrir un panel en un hueco nuevo, al poner a la vista un panel de otro
  grupo o al quitar el grupo. No hay que restaurarlo antes de cambiar el
  layout.
- También deja de estarlo cuando se mueve: a otro lado, a una ventana o
  intercambiado con otro grupo. Lo que se recoloca se ve donde ha quedado.
- El único grupo de un dock sin ventanas ya lo ocupa entero: `maximizeGroup`
  le da el foco, pero no lo maximiza.
- Mientras tanto se le pueden añadir paneles, cambiar de pestaña y
  reordenarlas, y sigue maximizado.
- Vale igual para un grupo de una ventana flotante: la ventana se pinta con
  el tamaño del dock y, al restaurarla, vuelve a su sitio y a su tamaño, que
  no han cambiado.
- En una [ventana popout](#ventanas-popout), el grupo maximizado ocupa su
  ventana del navegador y el dock sigue a la vista.
- Lo que queda tapado no se desmonta. El contenido de los paneles no se
  recarga ni pierde su estado: recibe `setVisible(false)` y, al volver,
  `setVisible(true)`.
- Al arrastrar, solo es destino el grupo que se ve. Soltar una de sus
  pestañas a un lado abre un grupo nuevo, que recibe el foco: el layout
  vuelve a verse entero, y la vista previa ya lo enseña así.
- Es parte del layout. `onDidLayoutChange` avisa al maximizar y al
  restaurar, y el JSON lo lleva en `maximizedGroupId`, solo cuando hay un
  grupo maximizado. Para que no se guarde, basta con quitar esa clave.
- Mientras hay un grupo maximizado, el elemento raíz lleva la clase
  `dock-maximized`.

El gesto lo pone el plugin `maximize`, que pesa 0,8 KB gzip:

```js
import { createDock } from '@chinampa/core';
import { maximize } from '@chinampa/core/maximize';

const dock = createDock(container, {
  plugins: [maximize()],
  // ...
});
```

| Gesto | Qué pasa |
| --- | --- |
| Doble clic en la cabecera de un grupo, sobre sus pestañas o fuera de ellas | El grupo se maximiza. |
| Doble clic en la cabecera del grupo maximizado | Vuelve a su sitio. |
| Con `maximize({ button: true })`, el botón de la cabecera | Lo uno o lo otro, también con el teclado. |

- Vale para las cabeceras propias. Sus botones, enlaces y campos no cuentan,
  y un doble clic que la cabecera atienda con `preventDefault()` tampoco.
- Un grupo sin cabecera no tiene dónde recibir el doble clic: se maximiza
  por código, por ejemplo desde un botón de su contenido.
- El botón va en la zona de acciones de cada cabecera, también de las
  propias. Sus textos se cambian con `maximizeLabel` y `restoreLabel`
  (`Maximizar` y `Restaurar`), y lleva la clase `dock-maximize-button`. No
  se ve en el único grupo de un dock sin ventanas.
- Con el plugin `floating`, la ventana que ocupa todo el dock no se mueve
  ni cambia de tamaño hasta que vuelve a su sitio.

Un botón propio lee del estado del layout si su grupo está maximizado. Con
React, en una cabecera:

```jsx
import { useLayoutState } from '@chinampa/react';

function CabeceraCamara({ group, dock }) {
  const maximized = useLayoutState((state) => state.maximizedGroupId === group.id);
  return (
    <button onClick={() => (maximized ? dock.restoreGroup() : dock.maximizeGroup(group.id))}>
      {maximized ? 'Restaurar' : 'Maximizar'}
    </button>
  );
}
```

### Teclado y accesibilidad

El dock se maneja sin puntero. El core trae lo que hace falta para llegar a
todo y para que un lector de pantalla lo entienda. Mover los paneles con
atajos, lo que el puntero hace arrastrando, lo pone el plugin `keyboard`.

Lo que trae el core:

| Con el foco en | Tecla | Qué pasa |
| --- | --- | --- |
| Una pestaña | `←` `→` | El foco pasa a la pestaña de al lado, y da la vuelta al llegar al final. No cambia el panel a la vista. |
| Una pestaña | `Inicio` `Fin` | El foco pasa a la primera pestaña o a la última. |
| Una pestaña | `Intro` o `Espacio` | Pone su panel a la vista. |
| Una pestaña | `Supr` | Cierra su panel. El foco pasa a la pestaña que ocupa su sitio o, si era el último panel del dock, a su elemento raíz. |
| Un sash | Las flechas de su eje | Lo mueve 16 px. |
| Un sash | `Inicio` `Fin` | Lo lleva a un tope o al otro. |
| Un sash | `AvPág` `RePág` | El foco pasa al sash siguiente o al anterior, en el orden en que se leen. |

- Cada tira de pestañas es una sola parada del tabulador: la pestaña del
  panel a la vista. A las demás se llega con las flechas. El botón de cerrar
  no es una parada: para eso está `Supr`.
- Donde se escribe de derecha a izquierda (`direction: rtl`), las flechas
  de las pestañas van al revés, como la tira.
- La tira no atiende las teclas con Ctrl, Alt, Mayús o Meta: quedan para los
  atajos del plugin y de la aplicación.
- Si con la última pestaña se va el grupo, el foco pasa al grupo que queda
  activo: a su pestaña o, si no tiene, a su contenido.
- Los sashes de un layout son, entre todos, una sola parada del tabulador:
  en un mosaico de 4 × 4 hay quince. El tabulador para en el último que tuvo
  el foco, o en el primero, y de uno a otro se pasa con `AvPág` y `RePág`.
  Los de cada ventana son otra parada. Cada uno dice su posición en
  `aria-valuenow`, de 0 a 100 entre sus topes, y su nombre es
  `labels.resize`. Con `locked`, o entre grupos de tamaño fijo, no
  admite el foco. No llevan `aria-controls`: un sash separa dos partes del
  layout, que pueden ser varios grupos y no tienen un elemento propio.
- El foco se ve: un contorno de color `--dock-accent` en la pestaña o en el
  contenido, y en el sash, su línea, como al pasar el ratón.
- Para un lector de pantalla, la tira es un `tablist`, cada pestaña un
  `tab` y el contenido de cada panel un `tabpanel` con el título del
  panel como nombre. La pestaña a la vista señala su contenido con
  `aria-controls`. En un grupo sin pestañas, porque no tiene cabecera o
  porque la suya [intercambia en lugar de apilar](#arrastrar-y-soltar), no
  hay pestaña que controle el contenido: es un `group` con el mismo nombre.
- Una ventana que flota es un `group` con el nombre de `labels.window`
  (`Ventana`). Lo lleva su marco, que tiene las cabeceras de sus grupos: el
  contenido de los paneles está en otra capa.
- `dock.contentId(panelId)` da el `id` del elemento que envuelve el
  contenido de un panel. No cambia mientras el panel exista, lo muevas a
  donde lo muevas, y vale aunque el contenido aún no se haya creado.
- El teclado de una cabecera propia es de quien la escribe: sus botones son
  paradas del tabulador como en cualquier página.

Los atajos los pone el plugin `keyboard`, que pesa 3,7 KB gzip:

```js
import { createDock } from '@chinampa/core';
import { keyboard } from '@chinampa/core/keyboard';

const dock = createDock(container, {
  plugins: [keyboard()],
  // ...
});
```

| Atajo | Qué hace | Nombre |
| --- | --- | --- |
| `F6` | Lleva el foco al grupo siguiente: a su pestaña a la vista o, si no tiene pestañas, a su contenido. | `focusNext` |
| `Mayús+F6` | Al grupo anterior. | `focusPrevious` |
| `Tab` | Lleva el foco a la parada siguiente del dock, en el orden en que se lee: de la cabecera de un grupo a su contenido, y de ahí al grupo siguiente. | `content` |
| `Mayús+Tab` | A la parada anterior. | `header` |
| `Mayús+flecha` | Mueve el panel hacia ese lado: dentro de su tira de pestañas, al grupo vecino o, si no hay vecino, a un hueco nuevo. | `move` |
| `Ctrl+Mayús+flecha` | Saca el panel a un hueco nuevo a ese lado de su grupo. | `split` |
| `Ctrl+Alt+flecha` | Mueve el grupo entero hacia ese lado: al otro lado de su vecino o, si no lo tiene, al borde del layout o de su ventana. | `moveGroup` |
| `Mayús+Intro` | [Maximiza](#maximizar-un-grupo) el grupo del panel, o lo devuelve a su sitio. | `maximize` |
| `Escape` | Devuelve a su sitio el grupo maximizado. | `restore` |
| `Alt+Intro` | Saca el panel a una [ventana flotante](#ventanas-flotantes) o, si ya está en una, lo devuelve al layout. | `float` |
| `Alt+flecha` | Mueve 16 px la ventana en la que está el panel. | `moveWindow` |
| `Alt+Mayús+flecha` | Le cambia el tamaño a esa ventana. | `resizeWindow` |
| `Alt+Supr` | Cierra esa ventana, con todo lo que tiene. | `closeWindow` |
| `Ctrl+Alt+Intro` | Saca el panel a una [ventana popout](#ventanas-popout), si está el plugin que las abre, o, si ya está en una, lo deja flotando sobre el layout. | `popout` |

- `F6`, `Tab` y sus contrarios valen con el foco en cualquier parte del
  dock. Los demás, con el foco en una pestaña, en otra parte de la cabecera
  de un grupo o en el envoltorio del contenido de un panel, que es adonde lo
  llevan `F6` y `Tab`. Con el foco dentro del contenido no hacen nada: ahí
  las teclas son del contenido, y un campo de texto usa `Mayús+flecha`
  para seleccionar.
- Con el plugin, el tabulador recorre el dock en el orden en que se lee y no
  en el del DOM, que es el de creación de los grupos y deja el contenido de
  todos los paneles para el final. De cada grupo, primero su cabecera (la
  pestaña a la vista y sus botones) y después su contenido; cuando se acaban
  los grupos, los sashes, y de ahí sale del dock. Dentro del contenido de un
  panel el tabulador es del navegador, hasta su última parada. El foco que
  llega al dock desde fuera entra por el primer grupo o, hacia atrás, por lo
  último. Para eso el plugin pone en cada extremo del dock un elemento que
  no se ve (`dock-focus-guard`). Con `content` y `header` en `null`, el
  orden vuelve a ser el del DOM.
- Mover un grupo entero es lo que el puntero hace arrastrando su cabecera.
  Para llevar un solo panel al borde del layout, primero se saca a su hueco
  con `Ctrl+Mayús+flecha`.
- Actúan sobre el panel de la pestaña que tiene el foco o, desde otra parte
  de la cabecera o desde el contenido, sobre el que está a la vista.
- Después de cada atajo el foco sigue al panel: el siguiente actúa sobre el
  mismo.
- Lo que ha pasado se le dice a un lector de pantalla, en una región
  `role="status"` que el plugin pone en el dock (`dock-live`): dónde ha
  quedado el panel, que su grupo se ha maximizado o ha vuelto a su sitio,
  que ha salido a una ventana, flotante o popout, o que la ventana se ha
  cerrado. Los textos se
  cambian con `labels`, por ejemplo para traducirlos:

  ```js
  keyboard({
    labels: {
      moved: '{panel}: tab {tab} of {tabs}, group {group} of {groups}',
      maximized: '{panel}: maximized',
      restored: '{panel}: restored',
      floating: '{panel}: in a window',
      popout: '{panel}: in another window',
      docked: '{panel}: docked',
      closed: 'Window closed',
    },
  });
  ```

  Con un texto vacío, eso no se anuncia.
- `Mayús+flecha` elige el vecino por lo que se ve: el grupo más cercano por
  ese lado y, entre varios, con el que más linda. Con un grupo que
  [intercambia en lugar de apilar](#arrastrar-y-soltar), el panel cambia de
  sitio con el suyo: así se reordena un mosaico de cámaras.
- Mover respeta lo mismo que arrastrar: la opción `canDrop`, y nada se mueve
  con `dragAndDrop: false`. Con `locked`, las ventanas no cambian de
  tamaño.
- No necesita los otros plugins: maximizar y las ventanas son del core.
- Cada atajo se cambia o, con `null`, se quita:
  `keyboard({ keys: { focusNext: 'Ctrl+F6', float: null } })`. Una
  combinación son los modificadores (`Ctrl`, `Alt`, `Shift`,
  `Meta`) y, al final, la tecla con el nombre de `KeyboardEvent.key`. En
  los cinco que llevan flecha se dan solo los modificadores:
  `{ move: 'Ctrl+Alt', moveGroup: null }`.
- Conviene revisarlos: alguno puede chocar con los del navegador o del
  sistema. `Ctrl+Alt+flecha` cambia de escritorio en algunos Linux, y
  `Alt+←` es «atrás» en muchos navegadores. Con el foco en una pestaña, en
  una cabecera o en el envoltorio de un contenido, el plugin se queda sus
  atajos aunque esa vez no tengan nada que hacer: `Alt+←` sobre un panel
  que no está en una ventana no hace nada, en lugar de salir de la página.
  `Tab`, `F6` y `Escape` solo se los queda cuando hacen algo.
- Las teclas no salen de un iframe: con el foco dentro de uno, los atajos no
  llegan al dock. Su contenido puede reenviarlas por el bus, con el tema
  `KEY_TOPIC`, y valen como si el foco estuviera en el envoltorio de su
  panel. `Tab` y `Mayús+Tab` reenviados salen del contenido sin más: es el
  iframe el que sabe si estaba en su última parada.

  ```js
  import { KEY_TOPIC } from '@chinampa/core/keyboard';

  // Dentro del iframe:
  addEventListener('keydown', ({ key, ctrlKey, altKey, shiftKey, metaKey }) => {
    if (key === 'F6' || ctrlKey || altKey || shiftKey) {
      parent.postMessage({ type: 'key', key, ctrlKey, altKey, shiftKey, metaKey }, location.origin);
    }
  });

  // En el renderer del panel:
  window.addEventListener('message', (event) => {
    if (event.source === iframe.contentWindow && event.data?.type === 'key') {
      dock.bus.emit(KEY_TOPIC, { ...event.data, panelId: panel.id });
    }
  });
  ```
- Valen también dentro de una [ventana popout](#ventanas-popout): `F6` pasa
  por sus grupos, y `Alt+Intro` devuelve el panel al dock. Una popout no se
  mueve ni cambia de tamaño con los atajos: eso es del sistema.
- Un dock que está dentro de un panel de otro atiende sus propias teclas.

### Plugins

Un plugin es una función que recibe el dock y los puntos por los que se
amplía. Se instala al crear el dock, con la opción `plugins`, o después, con
`dock.use(plugin)`, que devuelve el dock.

```js
/** Con Mayús, lo que se arrastra cae en el lado derecho del layout. */
const dockRight = ({ addDropResolver }) =>
  addDropResolver(({ shiftKey }) => (shiftKey ? { key: 'right', target: { position: 'right' } } : undefined));

dock.use(dockRight);
```

| Recibe | Qué es |
| --- | --- |
| `dock` | El dock, con toda su API. |
| `size` | Tamaño del dock, `{ width, height }`. Es cero mientras no lo tiene. |
| `decorateWindows(decorator)` | Añade algo al marco de cada ventana, a las que hay y a las que vengan. `decorator` recibe `{ id, element, rect, inset, minimumSize, maximumSize, hosted }`, y lo que devuelve se libera cuando la ventana desaparece. `hosted` es `true` en la que se pinta fuera del dock, como una popout: desde dentro ni se mueve ni cambia de tamaño. `inset` se puede cambiar: son los píxeles que el marco reserva arriba, por encima de sus grupos, para una barra de la ventana. |
| `decorateHeaders(decorator)` | Añade algo a la cabecera de cada grupo, a las que hay y a las que vengan. `decorator` recibe `{ groupId, actions }`: `actions` es la zona de acciones de la cabecera, donde van los botones, y lo que devuelve se libera cuando la cabecera se retira. Un grupo sin cabecera no tiene dónde ponerlos. |
| `decorateRoots(decorator)` | Añade algo a cada raíz en la que pinta el dock: la suya, `dock.element`, y la de cada ventana que se pinta fuera, las que hay y las que vengan. Es donde van los listeners de los gestos que valen en todas: los eventos de otro documento no llegan a `dock.element`. |
| `hostWindow(windowId, container)` | Pinta una ventana del layout dentro de `container`, que puede ser de otro documento, en lugar de flotando sobre el dock. Devuelve `{ element, layout(width, height), dispose() }`; con `dispose()`, la ventana vuelve al dock. Es con lo que `popout` pinta en la ventana del navegador que abre. |
| `addDropResolver(resolver, options?)` | Decide dónde cae lo que se arrastra, antes que el dock. `resolver` recibe `{ source, state, x, y, screenX, screenY, shiftKey, windowId }` y devuelve `{ key, target }`, o nada para que decida el dock. `windowId` solo viene cuando el puntero está sobre una ventana que se pinta fuera. Con `{ outside: true }` se le pregunta solo cuando el puntero está fuera de todas las ventanas del navegador en las que pinta el dock, que es donde el dock no deja soltar. |
| `resolveDrop(source, target?)` | El comando con el que `source` (`{ panelId }`, `{ groupId }` o `{ panel }`, uno nuevo) iría a `target`, como si se arrastrara hasta allí y se soltara: en el centro de un grupo que intercambia es un intercambio, y la última palabra la tiene `canDrop`. `undefined` si no se puede, o si `dragAndDrop` es `false`. Es con lo que se mueve algo con otro gesto, como el teclado, sin saltarse lo que el dock permite. |
| `rectOf(groupId)` | El hueco de un grupo que está a la vista, `{ x, y, width, height }`, en píxeles desde la esquina del dock o, si su ventana se pinta fuera, desde la de esa ventana. `undefined` si no lo está o si el dock aún no tiene tamaño. |
| `onError` | El canal de errores del dock, para el código ajeno que llame el plugin. |

- Lo que devuelve el plugin, si devuelve algo con `dispose()`, se libera al
  desmontar el dock. `decorateWindows`, `decorateHeaders`, `decorateRoots` y
  `addDropResolver`
  devuelven lo que hay que liberar para retirarlos.
- `target` es un destino como los de `movePanel`. `key` le pone nombre:
  mientras no cambie, `canDrop` no se vuelve a consultar aunque `target` siga
  al puntero.
- Un plugin que falla, al instalarse o después, avisa a `onError` y el dock
  sigue funcionando.
- El core solo trae lo que usa todo el mundo. Lo demás va en plugins, cada
  uno en su entrada del paquete (`@chinampa/core/<nombre>`). Hay cuatro:
  [`floating`](#ventanas-flotantes), [`maximize`](#maximizar-un-grupo),
  [`keyboard`](#teclado-y-accesibilidad) y [`popout`](#ventanas-popout).

### Opciones del dock

| Opción | Qué hace | Por defecto |
| --- | --- | --- |
| `layout` | Layout inicial. | Vacío |
| `components` | Componentes de los paneles, por nombre: un objeto, o una función `(nombre) => componente` que se consulta cada vez que hace falta uno. | `{}` |
| `header` | Cabecera de los grupos que no piden otra. | `'tabs'` |
| `headers` | Cabeceras propias, por nombre: un objeto o una función, igual que `components`. | `{}` |
| `locked` | Impide arrastrar los sashes. También es `dock.locked`. | `false` |
| `dragAndDrop` | Permite arrastrar paneles y grupos. También es `dock.dragAndDrop`. | `true` |
| `canDrop` | Decide dónde se puede soltar lo que se arrastra. | En cualquier sitio |
| `minimumGroupWidth`, `minimumGroupHeight` | Tamaño mínimo de los grupos que no traen el suyo, en píxeles. También son `dock.minimumGroupWidth` y `dock.minimumGroupHeight`: al cambiarlos, el layout y las ventanas se ajustan al momento. | `100`, `80` |
| `labels` | Textos del dock: `close`, lo que dice el botón de cerrar una pestaña; `resize`, el nombre de los sashes para un lector de pantalla; `tabs`, el de la lista con todas las pestañas de un grupo, y `window`, el de cada ventana que flota. Los que falten se quedan como están. | `{ close: 'Cerrar', resize: 'Cambiar tamaño', tabs: 'Pestañas', window: 'Ventana' }` |
| `plugins` | [Plugins](#plugins) que se instalan al crear el dock, en orden. | Ninguno |
| `className` | Clases CSS adicionales para el elemento raíz. | Ninguna |
| `onError` | Recibe los errores de componentes, cabeceras propias, `canDrop`, plugins y listeners de los eventos. | Se relanzan como errores no capturados |

### Comunicación entre paneles

`dock.bus` comunica paneles aunque estén en ventanas distintas. Los mensajes
deben ser datos planos.

```js
// Avisos: uno emite, todos los que escuchan el tema lo reciben.
const subscription = dock.bus.on('map:moved', (center) => console.log(center));
dock.bus.emit('map:moved', { lat: 40.4, lng: -3.7 });
subscription.dispose();

// Peticiones: el panel del mapa atiende el tema...
dock.bus.handle('map:pick', (options, { signal }) => {
  return new Promise((resolve) => {
    const stop = startPickMode((point) => resolve(point));
    signal.addEventListener('abort', stop); // quien pidió canceló
  });
});

// ...y el formulario pide un punto y espera la respuesta.
const point = await dock.bus.request('map:pick');
addressField.value = await reverseGeocode(point);
```

Para tener temas y payloads tipados, declara los mapas y pásalos al bus:

```js
/**
 * @typedef {{ 'map:moved': { lat: number, lng: number } }} AppEvents
 * @typedef {{ 'map:pick': () => { lat: number, lng: number } }} AppRequests
 */

/** @type {import('@chinampa/core').MessageBus<AppEvents, AppRequests>} */
const bus = new MessageBus();
```

### Splitview

`Splitview` reparte un contenedor entre varias vistas a lo largo de un eje.
Entre cada par de vistas hay un sash que se arrastra para cambiar sus tamaños.

```js
import { Splitview } from '@chinampa/core';

const splitview = new Splitview(container, { orientation: 'horizontal' });
splitview.addView({ element: sidebar, minimumSize: 120 }, { size: 240 });
splitview.addView({ element: content, minimumSize: 200 });

// El splitview no observa su contenedor: hay que avisarle de su tamaño.
new ResizeObserver(() => {
  splitview.layout(container.clientWidth, container.clientHeight);
}).observe(container);
```

- Al cambiar el tamaño del contenedor, las vistas mantienen sus proporciones
  dentro de sus mínimos y máximos.
- Al arrastrar un sash, cuando una vista llega a su límite sigue cediendo la
  siguiente.
- `splitview.locked = true` impide arrastrar los sashes, para layouts fijos.
- Los sashes se mueven también con el teclado: las flechas de su eje,
  `Inicio` y `Fin`. La opción `sashLabel` les da nombre para un lector de
  pantalla.
- `splitview.onDidUserResize(listener)` avisa cuando el usuario cambia los
  tamaños.

### Modelo del layout

Es la capa de debajo del dock. Sus métodos bastan para el uso normal; el
modelo sirve para tratar los cambios como datos (registrarlos, validarlos,
aplicarlos a un estado sin pintarlo) o para usar el layout sin dock.

`LayoutModel` guarda el layout como un árbol de datos: grupos de paneles y
ramas que reparten el espacio entre sus hijos. No toca el DOM. El estado es
inmutable y solo cambia con comandos, que son objetos de datos planos. Cada
método del dock despacha uno: `dock.movePanel(id, target)` es
`dock.model.dispatch({ type: 'movePanel', panelId: id, target })`.

```js
import { LayoutModel, findPanel } from '@chinampa/core';

const model = new LayoutModel();

// Cada cambio llega con el estado nuevo, el anterior y el comando.
model.onDidChange(({ state, previous, command }) => {
  console.log(command.type, state.root !== previous.root);
});

model.dispatch({ type: 'addPanel', panel: { id: 'mapa', component: 'map', title: 'Mapa' } });

// Un panel nuevo a la derecha del grupo del mapa.
const { group } = findPanel(model.state, 'mapa');
model.dispatch({
  type: 'addPanel',
  panel: { id: 'camara-1', component: 'camera', params: { cameraId: 7 } },
  target: { groupId: group.id, position: 'right' },
});

// Guardar y recuperar.
localStorage.setItem('layout', JSON.stringify(model));
model.fromJSON(JSON.parse(localStorage.getItem('layout')));
```

| Comando | Qué hace |
| --- | --- |
| `addPanel` | Añade un panel a un grupo, o en un hueco nuevo a un lado. |
| `removePanel` | Quita un panel. Si era el único de su grupo, el grupo desaparece. |
| `movePanel` | Mueve un panel a otro grupo, a otra posición o a un hueco nuevo. |
| `swapPanels` | Intercambia dos paneles: cada uno ocupa el sitio del otro. Los grupos no cambian. |
| `updatePanel` | Cambia el título, el componente o los parámetros de un panel. |
| `moveGroup` | Mueve un grupo entero, o pasa sus paneles a otro grupo. |
| `swapGroups` | Intercambia dos grupos de sitio, sin cambiar el reparto del espacio. |
| `updateGroup` | Cambia opciones de un grupo: su cabecera o sus límites de tamaño. |
| `removeGroup` | Quita un grupo con todos sus paneles. |
| `setActivePanel` | Pone un panel a la vista y da el foco a su grupo. |
| `setActiveGroup` | Da el foco a un grupo. |
| `maximizeGroup` | Maximiza un grupo: le da el foco y lo deja como el único a la vista. El árbol no cambia. |
| `restoreGroup` | Devuelve a su sitio el grupo maximizado. |
| `setSizes` | Fija el reparto del espacio entre los hijos de una rama. |
| `updateWindow` | Mueve una ventana, le cambia el tamaño o la hace popout. |
| `removeWindow` | Quita una ventana con todos sus grupos. |
| `load` | Sustituye el layout entero. |

El destino de `addPanel`, `movePanel` y `moveGroup` va en
`target: { groupId, position, index }`, con el mismo significado que en los
[métodos del dock](#api-del-dock). Para las
[ventanas flotantes](#ventanas-flotantes) admite además `position: 'window'`
con `bounds` y, para las [popout](#ventanas-popout), `popout`; y `windowId`.
Con `group` y `size` se eligen las opciones del grupo que se estrena y la
parte del destino que se queda.

El estado es `{ root, windows, activeGroupId, maximizedGroupId }`: el árbol
principal y, encima, las ventanas, cada una con su propio árbol en `root`,
sus medidas y, si es una popout, `popout: true`.
`maximizedGroupId` es `null` o el id del grupo con el foco: un
[grupo maximizado](#maximizar-un-grupo) deja de estarlo en cuanto el foco
pasa a otro.

Los intercambios no llevan destino, sino los dos ids:
`{ type: 'swapPanels', panelId, withPanelId }` y
`{ type: 'swapGroups', groupId, withGroupId }`. El primero de los dos es el
que recibe el foco. Sirven para reordenar un mosaico sin cambiar su
cuadrícula.

Un comando que no es válido lanza `LayoutError` y no cambia nada. Su `code`
dice por qué: `unknown-panel`, `unknown-group`, `unknown-branch`,
`unknown-window`, `duplicate-id`, `invalid-command` o `invalid-layout`.

El estado se consulta con funciones puras, las mismas que usa el dock:
`findPanel`, `findGroup`, `findBranch`, `findWindow`, `getPanels`,
`getGroups`, `getActivePanel`, `getActiveGroup`, `getMaximizedGroup` y
`getWindowOf` (la ventana en la que está un grupo, si está en una), todas
con el estado como primer
argumento. `applyCommand(state, command)` calcula el estado que resultaría de
un comando sin tocar ningún modelo.

Un gesto del usuario puede ser muchos comandos seguidos: arrastrar un sash
despacha un `setSizes` con cada movimiento del puntero, y mover una ventana,
un `updateWindow`. Todos los de un mismo gesto llegan a `onDidChange` con el
mismo número en `gesture`, para que quien guarda un historial los cuente como
un solo paso:

```js
import { serializeLayout } from '@chinampa/core';

const undoStack = [];
dock.onDidLayoutChange(({ previous, gesture, command }) => {
  if (command.type === 'load') return; // deshacer no se apunta
  const last = undoStack.at(-1);
  // Del mismo gesto ya está apuntado cómo estaba todo al empezar.
  if (gesture !== undefined && last?.gesture === gesture) return;
  undoStack.push({ layout: serializeLayout(previous), gesture });
});

const undo = () => {
  const step = undoStack.pop();
  if (step) dock.fromJSON(step.layout);
};
```

- Llevan gesto el arrastre de un sash y, con sus plugins, mover una ventana
  flotante o cambiarle el tamaño y lo que el usuario hace con una ventana
  popout. Los demás cambios no llevan: cada uno es un paso.
- Un gesto propio se marca igual: `const gesture = model.createGesture()` y
  `model.dispatch(command, gesture)` con cada comando.

El JSON de un layout lleva `version: 1`, la versión del formato. Las opciones
que se añadan al formato serán opcionales, así que un layout guardado hoy se
seguirá cargando: las ventanas flotantes llegaron así, en la clave `windows`,
el grupo maximizado, en `maximizedGroupId`, y las ventanas popout, en la
clave `popout` de cada ventana. Si algún día el formato cambia
de forma incompatible, la versión subirá y el paquete sabrá leer las
anteriores. Un layout con una
versión que el paquete no conoce se rechaza con `invalid-layout`.

Un layout inicial se puede escribir a mano. Los ids, los pesos y el foco que
falten se deducen. Por ejemplo, un mosaico de 2 × 2 cámaras:

```js
const tile = (id) => ({ type: 'group', panels: [{ id, component: 'camera' }] });

const mosaic = new LayoutModel({
  layout: {
    version: 1,
    root: {
      type: 'branch',
      orientation: 'vertical',
      children: [
        { type: 'branch', orientation: 'horizontal', children: [tile('cam-1'), tile('cam-2')] },
        { type: 'branch', orientation: 'horizontal', children: [tile('cam-3'), tile('cam-4')] },
      ],
    },
  },
});
```

El modelo no pinta nada. `createDock` crea el suyo, en `dock.model`, y lo
pinta.

### Grid

`Grid` pinta un `LayoutModel`: da a cada grupo un hueco y pone un sash entre
cada par de huecos vecinos. `createDock` lo usa por dentro. Suelto sirve para
pintar tú cada grupo, con `createGroupView`, sin las pestañas ni los paneles
del dock.

```js
import { Grid, LayoutModel } from '@chinampa/core';
import '@chinampa/core/styles.css';

const container = document.getElementById('app');
const model = new LayoutModel({ layout: mosaic.toJSON() }); // o uno escrito a mano

const grid = new Grid(container, {
  model,
  // Se llama una vez por grupo, cuando aparece.
  createGroupView(group) {
    const element = document.createElement('div');
    const render = (current) => {
      element.textContent = current.panels.map((panel) => panel.id).join(' · ');
    };
    render(group);

    return {
      element,
      minimumWidth: 120,
      minimumHeight: 80,
      update: render, // cambian los paneles del grupo o el que está a la vista
      layout: (width, height) => {}, // cambia el tamaño del hueco
      dispose: () => {}, // el grupo desaparece
    };
  },
});

// El grid no observa su contenedor: hay que avisarle de su tamaño.
new ResizeObserver(() => {
  grid.layout(container.clientWidth, container.clientHeight);
}).observe(container);
```

- El grid refleja el modelo. Cualquier comando (`addPanel`, `moveGroup`,
  `load`...) se pinta solo.
- Arrastrar un sash despacha `setSizes`. Cambiar el tamaño del contenedor
  mantiene las proporciones y no cambia el modelo.
- Mover un grupo cambia sus coordenadas, pero no lo cambia de sitio en el DOM.
  Un `<iframe>` o un vídeo que esté dentro no se recarga.
- Pulsar dentro de un grupo, o llevarle el foco con el teclado, despacha
  `setActiveGroup`.
- `grid.locked = true` impide arrastrar los sashes, para layouts fijos.
- Los sashes se mueven también con el teclado, y la opción `sashLabel` les
  da nombre para un lector de pantalla. El dock les pone `labels.resize`.
- `grid.onDidRender(listener)` avisa después de cada pintado, con el estado
  pintado, el rectángulo de cada grupo y el tamaño del grid.
- `grid.layoutOf(state)` calcula los rectángulos que tendría otro estado con
  el tamaño actual, sin pintarlo. El arrastre lo usa para enseñar dónde
  caería un panel.

## React

`@chinampa/react` es el dock como componente. Los paneles y las cabeceras
propias son componentes de React que el dock pinta con portales: están dentro
del árbol de tu aplicación, así que les llega su contexto, y conservan su
estado mientras el panel exista, lo muevas a donde lo muevas.

```jsx
import '@chinampa/core/styles.css';
import { Dock } from '@chinampa/react';
import { useRef } from 'react';

function Lista({ panel }) {
  return <ul className="lista">{/* ... */}</ul>;
}

function Camara({ panel, visible }) {
  // `visible` es `false` mientras el panel está detrás de otra pestaña.
  return <Reproductor cameraId={panel.params.cameraId} paused={!visible} />;
}

// Fuera del componente: son los mismos en cada pintado.
const COMPONENTS = { list: Lista, camera: Camara };

export function App() {
  const dock = useRef(null);

  return (
    <>
      <button onClick={() => dock.current.addPanel({ component: 'list', title: 'Eventos' })}>Añadir</button>
      <Dock
        ref={dock}
        className="area"
        defaultLayout={savedLayout}
        components={COMPONENTS}
        onLayoutChange={() => localStorage.setItem('layout', JSON.stringify(dock.current))}
      />
    </>
  );
}
```

- `<Dock>` pinta un `div`, que es el contenedor del dock. Dale tamaño con
  `className` o `style`: el dock ocupa todo su contenedor.
- La `ref` entrega el dock del core, con los métodos, las consultas y los
  eventos de [API del dock](#api-del-dock). Ya está ahí en el primer efecto
  de quien monta `<Dock>`.
- `defaultLayout` es el layout con el que empieza. Después manda el dock: se
  cambia con sus métodos y se guarda con `onLayoutChange`.
- Funciona con React 18 y 19, y dentro de `StrictMode`. En el servidor pinta
  solo su contenedor vacío, y el dock se monta en el navegador.

### Props de `<Dock>`

| Prop | Qué hace | Se puede cambiar |
| --- | --- | --- |
| `className`, `style` | Clases y estilos del contenedor. `style` también sirve para las variables `--dock-*`. | Sí |
| `defaultLayout` | Layout inicial: guardado o escrito a mano. | No |
| `layout` | Layout que el dock tiene que enseñar: al montar hace de `defaultLayout`, y después el dock carga cada objeto nuevo que le llega. Ver [El layout como prop](#el-layout-como-prop). | Sí |
| `components` | Componentes de los paneles, por el nombre que cada panel lleva en `component`. | Sí, también los nombres: un panel que esperaba el suyo se pinta en cuanto llega |
| `headers` | Cabeceras propias, por nombre: un componente, o `{ component, swap }`. | Sí. Un nombre nuevo llega a cada grupo que lo pedía en su siguiente cambio |
| `header` | Cabecera de los grupos que no piden otra: `tabs`, `none` o una de `headers`. | No |
| `locked` | Impide arrastrar los sashes. | Sí |
| `dragAndDrop` | Permite arrastrar paneles y grupos. Por defecto, `true`. | Sí |
| `canDrop` | Decide [dónde se puede soltar](#arrastrar-y-soltar) lo que se arrastra. | Sí |
| `minimumGroupWidth`, `minimumGroupHeight` | Tamaño mínimo de los grupos que no traen el suyo. | Sí |
| `labels` | Textos del dock. | No |
| `plugins` | [Plugins](#plugins) del dock, como `floating()` de `@chinampa/core/floating`, `maximize()` de `@chinampa/core/maximize`, `keyboard()` de `@chinampa/core/keyboard` o `popout()` de `@chinampa/core/popout`. | No |
| `onLayoutChange` | Ha cambiado algo del layout. Recibe `{ state, previous, command }`. | Sí |
| `onAddPanel`, `onRemovePanel` | Un panel ha entrado en el dock o ha salido. Reciben `{ panel }`. | Sí |
| `onActivePanelChange` | El panel activo es otro. Recibe `{ panel, previous }`. | Sí |
| `onError` | Recibe los errores de los componentes, de `canDrop` y de los callbacks. Sin ella se relanzan como errores no capturados. | Sí |

Lo que no se puede cambiar se lee al montar. Para darle otro valor hay que
montar el dock de nuevo, con otra `key`: es otro dock, que empieza con su
`defaultLayout` y monta sus paneles de cero.

### El layout como prop

Para llevar el layout en un almacén, en la URL o en el estado de quien
monta el dock, `onLayoutChange` lo guarda y `layout` lo devuelve:

```jsx
function App() {
  const [layout, setLayout] = useState(guardado);
  const dock = useRef(null);

  return (
    <>
      <button onClick={() => setLayout(porDefecto)}>Restablecer</button>
      <Dock
        ref={dock}
        components={COMPONENTS}
        layout={layout}
        onLayoutChange={() => setLayout(dock.current.toJSON())}
      />
    </>
  );
}
```

- El dock carga el layout cuando la prop pasa a ser **otro objeto** y lo que
  trae no es lo que ya enseña. Devolverle lo que acaba de decir no hace
  nada: ni carga, ni avisa otra vez.
- Cargar un layout conserva los paneles que siguen en él: sus componentes
  no se desmontan.
- Entre un cambio de la prop y el siguiente manda el dock. Lo que hace el
  usuario se ve al momento, sin esperar a que la prop lo confirme, y
  `onLayoutChange` no puede vetarlo: para eso está `canDrop`.
- Un layout que no vale no se carga: el dock sigue como estaba y el error
  llega a `onError`.
- Si pasas las dos, al montar gana `layout`.

### Render en servidor

En el servidor, `<Dock>` pinta su contenedor vacío, con su `className` y su
`style`. El dock se crea en el navegador, al hidratar: React no encuentra
diferencias que avisar, y los paneles aparecen en el primer fotograma del
cliente. Lo que un panel pinta no sale en el HTML del servidor.

### Componentes de panel y de cabecera

El componente de un panel recibe `{ panel, dock, visible, ownerDocument }`, y
el de una cabecera, `{ group, dock }`. `panel` y `group` son los datos
inmutables del layout: cuando cambian, llega otro objeto y el componente se
vuelve a pintar. `ownerDocument` es el documento en el que está pintado el
panel: el de la página o el de su [ventana popout](#ventanas-popout).

```jsx
function CabeceraCamara({ group, dock }) {
  const active = group.panels.find((panel) => panel.id === group.activePanelId);
  return (
    <div className="cabecera">
      {active.title}
      <button onClick={() => dock.removeGroup(group.id)}>×</button>
    </div>
  );
}

// No deja elegir entre varios paneles, así que su grupo intercambia.
const HEADERS = { camera: { component: CabeceraCamara, swap: true } };

<Dock headers={HEADERS} components={COMPONENTS} defaultLayout={layout} />;
```

- El componente se monta la primera vez que su panel se ve y sigue montado
  mientras el panel exista, también detrás de otra pestaña o tapado por un
  grupo maximizado. Moverlo a otro grupo, a una ventana flotante o a una
  popout, mover su grupo o cargar un layout que lo conserva no lo desmonta.
- En una ventana popout sigue en el árbol de React de la página, con su
  estado y su contexto, pero su DOM está en otro documento. Lo que dependa
  del documento usa `ownerDocument`: un listener de teclado, un portal a
  `ownerDocument.body` para un menú, o `ownerDocument.defaultView` en lugar
  de `window`.
- El componente de una cabecera propia sí se monta de nuevo cuando su grupo
  entra en una ventana, flotante o popout, o sale de ella. Lo que tenga que
  sobrevivir va en el panel o en el estado de la aplicación. Para saber en
  qué documento está, lee `ownerDocument` de uno de sus elementos.
- Ocupa todo su hueco sin pedirlo. Si su contenido no cabe, pon
  `overflow: auto` en su elemento raíz.
- Define los componentes fuera del que pinta `<Dock>`. Uno creado en cada
  pintado es, para React, otro componente: se monta de cero y pierde su
  estado. El objeto `components` sí puede ser nuevo cada vez.
- Cada panel y cada cabecera llevan su propio límite de errores y su propio
  `Suspense`. Un componente que falla enseña su hueco vacío y avisa a
  `onError`; uno cargado con `lazy` deja vacío su panel hasta que llega. El
  resto del dock sigue funcionando.
- Para que el contenido de un panel tenga su propia asa:
  `onPointerDown={(event) => dock.startDrag(event.nativeEvent, { panelId: panel.id })}`.
- En una cabecera, `event.preventDefault()` en el `onPointerDown` de un
  elemento evita que arrastrarlo mueva el grupo, igual que sin React.

### Hooks

| Hook | Qué da |
| --- | --- |
| `useDock()` | El dock, dentro de un panel o de una cabecera. |
| `useLayoutState(select?, dock?)` | Lo que `select` saque del estado del layout. Vuelve a pintar solo cuando ese resultado cambia. Sin `select`, el estado entero. |
| `useActivePanel(dock?)` | El panel activo. |
| `useBusEvent(topic, listener, dock?)` | Escucha los avisos de un tema del bus mientras el componente está montado. |
| `useBusHandler(topic, handler, dock?)` | Atiende las peticiones de un tema del bus mientras el componente está montado. |
| `usePanelSize()` | `{ width, height }`: el tamaño en píxeles del panel en el que está el componente. Solo dentro de un panel. |

Dentro de un panel o de una cabecera, los hooks usan su dock. Fuera, como en
una barra de herramientas, hay que pasarles el que entrega la `ref`; mientras
aún no existe, leen un layout vacío:

```jsx
import { getPanels } from '@chinampa/core';
import { Dock, useActivePanel, useLayoutState } from '@chinampa/react';
import { useState } from 'react';

function Barra({ dock }) {
  const panels = useLayoutState(getPanels, dock);
  const active = useActivePanel(dock);
  return (
    <output>
      {panels.length} paneles · activo: {active?.title}
    </output>
  );
}

function App() {
  const [dock, setDock] = useState(null);
  return (
    <>
      <Barra dock={dock} />
      <Dock ref={setDock} components={COMPONENTS} defaultLayout={layout} />
    </>
  );
}
```

`select` puede ser cualquiera de las consultas del core (`getPanels`,
`getGroups`, `getActiveGroup`) o una función tuya. Si devuelve un array con
los mismos elementos que la vez anterior, cuenta como el mismo resultado.

Los paneles se hablan por el [bus del dock](#comunicación-entre-paneles), sin
conocerse:

```jsx
function Mapa() {
  const dock = useDock();
  return <button onClick={() => dock.bus.emit('map:picked', { lat: 19.43, lng: -99.13 })}>Elegir punto</button>;
}

function Formulario() {
  const [point, setPoint] = useState(null);
  useBusEvent('map:picked', setPoint);
  return <output>{point ? `${point.lat}, ${point.lng}` : 'Elige un punto en el mapa'}</output>;
}
```

Un panel llena su hueco con CSS, y casi nunca necesita saber cuánto mide.
Para lo que sí, como dar medidas a un canvas, está `usePanelSize`, que solo
vuelve a pintar al componente que lo usa:

```jsx
function Grafica() {
  const { width, height } = usePanelSize();
  return <canvas width={width} height={height} />;
}
```

Es `{ width: 0, height: 0 }` hasta que el panel se ve por primera vez, y
detrás de otra pestaña conserva el último tamaño que tuvo.

## Personalización visual

El aspecto se cambia con variables CSS, definidas en cualquier ancestro del
dock o en un elemento concreto (un grupo, un splitview):

| Variable | Qué controla | Por defecto |
| --- | --- | --- |
| `--dock-bg` | Fondo del dock | `#ffffff` |
| `--dock-fg` | Color del texto | `#1f2328` |
| `--dock-sash-size` | Grosor de la zona de agarre entre vistas | `8px` |
| `--dock-separator-size` | Grosor de la línea visible entre vistas | `1px` |
| `--dock-separator-color` | Color de esa línea | `#d0d7de` |
| `--dock-sash-active-size` | Grosor de la línea al pasar el ratón, al arrastrar o con el foco del teclado | `3px` |
| `--dock-sash-active-color` | Color de la línea en esos mismos casos | `#0969da` |
| `--dock-gap` | Separación entre grupos | `0px` |
| `--dock-header-height` | Alto de la cabecera de un grupo | `32px` |
| `--dock-header-bg` | Fondo de la cabecera | `#f6f8fa` |
| `--dock-tab-font-size` | Tamaño del texto de las pestañas | `13px` |
| `--dock-tab-fg` | Texto de las pestañas que no están a la vista | `#59636e` |
| `--dock-tab-min-width` | Ancho del que una pestaña no baja cuando no caben todas: a partir de ahí, la tira se desplaza | `80px` |
| `--dock-header-grip` | Hueco libre que queda en la cabecera para coger el grupo cuando las pestañas la llenan | `20px` |
| `--dock-tabs-more-icon` | Imagen del botón que despliega la lista de pestañas | Una flecha gris |
| `--dock-tab-hover-bg` | Fondo de una pestaña al pasar el ratón | Gris translúcido |
| `--dock-tab-active-bg` | Fondo de la pestaña del panel a la vista | El de `--dock-bg` |
| `--dock-accent` | Marca de la pestaña a la vista en el grupo con el foco, contorno del foco de teclado y borde del sitio donde caería lo que se arrastra | `#0969da` |
| `--dock-drop-bg` | Fondo del sitio donde caería lo que se arrastra | Azul translúcido |
| `--dock-window-border-color` | Línea que rodea una ventana flotante | El de `--dock-separator-color` |
| `--dock-window-shadow` | Sombra de una ventana flotante | `0 8px 24px` gris translúcido |
| `--dock-window-resize-size` | Grosor de las asas que cambian el tamaño de una ventana | `8px` |
| `--dock-window-bar-bg` | Fondo de la barra de una ventana | El de `--dock-header-bg` |

Para un mosaico con las cámaras separadas y sin líneas:
`--dock-gap: 8px; --dock-separator-size: 0px`. Lo que se ve entre los grupos
es el fondo del dock.

El dock recoloca el contenido por su cuenta cuando estas variables cambian.
Si hace falta relleno alrededor del dock, va en su contenedor, no en
`.dock-root`.

A una [ventana popout](#ventanas-popout) solo le llegan las variables que
están en `:root`, en `<body>`, en el contenedor del dock o en su `className`:
los demás ancestros del dock no existen en ella.

Clases CSS, por si las variables no bastan:

| Clase | Dónde |
| --- | --- |
| `dock-root` | Elemento raíz del dock, y el de cada [ventana popout](#ventanas-popout), que lleva además `dock-popout`. Con `dock-maximized` mientras tiene dentro el [grupo maximizado](#maximizar-un-grupo). |
| `dock-grid` | Reparto de los grupos. Con `dock-grid-locked` si está bloqueado. |
| `dock-grid-cell` | Hueco de un grupo. Lleva el id en `data-group-id`. |
| `dock-grid-cell-active` | Hueco del grupo que tiene el foco. |
| `dock-grid-cell-maximized` | Hueco del grupo maximizado. Los que tapa llevan `dock-grid-cell-hidden`. |
| `dock-sash` | Zona de agarre. Con `dock-sash-horizontal` o `dock-sash-vertical`, `dock-sash-active` mientras se arrastra y `dock-sash-disabled` si no se puede mover. |
| `dock-group` | Vista de un grupo, dentro de su hueco. Lleva su cabecera en `data-header`. |
| `dock-group-header` | Hueco de la cabecera. No existe si el grupo no tiene. |
| `dock-group-body` | Zona sobre la que se coloca el contenido. Está vacía. |
| `dock-group-actions` | Zona de acciones, al final de la cabecera. Sus botones llevan `dock-group-action`; el de maximizar, además, `dock-maximize-button`. |
| `dock-tabs` | Tira de pestañas. Se desplaza cuando no caben. |
| `dock-tabs-more` | Lista con todas las pestañas de un grupo, en su zona de acciones: un `select` del que solo se ve la flecha. Solo se ve cuando no caben. |
| `dock-tab` | Pestaña. Lleva el id del panel en `data-panel-id`. Con `dock-tab-active` si su panel está a la vista. Dentro, `dock-tab-title` y `dock-tab-close`. |
| `dock-panels` | Capa con el contenido de todos los paneles. |
| `dock-panel` | Envoltorio del contenido de un panel. Lleva el id en `data-panel-id`. Con `dock-panel-hidden` mientras no se ve. Es el `tabpanel` de su pestaña, o un `group` si su grupo no tiene pestañas, y admite el foco. |
| `dock-panel-missing` | Contenido de un panel cuyo componente no está registrado. |
| `dock-dragging` | En `dock-root`, mientras se arrastra un panel o un grupo. |
| `dock-live` | Región que el plugin `keyboard` pone en cada raíz para decirle a un lector de pantalla lo que ha pasado. No se ve. |
| `dock-focus-guard` | Los dos elementos que el plugin `keyboard` pone al principio y al final de cada raíz: por ellos entra y sale el foco del tabulador. No se ven. |
| `dock-window-blocked` | En el marco de una ventana popout que el navegador no ha dejado abrir y espera flotando a un gesto. La pone el plugin `popout`. |
| `dock-popout-bare` | En la raíz de una ventana popout que, con la opción `bare` del plugin, no enseña la cabecera de su único grupo. |
| `dock-window` | Marco de una ventana flotante. Lleva el id en `data-window-id`, y `dock-window-active` si tiene el grupo con el foco. Dentro, su propio `dock-grid`. Con `dock-window-maximized` si tiene el grupo maximizado y ocupa todo el dock, y con `dock-window-hidden` si la tapa el de otro árbol. |
| `dock-window-bar` | Barra que mueve una ventana, del plugin `floating`: la lleva la que no es un solo grupo con cabecera. |
| `dock-window-resize` | Asa que cambia el tamaño de una ventana, del plugin `floating`. Con `dock-window-resize-n`, `-s`, `-e`, `-w`, `-ne`, `-nw`, `-se` o `-sw`, según el lado o la esquina. |
| `dock-drop-overlay` | Sitio donde caería lo que se arrastra. Con `dock-drop-overlay-insert` cuando es la marca entre dos pestañas y `dock-drop-overlay-free` cuando es una ventana nueva, que sigue al puntero. |
| `dock-drag-ghost` | Etiqueta que acompaña al puntero, con el título de lo que se arrastra. |
