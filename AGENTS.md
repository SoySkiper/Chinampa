# Reglas del proyecto

- **JavaScript con JSDoc.** No se escribe TypeScript; `tsc` solo comprueba
  tipos y genera los `.d.ts`.
- **El core no tiene dependencias de runtime.** Las dependencias nuevas van en
  `devDependencies` de la raíz.
- **Los adaptadores van en su paquete** (`packages/react`). Solo dependen del
  core y de su framework, como `peerDependencies`, y no reimplementan nada del
  core: lo montan y lo exponen. El de React se escribe sin JSX.
- **Lo avanzado va en plugins** (`packages/core/src/plugins`). Cada uno es una
  entrada aparte del paquete (`@chinampa/core/<nombre>`), con su presupuesto
  en `npm run size`, y solo importa el core por `../index.js`. Si necesita
  algo interno, se añade un punto de extensión a `PluginContext`.
- **Código propio.** No se copia código de dockview ni de otras librerías de
  docking, y no se consulta el código de `dockview-enterprise`.
- **Sin `document` ni `window` globales en el core.** Se usa
  `element.ownerDocument`, porque un panel puede estar en una ventana popout.
- **Tests junto al código** (`*.test.js`). Antes de dar un cambio por
  terminado: `npm run check`.
- El diseño y sus decisiones están en `docs/ARCHITECTURE.md`. Un cambio de
  diseño actualiza ese archivo.
- **La bitácora está en `docs/PENDIENTES.md`.** Se lee antes de empezar. Lo
  que queda a medias, las dudas y lo que se aplaza se apuntan ahí en el mismo
  commit, y su sección "Estado" se actualiza al terminar cada paso del plan.
- **Git.** Conventional Commits en español, un commit por feature, y cada
  commit pasa `npm run check`. Cada paso del plan va en su rama
  `feature/<nombre>`. No se hace push sin que el usuario lo pida. Los mensajes
  de commit no llevan atribuciones de herramientas ni coautorías.
