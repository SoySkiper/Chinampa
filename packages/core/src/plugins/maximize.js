// Un plugin usa el core solo por su entrada, como lo haría una aplicación:
// así se compila aparte y lo que pesa no cuenta en el core.

/** @typedef {import('../index.js').DockPlugin} DockPlugin */

/** Controles de una cabecera que se pulsan: un doble clic en ellos no maximiza. */
const INTERACTIVE = 'button, a, input, select, textarea';

/**
 * Plugin para maximizar un grupo con el ratón. El core ya sabe pintar un
 * grupo maximizado, con todo el dock para él; este plugin añade el gesto:
 *
 * - Un doble clic en la cabecera de un grupo, sobre sus pestañas o fuera de
 *   ellas, lo maximiza. Otro doble clic lo devuelve a su sitio.
 *
 * Los botones y demás controles de la cabecera no cuentan, y un doble clic
 * que la cabecera ya ha atendido con `preventDefault` tampoco.
 *
 * Vale también en las ventanas que se pintan fuera del dock, como las popout:
 * ahí el grupo ocupa toda su ventana, y el dock sigue a la vista.
 *
 * Sin el plugin, un grupo se maximiza con el API: `dock.maximizeGroup(id)` y
 * `dock.restoreGroup()`.
 *
 * @returns {DockPlugin}
 */
export function maximize() {
  return ({ dock, decorateRoots }) => {
    /** Grupo en cuya cabecera cayó el primer clic. @type {string | undefined} */
    let first;

    /**
     * Grupo de este dock en cuya cabecera ha caído el evento.
     *
     * @param {MouseEvent} event
     * @param {HTMLElement} element Raíz en la que se ha oído.
     * @returns {string | undefined}
     */
    const groupAt = (event, element) => {
      // No usa `instanceof`: el evento puede venir de otra ventana.
      let origin = /** @type {Partial<Element> | null} */ (event.target);
      // El elemento que tiene capturado el puntero se queda también con sus
      // clics: lo que cuenta es lo que hay debajo. Se busca desde donde
      // cuelga la raíz, que puede ser un shadow root.
      if (!origin?.closest?.('.dock-group-header')) {
        const root = /** @type {Partial<DocumentOrShadowRoot>} */ (element.getRootNode());
        origin = root.elementFromPoint?.(event.clientX, event.clientY) ?? null;
      }

      const header = origin?.closest?.('.dock-group-header');
      // La cabecera puede ser de otro dock, metido en un panel de este.
      if (!header || origin?.closest?.(INTERACTIVE) || header.closest('.dock-root') !== element) return undefined;

      const cell = /** @type {HTMLElement | null} */ (header.closest('.dock-grid-cell'));
      return cell?.dataset.groupId;
    };

    // En cada raíz en la que pinta el dock: los eventos de una ventana que
    // está en otro documento no llegan a la del dock.
    return decorateRoots((element) => {
      /**
       * Un doble clic cuenta si sus dos clics caen en la misma cabecera. Así,
       * dos clics seguidos en el botón que cierra una pestaña no maximizan el
       * grupo si el segundo, ya sin pestaña, cae en la cabecera.
       *
       * @param {MouseEvent} event
       */
      const onClick = (event) => {
        if (event.detail <= 1) first = groupAt(event, element);
      };

      /** @param {MouseEvent} event */
      const onDoubleClick = (event) => {
        const groupId = groupAt(event, element);
        const armed = first;
        first = undefined;
        if (groupId === undefined || groupId !== armed || event.defaultPrevented || !dock.findGroup(groupId)) return;

        if (dock.maximizedGroup?.id === groupId) dock.restoreGroup();
        else dock.maximizeGroup(groupId);
      };

      // El clic, en fase de captura: cuenta aunque la cabecera lo detenga.
      element.addEventListener('click', onClick, true);
      element.addEventListener('dblclick', onDoubleClick);

      return {
        dispose: () => {
          element.removeEventListener('click', onClick, true);
          element.removeEventListener('dblclick', onDoubleClick);
        },
      };
    });
  };
}
