import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDock } from '../index.js';
import { sketch } from '../model/testing.js';
import { floating } from './floating.js';
import { maximize } from './maximize.js';

/** @typedef {import('../index.js').Dock} Dock */
/** @typedef {import('../index.js').DockOptions} DockOptions */
/** @typedef {import('../index.js').LayoutInput} LayoutInput */
/** @typedef {import('../index.js').PanelContext} PanelContext */
/** @typedef {import('../index.js').PluginContext} PluginContext */

/** Docks creados en el test en curso. @type {Dock[]} */
const docks = [];

beforeAll(() => {
  // jsdom no implementa la captura de puntero.
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

afterEach(() => {
  for (const dock of docks.splice(0)) dock.dispose();
  Reflect.deleteProperty(document, 'elementFromPoint');
  document.body.replaceChildren();
});

/**
 * `H[(mapa* lista) (camara*)]` y, flotando encima, la ventana `w1` con el
 * grupo `flota` y el panel `plano`.
 *
 * @returns {LayoutInput}
 */
const layout = () => ({
  version: 1,
  root: {
    type: 'branch',
    id: 'root',
    orientation: 'horizontal',
    children: [
      {
        type: 'group',
        id: 'izq',
        panels: [
          { id: 'mapa', component: 'texto', title: 'Mapa' },
          { id: 'lista', component: 'texto', title: 'Lista' },
        ],
      },
      { type: 'group', id: 'der', panels: [{ id: 'camara', component: 'texto', title: 'Cámara' }] },
    ],
    sizes: [300, 500],
  },
  windows: [
    {
      id: 'w1',
      x: 100,
      y: 50,
      width: 400,
      height: 300,
      root: { type: 'group', id: 'flota', panels: [{ id: 'plano', component: 'texto', title: 'Plano' }] },
    },
  ],
});

/** @param {PanelContext} context */
const texto = ({ panel }) => {
  const element = document.createElement('div');
  element.className = `contenido-${panel.id}`;
  return { element };
};

/**
 * Dock de 800 × 600 con ese layout y el plugin instalado.
 *
 * @param {DockOptions} [options]
 */
function setup(options = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const dock = createDock(container, { layout: layout(), components: { texto }, plugins: [maximize()], ...options });
  docks.push(dock);
  dock.layout(800, 600);
  return { dock, container };
}

/**
 * @param {Dock} dock
 * @param {string} selector
 */
function find(dock, selector) {
  const element = dock.element.querySelector(selector);
  if (!(element instanceof HTMLElement)) throw new Error(`No hay ningún elemento "${selector}"`);
  return element;
}

/**
 * Cabecera de un grupo, fuera de sus pestañas.
 *
 * @param {Dock} dock
 * @param {string} groupId
 */
const header = (dock, groupId) => find(dock, `.dock-grid-cell[data-group-id="${groupId}"] .dock-tabs`);

/**
 * @param {Dock} dock
 * @param {string} panelId
 */
const tab = (dock, panelId) => find(dock, `.dock-tab[data-panel-id="${panelId}"]`);

/**
 * @param {EventTarget} target
 * @param {'click' | 'dblclick'} type
 * @param {number} detail Cuántos clics seguidos van.
 */
function mouse(target, type, detail) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, detail, clientX: 20, clientY: 10 });
  target.dispatchEvent(event);
  return event;
}

/**
 * Lo que emite el navegador con un doble clic: dos clics y el `dblclick`.
 *
 * @param {EventTarget} target Donde cae el primer clic.
 * @param {EventTarget} [second] Donde cae el segundo, si no es en el mismo sitio.
 */
function doubleClick(target, second = target) {
  mouse(target, 'click', 1);
  mouse(second, 'click', 2);
  mouse(second, 'dblclick', 2);
}

describe('maximize', () => {
  describe('doble clic en la cabecera', () => {
    it('maximiza el grupo', () => {
      const { dock } = setup();

      doubleClick(header(dock, 'der'));

      expect(sketch(dock.model.state)).toBe('H[(mapa* lista) >>(camara*)] w1{(plano*)}');
      expect(dock.maximizedGroup?.id).toBe('der');
    });

    it('otro doble clic lo devuelve a su sitio', () => {
      const { dock } = setup();
      doubleClick(header(dock, 'der'));

      doubleClick(header(dock, 'der'));

      expect(sketch(dock.model.state)).toBe('H[(mapa* lista) >(camara*)] w1{(plano*)}');
      expect(dock.maximizedGroup).toBeUndefined();
    });

    it('sobre una pestaña, también', () => {
      const { dock } = setup();

      doubleClick(tab(dock, 'lista'));

      expect(dock.maximizedGroup?.id).toBe('izq');
    });

    it('vale para un grupo que flota en una ventana', () => {
      const { dock } = setup();

      doubleClick(header(dock, 'flota'));

      expect(sketch(dock.model.state)).toBe('H[(mapa* lista) (camara*)] w1{>>(plano*)}');

      doubleClick(header(dock, 'flota'));

      expect(dock.maximizedGroup).toBeUndefined();
      expect(dock.findWindow('w1')).toMatchObject({ x: 100, y: 50, width: 400, height: 300 });
    });

    it('un clic solo no maximiza nada', () => {
      const { dock } = setup();

      mouse(header(dock, 'der'), 'click', 1);

      expect(dock.maximizedGroup).toBeUndefined();
    });
  });

  describe('lo que no cuenta', () => {
    it('el botón que cierra una pestaña', () => {
      const { dock } = setup();

      doubleClick(find(dock, '.dock-tab[data-panel-id="camara"] .dock-tab-close'));

      expect(dock.maximizedGroup).toBeUndefined();
    });

    it('dos clics seguidos en ese botón, aunque el segundo caiga ya en la cabecera', () => {
      const { dock } = setup();
      const close = find(dock, '.dock-tab[data-panel-id="lista"] .dock-tab-close');

      // El primer clic cierra la pestaña, y lo que queda bajo el puntero es la cabecera.
      doubleClick(close, header(dock, 'izq'));

      expect(dock.maximizedGroup).toBeUndefined();
    });

    it('un doble clic que empieza en un grupo y acaba en otro', () => {
      const { dock } = setup();

      doubleClick(header(dock, 'izq'), header(dock, 'der'));

      expect(dock.maximizedGroup).toBeUndefined();
    });

    it('el contenido de un panel', () => {
      const { dock } = setup();

      doubleClick(find(dock, '.contenido-camara'));

      expect(dock.maximizedGroup).toBeUndefined();
    });

    it('un doble clic que la cabecera ya ha atendido', () => {
      const { dock } = setup({
        header: 'propia',
        headers: {
          propia: ({ group }) => {
            const element = document.createElement('div');
            element.className = `cabecera-${group.id}`;
            element.addEventListener('dblclick', (event) => event.preventDefault());
            return { element };
          },
        },
      });

      doubleClick(find(dock, '.cabecera-der'));

      expect(dock.maximizedGroup).toBeUndefined();
    });

    it('la cabecera de otro dock, metido en un panel de este', () => {
      /** @type {Dock | undefined} */
      let inner;
      const { dock } = setup({
        components: {
          texto,
          anidado: () => {
            const element = document.createElement('div');
            inner = createDock(element, {
              layout: { version: 1, root: { type: 'group', id: 'der', panels: [{ id: 'dentro', title: 'Dentro' }] } },
            });
            docks.push(inner);
            return { element };
          },
        },
      });
      dock.addPanel({ id: 'otro', component: 'anidado' }, { groupId: 'izq' });

      doubleClick(header(/** @type {Dock} */ (inner), 'der'));

      expect(dock.maximizedGroup).toBeUndefined();
      expect(inner?.maximizedGroup).toBeUndefined();
    });
  });

  describe('cabeceras propias', () => {
    it('una cabecera propia también maximiza su grupo', () => {
      const { dock } = setup({
        header: 'propia',
        headers: {
          propia: ({ group }) => {
            const element = document.createElement('div');
            element.className = `cabecera-${group.id}`;
            return { element };
          },
        },
      });

      doubleClick(find(dock, '.cabecera-izq'));

      expect(dock.maximizedGroup?.id).toBe('izq');
    });

    it('sus botones no', () => {
      const { dock } = setup({
        header: 'propia',
        headers: {
          propia: ({ group }) => {
            const element = document.createElement('div');
            element.innerHTML = `<button class="accion-${group.id}">Acción</button>`;
            return { element };
          },
        },
      });

      doubleClick(find(dock, '.accion-izq'));

      expect(dock.maximizedGroup).toBeUndefined();
    });
  });

  describe('con el puntero capturado', () => {
    /**
     * Con el plugin `floating`, pulsar la cabecera de una ventana captura el
     * puntero en su marco, y el navegador le entrega a él los clics.
     *
     * @param {Element | null} under Lo que hay bajo el puntero.
     */
    const fakeElementFromPoint = (under) => {
      const elementFromPoint = vi.fn(() => under);
      Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: elementFromPoint });
      return elementFromPoint;
    };

    it('cuenta la cabecera que hay bajo el puntero', () => {
      const { dock } = setup({ plugins: [floating(), maximize()] });
      const elementFromPoint = fakeElementFromPoint(header(dock, 'flota'));

      doubleClick(find(dock, '.dock-window'));

      expect(dock.maximizedGroup?.id).toBe('flota');
      expect(elementFromPoint).toHaveBeenLastCalledWith(20, 10);
    });

    it('si debajo no hay ninguna cabecera, no hace nada', () => {
      const { dock } = setup({ plugins: [floating(), maximize()] });
      fakeElementFromPoint(find(dock, '.contenido-plano'));

      doubleClick(find(dock, '.dock-window'));

      expect(dock.maximizedGroup).toBeUndefined();
    });

    it('ni si debajo no hay nada', () => {
      const { dock } = setup({ plugins: [floating(), maximize()] });
      fakeElementFromPoint(null);

      doubleClick(find(dock, '.dock-window'));

      expect(dock.maximizedGroup).toBeUndefined();
    });
  });

  describe('botón de la cabecera', () => {
    /**
     * @param {Dock} dock
     * @param {string} groupId
     */
    const button = (dock, groupId) =>
      /** @type {HTMLButtonElement | null} */ (
        dock.element.querySelector(`.dock-grid-cell[data-group-id="${groupId}"] .dock-group-actions > .dock-maximize-button`)
      );

    it('si no se pide, las cabeceras no lo llevan', () => {
      const { dock } = setup();

      expect(dock.element.querySelector('.dock-maximize-button')).toBeNull();
    });

    it('con `button`, cada cabecera lleva uno que maximiza su grupo y lo restaura', () => {
      const { dock } = setup({ plugins: [maximize({ button: true })] });
      const control = /** @type {HTMLButtonElement} */ (button(dock, 'der'));

      expect(dock.element.querySelectorAll('.dock-maximize-button')).toHaveLength(3);
      expect(control.getAttribute('aria-label')).toBe('Maximizar');
      expect(control.getAttribute('aria-pressed')).toBe('false');

      control.click();
      expect(dock.maximizedGroup?.id).toBe('der');
      expect(control.getAttribute('aria-label')).toBe('Restaurar');
      expect(control.getAttribute('aria-pressed')).toBe('true');
      // Los de los demás grupos siguen ofreciendo maximizar el suyo.
      expect(button(dock, 'izq')?.getAttribute('aria-pressed')).toBe('false');

      control.click();
      expect(dock.maximizedGroup).toBeUndefined();
      expect(control.title).toBe('Maximizar');
    });

    it('sus textos se pueden cambiar', () => {
      const { dock } = setup({
        plugins: [maximize({ button: true, maximizeLabel: 'Maximize', restoreLabel: 'Restore' })],
      });

      expect(button(dock, 'izq')?.title).toBe('Maximize');
      dock.maximizeGroup('izq');
      expect(button(dock, 'izq')?.title).toBe('Restore');
    });

    it('no se ve en el único grupo de un dock sin ventanas, y vuelve cuando hay otro', () => {
      const { dock } = setup({ plugins: [maximize({ button: true })] });
      dock.removeWindow('w1');
      dock.removeGroup('der');

      expect(button(dock, 'izq')?.hidden).toBe(true);

      dock.movePanel('lista', { groupId: 'izq', position: 'right' });
      expect(button(dock, 'izq')?.hidden).toBe(false);
    });

    it('pulsarlo no empieza un arrastre ni cuenta como doble clic en la cabecera', () => {
      const { dock } = setup({ plugins: [maximize({ button: true })] });
      const control = /** @type {HTMLButtonElement} */ (button(dock, 'der'));

      doubleClick(control);

      expect(dock.maximizedGroup).toBeUndefined();
    });

    it('al desmontar el dock se va con su cabecera', () => {
      const { dock, container } = setup({ plugins: [maximize({ button: true })] });

      dock.dispose();

      expect(container.querySelector('.dock-maximize-button')).toBeNull();
    });
  });

  describe('instalación', () => {
    it('se instala igual con `use`', () => {
      const { dock } = setup({ plugins: [] });
      doubleClick(header(dock, 'der'));
      expect(dock.maximizedGroup).toBeUndefined();

      expect(dock.use(maximize())).toBe(dock);

      doubleClick(header(dock, 'der'));
      expect(dock.maximizedGroup?.id).toBe('der');
    });

    it('al desmontar el dock deja de escuchar', () => {
      const { dock } = setup();
      const element = header(dock, 'der');
      const remove = vi.spyOn(dock.element, 'removeEventListener');

      dock.dispose();

      expect(remove).toHaveBeenCalledWith('click', expect.any(Function), true);
      expect(remove).toHaveBeenCalledWith('dblclick', expect.any(Function));
      expect(() => doubleClick(element)).not.toThrow();
    });
  });
});

describe('maximize en una ventana que se pinta fuera del dock', () => {
  /**
   * El dock de siempre, con la ventana `w1` pintada por otro plugin en una
   * raíz propia.
   *
   * @param {Document} [doc] Documento de esa raíz. Por defecto, el del dock.
   */
  function setupHosted(doc = document) {
    /** @type {PluginContext | undefined} */
    let received;
    const result = setup({ plugins: [maximize(), (context) => void (received = context)] });
    if (!received) throw new Error('El plugin no ha recibido su contexto');

    const host = doc.body.appendChild(doc.createElement('div'));
    const hosted = received.hostWindow('w1', host);
    hosted.layout(500, 400);
    const inner = /** @type {HTMLElement} */ (hosted.element.querySelector('.dock-tabs'));
    return { ...result, hosted, inner };
  }

  it('un doble clic en la cabecera de su grupo lo maximiza, y otro lo restaura', () => {
    const { dock, inner } = setupHosted();

    doubleClick(inner);
    expect(dock.maximizedGroup?.id).toBe('flota');

    doubleClick(inner);
    expect(dock.maximizedGroup).toBeUndefined();
  });

  it('también si su raíz está en otro documento', () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const { dock, inner } = setupHosted(/** @type {Document} */ (frame.contentDocument));

    doubleClick(inner);

    expect(dock.maximizedGroup?.id).toBe('flota');
  });

  it('con el puntero capturado, busca lo que hay debajo en el documento de su raíz', () => {
    const frame = document.body.appendChild(document.createElement('iframe'));
    const doc = /** @type {Document} */ (frame.contentDocument);
    const { dock, hosted, inner } = setupHosted(doc);
    const elementFromPoint = vi.fn(() => inner);
    Object.defineProperty(doc, 'elementFromPoint', { configurable: true, value: elementFromPoint });

    doubleClick(/** @type {HTMLElement} */ (hosted.element.querySelector('.dock-window')));

    expect(dock.maximizedGroup?.id).toBe('flota');
    expect(elementFromPoint).toHaveBeenLastCalledWith(20, 10);
  });

  it('un clic en el dock y otro en la ventana no son un doble clic', () => {
    const { dock, inner } = setupHosted();

    doubleClick(header(dock, 'der'), inner);

    expect(dock.maximizedGroup).toBeUndefined();
  });

  it('cuando la ventana deja de pintarse fuera, su raíz deja de escuchar', () => {
    const { hosted } = setupHosted();
    const remove = vi.spyOn(hosted.element, 'removeEventListener');

    hosted.dispose();

    expect(remove).toHaveBeenCalledWith('click', expect.any(Function), true);
    expect(remove).toHaveBeenCalledWith('dblclick', expect.any(Function));
  });
});
