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

- **Hecho:** pasos 1 a 3 del plan (herramientas, base y bus, splitview),
  fusionados en `main`. El paso 3 entró con el pull request 1 de GitHub.
- **Hecho:** paso 4 (modelo del árbol), en la rama `feature/layout-model`,
  subida y pendiente de integrarse en `main` (ver D-03): 289 tests unitarios,
  7 e2e y 7,22 KB gzip de 25.
- **Siguiente:** paso 5, el grid. Tiene que suscribirse a
  `LayoutModel.onDidChange` y comparar `previous` con `state` por id de nodo.
- **Comprobar que todo pasa:** `npm run check` y, para los e2e,
  `PW_CHANNEL=msedge npm run e2e`.
- **Ver qué hay sin subir:** `git status -sb` y `git log --oneline origin/main..main`.

## Decisiones que esperan al usuario

| Id | Decisión | Por qué importa |
| --- | --- | --- |
| D-06 | Qué hacer con los commits originales que GitHub conserva en el pull request 1. | La reescritura de D-01 limpió las ramas, pero `refs/pull/1/head` sigue apuntando a los commits antiguos, con el correo de empresa a la vista en la pestaña de commits de ese PR. Un PR no se puede borrar: solo lo quita el soporte de GitHub, o borrar el repositorio y volver a crearlo. |
| D-02 | Prefijo de las clases y variables CSS: `dock-` (actual) o `chinampa-`. | Cuanto más CSS haya, más cuesta cambiarlo. Conviene cerrarlo antes del paso 6. |
| D-03 | Cómo se integra cada paso: pull request en GitHub (como el paso 3) o fusión local. | Define si hay revisión antes de llegar a `main`. Mientras no se decida, cada paso se deja en su rama, subida y sin fusionar. |
| D-04 | Publicación en npm: comprobar que el scope `@chinampa` está libre y decidir cuándo quitar `"private": true`. | Si el scope está ocupado hay que renombrar los paquetes. Conviene saberlo antes del paso 8. |
| D-05 | Borrar la carpeta antigua `proyects\dock-engine` y la rama remota `feature/splitview`, ya fusionada. | Solo limpieza. |

## Pendientes técnicos

### Para el paso 5: grid

| Id | Pendiente |
| --- | --- |
| T-01 | `Splitview` no permite fijar todos los tamaños de una vez a partir de proporciones después del primer `layout`; solo tiene `resizeView`. El grid lo necesita para aplicar los tamaños que guarde el modelo. |
| T-02 | `Splitview.removeView` saca el elemento de la vista del DOM. Mover un grupo de un splitview a otro lo cambia de padre, y eso recarga los iframes. Se resuelve con el modo de render `always` (decisión 6 de R3). |
| T-03 | El `ResizeObserver` único en la raíz del dock está decidido pero no hecho: hoy lo crea el playground. |

| T-13 | El modelo guarda pesos, no píxeles. El grid tiene que despachar `setSizes` con los píxeles del splitview cuando el usuario arrastra un sash, y no al redimensionar la ventana. |

### Para el paso 6: dock

| Id | Pendiente |
| --- | --- |
| T-14 | `GroupNode` no tiene opciones de cabecera (R3: pestañas, oculta, componente propio, sashes bloqueados). Faltan esas propiedades y un comando `updateGroup`. |
| T-15 | El modelo no admite grupos vacíos: al quedarse sin paneles, el grupo desaparece. Decidir si un mosaico de cámaras necesita huecos vacíos que conserven su sitio. |
| T-16 | Al añadir un panel a un lado no se puede pedir su tamaño inicial: recibe la mitad del destino o la media de los huecos. Hace falta para una barra lateral de ancho fijo. |
| T-17 | Al cerrar el panel a la vista se activa el que ocupa su sitio. Valorar activar el último que se usó. |
| T-04 | Probar cada reproductor de cámara (`<video>`, WebRTC, HLS, iframe) al cambiar de padre en el DOM, para decidir qué modo de render necesita. |
| T-05 | `createDock` es un esqueleto: monta el elemento raíz y el bus, pero no usa `Splitview`. |

### Para el paso 8: API pública

| Id | Pendiente |
| --- | --- |
| T-06 | Revisar los nombres del bus (`emit`, `on`, `handle`, `request`) antes de congelar la API. |
| T-07 | El bus no comprueba que los mensajes sean datos planos; es solo una convención. Decidir si se valida en desarrollo. |

### Para el paso 10: plugins y accesibilidad

| Id | Pendiente |
| --- | --- |
| T-08 | Los sashes no se manejan con teclado: tienen `role="separator"`, pero no `tabindex`, `aria-valuenow` ni respuesta a las flechas. |
| T-09 | Tras `moveView`, el orden de tabulación no sigue al orden visual. |
| T-10 | Transporte `BroadcastChannel` para que el bus cruce páginas cargadas por separado. |

### Sin paso asignado

| Id | Pendiente |
| --- | --- |
| T-11 | No hay integración continua. `npm run check` y los e2e solo corren en local. En CI hará falta `npx playwright install chromium`. |
| T-12 | Los e2e solo arrastran con ratón. Falta probar táctil y lápiz, aunque el código usa pointer events. |

## Resueltos

| Id | Qué | Cuándo |
| --- | --- | --- |
| D-01 | Autor de los commits antiguos. Los 10 commits subidos con el correo de empresa se reescribieron con `soyskiper@gmail.com` (ahora van de `5b832d4` a `7c91614`) y se subieron con `push --force`. El contenido, los mensajes y las fechas no cambiaron. Queda D-06. | 5 de diciembre de 2026 |
