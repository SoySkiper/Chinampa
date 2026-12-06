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

Actualizado el 6 de diciembre de 2026.

- **Hecho:** pasos 1 a 8 del plan (herramientas, base y bus, splitview,
  modelo del árbol, grid, dock, drag & drop y API pública), fusionados en
  `main`. Los pasos 3 a 8 entraron con los pull requests 1 a 7 de GitHub.
  `@chinampa/core` está en la versión 0.1.0, con la API fijada, y sigue
  marcado como privado (D-04).
- **Hecho:** paso 9, adaptador de React, en la rama `feature/react`, subida
  a GitHub y a la espera de que el usuario abra y fusione su pull request.
  Es un paquete nuevo, `@chinampa/react`, también en la 0.1.0 y
  privado: el componente `<Dock>`, que pinta paneles y cabeceras con
  portales, y los hooks `useDock`, `useLayoutState`, `useActivePanel`,
  `useBusEvent` y `useBusHandler`. Entre los dos paquetes hay 757 tests
  unitarios (722 del core y 35 del adaptador) y 87 e2e; el core pesa 15,20
  KB gzip de 25 y el adaptador, 2,17 de 3. Lo que se decidió y por qué está
  en «Decisiones del adaptador de React» de
  [ARCHITECTURE.md](ARCHITECTURE.md).
- **Siguiente:** paso 10, plugins: floating, maximize, accesibilidad y
  teclado, popout. Sus pendientes están en la tabla de ese paso.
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
| D-04 | Publicación en npm: comprobar que el scope `@chinampa` está libre y decidir cuándo quitar `"private": true`. | Si el scope está ocupado hay que renombrar los paquetes, que ya son dos (`core` y `react`), y el nombre es parte de la API: conviene saberlo antes de que nadie instale la 0.1.0. |
| D-08 | Si hace falta un adaptador de Vue. | El plan lo deja para cuando se necesite. Sería otro paquete del tamaño del de React, con la misma idea: apuntar sitios (`.dock-host`) y pintarlos con el framework. No bloquea nada. |
| D-05 | Borrar la carpeta antigua `proyects\dock-engine` y la rama remota `feature/splitview`, ya fusionada. | Solo limpieza. |

## Pendientes técnicos

### Mejoras de la API

Se pueden añadir sin romper la API de la versión 0.1.0. Ninguna bloquea el
paso 10.

| Id | Pendiente |
| --- | --- |
| T-15 | El modelo no admite grupos vacíos: al quedarse sin paneles, el grupo desaparece. Para soltar una cámara sobre otra ya no hace falta (D-07 se resolvió con el intercambio). Queda el caso de cerrar una cámara de un mosaico: su hueco desaparece y los demás se reparten el sitio. Decidir si tiene que quedar un hueco vacío. Es una pregunta de producto. |
| T-40 | `addPanel` no deja dar opciones al grupo que crea cuando el panel va a un lado: nace con la cabecera y los límites por defecto. Añadir una cámara a un mosaico sin cabeceras son hoy dos llamadas (`addPanel` y `updateGroup`), con dos pintados y dos avisos de cambio. Falta una opción `group` en el destino. |
| T-16 | Al añadir un panel a un lado no se puede pedir su tamaño inicial: recibe la mitad del destino o la media de los huecos. Una barra lateral de ancho fijo ya se consigue con los límites del grupo (T-25); falta el tamaño de partida de un grupo que sí se puede redimensionar. Iría en la misma opción que T-40. |
| T-24 | Los sashes se bloquean en todo el dock (`locked`). Un grupo se fija dándole el mínimo igual al máximo (T-25), pero eso exige saber sus píxeles. Falta bloquear los sashes de una parte del layout conservando su reparto proporcional, para un mosaico fijo dentro de un layout que sí se redimensiona. |
| T-22 | El dock no expone su tamaño mínimo (la suma de los mínimos de sus grupos). Si el contenedor es más pequeño, el layout sobresale y se recorta. Con los límites por grupo es más fácil llegar a ese caso. Hace falta para fijar el `min-width` del contenedor o el de una ventana flotante. |
| T-41 | El dock no avisa de los grupos que aparecen y desaparecen ni del grupo que recibe el foco: solo de los paneles. Se deduce de `onDidLayoutChange`, pero a mano. El adaptador de React no los ha necesitado: `useLayoutState(getGroups)` cubre el caso. Añadir `onDidAddGroup`, `onDidRemoveGroup` y `onDidActiveGroupChange` si una aplicación sin React los echa en falta. |
| T-17 | Al cerrar el panel a la vista se activa el que ocupa su sitio. Valorar activar el último que se usó. Cambia el comportamiento, no la API. |
| T-32 | El borde superior del dock no se alcanza arrastrando si los grupos de arriba tienen cabecera: ahí manda la cabecera. Los otros tres bordes sí. Valorar una franja fina por encima de la cabecera. |

### Adaptador de React

| Id | Pendiente |
| --- | --- |
| T-43 | Varias props de `<Dock>` solo se leen al montar: los nombres de `components` y de `headers`, `header`, los tamaños mínimos y `labels`. El core las recibe al crearse y no tiene con qué cambiarlas después. Un componente que se registra más tarde no pinta los paneles que ya enseñaban su hueco vacío. Hoy se resuelve montando el dock de nuevo con otra `key`, que pierde el estado de los paneles. Si molesta, el core tendría que resolver cada nombre con una función y tener setters para lo demás. |
| T-44 | El componente de un panel no recibe su tamaño (decisión 9 del adaptador). Quien lo necesite en JavaScript y no en CSS, por ejemplo para un canvas, tiene que medirlo con su propio `ResizeObserver`. Valorar un hook `usePanelSize` que solo vuelva a pintar a quien lo pida. |
| T-45 | No hay modo controlado: el layout no se puede pasar como una prop que manda. Para tenerlo en un almacén externo o en la URL se usa `onLayoutChange` para guardar y `dock.fromJSON` para cargar. Valorar si hace falta algo más. |
| T-46 | El render en servidor está probado con `renderToString`: `<Dock>` pinta su contenedor vacío. No están probadas la hidratación ni un framework real, como Next.js. |

### Para el paso 10: plugins y accesibilidad

| Id | Pendiente |
| --- | --- |
| T-08 | Los sashes no se manejan con teclado: tienen `role="separator"`, pero no `tabindex`, `aria-valuenow` ni respuesta a las flechas. |
| T-09 | El orden de tabulación no sigue al orden visual: en el grid es el orden en que se crearon los grupos, y en el splitview no cambia con `moveView`. No se pueden reordenar los nodos porque eso recarga los iframes. En el dock, además, el contenido de los paneles va en una capa aparte: el tabulador recorre primero todas las cabeceras y después todos los contenidos. |
| T-26 | Las pestañas se eligen con Enter o espacio, pero cada una es una parada del tabulador. Falta la navegación con flechas (un solo `tabindex="0"` por tira), `aria-controls` y `role="tabpanel"` en el contenido. |
| T-27 | Con muchas pestañas, encogen hasta 48 px y las que no caben quedan recortadas: no hay desplazamiento ni menú con las que no se ven. |
| T-33 | Un grupo con pestañas se arrastra por el hueco libre de su tira. Si las pestañas la llenan, no hay de dónde cogerlo. Se resuelve junto con T-27, o con un asa de grupo. |
| T-37 | El arrastre es solo de puntero. Falta mover paneles y grupos con el teclado. Los comandos ya existen: falta el gesto y anunciarlo a los lectores de pantalla. |
| T-38 | El arrastre acaba en el borde del dock: no se puede soltar en otro dock, ni fuera para sacar el panel a una ventana flotante o popout. El controlador del arrastre tendrá que avisar de que se soltó fuera, en lugar de cancelar. |
| T-31 | El arrastre no avisa de que empieza, termina o se cancela. Vetar un destino ya se puede, con `canDrop`; cambiarlo por otro, no. Los eventos van con T-38: el de «se soltó fuera» es el que necesitan las ventanas flotantes. |
| T-04 | Probar cada reproductor de cámara (`<video>`, WebRTC, HLS, iframe) en los dos casos que quedan: oculto con `display: none` al cambiar de pestaña (el renderer recibe `setVisible`) y al pasar a una ventana popout, que cambia el nodo de documento. Dentro del dock ya no cambia de padre. |
| T-20 | Cada movimiento del arrastre de un sash despacha un `setSizes`. Para deshacer, todo el arrastre tiene que contar como un solo paso: hace falta marcar su principio y su final. |
| T-10 | Transporte `BroadcastChannel` para que el bus cruce páginas cargadas por separado. |

### Sin paso asignado

| Id | Pendiente |
| --- | --- |
| T-11 | No hay integración continua. `npm run check` y los e2e solo corren en local. En CI hará falta `npx playwright install chromium`. |
| T-42 | Los tests del adaptador corren con el React instalado, el 19. Contra React 18.3 se pasaron a mano el 5 de diciembre de 2026, apuntando los imports de `react` y `react-dom` a otra carpeta con un alias de Vitest, y pasaron los 35. Falta que lo repita la integración continua (T-11) con las dos versiones, porque `peerDependencies` promete las dos. |
| T-12 | El arrastre de paneles se prueba con ratón y con el dedo (dos e2e con eventos táctiles). Los sashes, solo con ratón. Falta el lápiz en los dos, aunque el código usa pointer events. |
| T-34 | Escape no cancela un arrastre si el foco está dentro de un iframe: la tecla no llega al documento del dock. Soltar fuera del dock sí lo cancela. |
| T-35 | El hueco que se enseña al arrastrar no cuenta el tamaño mínimo de un grupo que todavía no existe: no hay vista de la que leerlo, y los mínimos del dock los pone la vista. Si los mínimos aprietan, el hueco real puede diferir unos píxeles del que se enseñó. |
| T-36 | El arrastre supone que un píxel de CSS del dock es un píxel de la ventana. Dentro de un ancestro con `transform: scale()`, el destino se calcularía desplazado. |
| T-28 | Solo hay tema claro. Un tema oscuro es otro juego de valores para las variables `--dock-*`; falta decidir si el paquete lo incluye o solo lo documenta. |
| T-30 | `.dock-root` no admite `padding`: la capa de paneles se coloca desde el borde de relleno y el grid desde el de contenido, así que el contenido quedaría desplazado. Hoy está documentado (el relleno va en el contenedor). Si hiciera falta, el dock tendría que medir dónde empieza el grid. |

## Resueltos

| Id | Qué | Cuándo |
| --- | --- | --- |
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
