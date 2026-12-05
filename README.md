# chinampa

Motor de docking propio: paneles que se dividen, se agrupan en pestañas y se
mueven con drag & drop.

Estado: paso 5 de 10 (grid). `LayoutModel` guarda el layout como un árbol de
datos que se cambia con comandos, y `Grid` lo pinta: da a cada grupo su hueco
y pone un separador arrastrable en cada frontera. Todavía no hay pestañas ni
drag & drop: el contenido de cada grupo lo pone quien usa el grid. El diseño y
el orden de construcción están en [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Requisitos

- Node 22 o superior
- npm 10 o superior

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm install` | Instala las dependencias de todo el monorepo. |
| `npm run dev` | Abre el playground en `http://localhost:5273`: el grid en `/` y el splitview en `/splitview.html`. |
| `npm run typecheck` | Comprueba los tipos JSDoc del core con `tsc`. |
| `npm run test` | Tests unitarios del core con Vitest y jsdom. |
| `npm run build` | Genera `packages/core/dist`: JS, CSS y tipos `.d.ts`. |
| `npm run size` | Falla si `dist/index.js` supera 25 KB gzip. |
| `npm run check` | Ejecuta typecheck, test, build y size, en ese orden. |
| `npm run e2e` | Tests e2e con Playwright contra el playground. |

Los tests e2e necesitan un navegador. Hay dos opciones:

- Descargar el Chromium de Playwright una vez: `npx playwright install chromium`.
- Usar un navegador ya instalado: `PW_CHANNEL=msedge npm run e2e`
  (en PowerShell: `$env:PW_CHANNEL = 'msedge'; npm run e2e`).

## Estructura

```text
packages/core/   Core sin dependencias. Código en src/, tests junto al código.
playground/      Página de pruebas manuales; los tests e2e corren contra ella.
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

const dock = createDock(document.getElementById('app'));
// ...
dock.dispose();
```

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
- `splitview.onDidUserResize(listener)` avisa cuando el usuario cambia los
  tamaños.

### Modelo del layout

`LayoutModel` guarda el layout como un árbol de datos: grupos de paneles y
ramas que reparten el espacio entre sus hijos. No toca el DOM. El estado es
inmutable y solo cambia con comandos, que son objetos de datos planos.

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
| `updatePanel` | Cambia el título, el componente o los parámetros de un panel. |
| `moveGroup` | Mueve un grupo entero, o pasa sus paneles a otro grupo. |
| `removeGroup` | Quita un grupo con todos sus paneles. |
| `setActivePanel` | Pone un panel a la vista y da el foco a su grupo. |
| `setActiveGroup` | Da el foco a un grupo. |
| `setSizes` | Fija el reparto del espacio entre los hijos de una rama. |
| `load` | Sustituye el layout entero. |

El destino de `addPanel`, `movePanel` y `moveGroup` es
`target: { groupId, position, index }`:

- `position` es `center` (por defecto), `left`, `right`, `top` o `bottom`.
  Con `center` el panel entra en el grupo; con un borde, ocupa un hueco nuevo
  a ese lado.
- Sin `groupId`, `center` se refiere al grupo con el foco y un borde se
  refiere al layout entero.
- `index` es la posición entre los paneles del grupo, solo con `center`.

Un comando que no es válido lanza `LayoutError` y no cambia nada.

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

El modelo no pinta nada. De eso se encarga el grid.

### Grid

`Grid` pinta un `LayoutModel`: da a cada grupo un hueco y pone un sash entre
cada par de huecos vecinos. Qué hay dentro de cada grupo lo decides tú, con
`createGroupView`.

```js
import { createDock, Grid, LayoutModel } from '@chinampa/core';
import '@chinampa/core/styles.css';

const dock = createDock(document.getElementById('app'));
const model = new LayoutModel({ layout: mosaic.toJSON() }); // o uno escrito a mano

const grid = new Grid(dock.element, {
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
  grid.layout(dock.element.clientWidth, dock.element.clientHeight);
}).observe(dock.element);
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

Clases CSS que pone el grid:

| Clase | Dónde |
| --- | --- |
| `dock-grid` | Elemento raíz del grid. Con `dock-grid-locked` si está bloqueado. |
| `dock-grid-cell` | Hueco de un grupo. Lleva el id en `data-group-id`. |
| `dock-grid-cell-active` | Hueco del grupo que tiene el foco. |
| `dock-sash` | Zona de agarre. Con `dock-sash-horizontal` o `dock-sash-vertical`, `dock-sash-active` mientras se arrastra y `dock-sash-disabled` si no se puede mover. |

## Personalización visual

El aspecto se cambia con variables CSS, definidas en cualquier ancestro del
dock o en un elemento concreto (un grid, un splitview):

| Variable | Qué controla | Por defecto |
| --- | --- | --- |
| `--dock-bg` | Fondo del dock | `#ffffff` |
| `--dock-fg` | Color del texto | `#1f2328` |
| `--dock-sash-size` | Grosor de la zona de agarre entre vistas | `8px` |
| `--dock-separator-size` | Grosor de la línea visible entre vistas | `1px` |
| `--dock-separator-color` | Color de esa línea | `#d0d7de` |
| `--dock-sash-active-size` | Grosor de la línea al pasar el ratón o arrastrar | `3px` |
| `--dock-sash-active-color` | Color de la línea al pasar el ratón o arrastrar | `#0969da` |

Para un mosaico sin separadores visibles: `--dock-separator-size: 0`.
