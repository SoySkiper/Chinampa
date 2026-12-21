// Un plugin usa el core solo por su entrada, como lo haría una aplicación:
// así se compila aparte y lo que pesa no cuenta en el core.

/** @typedef {import('../index.js').DockPlugin} DockPlugin */

/**
 * @typedef {Object} MaximizeOptions
 * @property {boolean} [button] Con `true`, la cabecera de cada grupo lleva un
 *   botón que lo maximiza y lo devuelve a su sitio. Por defecto, `false`.
 * @property {string} [maximizeLabel] Texto del botón. Por defecto,
 *   `Maximizar`.
 * @property {string} [restoreLabel] Su texto cuando el grupo está
 *   maximizado. Por defecto, `Restaurar`.
 */

/** Controles de una cabecera que se pulsan: un doble clic en ellos no maximiza. */
const INTERACTIVE = 'button, a, input, select, textarea';

/**
 * Plugin para maximizar un grupo con el ratón. El core ya sabe pintar un
 * grupo maximizado, con todo el dock para él; este plugin añade el gesto:
 *
 * - Un doble clic en la cabecera de un grupo, sobre sus pestañas o fuera de
 *   ellas, lo maximiza. Otro doble clic lo devuelve a su sitio.
 *
 * - Con `button`, un botón en la zona de acciones de cada cabecera hace lo
 *   mismo, también con el teclado. No se ve en el único grupo de un dock sin
 *   ventanas, que no tiene nada que tapar.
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
 * @param {MaximizeOptions} [options]
 * @returns {DockPlugin}
 */
export function maximize({ button = false, maximizeLabel = 'Maximizar', restoreLabel = 'Restaurar' } = {}) {
  return ({ dock, decorateRoots, decorateHeaders }) => {
    /** @param {string} groupId */
    const toggle = (groupId) => {
      if (dock.maximizedGroup?.id === groupId) dock.restoreGroup();
      else dock.maximizeGroup(groupId);
    };

    const buttons =
      button &&
      decorateHeaders(({ groupId, actions }) => {
        const control = actions.ownerDocument.createElement('button');
        control.type = 'button';
        control.className = 'dock-group-action dock-maximize-button';
        control.addEventListener('click', () => toggle(groupId));

        const update = () => {
          const maximized = dock.maximizedGroup?.id === groupId;
          control.title = maximized ? restoreLabel : maximizeLabel;
          control.setAttribute('aria-label', control.title);
          control.setAttribute('aria-pressed', String(maximized));
          control.hidden = dock.groups.length === 1 && dock.windows.length === 0;
        };
        update();
        const watching = dock.onDidLayoutChange(update);
        actions.append(control);

        return {
          dispose: () => {
            watching.dispose();
            control.remove();
          },
        };
      });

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
    const gestures = decorateRoots((element) => {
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

        toggle(groupId);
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

    return {
      dispose: () => {
        gestures.dispose();
        if (buttons) buttons.dispose();
      },
    };
  };
}
