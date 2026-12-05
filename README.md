# chinampa

Motor de docking propio: paneles que se dividen, se agrupan en pestañas y se
mueven con drag & drop.

Estado: paso 2 de 10 (base y bus de mensajes). Todavía no hay layout: el dock
solo monta su elemento raíz. El diseño y el orden de construcción están en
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
docs/            Arquitectura y decisiones.
```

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
