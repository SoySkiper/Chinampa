# chinampa

Motor de docking propio: paneles que se dividen, se agrupan en pestañas y se
mueven con drag & drop.

Estado: paso 4 de 10 (modelo del árbol). `Splitview` reparte un contenedor
entre varias vistas con separadores arrastrables y `LayoutModel` guarda el
layout como un árbol de datos que se cambia con comandos. El dock todavía no
los usa: solo monta su elemento raíz. El diseño y el orden de construcción están en
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Requisitos

- Node 22 o superior
- npm 10 o superior

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm install` | Instala las dependencias de todo el monorepo. |
| `npm run dev` | Abre el playground en `http://localhost:5273`. |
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

## Personalización visual

El aspecto se cambia con variables CSS, definidas en cualquier ancestro del
dock o en un splitview concreto:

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
