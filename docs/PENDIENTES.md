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

Actualizado el 5 de diciembre de 2026.

- **Hecho:** pasos 1 a 4 del plan (herramientas, base y bus, splitview,
  modelo del árbol), fusionados en `main`. Los pasos 3 y 4 entraron con los
  pull requests 1 y 2 de GitHub.
- **Hecho:** paso 5 (grid), en la rama `feature/grid`, subida y pendiente de
  integrarse en `main` con un pull request: 360 tests unitarios, 20 e2e y
  8,95 KB gzip de 25.
- **Siguiente:** paso 6, el dock: la vista de un grupo (cabecera opcional,
  pestañas y panel a la vista) como `createGroupView` del grid, y
  `createDock` montándolo todo. Antes conviene cerrar D-02.
- **Comprobar que todo pasa:** `npm run check` y, para los e2e,
  `PW_CHANNEL=msedge npm run e2e`.
- **Ver qué hay sin subir:** `git status -sb` y `git log --oneline origin/main..main`.

## Decisiones que esperan al usuario

| Id | Decisión | Por qué importa |
| --- | --- | --- |
| D-06 | Qué hacer con los commits originales que GitHub conserva en el pull request 1. | La reescritura de D-01 limpió las ramas, pero `refs/pull/1/head` sigue apuntando a los commits antiguos, con el correo de empresa a la vista en la pestaña de commits de ese PR. Un PR no se puede borrar: solo lo quita el soporte de GitHub, o borrar el repositorio y volver a crearlo. |
| D-02 | Prefijo de las clases y variables CSS: `dock-` (actual) o `chinampa-`. | Cuanto más CSS haya, más cuesta cambiarlo. Conviene cerrarlo antes del paso 6. |
| D-04 | Publicación en npm: comprobar que el scope `@chinampa` está libre y decidir cuándo quitar `"private": true`. | Si el scope está ocupado hay que renombrar los paquetes. Conviene saberlo antes del paso 8. |
| D-05 | Borrar la carpeta antigua `proyects\dock-engine` y la rama remota `feature/splitview`, ya fusionada. | Solo limpieza. |

## Pendientes técnicos

### Para el paso 6: dock

| Id | Pendiente |
| --- | --- |
| T-03 | El `ResizeObserver` único en la raíz del dock está decidido pero no hecho: hoy lo crea el playground. Al hacerlo hay que redondear hacia abajo: `clientHeight` redondea al entero más cercano, y con un contenedor de 654,6 px el grid se pinta a 655 y sobresale. |
| T-18 | Mover un panel de un grupo a otro (`movePanel`) cambia su contenido de padre, y eso recarga un iframe. El grid solo protege a los grupos enteros. Solución prevista: una capa de contenido, hija del dock, que coloca cada panel encima del hueco de su grupo (modo de render `always`, decisión 6 de R3). |
| T-19 | Pulsar dentro de un iframe no da el foco a su grupo: el `pointerdown` no llega al documento que contiene el grid. Se puede detectar con el `blur` de la ventana y `document.activeElement`. |
| T-21 | No hay separación entre grupos (`--dock-gap`, decisión 3 de R3): los huecos se tocan y el sash se superpone a la frontera. Para un mosaico con margen entre cámaras hay que descontarla en `geometry.js`. |
| T-22 | El grid no expone su tamaño mínimo (la suma de los mínimos de sus grupos). Si el contenedor es más pequeño, el layout sobresale y se recorta. El dock lo necesita para fijar su `min-width` o para una ventana flotante. |
| T-14 | `GroupNode` no tiene opciones de cabecera (R3: pestañas, oculta, componente propio, sashes bloqueados). Faltan esas propiedades y un comando `updateGroup`. |
| T-15 | El modelo no admite grupos vacíos: al quedarse sin paneles, el grupo desaparece. Decidir si un mosaico de cámaras necesita huecos vacíos que conserven su sitio. |
| T-16 | Al añadir un panel a un lado no se puede pedir su tamaño inicial: recibe la mitad del destino o la media de los huecos. Hace falta para una barra lateral de ancho fijo. |
| T-17 | Al cerrar el panel a la vista se activa el que ocupa su sitio. Valorar activar el último que se usó. |
| T-04 | Probar cada reproductor de cámara (`<video>`, WebRTC, HLS, iframe) al cambiar de padre en el DOM, para decidir qué modo de render necesita. |
| T-05 | `createDock` es un esqueleto: monta el elemento raíz y el bus, pero no crea el `LayoutModel` ni el `Grid`. Hoy los une a mano quien lo usa, como hace el playground. |

### Para el paso 8: API pública

| Id | Pendiente |
| --- | --- |
| T-06 | Revisar los nombres del bus (`emit`, `on`, `handle`, `request`) antes de congelar la API. |
| T-07 | El bus no comprueba que los mensajes sean datos planos; es solo una convención. Decidir si se valida en desarrollo. |
| T-23 | `Splitview` ya no lo usa el grid. Decidir si sigue en la API pública como pieza suelta o sale del core. Con un bundler no cuesta bytes a quien no lo importe. |

### Para el paso 10: plugins y accesibilidad

| Id | Pendiente |
| --- | --- |
| T-08 | Los sashes no se manejan con teclado: tienen `role="separator"`, pero no `tabindex`, `aria-valuenow` ni respuesta a las flechas. |
| T-09 | El orden de tabulación no sigue al orden visual: en el grid es el orden en que se crearon los grupos, y en el splitview no cambia con `moveView`. No se pueden reordenar los nodos porque eso recarga los iframes. |
| T-20 | Cada movimiento del arrastre de un sash despacha un `setSizes`. Para deshacer, todo el arrastre tiene que contar como un solo paso: hace falta marcar su principio y su final. |
| T-10 | Transporte `BroadcastChannel` para que el bus cruce páginas cargadas por separado. |

### Sin paso asignado

| Id | Pendiente |
| --- | --- |
| T-11 | No hay integración continua. `npm run check` y los e2e solo corren en local. En CI hará falta `npx playwright install chromium`. |
| T-12 | Los e2e solo arrastran con ratón. Falta probar táctil y lápiz, aunque el código usa pointer events. |

## Resueltos

| Id | Qué | Cuándo |
| --- | --- | --- |
| T-13 | El grid despacha `setSizes` con píxeles al arrastrar un sash, y nada al cambiar el tamaño del contenedor. | 5 de diciembre de 2026 |
| T-02 | Mover un grupo ya no lo cambia de padre en el DOM: el grid es plano y solo cambia coordenadas. Hay un e2e que lo comprueba con un iframe. Lo que falta, el panel que cambia de grupo, es T-18. | 5 de diciembre de 2026 |
| T-01 | Descartado: el grid no usa `Splitview`, calcula los tamaños con `geometry.js` a partir de los pesos del modelo. | 5 de diciembre de 2026 |
| D-03 | Cada paso se integra con un pull request en GitHub que revisa y fusiona el usuario. No lo ha dicho con palabras, pero así entraron los pasos 3 y 4. Cada paso se deja en su rama y se sube cuando el usuario lo pide. | 5 de diciembre de 2026 |
| D-01 | Autor de los commits antiguos. Los 10 commits subidos con el correo de empresa se reescribieron con `soyskiper@gmail.com` (ahora van de `5b832d4` a `7c91614`) y se subieron con `push --force`. El contenido, los mensajes y las fechas no cambiaron. Queda D-06. | 5 de diciembre de 2026 |
