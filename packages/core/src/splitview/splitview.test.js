import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Splitview } from './splitview.js';

/** @typedef {import('./splitview.js').SplitviewView} SplitviewView */

beforeAll(() => {
  // jsdom no implementa la captura de puntero.
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
});

afterEach(() => {
  document.body.replaceChildren();
});

function createContainer(doc = document) {
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  return container;
}

/** @param {Pick<SplitviewView, 'minimumSize' | 'maximumSize'>} [limits] */
function createView(limits = {}) {
  return { element: document.createElement('div'), layout: vi.fn(), ...limits };
}

/**
 * Splitview ya ajustado a un contenedor de `total` píxeles, con vistas de los tamaños dados.
 *
 * @param {number[]} sizes
 * @param {{ total?: number, orientation?: 'horizontal' | 'vertical', limits?: Pick<SplitviewView, 'minimumSize' | 'maximumSize'> }} [options]
 */
function createSplitview(sizes, options = {}) {
  const splitview = new Splitview(createContainer(), { orientation: options.orientation });
  const views = sizes.map((size) => {
    const view = createView(options.limits);
    splitview.addView(view, { size });
    return view;
  });
  splitview.layout(options.total ?? sizes.reduce((total, size) => total + size, 0), 400);
  return { splitview, views, sashes: sashesOf(splitview) };
}

/** @param {SplitviewView} view */
const paneOf = (view) => /** @type {HTMLElement} */ (view.element.parentElement);

/** @param {Splitview} splitview */
const sashesOf = (splitview) =>
  /** @type {HTMLElement[]} */ ([...splitview.element.querySelectorAll(':scope > .dock-sash')]);

/**
 * @param {HTMLElement} target
 * @param {string} type
 * @param {PointerEventInit} [init]
 */
function pointer(target, type, init = {}) {
  target.dispatchEvent(new PointerEvent(type, { pointerId: 1, button: 0, bubbles: true, cancelable: true, ...init }));
}

/**
 * Arrastra un sash desde `from` hasta `to` en el eje X y suelta.
 *
 * @param {HTMLElement} sash
 * @param {number} from
 * @param {number} to
 */
function dragX(sash, from, to) {
  pointer(sash, 'pointerdown', { clientX: from });
  pointer(sash, 'pointermove', { clientX: to });
  pointer(sash, 'pointerup', { clientX: to });
}

describe('Splitview: estructura', () => {
  it('crea su elemento dentro del contenedor con la clase de su orientación', () => {
    const container = createContainer();

    const splitview = new Splitview(container, { orientation: 'vertical' });

    expect(splitview.element.parentElement).toBe(container);
    expect(splitview.element.className).toBe('dock-splitview dock-splitview-vertical');
    expect(splitview.orientation).toBe('vertical');
  });

  it('es horizontal por defecto', () => {
    const splitview = new Splitview(createContainer());

    expect(splitview.orientation).toBe('horizontal');
  });

  it('crea sus elementos en el documento del contenedor, no en el global', () => {
    const otherDocument = document.implementation.createHTMLDocument('popout');
    const splitview = new Splitview(createContainer(otherDocument));
    const view = { element: otherDocument.createElement('div') };

    splitview.addView(view);
    splitview.addView({ element: otherDocument.createElement('div') });

    expect(splitview.element.ownerDocument).toBe(otherDocument);
    expect(paneOf(view).ownerDocument).toBe(otherDocument);
    expect(sashesOf(splitview)[0].ownerDocument).toBe(otherDocument);
  });

  it('envuelve cada vista en un pane y pone un sash entre cada par', () => {
    const { splitview, views, sashes } = createSplitview([100, 100, 100]);

    expect(splitview.length).toBe(3);
    expect(views.map((view) => paneOf(view).className)).toEqual(['dock-pane', 'dock-pane', 'dock-pane']);
    expect(sashes).toHaveLength(2);
    expect(sashes[0].getAttribute('role')).toBe('separator');
    expect(sashes[0].getAttribute('aria-orientation')).toBe('vertical');
  });
});

describe('Splitview: layout', () => {
  it('coloca las vistas y los sashes una tras otra', () => {
    const { views, sashes } = createSplitview([200, 300, 100]);

    expect(views.map((view) => [paneOf(view).style.left, paneOf(view).style.width])).toEqual([
      ['0px', '200px'],
      ['200px', '300px'],
      ['500px', '100px'],
    ]);
    expect(sashes.map((sash) => sash.style.left)).toEqual(['200px', '500px']);
  });

  it('en vertical usa top y height', () => {
    const { views, sashes } = createSplitview([200, 300], { orientation: 'vertical' });

    expect([paneOf(views[1]).style.top, paneOf(views[1]).style.height]).toEqual(['200px', '300px']);
    expect(sashes[0].style.top).toBe('200px');
    expect(sashes[0].getAttribute('aria-orientation')).toBe('horizontal');
  });

  it('los tamaños dados antes del primer layout actúan como proporciones', () => {
    const { splitview } = createSplitview([100, 300], { total: 800 });

    expect(splitview.getSizes()).toEqual([200, 600]);
  });

  it('al cambiar el tamaño del contenedor mantiene las proporciones', () => {
    const { splitview } = createSplitview([200, 600]);

    splitview.layout(400, 400);

    expect(splitview.getSizes()).toEqual([100, 300]);
  });

  it('respeta los mínimos al encoger el contenedor', () => {
    const splitview = new Splitview(createContainer());
    splitview.addView(createView({ minimumSize: 150 }), { size: 200 });
    splitview.addView(createView(), { size: 600 });
    splitview.layout(800, 400);

    splitview.layout(400, 400);

    expect(splitview.getSizes()).toEqual([150, 250]);
  });

  it('lee los límites de la vista en cada cálculo', () => {
    const view = createView({ minimumSize: 0 });
    const splitview = new Splitview(createContainer());
    splitview.addView(view, { size: 100 });
    splitview.addView(createView(), { size: 100 });
    splitview.layout(200, 400);

    view.minimumSize = 160;
    splitview.layout(200, 400);

    expect(splitview.getSizes()).toEqual([160, 40]);
  });

  it('avisa a cada vista de su tamaño y del tamaño ortogonal', () => {
    const { views } = createSplitview([200, 300]);

    expect(views[0].layout).toHaveBeenLastCalledWith(200, 400);
    expect(views[1].layout).toHaveBeenLastCalledWith(300, 400);
  });

  it('solo avisa a las vistas cuyo tamaño cambia', () => {
    const { splitview, views, sashes } = createSplitview([100, 100, 100]);
    views.forEach((view) => view.layout.mockClear());

    splitview.layout(300, 400);
    dragX(sashes[0], 100, 130);

    expect(views[0].layout).toHaveBeenCalledTimes(1);
    expect(views[1].layout).toHaveBeenCalledTimes(1);
    expect(views[2].layout).not.toHaveBeenCalled();
  });
});

describe('Splitview: añadir, quitar y mover vistas', () => {
  it('sin tamaño, la vista nueva recibe una parte igual a las demás', () => {
    const splitview = new Splitview(createContainer());
    splitview.layout(600, 400);

    splitview.addView(createView());
    splitview.addView(createView());
    splitview.addView(createView());

    expect(splitview.getSizes()).toEqual([200, 200, 200]);
  });

  it('con tamaño, la vista nueva lo recibe exacto y las demás se reparten el resto', () => {
    const { splitview } = createSplitview([300, 300]);

    splitview.addView(createView(), { size: 100 });

    expect(splitview.getSizes()).toEqual([250, 250, 100]);
  });

  it('index coloca la vista nueva en esa posición', () => {
    const { splitview, views } = createSplitview([300, 300]);
    const added = createView();

    splitview.addView(added, { size: 100, index: 1 });

    expect(splitview.getSizes()).toEqual([250, 100, 250]);
    expect(paneOf(added).style.left).toBe('250px');
    expect(paneOf(views[1]).style.left).toBe('350px');
  });

  it('removeView devuelve la vista, la saca del DOM y reparte su espacio', () => {
    const { splitview, views, sashes } = createSplitview([200, 200, 200]);
    const pane = paneOf(views[1]);

    const removed = splitview.removeView(1);

    expect(removed).toBe(views[1]);
    expect(views[1].element.isConnected).toBe(false);
    expect(pane.isConnected).toBe(false);
    expect(splitview.getSizes()).toEqual([300, 300]);
    expect(sashes[1].isConnected).toBe(false);
    expect(sashesOf(splitview)).toHaveLength(1);
  });

  it('removeView y moveView lanzan RangeError con un índice que no existe', () => {
    const { splitview } = createSplitview([200, 200]);

    expect(() => splitview.removeView(2)).toThrow(RangeError);
    expect(() => splitview.moveView(0, 5)).toThrow(RangeError);
  });

  it('moveView reordena las vistas sin mover nodos del DOM', () => {
    const { splitview, views } = createSplitview([100, 200, 300]);
    const childrenBefore = [...splitview.element.children];

    splitview.moveView(0, 2);

    expect(splitview.getSizes()).toEqual([200, 300, 100]);
    expect(paneOf(views[1]).style.left).toBe('0px');
    expect(paneOf(views[2]).style.left).toBe('200px');
    expect(paneOf(views[0]).style.left).toBe('500px');
    expect([...splitview.element.children]).toEqual(childrenBefore);
  });

  it('resizeView cambia el tamaño de una vista a costa de la siguiente', () => {
    const { splitview } = createSplitview([200, 200, 200]);

    splitview.resizeView(0, 260);

    expect(splitview.getSizes()).toEqual([260, 140, 200]);
  });

  it('resizeView de la última vista toma el espacio de la anterior', () => {
    const { splitview } = createSplitview([200, 200, 200]);

    splitview.resizeView(2, 260);

    expect(splitview.getSizes()).toEqual([200, 140, 260]);
  });

  it('resizeView no pasa de los límites', () => {
    const { splitview } = createSplitview([200, 200], { limits: { minimumSize: 50 } });

    splitview.resizeView(0, 1000);

    expect(splitview.getSizes()).toEqual([350, 50]);
  });
});

describe('Splitview: arrastre de sashes', () => {
  it('arrastrar un sash cambia el tamaño de sus vecinas y lo notifica', () => {
    const { splitview, sashes } = createSplitview([200, 200]);
    const onResize = vi.fn();
    splitview.onDidUserResize(onResize);

    pointer(sashes[0], 'pointerdown', { clientX: 200 });
    pointer(sashes[0], 'pointermove', { clientX: 260 });

    expect(splitview.getSizes()).toEqual([260, 140]);
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(sashes[0].classList.contains('dock-sash-active')).toBe(true);
    expect(sashes[0].setPointerCapture).toHaveBeenCalledWith(1);
  });

  it('al soltar termina el arrastre', () => {
    const { splitview, sashes } = createSplitview([200, 200]);

    dragX(sashes[0], 200, 260);
    pointer(sashes[0], 'pointermove', { clientX: 300 });

    expect(splitview.getSizes()).toEqual([260, 140]);
    expect(sashes[0].classList.contains('dock-sash-active')).toBe(false);
  });

  it('volver al punto de partida restaura los tamaños exactos', () => {
    const { splitview, sashes } = createSplitview([200, 200, 200], { limits: { minimumSize: 50 } });

    pointer(sashes[0], 'pointerdown', { clientX: 200 });
    pointer(sashes[0], 'pointermove', { clientX: 500 });
    expect(splitview.getSizes()).toEqual([500, 50, 50]);

    pointer(sashes[0], 'pointermove', { clientX: 200 });

    expect(splitview.getSizes()).toEqual([200, 200, 200]);
  });

  it('no notifica si el movimiento no cambia ningún tamaño', () => {
    const { splitview, sashes } = createSplitview([200, 200], { limits: { minimumSize: 200 } });
    const onResize = vi.fn();
    splitview.onDidUserResize(onResize);

    dragX(sashes[0], 200, 260);

    expect(onResize).not.toHaveBeenCalled();
  });

  it('en vertical sigue el eje Y', () => {
    const { splitview, sashes } = createSplitview([200, 200], { orientation: 'vertical' });

    pointer(sashes[0], 'pointerdown', { clientX: 0, clientY: 200 });
    pointer(sashes[0], 'pointermove', { clientX: 90, clientY: 150 });

    expect(splitview.getSizes()).toEqual([150, 250]);
  });

  it('ignora los botones que no son el principal y los demás punteros', () => {
    const { splitview, sashes } = createSplitview([200, 200]);

    pointer(sashes[0], 'pointerdown', { clientX: 200, button: 2 });
    pointer(sashes[0], 'pointermove', { clientX: 260 });
    expect(splitview.getSizes()).toEqual([200, 200]);

    pointer(sashes[0], 'pointerdown', { clientX: 200 });
    pointer(sashes[0], 'pointermove', { clientX: 260, pointerId: 2 });
    expect(splitview.getSizes()).toEqual([200, 200]);
  });

  it('pointercancel termina el arrastre', () => {
    const { splitview, sashes } = createSplitview([200, 200]);

    pointer(sashes[0], 'pointerdown', { clientX: 200 });
    pointer(sashes[0], 'pointercancel');
    pointer(sashes[0], 'pointermove', { clientX: 260 });

    expect(splitview.getSizes()).toEqual([200, 200]);
  });

  it('quitar una vista durante un arrastre lo cancela', () => {
    const { splitview, sashes } = createSplitview([200, 200, 200]);

    pointer(sashes[0], 'pointerdown', { clientX: 200 });
    splitview.removeView(2);
    pointer(sashes[0], 'pointermove', { clientX: 260 });

    expect(splitview.getSizes()).toEqual([300, 300]);
  });

  it('bloqueado no se puede arrastrar y marca los sashes como deshabilitados', () => {
    const { splitview, sashes } = createSplitview([200, 200]);

    splitview.locked = true;
    dragX(sashes[0], 200, 260);

    expect(splitview.getSizes()).toEqual([200, 200]);
    expect(splitview.element.classList.contains('dock-splitview-locked')).toBe(true);
    expect(sashes[0].classList.contains('dock-sash-disabled')).toBe(true);

    splitview.locked = false;
    dragX(sashes[0], 200, 260);

    expect(splitview.getSizes()).toEqual([260, 140]);
    expect(sashes[0].classList.contains('dock-sash-disabled')).toBe(false);
  });

  it('la opción locked bloquea desde el principio', () => {
    const splitview = new Splitview(createContainer(), { locked: true });

    expect(splitview.locked).toBe(true);
    expect(splitview.element.classList.contains('dock-splitview-locked')).toBe(true);
  });

  it('deshabilita los sashes que no tienen margen para moverse', () => {
    const fixed = { minimumSize: 100, maximumSize: 100 };
    const splitview = new Splitview(createContainer());
    splitview.addView(createView(fixed), { size: 100 });
    splitview.addView(createView(fixed), { size: 100 });
    splitview.addView(createView(), { size: 100 });
    splitview.addView(createView(), { size: 100 });
    splitview.layout(400, 400);

    const disabled = sashesOf(splitview).map((sash) => sash.classList.contains('dock-sash-disabled'));

    // Los dos primeros solo tienen vistas de tamaño fijo a su izquierda.
    expect(disabled).toEqual([true, true, false]);
  });
});

describe('Splitview: dispose', () => {
  it('quita su elemento del DOM y deja de notificar', () => {
    const { splitview, sashes } = createSplitview([200, 200]);
    const onResize = vi.fn();
    splitview.onDidUserResize(onResize);

    splitview.dispose();
    dragX(sashes[0], 200, 260);

    expect(splitview.element.isConnected).toBe(false);
    expect(onResize).not.toHaveBeenCalled();
  });
});

/**
 * @param {HTMLElement} target
 * @param {string} key
 */
function keydown(target, key) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

describe('Splitview: sashes con el teclado', () => {
  it('cada sash es una parada del tabulador y dice dónde está dentro de su recorrido', () => {
    const { sashes } = createSplitview([100, 300]);

    expect(sashes[0].tabIndex).toBe(0);
    expect(sashes[0].getAttribute('aria-valuenow')).toBe('25');
  });

  it('las flechas mueven el sash un paso y lo notifican', () => {
    const { splitview, sashes } = createSplitview([200, 200]);
    const onResize = vi.fn();
    splitview.onDidUserResize(onResize);

    const event = keydown(sashes[0], 'ArrowRight');

    expect(splitview.getSizes()).toEqual([216, 184]);
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(sashes[0].getAttribute('aria-valuenow')).toBe('54');
    expect(event.defaultPrevented).toBe(true);

    keydown(sashes[0], 'ArrowLeft');

    expect(splitview.getSizes()).toEqual([200, 200]);
  });

  it('en un reparto vertical son las flechas de arriba y abajo', () => {
    const { splitview, sashes } = createSplitview([200, 200], { orientation: 'vertical' });

    keydown(sashes[0], 'ArrowRight');
    expect(splitview.getSizes()).toEqual([200, 200]);

    keydown(sashes[0], 'ArrowDown');
    expect(splitview.getSizes()).toEqual([216, 184]);
  });

  it('Inicio y Fin lo llevan a cada extremo de su recorrido', () => {
    const { splitview, sashes } = createSplitview([200, 200], { limits: { minimumSize: 50 } });

    keydown(sashes[0], 'Home');
    expect(splitview.getSizes()).toEqual([50, 350]);

    keydown(sashes[0], 'End');
    expect(splitview.getSizes()).toEqual([350, 50]);
  });

  it('cada sash mueve su frontera', () => {
    const { splitview, sashes } = createSplitview([100, 100, 100]);

    keydown(sashes[1], 'ArrowLeft');

    expect(splitview.getSizes()).toEqual([100, 84, 116]);
  });

  it('bloqueado, los sashes ni se mueven ni reciben el foco', () => {
    const { splitview, sashes } = createSplitview([200, 200]);

    splitview.locked = true;

    expect(sashes[0].hasAttribute('tabindex')).toBe(false);
    expect(keydown(sashes[0], 'ArrowRight').defaultPrevented).toBe(false);
    expect(splitview.getSizes()).toEqual([200, 200]);

    splitview.locked = false;

    expect(sashes[0].tabIndex).toBe(0);
  });

  it('los sashes que no tienen margen para moverse no reciben el foco', () => {
    const fixed = { minimumSize: 100, maximumSize: 100 };
    const splitview = new Splitview(createContainer());
    splitview.addView(createView(fixed), { size: 100 });
    splitview.addView(createView(fixed), { size: 100 });
    splitview.addView(createView(), { size: 100 });
    splitview.layout(300, 400);

    expect(sashesOf(splitview).map((sash) => sash.hasAttribute('tabindex'))).toEqual([false, false]);
  });

  it('llevan el nombre de la opción `sashLabel`', () => {
    const splitview = new Splitview(createContainer(), { sashLabel: 'Cambiar tamaño' });
    splitview.addView(createView());
    splitview.addView(createView());

    expect(sashesOf(splitview)[0].getAttribute('aria-label')).toBe('Cambiar tamaño');
  });
});
