import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDock } from '../index.js';
import { sketch } from '../model/testing.js';
import { floating } from './floating.js';
import { popout } from './popout.js';

/** @typedef {import('../index.js').Dock} Dock */
/** @typedef {import('../index.js').DockOptions} DockOptions */
/** @typedef {import('../index.js').LayoutInput} LayoutInput */
/** @typedef {import('../index.js').PanelContext} PanelContext */
/** @typedef {import('../index.js').WindowInput} WindowInput */
/** @typedef {import('./popout.js').PopoutOptions} PopoutOptions */

/** Docks creados en el test en curso. @type {Dock[]} */
const docks = [];

/**
 * Ventana de la página. En las pruebas no es `globalThis`: es la de jsdom, y
 * sus temporizadores no son los que Vitest sabe falsear.
 */
const view = /** @type {Window & typeof globalThis} */ (document.defaultView);

beforeAll(() => {
  // jsdom no implementa la captura de puntero.
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

afterEach(() => {
  for (const dock of docks.splice(0)) dock.dispose();
  document.body.replaceChildren();
  document.head.replaceChildren();
  for (const element of [document.documentElement, document.body]) {
    for (const name of element.getAttributeNames()) element.removeAttribute(name);
  }
  Reflect.deleteProperty(view.navigator, 'userActivation');
  Reflect.deleteProperty(document, 'adoptedStyleSheets');
  vi.restoreAllMocks();
});

/**
 * Ventana con un grupo de un solo panel.
 *
 * @param {string} id
 * @param {string} groupId
 * @param {string} panelId
 * @param {[number, number, number, number]} bounds
 * @param {boolean} [isPopout]
 * @returns {WindowInput}
 */
const windowOf = (id, groupId, panelId, [x, y, width, height], isPopout = true) => ({
  id,
  x,
  y,
  width,
  height,
  ...(isPopout ? { popout: true } : {}),
  root: { type: 'group', id: groupId, panels: [{ id: panelId, component: 'texto', title: `Panel ${panelId}` }] },
});

/** La ventana popout de casi todas las pruebas: `w1`, de 500 × 400 en (1200, 150) de la pantalla. */
const W1 = () => windowOf('w1', 'fuera', 'plano', [1200, 150, 500, 400]);

/**
 * `H[(mapa* lista) (camara*)]` y las ventanas que se pidan. En 800 × 600,
 * `izq` mide 300 de ancho.
 *
 * @param {...WindowInput} windows
 * @returns {LayoutInput}
 */
const layoutWith = (...windows) => ({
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
  windows,
});

/**
 * Lo que pide `window.open` con sus `features`.
 *
 * @param {string} features
 */
const parse = (features) =>
  Object.fromEntries(
    features.split(',').map((part) => {
      const [name, value] = part.split('=');
      return [name, value === undefined ? true : Number(value)];
    }),
  );

/** Lo que ocupan, a lo ancho y a lo alto, los bordes de una ventana del navegador de mentira. */
const CHROME = { width: 16, height: 80 };

/**
 * Navegador de mentira. Cada ventana que abre `window.open` es la de un
 * iframe, que en jsdom tiene ventana y documento propios, con las medidas que
 * se le piden. Se mueve y cambia de tamaño cuando se le pide.
 *
 * @param {Object} [options]
 * @param {() => boolean} [options.allow] Con `false`, no deja abrir la
 *   ventana.
 */
function fakeBrowser({ allow = () => true } = {}) {
  /** @type {(Window & typeof globalThis)[]} */
  const popups = [];
  /** Lo que se repite con `setInterval`. @type {(() => void) | undefined} */
  let tick;

  const open = vi.spyOn(view, 'open').mockImplementation((_url, _target, features = '') => {
    if (!allow()) return null;

    const frame = document.body.appendChild(document.createElement('iframe'));
    const popup = /** @type {Window & typeof globalThis} */ (frame.contentWindow);
    const { left, top, width, height } = parse(features);
    let closed = false;
    const measures = { screenX: left, screenY: top, innerWidth: width, innerHeight: height };
    for (const [name, value] of Object.entries(measures)) {
      Object.defineProperty(popup, name, { configurable: true, writable: true, value });
    }
    Object.defineProperty(popup, 'outerWidth', { configurable: true, get: () => popup.innerWidth + CHROME.width });
    Object.defineProperty(popup, 'outerHeight', { configurable: true, get: () => popup.innerHeight + CHROME.height });
    Object.defineProperty(popup, 'moveTo', {
      configurable: true,
      writable: true,
      value: vi.fn((/** @type {number} */ x, /** @type {number} */ y) => {
        Object.assign(popup, { screenX: x, screenY: y });
      }),
    });
    Object.defineProperty(popup, 'resizeTo', {
      configurable: true,
      writable: true,
      value: vi.fn((/** @type {number} */ outerWidth, /** @type {number} */ outerHeight) => {
        Object.assign(popup, { innerWidth: outerWidth - CHROME.width, innerHeight: outerHeight - CHROME.height });
      }),
    });
    Object.defineProperty(popup, 'closed', { configurable: true, get: () => closed });
    Object.defineProperty(popup, 'close', {
      configurable: true,
      value: vi.fn(() => {
        closed = true;
      }),
    });
    Object.defineProperty(popup.document, 'hidden', { configurable: true, writable: true, value: false });
    popup.HTMLElement.prototype.setPointerCapture = vi.fn();
    popup.HTMLElement.prototype.releasePointerCapture = vi.fn();
    popup.HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
    // jsdom no tiene `ResizeObserver`: este da el tamaño de la ventana en
    // cuanto se le pide que observe la raíz en la que se pinta.
    popup.ResizeObserver = /** @type {typeof ResizeObserver} */ (
      /** @type {unknown} */ (
        class {
          /** @param {ResizeObserverCallback} callback */
          constructor(callback) {
            this.callback = callback;
          }

          /** @param {Element} target */
          observe(target) {
            if (!target.classList.contains('dock-root')) return;
            const contentRect = { width: popup.innerWidth, height: popup.innerHeight };
            this.callback(
              /** @type {ResizeObserverEntry[]} */ (/** @type {unknown} */ ([{ target, contentRect }])),
              /** @type {ResizeObserver} */ (/** @type {unknown} */ (this)),
            );
          }

          unobserve() {}

          disconnect() {}
        }
      )
    );
    popups.push(popup);
    return popup;
  });

  vi.spyOn(view, 'setInterval').mockImplementation((handler) => {
    tick = /** @type {() => void} */ (handler);
    return 1;
  });
  vi.spyOn(view, 'clearInterval').mockImplementation(() => {
    tick = undefined;
  });

  return {
    open,
    popups,
    /** Medidas con las que se pidió cada ventana. */
    asked: () => open.mock.calls.map(([, , features]) => parse(features ?? '')),
    /** Pasa el tiempo: el plugin mira cómo están sus ventanas. */
    tick: () => tick?.(),
    polling: () => tick !== undefined,
  };
}

/**
 * Dock de 800 × 600 con el plugin instalado y la ventana `w1` popout.
 *
 * @param {DockOptions & { popout?: PopoutOptions | null, allow?: () => boolean }} [options]
 *   `popout` son las opciones del plugin; con `null` no se instala. `allow`
 *   dice si el navegador deja abrir cada ventana.
 */
function setup({ popout: pluginOptions, allow, ...options } = {}) {
  const browser = fakeBrowser({ allow });
  /** Id de panel → elemento de su contenido. @type {Map<string, HTMLElement>} */
  const contents = new Map();
  const texto = vi.fn((/** @type {PanelContext} */ { panel }) => {
    const element = document.createElement('div');
    contents.set(panel.id, element);
    return { element };
  });
  const onError = vi.fn();

  const container = document.body.appendChild(document.createElement('div'));
  const dock = createDock(container, {
    layout: layoutWith(W1()),
    components: { texto },
    plugins: pluginOptions === null ? [] : [popout(pluginOptions ?? undefined)],
    onError,
    ...options,
  });
  docks.push(dock);
  dock.layout(800, 600);

  /**
   * Elemento de dentro de una ventana del navegador.
   *
   * @param {string} selector
   * @param {number} [index] Cuál de las ventanas abiertas. Por defecto, la primera.
   */
  const inside = (selector, index = 0) => {
    const element = browser.popups[index]?.document.querySelector(selector);
    if (!element) throw new Error(`No hay ningún elemento "${selector}" en la ventana ${index}`);
    return /** @type {HTMLElement} */ (element);
  };
  return { ...browser, dock, container, contents, texto, onError, inside };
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
 * @param {Dock} dock
 * @param {string} panelId
 */
const tab = (dock, panelId) => find(dock, `.dock-tab[data-panel-id="${panelId}"]`);

/**
 * `[left, top, width, height]` en píxeles.
 *
 * @param {HTMLElement} element
 */
const box = (element) =>
  ['left', 'top', 'width', 'height'].map((property) => parseFloat(element.style.getPropertyValue(property)));

/**
 * @param {EventTarget} target
 * @param {string} type
 * @param {PointerEventInit} [init]
 */
function pointer(target, type, init = {}) {
  target.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, bubbles: true, cancelable: true, ...init }));
}

/** Un punto fuera de todas las ventanas del navegador. */
const AWAY = { clientX: -50, clientY: 300, screenX: 3000, screenY: 700 };

/**
 * Arrastra `handle` hasta fuera de todas las ventanas y lo suelta ahí.
 *
 * @param {HTMLElement} handle
 * @param {PointerEventInit} [init]
 */
function dragAway(handle, init = {}) {
  const body = handle.ownerDocument.body;
  pointer(handle, 'pointerdown', { clientX: 20, clientY: 10, ...init });
  pointer(body, 'pointermove', { ...AWAY, buttons: 1, ...init });
  pointer(body, 'pointerup', { ...AWAY, ...init });
}

/** Lo que tarda en llegar un aviso de `MutationObserver`. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('popout', () => {
  describe('abrir', () => {
    it('una ventana del layout con `popout` se abre en una del navegador, con las medidas que tiene', () => {
      const { dock, open, asked, popups, inside } = setup();

      expect(open).toHaveBeenCalledExactlyOnceWith('', '', 'popup,left=1200,top=150,width=500,height=400');
      expect(asked()).toEqual([{ popup: true, left: 1200, top: 150, width: 500, height: 400 }]);
      expect(inside('.dock-root').className).toBe('dock-root dock-popout');
      expect(inside('.dock-tab[data-panel-id="plano"]').ownerDocument).toBe(popups[0].document);
      // Ya no flota sobre el dock.
      expect(dock.element.querySelector('.dock-window')).toBeNull();
      expect(dock.findWindow('w1')?.popout).toBe(true);
    });

    it('se pinta ocupando la ventana entera', () => {
      const { inside } = setup();

      const host = /** @type {HTMLElement} */ (inside('.dock-root').parentElement);
      expect(host.parentElement).toBe(host.ownerDocument.body);
      expect(host.style.position).toBe('fixed');
      expect(host.style.inset).toBe('0px');
      expect(box(inside('.dock-window'))).toEqual([0, 0, 500, 400]);
      expect(box(inside('.dock-panel'))).toEqual([0, 0, 500, 400]);
    });

    it('el contenido de sus paneles pasa a ella sin crearse de nuevo', () => {
      const { texto, contents, popups, inside } = setup();

      expect(inside('.dock-panels > .dock-panel').firstElementChild).toBe(contents.get('plano'));
      expect(contents.get('plano')?.ownerDocument).toBe(popups[0].document);
      expect(texto.mock.calls.filter(([{ panel }]) => panel.id === 'plano')).toHaveLength(1);
    });

    it('su título es el del panel a la vista en su primer grupo, y lo sigue', () => {
      const { dock, popups } = setup();
      expect(popups[0].document.title).toBe('Panel plano');

      dock.updatePanel('plano', { title: 'Planta baja' });
      expect(popups[0].document.title).toBe('Planta baja');

      dock.movePanel('lista', { groupId: 'fuera' });
      expect(popups[0].document.title).toBe('Lista');
    });

    it('con `title`, es el que diga; y si falla, avisa a `onError` y pone el de siempre', () => {
      const broken = new Error('title roto');
      const title = vi.fn((/** @type {import('../index.js').LayoutWindow} */ item) => `Ventana ${item.id}`);
      const { dock, popups, onError } = setup({ popout: { title } });
      expect(popups[0].document.title).toBe('Ventana w1');
      expect(title).toHaveBeenLastCalledWith(dock.findWindow('w1'));

      title.mockImplementation(() => {
        throw broken;
      });
      dock.updatePanel('plano', { title: 'Planta baja' });

      expect(popups[0].document.title).toBe('Planta baja');
      expect(onError).toHaveBeenCalledWith(broken);
    });

    it('`onOpen` recibe la ventana recién abierta, ya pintada, y la del layout', () => {
      /** @type {(string | null)[]} */
      const seen = [];
      const onOpen = vi.fn((/** @type {Window} */ popup) => {
        seen.push(popup.document.querySelector('.dock-tab-title')?.textContent ?? null);
      });
      const { dock, popups } = setup({ popout: { onOpen } });

      expect(onOpen).toHaveBeenCalledExactlyOnceWith(popups[0], dock.findWindow('w1'));
      expect(seen).toEqual(['Panel plano']);
    });

    it('si `onOpen` falla, avisa a `onError` y la ventana se queda abierta', () => {
      const broken = new Error('onOpen roto');
      const { dock, popups, onError } = setup({
        popout: {
          onOpen: () => {
            throw broken;
          },
        },
      });

      expect(onError).toHaveBeenCalledExactlyOnceWith(broken);
      expect(popups[0].close).not.toHaveBeenCalled();
      expect(dock.findWindow('w1')?.popout).toBe(true);
    });

    it('un cambio del layout hecho desde `onOpen` no se pierde', () => {
      /** @type {Dock | undefined} */
      let handle;
      let once = false;
      const { dock, popups, open } = setup({
        layout: layoutWith(),
        popout: {
          onOpen: () => {
            if (once) return;
            once = true;
            // Mientras se abre la primera, se pide otra.
            handle?.movePanel('camara', { position: 'window', popout: true });
          },
        },
      });
      handle = dock;

      dock.movePanel('lista', { position: 'window', popout: true });

      expect(open).toHaveBeenCalledTimes(2);
      const titles = popups.map((popup) => popup.document.querySelector('.dock-tab-title')?.textContent);
      expect(titles).toEqual(['Lista', 'Cámara']);
    });

    it('ni el que se hace mientras el plugin se instala', () => {
      const { dock, open, popups } = setup({ popout: null });
      let once = false;

      dock.use(
        popout({
          onOpen: () => {
            if (once) return;
            once = true;
            dock.movePanel('camara', { position: 'window', popout: true });
          },
        }),
      );

      expect(open).toHaveBeenCalledTimes(2);
      const titles = popups.map((popup) => popup.document.querySelector('.dock-tab-title')?.textContent);
      expect(titles).toEqual(['Panel plano', 'Cámara']);
    });

    it('sacar un panel con el API abre otra', () => {
      const { dock, asked, inside } = setup();

      dock.movePanel('lista', { position: 'window', popout: true, bounds: { x: 30, y: 40, width: 320, height: 240 } });

      expect(asked()[1]).toEqual({ popup: true, left: 30, top: 40, width: 320, height: 240 });
      expect(inside('.dock-tab-title', 1).textContent).toBe('Lista');
      expect(sketch(dock.model.state)).toBe('H[(mapa*) (camara*)] w1^{(plano*)} w2^{>(lista*)}');
    });

    it('`updateWindow` saca una ventana que flotaba y, después, la devuelve', () => {
      const { dock, open, popups, contents } = setup({
        layout: layoutWith(windowOf('w1', 'fuera', 'plano', [100, 50, 400, 300], false)),
      });
      expect(open).not.toHaveBeenCalled();

      dock.updateWindow('w1', { popout: true, x: 1200, y: 150 });

      expect(open).toHaveBeenCalledExactlyOnceWith('', '', 'popup,left=1200,top=150,width=400,height=300');
      expect(dock.element.querySelector('.dock-window')).toBeNull();

      dock.updateWindow('w1', { popout: false, x: 100, y: 50 });

      expect(popups[0].close).toHaveBeenCalledTimes(1);
      expect(popups[0].document.querySelector('.dock-root')).toBeNull();
      expect(box(find(dock, '.dock-window'))).toEqual([100, 50, 400, 300]);
      expect(contents.get('plano')?.ownerDocument).toBe(document);
    });
  });

  describe('vestir la ventana', () => {
    /** @param {string} html Lo que hay en la cabecera de la página. */
    const withHead = (html) => {
      document.head.innerHTML = html;
    };
    /** Las hojas de estilo de la ventana. @param {Window} popup */
    const headOf = (popup) =>
      [...popup.document.head.children].filter((child) => child.localName !== 'title').map((child) => child.outerHTML);

    it('copia las hojas de estilo de la página: `<style>`, con su texto, y `<link>`, con su dirección entera', () => {
      withHead(
        '<meta name="x"><style media="screen">.a { color: red; }</style>' +
          '<link rel="icon" href="/icono.png"><link rel="stylesheet" href="/tema.css">',
      );
      document.body.innerHTML = '<style>.b { color: blue; }</style>';

      const { popups } = setup();

      expect(headOf(popups[0])).toEqual([
        '<style media="screen">.a { color: red; }</style>',
        `<link rel="stylesheet" href="${location.origin}/tema.css">`,
        '<style>.b { color: blue; }</style>',
      ]);
    });

    it('de una hoja que se rellenó por código copia sus reglas', () => {
      withHead('<style></style>');
      const sheet = /** @type {CSSStyleSheet} */ (document.querySelector('style')?.sheet);
      sheet.insertRule('.c { color: green; }');

      const { popups } = setup();

      expect(popups[0].document.querySelector('style')?.textContent).toMatch(/^\.c \{\s*color: green;\s*\}$/);
    });

    it('sigue los cambios de la cabecera de la página: lo que llega, lo que cambia y lo que se va', async () => {
      withHead('<style>.a { color: red; }</style><link rel="stylesheet" href="/tema.css">');
      const { popups } = setup();
      const [style, link] = /** @type {[HTMLStyleElement, HTMLLinkElement]} */ ([...document.head.children]);

      const added = document.head.appendChild(document.createElement('style'));
      added.textContent = '.nueva { color: blue; }';
      style.textContent = '.a { color: black; }';
      link.href = '/oscuro.css';
      document.head.appendChild(document.createElement('script'));
      await settle();

      expect(headOf(popups[0])).toEqual([
        '<style>.a { color: black; }</style>',
        `<link rel="stylesheet" href="${location.origin}/oscuro.css">`,
        '<style>.nueva { color: blue; }</style>',
      ]);

      style.firstChild && (style.firstChild.nodeValue = '.a { color: white; }');
      added.remove();
      await settle();

      expect(headOf(popups[0])).toEqual([
        '<style>.a { color: white; }</style>',
        `<link rel="stylesheet" href="${location.origin}/oscuro.css">`,
      ]);
    });

    it('lleva los atributos de `<html>` y `<body>`, menos los de eventos, y los mantiene al día', async () => {
      document.documentElement.lang = 'es';
      document.documentElement.className = 'oscuro';
      document.body.dataset.tema = 'noche';
      document.body.setAttribute('onpagehide', 'guardar()');

      const { popups } = setup();
      const { documentElement, body } = popups[0].document;

      expect(documentElement.lang).toBe('es');
      expect(documentElement.className).toBe('oscuro');
      expect(body.dataset.tema).toBe('noche');
      expect(body.hasAttribute('onpagehide')).toBe(false);

      document.documentElement.className = 'claro';
      document.documentElement.removeAttribute('lang');
      await settle();

      expect(documentElement.className).toBe('claro');
      expect(documentElement.hasAttribute('lang')).toBe(false);

      document.body.dataset.tema = 'dia';
      await settle();

      expect(body.dataset.tema).toBe('dia');
    });

    it('el sitio en el que se pinta lleva las clases del contenedor del dock y sus variables CSS', async () => {
      const { dock, container, popups, inside } = setup({
        layout: layoutWith(windowOf('w1', 'fuera', 'plano', [0, 0, 400, 300], false)),
      });
      container.className = 'area tema';
      container.style.setProperty('--dock-accent', 'red');
      container.style.height = '480px';
      container.style.display = 'grid';

      dock.updateWindow('w1', { popout: true });
      const host = /** @type {HTMLElement} */ (inside('.dock-root').parentElement);

      expect(popups).toHaveLength(1);
      expect(host.className).toBe('area tema');
      expect(host.style.getPropertyValue('--dock-accent')).toBe('red');
      // Su sitio no depende del que el contenedor tenga en la página.
      expect(host.style.height).toBe('auto');
      expect(host.style.display).toBe('');
      expect(host.style.position).toBe('fixed');

      container.className = 'area';
      container.style.setProperty('--dock-accent', 'blue');
      await settle();

      expect(host.className).toBe('area');
      expect(host.style.getPropertyValue('--dock-accent')).toBe('blue');
      expect(host.style.position).toBe('fixed');
    });

    it('con el dock en un shadow root, copia también los estilos de dentro', () => {
      const browser = fakeBrowser();
      const host = document.body.appendChild(document.createElement('div'));
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML = '<style>.dentro { color: red; }</style><div></div>';
      document.head.innerHTML = '<style>.pagina { color: blue; }</style>';

      const dock = createDock(/** @type {HTMLElement} */ (shadow.lastElementChild), {
        layout: layoutWith(W1()),
        components: { texto: () => ({ element: document.createElement('div') }) },
        plugins: [popout()],
      });
      docks.push(dock);

      expect(headOf(browser.popups[0])).toEqual([
        '<style>.pagina { color: blue; }</style>',
        '<style>.dentro { color: red; }</style>',
      ]);
    });

    it('las reglas que se añaden por código a una hoja ya copiada llegan la siguiente vez que mira', () => {
      withHead('<style></style><style>.fija { color: red; }</style>');
      const sheet = /** @type {CSSStyleSheet} */ (document.querySelector('style')?.sheet);
      sheet.insertRule('.c { color: green; }');
      const { popups, tick } = setup();
      const [copy, fixed] = popups[0].document.querySelectorAll('style');

      sheet.insertRule('.d { color: blue; }', 1);
      expect(copy.textContent).not.toContain('.d');
      tick();

      expect(copy.textContent).toMatch(/\.c \{[^}]*\}\s*\.d \{\s*color: blue;\s*\}/);
      // La que tiene su texto no se toca: es el mismo nodo, con lo mismo.
      expect(popups[0].document.querySelectorAll('style')[1]).toBe(fixed);
      expect(fixed.textContent).toBe('.fija { color: red; }');
    });

    it('copia las hojas que la página adopta por código, también las que llegan después y las que se van', () => {
      /** @param {string} cssText */
      const sheetOf = (cssText) => /** @type {CSSStyleSheet} */ (/** @type {unknown} */ ({ cssRules: [{ cssText }] }));
      const first = sheetOf('.uno { color: red; }');
      /** @type {CSSStyleSheet[]} */
      let sheets = [first];
      Object.defineProperty(document, 'adoptedStyleSheets', { configurable: true, get: () => sheets });

      const { popups, tick } = setup();
      expect(headOf(popups[0])).toEqual(['<style>.uno { color: red; }</style>']);

      sheets = [first, sheetOf('.dos { color: blue; }')];
      tick();
      expect(headOf(popups[0])).toEqual(['<style>.uno { color: red; }</style>', '<style>.dos { color: blue; }</style>']);

      sheets = [sheets[1]];
      tick();
      expect(headOf(popups[0])).toEqual(['<style>.dos { color: blue; }</style>']);
    });

    it('mientras cargan las hojas `<link>` con las que se abre, lo que pinta no se ve', async () => {
      withHead('<link rel="stylesheet" href="/tema.css"><link rel="stylesheet" href="/otro.css">');
      const { popups, inside } = setup();
      const host = /** @type {HTMLElement} */ (inside('.dock-root').parentElement);
      const links = popups[0].document.querySelectorAll('link');

      expect(host.style.opacity).toBe('0');

      // Sigue sin verse aunque la página cambie mientras tanto.
      document.body.className = 'oscuro';
      await settle();
      expect(host.style.opacity).toBe('0');

      links[0].dispatchEvent(new Event('load'));
      expect(host.style.opacity).toBe('0');
      // La que falla tampoco la deja esperando.
      links[1].dispatchEvent(new Event('error'));
      expect(host.style.opacity).toBe('');
    });

    it('si alguna no llega a avisar, se enseña igual al cabo de un rato', () => {
      withHead('<link rel="stylesheet" href="/tema.css">');
      /** @type {(() => void) | undefined} */
      let late;
      vi.spyOn(view, 'setTimeout').mockImplementation((handler, delay) => {
        if (delay === 1500) late = /** @type {() => void} */ (handler);
        return 7;
      });
      const { inside } = setup();
      const host = /** @type {HTMLElement} */ (inside('.dock-root').parentElement);
      expect(host.style.opacity).toBe('0');

      late?.();

      expect(host.style.opacity).toBe('');
    });

    it('sin hojas `<link>`, se ve desde el principio; y las que llegan después no la ocultan', async () => {
      withHead('<style>.a { color: red; }</style>');
      const { inside } = setup();
      const host = /** @type {HTMLElement} */ (inside('.dock-root').parentElement);
      expect(host.style.opacity).toBe('');

      document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="/tarde.css">');
      await settle();

      expect(host.style.opacity).toBe('');
    });

    it('cuando la ventana se cierra, deja de seguir a la página', async () => {
      const { dock, popups } = setup();

      dock.updateWindow('w1', { popout: false });
      document.head.appendChild(document.createElement('style'));
      document.documentElement.className = 'oscuro';
      await settle();

      expect(headOf(popups[0])).toEqual([]);
      expect(popups[0].document.documentElement.className).toBe('');
    });
  });

  describe('cerrar', () => {
    it('si el usuario cierra la ventana del navegador, sus paneles vuelven al dock, flotando en el centro', () => {
      const { dock, popups, contents, texto } = setup();
      const changes = vi.fn();
      dock.onDidLayoutChange(changes);

      popups[0].dispatchEvent(new Event('pagehide'));

      expect(dock.findWindow('w1')).toMatchObject({ x: 150, y: 100, width: 500, height: 400 });
      expect(dock.findWindow('w1')?.popout).toBeUndefined();
      expect(changes).toHaveBeenCalledTimes(1);
      expect(box(find(dock, '.dock-window'))).toEqual([150, 100, 500, 400]);
      expect(contents.get('plano')?.ownerDocument).toBe(document);
      expect(texto.mock.calls.filter(([{ panel }]) => panel.id === 'plano')).toHaveLength(1);
      expect(sketch(dock.model.state)).toBe('H[>(mapa* lista) (camara*)] w1{(plano*)}');
    });

    it('si no se entera en el momento, lo ve la siguiente vez que mira', () => {
      const { dock, popups, tick } = setup();
      const popup = popups[0];
      Object.defineProperty(popup, 'closed', { configurable: true, value: true });

      tick();

      expect(dock.findWindow('w1')?.popout).toBeUndefined();
      expect(find(dock, '.dock-window')).toBeDefined();
    });

    it('la que no cabe en el dock vuelve a su esquina', () => {
      const { dock, popups } = setup({ layout: layoutWith(windowOf('w1', 'fuera', 'plano', [1200, 150, 1000, 900])) });

      popups[0].dispatchEvent(new Event('pagehide'));

      expect(dock.findWindow('w1')).toMatchObject({ x: 0, y: 0, width: 1000, height: 900 });
    });

    it('cuando el layout se queda sin la ventana, la del navegador se cierra', () => {
      const { dock, popups, contents } = setup();

      dock.movePanel('plano', { groupId: 'der' });

      expect(popups[0].close).toHaveBeenCalledTimes(1);
      expect(popups[0].document.querySelector('.dock-root')).toBeNull();
      expect(contents.get('plano')?.ownerDocument).toBe(document);
      expect(dock.windows).toEqual([]);
    });

    it('cerrarla desde el plugin no cuenta como que la cierra el usuario', () => {
      const { dock, popups } = setup();
      dock.updateWindow('w1', { popout: false, x: 10, y: 20 });

      popups[0].dispatchEvent(new Event('pagehide'));

      expect(dock.findWindow('w1')).toMatchObject({ x: 10, y: 20 });
    });

    it('al salir de la página se cierran todas, y el layout sigue diciendo que son popout', () => {
      const { dock, popups } = setup({ layout: layoutWith(W1(), windowOf('w2', 'otra', 'visor', [50, 60, 300, 200])) });
      const changes = vi.fn();
      dock.onDidLayoutChange(changes);

      view.dispatchEvent(new Event('pagehide'));

      expect(popups.map((popup) => vi.mocked(popup.close).mock.calls.length)).toEqual([1, 1]);
      expect(changes).not.toHaveBeenCalled();
      expect(dock.windows.map((item) => item.popout)).toEqual([true, true]);
    });

    it('si la página vuelve tal como se dejó, se abren otra vez', () => {
      const { open, popups, inside } = setup();
      view.dispatchEvent(new Event('pagehide'));

      view.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
      expect(open).toHaveBeenCalledTimes(1);

      view.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      expect(open).toHaveBeenCalledTimes(2);
      expect(popups).toHaveLength(2);
      expect(inside('.dock-tab-title', 1).textContent).toBe('Panel plano');
    });

    it('al desmontar el dock se cierran, sin tocar el layout', () => {
      const { dock, popups } = setup();
      const changes = vi.fn();
      dock.onDidLayoutChange(changes);
      const removed = vi.spyOn(view, 'removeEventListener');

      dock.dispose();

      expect(popups[0].close).toHaveBeenCalledTimes(1);
      expect(changes).not.toHaveBeenCalled();
      // Y deja de atender a la página.
      expect(removed).toHaveBeenCalledWith('pagehide', expect.any(Function));
      expect(removed).toHaveBeenCalledWith('pageshow', expect.any(Function));
      expect(() => view.dispatchEvent(new Event('pagehide'))).not.toThrow();
      expect(popups[0].close).toHaveBeenCalledTimes(1);
    });
  });

  describe('medidas', () => {
    it('apunta en el layout dónde deja el usuario la ventana cuando la mueve o le cambia el tamaño', () => {
      const { dock, popups, tick } = setup();
      const changes = vi.fn();
      dock.onDidLayoutChange(changes);

      tick();
      expect(changes).not.toHaveBeenCalled();

      Object.assign(popups[0], { screenX: -300, screenY: 90 });
      tick();

      expect(dock.findWindow('w1')).toMatchObject({ x: -300, y: 90, width: 500, height: 400, popout: true });
      expect(changes).toHaveBeenCalledTimes(1);

      Object.assign(popups[0], { innerWidth: 640, innerHeight: 480 });
      tick();

      expect(dock.findWindow('w1')).toMatchObject({ x: -300, y: 90, width: 640, height: 480, popout: true });
      expect(changes).toHaveBeenCalledTimes(2);

      tick();
      expect(changes).toHaveBeenCalledTimes(2);
    });

    it('lo que apunta mientras la ventana no para es un solo gesto, y lo siguiente, otro', () => {
      const { dock, popups, tick } = setup();
      /** @type {(number | undefined)[]} */
      const gestures = [];
      dock.onDidLayoutChange((change) => gestures.push(change.gesture));
      tick();

      Object.assign(popups[0], { screenX: -300 });
      tick();
      Object.assign(popups[0], { screenX: -200 });
      tick();
      // Se queda quieta.
      tick();
      Object.assign(popups[0], { screenX: -100 });
      tick();

      expect(gestures).toHaveLength(3);
      expect(gestures[0]).toEqual(expect.any(Number));
      expect(gestures[1]).toBe(gestures[0]);
      expect(gestures[2]).not.toBe(gestures[0]);
    });

    it('lo que el navegador hace con las medidas que se le piden no cuenta: solo lo que cambia después', () => {
      const { dock, popups, tick } = setup();
      // No cabía donde se pidió, y el navegador la ha puesto en otro sitio.
      Object.assign(popups[0], { screenX: 286, screenY: 129, innerWidth: 480 });

      tick();
      tick();

      expect(dock.findWindow('w1')).toMatchObject({ x: 1200, y: 150, width: 500, height: 400 });

      Object.assign(popups[0], { screenY: 140 });
      tick();

      expect(dock.findWindow('w1')).toMatchObject({ x: 286, y: 140, width: 480, height: 400 });
    });

    it('mover la ventana del layout con el API no se deshace', () => {
      const { dock, tick } = setup();
      tick();

      dock.updateWindow('w1', { x: 40, y: 50 });
      tick();

      expect(dock.findWindow('w1')).toMatchObject({ x: 40, y: 50 });
    });

    it('`updateWindow` mueve la ventana del navegador y le cambia el tamaño', () => {
      const { dock, popups, tick } = setup();
      tick();

      dock.updateWindow('w1', { x: 40, y: 50 });

      expect(popups[0].moveTo).toHaveBeenCalledExactlyOnceWith(40, 50);
      expect(popups[0].resizeTo).not.toHaveBeenCalled();

      dock.updateWindow('w1', { width: 640, height: 480 });

      // `resizeTo` pide el tamaño con los bordes de la ventana.
      expect(popups[0].resizeTo).toHaveBeenCalledExactlyOnceWith(640 + CHROME.width, 480 + CHROME.height);
      expect(popups[0].moveTo).toHaveBeenCalledTimes(1);
      expect([popups[0].innerWidth, popups[0].innerHeight]).toEqual([640, 480]);
    });

    it('lo que el navegador hace con lo que se le pide no se apunta, como al abrirla', () => {
      const { dock, popups, tick } = setup();
      tick();
      // No la deja salir de la pantalla.
      popups[0].moveTo = vi.fn(() => {
        Object.assign(popups[0], { screenX: 0, screenY: 0 });
      });
      const changes = vi.fn();

      dock.updateWindow('w1', { x: -5000, y: -5000 });
      dock.onDidLayoutChange(changes);
      tick();
      tick();

      expect(dock.findWindow('w1')).toMatchObject({ x: -5000, y: -5000 });
      expect(changes).not.toHaveBeenCalled();
      expect(popups[0].moveTo).toHaveBeenCalledTimes(1);
    });

    it('lo que apunta porque la mueve el usuario no se le pide de vuelta', () => {
      const { popups, tick } = setup();
      tick();

      Object.assign(popups[0], { screenX: -300, innerWidth: 640 });
      tick();

      expect(popups[0].moveTo).not.toHaveBeenCalled();
      expect(popups[0].resizeTo).not.toHaveBeenCalled();
    });

    it('si el navegador no deja moverla, el layout se queda como se pidió', () => {
      const { dock, popups, tick, onError } = setup();
      tick();
      popups[0].moveTo = vi.fn(() => {
        throw new Error('No se puede');
      });

      dock.updateWindow('w1', { x: 40 });
      tick();

      expect(dock.findWindow('w1')?.x).toBe(40);
      expect(onError).not.toHaveBeenCalled();
    });

    it('un cambio que no toca las medidas no mueve nada', () => {
      const { dock, popups } = setup();

      dock.updatePanel('plano', { title: 'Planta baja' });
      dock.setActiveGroup('izq');

      expect(popups[0].moveTo).not.toHaveBeenCalled();
      expect(popups[0].resizeTo).not.toHaveBeenCalled();
    });

    it('minimizada o tapada, no apunta nada: sus medidas no dicen dónde está', () => {
      const { dock, popups, tick } = setup();
      const changes = vi.fn();
      dock.onDidLayoutChange(changes);
      tick();

      Object.assign(popups[0], { screenX: -32000, screenY: -32000 });
      Object.assign(popups[0].document, { hidden: true });
      tick();

      expect(dock.findWindow('w1')).toMatchObject({ x: 1200, y: 150 });

      // Y al volver a verse está donde estaba.
      Object.assign(popups[0], { screenX: 1200, screenY: 150 });
      Object.assign(popups[0].document, { hidden: false });
      tick();

      expect(changes).not.toHaveBeenCalled();
    });

    it('tampoco mientras aún no tiene tamaño', () => {
      const { dock, popups, tick } = setup();
      Object.assign(popups[0], { innerWidth: 0, innerHeight: 0 });
      tick();

      // Las primeras medidas de verdad son las que el navegador le dio.
      Object.assign(popups[0], { innerWidth: 480, innerHeight: 360 });
      tick();

      expect(dock.findWindow('w1')).toMatchObject({ width: 500, height: 400 });

      Object.assign(popups[0], { innerWidth: 0, innerHeight: 360 });
      tick();
      Object.assign(popups[0], { innerWidth: 480, innerHeight: 0 });
      tick();

      expect(dock.findWindow('w1')).toMatchObject({ width: 500, height: 400 });
    });

    it('solo mira mientras hay alguna abierta', () => {
      const { dock, polling } = setup({ layout: layoutWith() });
      expect(polling()).toBe(false);

      dock.movePanel('lista', { position: 'window', popout: true });
      dock.movePanel('camara', { position: 'window', popout: true });
      const [first, second] = dock.windows.map((item) => item.id);
      expect(view.setInterval).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 500);

      dock.updateWindow(first, { popout: false });
      expect(polling()).toBe(true);

      dock.updateWindow(second, { popout: false });
      expect(polling()).toBe(false);
    });
  });

  describe('si el navegador no deja abrirla', () => {
    /**
     * Espía los gestos de la página. Lo que devuelve dice cuántos escucha el
     * plugin en ese momento: los dos mientras espera, y ninguno después.
     */
    const spyGestures = () => {
      const added = vi.spyOn(document, 'addEventListener');
      const removed = vi.spyOn(document, 'removeEventListener');
      return () => {
        const [, retry] = added.mock.calls.find(([type, , capture]) => type === 'keyup' && capture === true) ?? [];
        /** @param {typeof added.mock.calls} calls */
        const count = (calls) => calls.filter(([, listener, capture]) => listener === retry && capture === true).length;
        return count(added.mock.calls) - count(removed.mock.calls);
      };
    };

    it('espera flotando en el dock al siguiente gesto del usuario', () => {
      let allowed = false;
      const { dock, open, popups, inside } = setup({ allow: () => allowed });

      expect(open).toHaveBeenCalledTimes(1);
      expect(popups).toEqual([]);
      expect(find(dock, '.dock-window')).toBeDefined();
      expect(dock.findWindow('w1')?.popout).toBe(true);

      allowed = true;
      pointer(document.body, 'pointerup');

      expect(open).toHaveBeenCalledTimes(2);
      expect(inside('.dock-tab-title').textContent).toBe('Panel plano');
      expect(dock.element.querySelector('.dock-window')).toBeNull();
      // Ya no espera a nada.
      pointer(document.body, 'pointerup');
      document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
      expect(open).toHaveBeenCalledTimes(2);
    });

    it('mientras espera, su marco lo dice y `onBlocked` avisa, una vez', () => {
      let allowed = false;
      const onBlocked = vi.fn();
      const { dock } = setup({ allow: () => allowed, popout: { onBlocked } });

      expect(find(dock, '.dock-window').classList.contains('dock-window-blocked')).toBe(true);
      expect(onBlocked).toHaveBeenCalledExactlyOnceWith(dock.findWindow('w1'));

      // Otra ventana que flota sin más no lleva la marca.
      dock.movePanel('lista', { position: 'window' });
      const marked = [...dock.element.querySelectorAll('.dock-window')].map((frame) =>
        frame.classList.contains('dock-window-blocked'),
      );
      expect(marked).toEqual([true, false]);
      expect(onBlocked).toHaveBeenCalledTimes(1);

      allowed = true;
      pointer(document.body, 'pointerup');
      expect(dock.element.querySelector('.dock-window-blocked')).toBeNull();
    });

    it('la que al final se queda en el dock pierde la marca', () => {
      const { dock } = setup({ allow: () => false });

      pointer(document.body, 'pointerup');

      expect(find(dock, '.dock-window').classList.contains('dock-window-blocked')).toBe(false);
    });

    it('si `onBlocked` falla, avisa a `onError` y la ventana sigue esperando', () => {
      const failure = new Error('Sin aviso');
      const { dock, onError } = setup({
        allow: () => false,
        popout: {
          onBlocked: () => {
            throw failure;
          },
        },
      });

      expect(onError).toHaveBeenCalledExactlyOnceWith(failure);
      expect(dock.findWindow('w1')?.popout).toBe(true);
    });

    it('mientras espera, los cambios del layout no lo intentan otra vez', () => {
      const { dock, open } = setup({ allow: () => false });

      dock.movePanel('lista', { groupId: 'der' });
      dock.updateWindow('w1', { x: 40 });

      expect(open).toHaveBeenCalledTimes(1);
    });

    it('solo escucha los gestos de la página mientras espera', () => {
      const heard = spyGestures();
      let allowed = false;
      setup({ allow: () => allowed });
      expect(heard()).toBe(2);

      allowed = true;
      pointer(document.body, 'pointerup');

      expect(heard()).toBe(0);
    });

    it('al desmontar el dock deja de esperar', () => {
      const heard = spyGestures();
      let allowed = false;
      const { dock, open } = setup({ allow: () => allowed });
      expect(heard()).toBe(2);

      dock.dispose();
      expect(heard()).toBe(0);

      allowed = true;
      pointer(document.body, 'pointerup');
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('también le vale una tecla', () => {
      let allowed = false;
      const { open, popups } = setup({ allow: () => allowed });

      allowed = true;
      document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));

      expect(open).toHaveBeenCalledTimes(2);
      expect(popups).toHaveLength(1);
    });

    it('si ni con un gesto, deja de ser popout y flota en el centro del dock', () => {
      const { dock, open } = setup({ allow: () => false });

      pointer(document.body, 'pointerup');

      expect(open).toHaveBeenCalledTimes(2);
      expect(dock.findWindow('w1')).toMatchObject({ x: 150, y: 100, width: 500, height: 400 });
      expect(dock.findWindow('w1')?.popout).toBeUndefined();

      pointer(document.body, 'pointerup');
      expect(open).toHaveBeenCalledTimes(2);
    });

    it('abre una por gesto: las demás esperan al siguiente', () => {
      // Como el navegador: abrir una ventana gasta el gesto.
      const activation = { isActive: false };
      Object.defineProperty(view.navigator, 'userActivation', { configurable: true, value: activation });
      const allow = () => {
        const { isActive } = activation;
        activation.isActive = false;
        return isActive;
      };
      const { dock, popups } = setup({
        allow,
        layout: layoutWith(W1(), windowOf('w2', 'otra', 'visor', [50, 60, 300, 200])),
      });
      expect(popups).toHaveLength(0);

      activation.isActive = true;
      pointer(document.body, 'pointerup');

      expect(popups).toHaveLength(1);
      expect(dock.windows.map((item) => item.popout)).toEqual([true, true]);

      activation.isActive = true;
      pointer(document.body, 'pointerup');

      expect(popups).toHaveLength(2);
      expect(popups.map((popup) => popup.document.querySelector('.dock-tab-title')?.textContent)).toEqual([
        'Panel plano',
        'Panel visor',
      ]);
    });

    it('un gesto que para el navegador no cuenta no gasta el intento', () => {
      const activation = { isActive: false };
      Object.defineProperty(view.navigator, 'userActivation', { configurable: true, value: activation });
      const { dock, open } = setup({ allow: () => activation.isActive });

      document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));

      expect(open).toHaveBeenCalledTimes(1);
      expect(dock.findWindow('w1')?.popout).toBe(true);

      activation.isActive = true;
      pointer(document.body, 'pointerup');

      expect(open).toHaveBeenCalledTimes(2);
    });

    it('la que deja de ser popout mientras espera ya no se abre', () => {
      let allowed = false;
      const { dock, open } = setup({ allow: () => allowed });

      dock.updateWindow('w1', { popout: false });
      allowed = true;
      pointer(document.body, 'pointerup');

      expect(open).toHaveBeenCalledTimes(1);
    });

    it('si `window.open` falla, es como si no la dejara abrir', () => {
      const { dock, open } = setup({
        allow: () => {
          throw new Error('bloqueada');
        },
      });

      expect(open).toHaveBeenCalledTimes(1);
      expect(find(dock, '.dock-window')).toBeDefined();
    });
  });

  describe('soltar fuera de todas las ventanas', () => {
    it('una pestaña sale a una popout donde está el puntero, con el tamaño que tenía su grupo', () => {
      const { dock, asked, inside } = setup({ layout: layoutWith() });

      dragAway(tab(dock, 'lista'));

      expect(sketch(dock.model.state)).toBe('H[(mapa*) (camara*)] w2^{>(lista*)}');
      // El puntero queda sobre su cabecera.
      expect(asked()).toEqual([{ popup: true, left: 3000 - 60, top: 700 - 16, width: 300, height: 600 }]);
      expect(inside('.dock-tab-title').textContent).toBe('Lista');
    });

    it('mientras se arrastra no hay sitio que enseñar', () => {
      const { dock } = setup({ layout: layoutWith() });

      pointer(tab(dock, 'lista'), 'pointerdown', { clientX: 20, clientY: 10 });
      pointer(document.body, 'pointermove', { ...AWAY, buttons: 1 });

      expect(find(dock, '.dock-drop-overlay').hidden).toBe(true);
    });

    it('lo que aún no está pintado sale con el tamaño de las opciones', () => {
      const { dock, asked } = setup({ layout: layoutWith(), popout: { width: 640, height: 360 } });
      const handle = document.body.appendChild(document.createElement('button'));
      handle.addEventListener('pointerdown', (event) => {
        dock.startDrag(event, { panel: { id: 'nuevo', component: 'texto', title: 'Nuevo' } });
      });

      dragAway(handle);

      expect(asked()).toEqual([{ popup: true, left: 2940, top: 684, width: 640, height: 360 }]);
      expect(sketch(dock.model.state)).toBe('H[(mapa* lista) (camara*)] w2^{>(nuevo*)}');
    });

    it('y, sin opciones, con 600 × 400', () => {
      const { dock, asked } = setup({ layout: layoutWith() });
      const handle = document.body.appendChild(document.createElement('button'));
      handle.addEventListener('pointerdown', (event) => {
        dock.startDrag(event, { panel: { id: 'nuevo', component: 'texto', title: 'Nuevo' } });
      });

      dragAway(handle);

      expect(asked()).toEqual([{ popup: true, left: 2940, top: 684, width: 600, height: 400 }]);
    });

    it('el grupo entero de una ventana que flota se la lleva consigo, con su tamaño', () => {
      const { dock, asked } = setup({
        layout: layoutWith(windowOf('w1', 'fuera', 'plano', [100, 50, 400, 300], false)),
        plugins: [floating(), popout()],
      });

      // Con el plugin de las flotantes, su cabecera arrastra el grupo con Mayús.
      dragAway(find(dock, '.dock-window .dock-tabs'), { shiftKey: true });

      expect(dock.windows).toHaveLength(1);
      expect(dock.findWindow('w1')).toMatchObject({ x: 2940, y: 684, width: 400, height: 300, popout: true });
      expect(asked()).toEqual([{ popup: true, left: 2940, top: 684, width: 400, height: 300 }]);
    });

    it('la única pestaña de un grupo que es toda su ventana también se la lleva', () => {
      // No cabe en el dock: se pinta más pequeña de lo que es.
      const { dock } = setup({ layout: layoutWith(windowOf('w1', 'fuera', 'plano', [100, 50, 1000, 900], false)) });

      dragAway(tab(dock, 'plano'));

      expect(dock.windows).toHaveLength(1);
      expect(dock.findWindow('w1')).toMatchObject({ x: 2940, y: 684, width: 1000, height: 900, popout: true });
    });

    it('el único panel de un grupo que no es toda su ventana sale a otra, con el tamaño del grupo', () => {
      const { dock, asked } = setup({
        layout: layoutWith({
          id: 'w1',
          x: 100,
          y: 50,
          width: 400,
          height: 300,
          root: {
            type: 'branch',
            orientation: 'horizontal',
            children: [
              { type: 'group', id: 'fuera', panels: [{ id: 'plano', component: 'texto', title: 'Panel plano' }] },
              { type: 'group', id: 'otra', panels: [{ id: 'visor', component: 'texto', title: 'Panel visor' }] },
            ],
          },
        }),
      });

      dragAway(tab(dock, 'visor'));

      expect(sketch(dock.model.state)).toBe('H[(mapa* lista) (camara*)] w1{(plano*)} w2^{>(visor*)}');
      expect(asked()).toEqual([{ popup: true, left: 2940, top: 684, width: 200, height: 300 }]);
    });

    it('una pestaña de un grupo que tiene más no se lleva la ventana: sale a otra', () => {
      const { dock } = setup({ layout: layoutWith(windowOf('w1', 'fuera', 'plano', [100, 50, 400, 300], false)) });
      dock.movePanel('lista', { groupId: 'fuera' });

      dragAway(tab(dock, 'lista'));

      expect(sketch(dock.model.state)).toBe('H[(mapa*) (camara*)] w1{(plano*)} w2^{>(lista*)}');
    });

    it('dentro del dock no propone nada: lo que se suelta se acopla como siempre', () => {
      const { dock, open } = setup({ layout: layoutWith() });

      pointer(tab(dock, 'lista'), 'pointerdown', { clientX: 20, clientY: 10 });
      pointer(document.body, 'pointermove', { clientX: 550, clientY: 300, buttons: 1 });
      pointer(document.body, 'pointerup', { clientX: 550, clientY: 300 });

      expect(sketch(dock.model.state)).toBe('H[(mapa*) >(camara lista*)]');
      expect(open).not.toHaveBeenCalled();
    });

    it('al desmontar el dock deja de proponerlo', () => {
      const { dock, open } = setup({ layout: layoutWith() });
      const handle = tab(dock, 'lista');

      dock.dispose();

      expect(() => dragAway(handle)).not.toThrow();
      expect(open).not.toHaveBeenCalled();
    });

    it('lo que ya es todo lo que hay en una popout abierta no se suelta fuera: se queda donde está', () => {
      const { dock, open, inside } = setup();
      const changes = vi.fn();
      dock.onDidLayoutChange(changes);

      dragAway(inside('.dock-tab[data-panel-id="plano"]'));
      dragAway(inside('.dock-tabs'));

      expect(changes.mock.calls.map(([change]) => change.command.type)).not.toContain('movePanel');
      expect(changes.mock.calls.map(([change]) => change.command.type)).not.toContain('moveGroup');
      expect(dock.findWindow('w1')).toMatchObject({ x: 1200, y: 150, popout: true });
      expect(open).toHaveBeenCalledTimes(1);
    });

    it('una pestaña de una popout que tiene más sale a otra', () => {
      const { dock, asked, inside } = setup();
      dock.movePanel('lista', { groupId: 'fuera' });

      dragAway(inside('.dock-tab[data-panel-id="lista"]'));

      expect(sketch(dock.model.state)).toBe('H[(mapa*) (camara*)] w1^{(plano*)} w2^{>(lista*)}');
      expect(asked()[1]).toEqual({ popup: true, left: 2940, top: 684, width: 500, height: 400 });
    });

    it('`canDrop` puede negarse', () => {
      const canDrop = vi.fn(() => false);
      const { dock, open } = setup({ layout: layoutWith(), canDrop });

      dragAway(tab(dock, 'lista'));

      expect(canDrop).toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
      expect(dock.windows).toEqual([]);
    });
  });

  describe('con `bare`', () => {
    it('la que es un solo panel lleva la clase que oculta la cabecera de su grupo', () => {
      const { inside } = setup({ popout: { bare: true } });

      expect(inside('.dock-root').classList.contains('dock-popout-bare')).toBe(true);
    });

    it('con más de un panel, o más de un grupo, la cabecera vuelve', () => {
      const { dock, inside } = setup({ popout: { bare: true } });

      dock.movePanel('lista', { groupId: 'fuera' });
      expect(inside('.dock-root').classList.contains('dock-popout-bare')).toBe(false);

      dock.movePanel('lista', { groupId: 'izq' });
      expect(inside('.dock-root').classList.contains('dock-popout-bare')).toBe(true);

      dock.movePanel('lista', { groupId: 'fuera', position: 'right' });
      expect(inside('.dock-root').classList.contains('dock-popout-bare')).toBe(false);
    });

    it('sin la opción, la cabecera se queda', () => {
      const { inside } = setup();

      expect(inside('.dock-root').classList.contains('dock-popout-bare')).toBe(false);
    });
  });

  describe('instalación', () => {
    it('sin el plugin, una ventana popout flota sobre el dock como las demás', () => {
      const { dock, open } = setup({ popout: null });

      expect(open).not.toHaveBeenCalled();
      expect(find(dock, '.dock-window')).toBeDefined();
    });

    it('se instala igual con `use`, y abre las que ya hay', () => {
      const { dock, open, inside } = setup({ popout: null });

      expect(dock.use(popout())).toBe(dock);

      expect(open).toHaveBeenCalledTimes(1);
      expect(inside('.dock-tab-title').textContent).toBe('Panel plano');
    });

    it('en un documento sin ventana no hace nada', () => {
      const browser = fakeBrowser();
      const other = document.implementation.createHTMLDocument('sin ventana');
      const container = other.body.appendChild(other.createElement('div'));

      const dock = createDock(container, {
        layout: layoutWith(W1()),
        components: { texto: () => ({ element: other.createElement('div') }) },
        plugins: [popout()],
      });
      docks.push(dock);

      expect(browser.open).not.toHaveBeenCalled();
      expect(dock.element.querySelector('.dock-window')).not.toBeNull();
    });
  });
});
