import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDock, getWindowOf } from '../index.js';
import { sketch } from '../model/testing.js';
import { keyboard } from './keyboard.js';

/** @typedef {import('../index.js').Dock} Dock */
/** @typedef {import('../index.js').DockOptions} DockOptions */
/** @typedef {import('../index.js').GroupInput} GroupInput */
/** @typedef {import('../index.js').LayoutInput} LayoutInput */
/** @typedef {import('../index.js').PanelContext} PanelContext */
/** @typedef {import('../index.js').PluginContext} PluginContext */
/** @typedef {import('./keyboard.js').KeyboardOptions} KeyboardOptions */

/** Docks creados en el test en curso. @type {Dock[]} */
const docks = [];

afterEach(() => {
  for (const dock of docks.splice(0)) dock.dispose();
  document.body.replaceChildren();
});

/**
 * @param {string} id
 * @param {string[]} panels
 * @param {string} [header]
 * @returns {GroupInput}
 */
const group = (id, panels, header) => ({
  type: 'group',
  id,
  header,
  panels: panels.map((panelId) => ({ id: panelId, component: 'texto', title: panelId })),
});

/**
 * `H[(mapa* lista eventos) V[(camara*) (plano*)]]`. En 800 × 600, `izq` mide
 * 300 de ancho y `arriba`, 400 de alto.
 *
 * @param {boolean} [floating] Con `true`, flota encima la ventana `w1`, de
 *   400 × 300 en (100, 50), con el grupo `flota` y el panel `nota`.
 * @returns {LayoutInput}
 */
const layout = (floating = false) => ({
  version: 1,
  root: {
    type: 'branch',
    id: 'root',
    orientation: 'horizontal',
    children: [
      group('izq', ['mapa', 'lista', 'eventos']),
      {
        type: 'branch',
        id: 'col',
        orientation: 'vertical',
        children: [group('arriba', ['camara']), group('abajo', ['plano'])],
        sizes: [400, 200],
      },
    ],
    sizes: [300, 500],
  },
  windows: floating ? [{ id: 'w1', x: 100, y: 50, width: 400, height: 300, root: group('flota', ['nota']) }] : [],
});

/**
 * Dos grupos sin cabecera, de los que intercambian en lugar de apilar:
 * `H[(a*) (b*)]`.
 *
 * @returns {LayoutInput}
 */
const mosaic = () => ({
  version: 1,
  root: {
    type: 'branch',
    orientation: 'horizontal',
    children: [group('g1', ['a'], 'none'), group('g2', ['b'], 'none')],
  },
});

/**
 * Dock de 800 × 600 con el plugin instalado.
 *
 * @param {DockOptions & { keyboard?: KeyboardOptions }} [options] `keyboard`
 *   son las opciones del plugin.
 */
function setup({ keyboard: pluginOptions, ...options } = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const dock = createDock(container, {
    layout: layout(),
    plugins: [keyboard(pluginOptions)],
    ...options,
    components: {
      texto: () => ({ element: document.createElement('div') }),
      // Contenido con un campo de texto dentro.
      campo: () => {
        const element = document.createElement('div');
        element.appendChild(document.createElement('input'));
        return { element };
      },
      ...options.components,
    },
  });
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
 * @param {Dock} dock
 * @param {string} panelId
 */
const tab = (dock, panelId) => find(dock, `.dock-tab[data-panel-id="${panelId}"]`);

/**
 * Envoltorio del contenido de un panel.
 *
 * @param {Dock} dock
 * @param {string} panelId
 */
const content = (dock, panelId) => find(dock, `.dock-panel[data-panel-id="${panelId}"]`);

/**
 * Pulsa una combinación, como `Ctrl+Shift+ArrowRight`, con el foco en `target`.
 *
 * @param {HTMLElement} target
 * @param {string} combo
 */
function press(target, combo) {
  const parts = combo.split('+');
  const key = parts.pop();
  target.focus();
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ctrlKey: parts.includes('Ctrl'),
    altKey: parts.includes('Alt'),
    shiftKey: parts.includes('Shift'),
    metaKey: parts.includes('Meta'),
  });
  target.dispatchEvent(event);
  return event;
}

/** @param {Dock} dock */
const draw = (dock) => sketch(dock.model.state);

/** Id del grupo en el que está un panel. */
const groupOf = (/** @type {Dock} */ dock, /** @type {string} */ panelId) => dock.findPanel(panelId)?.group.id;

describe('keyboard: foco entre grupos', () => {
  it('F6 lleva el foco a la pestaña a la vista del grupo siguiente', () => {
    const { dock } = setup();

    const event = press(tab(dock, 'mapa'), 'F6');

    expect(dock.activeGroup?.id).toBe('arriba');
    expect(document.activeElement).toBe(tab(dock, 'camara'));
    // Sin esto, el navegador se llevaría el foco a su barra.
    expect(event.defaultPrevented).toBe(true);
  });

  it('recorre los grupos en el orden en que se leen y, del último, vuelve al primero', () => {
    const { dock } = setup();
    /** @type {(string | undefined)[]} */
    const visited = [];

    press(tab(dock, 'mapa'), 'F6');
    visited.push(dock.activeGroup?.id);
    press(tab(dock, 'camara'), 'F6');
    visited.push(dock.activeGroup?.id);
    press(tab(dock, 'plano'), 'F6');
    visited.push(dock.activeGroup?.id);

    expect(visited).toEqual(['arriba', 'abajo', 'izq']);
    expect(document.activeElement).toBe(tab(dock, 'mapa'));
  });

  it('Mayús+F6 va al anterior y, del primero, al último', () => {
    const { dock } = setup();

    press(tab(dock, 'mapa'), 'Shift+F6');
    expect(document.activeElement).toBe(tab(dock, 'plano'));

    press(tab(dock, 'plano'), 'Shift+F6');
    expect(document.activeElement).toBe(tab(dock, 'camara'));
  });

  it('después de los grupos del layout van los de las ventanas', () => {
    const { dock } = setup({ layout: layout(true) });

    press(tab(dock, 'plano'), 'F6');

    expect(dock.activeGroup?.id).toBe('flota');
    expect(document.activeElement).toBe(tab(dock, 'nota'));

    press(tab(dock, 'nota'), 'F6');

    expect(document.activeElement).toBe(tab(dock, 'mapa'));
  });

  it('funciona con el foco dentro del contenido de un panel', () => {
    const { dock } = setup();
    dock.updatePanel('mapa', { component: 'campo' });
    const input = find(dock, '.dock-panel[data-panel-id="mapa"] input');

    const event = press(input, 'F6');

    expect(document.activeElement).toBe(tab(dock, 'camara'));
    expect(event.defaultPrevented).toBe(true);
  });

  it('en un grupo sin pestañas, el foco va al contenido de su panel', () => {
    const { dock } = setup({ layout: mosaic() });

    press(content(dock, 'a'), 'F6');

    expect(dock.activeGroup?.id).toBe('g2');
    expect(document.activeElement).toBe(content(dock, 'b'));
  });

  it('con un grupo maximizado, lo devuelve a su sitio para enseñar el siguiente', () => {
    const { dock } = setup();
    dock.maximizeGroup('izq');

    press(tab(dock, 'mapa'), 'F6');

    expect(dock.maximizedGroup).toBeUndefined();
    expect(document.activeElement).toBe(tab(dock, 'camara'));
  });

  it('con un solo grupo, el foco va a su pestaña', () => {
    const { dock } = setup({ layout: { version: 1, root: group('g', ['a', 'b']) } });
    dock.updatePanel('a', { component: 'campo' });

    press(find(dock, '.dock-panel[data-panel-id="a"] input'), 'F6');

    expect(document.activeElement).toBe(tab(dock, 'a'));
  });

  it('en un dock vacío no hace nada', () => {
    const { dock } = setup({ layout: undefined });
    dock.element.tabIndex = -1;

    expect(press(dock.element, 'F6').defaultPrevented).toBe(false);
  });

  it('no atiende las teclas que otro ya ha atendido', () => {
    const { dock } = setup();
    tab(dock, 'mapa').addEventListener('keydown', (event) => event.preventDefault());

    press(tab(dock, 'mapa'), 'F6');

    expect(dock.activeGroup?.id).toBe('izq');
  });

  it('las teclas de un dock que está dentro de un panel son de ese dock', () => {
    /** @type {Dock | undefined} */
    let inner;
    const { dock } = setup({
      components: {
        texto: () => {
          const element = document.createElement('div');
          if (!inner) {
            inner = createDock(element, { layout: { version: 1, root: group('dentro', ['interior']) } });
            docks.push(inner);
          }
          return { element };
        },
      },
    });
    if (!inner) throw new Error('No se ha creado el dock de dentro');
    const before = dock.activeGroup?.id;

    const event = press(tab(inner, 'interior'), 'F6');

    // El de dentro no tiene el plugin: nadie atiende la tecla.
    expect(event.defaultPrevented).toBe(false);
    expect(dock.activeGroup?.id).toBe(before);
  });
});

describe('keyboard: con otro dock dentro de un panel', () => {
  it('la pestaña de ese dock no cuenta, aunque sea de un panel que se llama igual', () => {
    const { dock } = setup({ layout: mosaic() });
    // Dentro de `a`, lo que pinta otro dock: una pestaña de su panel `b`.
    const nested = content(dock, 'a').appendChild(document.createElement('div'));
    nested.className = 'dock-root';
    nested.innerHTML = '<div class="dock-group-header"><button data-panel-id="b"></button></div>';

    press(content(dock, 'a'), 'F6');

    // El grupo de `b` no tiene pestañas: el foco va a su contenido.
    expect(document.activeElement).toBe(content(dock, 'b'));
  });
});

describe('keyboard: de la pestaña al contenido', () => {
  it('Tab pasa de la pestaña al contenido de su grupo', () => {
    const { dock } = setup();

    const event = press(tab(dock, 'mapa'), 'Tab');

    expect(document.activeElement).toBe(content(dock, 'mapa'));
    expect(event.defaultPrevented).toBe(true);
  });

  it('desde una pestaña que no está a la vista, va al contenido que sí lo está', () => {
    const { dock } = setup();

    press(tab(dock, 'lista'), 'Tab');

    expect(document.activeElement).toBe(content(dock, 'mapa'));
  });

  it('Mayús+Tab vuelve del contenido a su pestaña', () => {
    const { dock } = setup();

    const event = press(content(dock, 'camara'), 'Shift+Tab');

    expect(document.activeElement).toBe(tab(dock, 'camara'));
    expect(event.defaultPrevented).toBe(true);
  });

  it('dentro del contenido, Tab y Mayús+Tab son del navegador', () => {
    const { dock } = setup();
    dock.updatePanel('mapa', { component: 'campo' });
    const input = find(dock, '.dock-panel[data-panel-id="mapa"] input');

    expect(press(input, 'Tab').defaultPrevented).toBe(false);
    expect(press(input, 'Shift+Tab').defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(input);
  });

  it('desde el contenido, Tab es del navegador', () => {
    const { dock } = setup();

    expect(press(content(dock, 'mapa'), 'Tab').defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(content(dock, 'mapa'));
  });

  it('sin pestaña a la que volver, Mayús+Tab es del navegador', () => {
    const { dock } = setup({ layout: mosaic() });

    expect(press(content(dock, 'a'), 'Shift+Tab').defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(content(dock, 'a'));
  });
});

describe('keyboard: mover un panel', () => {
  it('Mayús+flecha lo mueve dentro de su tira de pestañas', () => {
    const { dock } = setup();

    const event = press(tab(dock, 'mapa'), 'Shift+ArrowRight');

    expect(draw(dock)).toBe('H[>(lista mapa* eventos) V[(camara*) (plano*)]]');
    expect(document.activeElement).toBe(tab(dock, 'mapa'));
    expect(event.defaultPrevented).toBe(true);

    press(tab(dock, 'mapa'), 'Shift+ArrowLeft');

    expect(draw(dock)).toBe('H[>(mapa* lista eventos) V[(camara*) (plano*)]]');
  });

  it('desde el final de la tira pasa al grupo vecino, por el extremo por el que llega', () => {
    const { dock } = setup();

    press(tab(dock, 'eventos'), 'Shift+ArrowRight');

    // De los dos grupos de la derecha, el que más linda con el suyo.
    expect(draw(dock)).toBe('H[(mapa* lista) V[>(eventos* camara) (plano*)]]');
    expect(document.activeElement).toBe(tab(dock, 'eventos'));
    expect(groupOf(dock, 'eventos')).toBe('arriba');
  });

  it('hacia la izquierda entra por el final de la tira del vecino', () => {
    const { dock } = setup();

    press(tab(dock, 'camara'), 'Shift+ArrowLeft');

    expect(draw(dock)).toBe('H[>(mapa lista eventos camara*) (plano*)]');
    expect(document.activeElement).toBe(tab(dock, 'camara'));
  });

  it('hacia abajo pasa al grupo de ese lado, al final de su tira', () => {
    const { dock } = setup();

    press(tab(dock, 'camara'), 'Shift+ArrowDown');

    expect(draw(dock)).toBe('H[(mapa* lista eventos) >(plano camara*)]');
  });

  it('hacia arriba, igual', () => {
    const { dock } = setup();

    press(tab(dock, 'plano'), 'Shift+ArrowUp');

    expect(draw(dock)).toBe('H[(mapa* lista eventos) >(camara plano*)]');
  });

  it('sin vecino por ese lado, sale a un hueco nuevo', () => {
    const { dock } = setup();

    press(tab(dock, 'mapa'), 'Shift+ArrowLeft');
    expect(draw(dock)).toBe('H[>(mapa*) (lista* eventos) V[(camara*) (plano*)]]');

    press(tab(dock, 'lista'), 'Shift+ArrowUp');
    expect(draw(dock)).toBe('H[(mapa*) V[>(lista*) (eventos*)] V[(camara*) (plano*)]]');
    expect(document.activeElement).toBe(tab(dock, 'lista'));
  });

  it('si es el único panel de su grupo y no hay vecino, no hace nada', () => {
    const { dock } = setup();

    const event = press(tab(dock, 'camara'), 'Shift+ArrowUp');

    expect(draw(dock)).toBe('H[(mapa* lista eventos) V[>(camara*) (plano*)]]');
    expect(event.defaultPrevented).toBe(false);
  });

  it('con un grupo que intercambia en lugar de apilar, cambia de sitio con él', () => {
    const { dock } = setup({ layout: mosaic() });

    press(content(dock, 'a'), 'Shift+ArrowRight');

    expect(draw(dock)).toBe('H[(b*) >(a*)]');
    expect(document.activeElement).toBe(content(dock, 'a'));

    press(content(dock, 'a'), 'Shift+ArrowLeft');

    expect(draw(dock)).toBe('H[>(a*) (b*)]');
  });

  it('dentro de una ventana, los vecinos son los de esa ventana', () => {
    const { dock } = setup({ layout: layout(true) });

    // `flota` está encima de `izq` y de `arriba`, pero no son sus vecinos.
    const event = press(tab(dock, 'nota'), 'Shift+ArrowRight');

    expect(draw(dock)).toBe('H[(mapa* lista eventos) V[(camara*) (plano*)]] w1{>(nota*)}');
    expect(event.defaultPrevented).toBe(false);
  });

  it('donde se escribe de derecha a izquierda, la tira se recorre al revés', () => {
    const { dock } = setup();
    dock.element.style.setProperty('direction', 'rtl');

    press(tab(dock, 'mapa'), 'Shift+ArrowLeft');

    expect(draw(dock)).toBe('H[>(lista mapa* eventos) V[(camara*) (plano*)]]');
  });

  it('respeta `canDrop`', () => {
    const canDrop = vi.fn(() => false);
    const { dock } = setup({ canDrop });

    const event = press(tab(dock, 'eventos'), 'Shift+ArrowRight');

    expect(canDrop).toHaveBeenCalledWith({
      source: { panelId: 'eventos' },
      command: { type: 'movePanel', panelId: 'eventos', target: { groupId: 'arriba', index: 0 } },
    });
    expect(draw(dock)).toBe('H[>(mapa* lista eventos) V[(camara*) (plano*)]]');
    expect(event.defaultPrevented).toBe(false);
  });

  it('con `dragAndDrop` en false no mueve nada', () => {
    const { dock } = setup({ dragAndDrop: false });

    const event = press(tab(dock, 'mapa'), 'Shift+ArrowRight');

    expect(draw(dock)).toBe('H[>(mapa* lista eventos) V[(camara*) (plano*)]]');
    expect(event.defaultPrevented).toBe(false);
  });

  it('dentro del contenido de un panel, esas teclas son del contenido', () => {
    const { dock } = setup();
    dock.updatePanel('mapa', { component: 'campo' });
    const input = find(dock, '.dock-panel[data-panel-id="mapa"] input');

    const event = press(input, 'Shift+ArrowRight');

    expect(draw(dock)).toBe('H[>(mapa* lista eventos) V[(camara*) (plano*)]]');
    expect(event.defaultPrevented).toBe(false);
  });

  it('con el foco en el contenido, sobre su envoltorio, mueve ese panel', () => {
    const { dock } = setup();

    press(content(dock, 'camara'), 'Shift+ArrowDown');

    expect(draw(dock)).toBe('H[(mapa* lista eventos) >(plano camara*)]');
  });

  describe('en una cabecera propia', () => {
    const custom = () =>
      setup({
        layout: {
          version: 1,
          root: {
            type: 'branch',
            orientation: 'horizontal',
            children: [group('izq', ['mapa', 'lista']), group('der', ['camara'], 'barra')],
          },
        },
        headers: {
          barra: () => {
            const element = document.createElement('div');
            element.append(document.createElement('button'), document.createElement('input'));
            return { element };
          },
        },
      });

    it('desde un botón, mueve el panel que el grupo tiene a la vista', () => {
      const { dock } = custom();

      press(find(dock, '[data-header="barra"] button'), 'Shift+ArrowLeft');

      expect(draw(dock)).toBe('>(mapa lista camara*)');
      expect(document.activeElement).toBe(tab(dock, 'camara'));
    });

    it('desde un campo de texto, las teclas son del campo', () => {
      const { dock } = custom();

      const event = press(find(dock, '[data-header="barra"] input'), 'Shift+ArrowLeft');

      expect(groupOf(dock, 'camara')).toBe('der');
      expect(event.defaultPrevented).toBe(false);
    });
  });
});

describe('keyboard: sacar un panel a un hueco nuevo', () => {
  it('Ctrl+Mayús+flecha lo saca a ese lado de su grupo, aunque haya vecino', () => {
    const { dock } = setup();

    const event = press(tab(dock, 'lista'), 'Ctrl+Shift+ArrowRight');

    expect(draw(dock)).toBe('H[(mapa* eventos) >(lista*) V[(camara*) (plano*)]]');
    expect(document.activeElement).toBe(tab(dock, 'lista'));
    expect(event.defaultPrevented).toBe(true);
  });

  it('vale para los cuatro lados', () => {
    const { dock } = setup();

    press(tab(dock, 'lista'), 'Ctrl+Shift+ArrowDown');

    expect(draw(dock)).toBe('H[V[(mapa* eventos) >(lista*)] V[(camara*) (plano*)]]');
  });

  it('si es el único panel de su grupo, no hace nada', () => {
    const { dock } = setup();

    const event = press(tab(dock, 'camara'), 'Ctrl+Shift+ArrowLeft');

    expect(draw(dock)).toBe('H[(mapa* lista eventos) V[>(camara*) (plano*)]]');
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('keyboard: maximizar', () => {
  it('Mayús+Enter maximiza el grupo de la pestaña, y otra vez lo devuelve a su sitio', () => {
    const { dock } = setup();

    const event = press(tab(dock, 'camara'), 'Shift+Enter');

    expect(draw(dock)).toBe('H[(mapa* lista eventos) V[>>(camara*) (plano*)]]');
    expect(document.activeElement).toBe(tab(dock, 'camara'));
    expect(event.defaultPrevented).toBe(true);

    press(tab(dock, 'camara'), 'Shift+Enter');

    expect(draw(dock)).toBe('H[(mapa* lista eventos) V[>(camara*) (plano*)]]');
  });

  it('el panel de la pestaña con el foco es el que queda a la vista', () => {
    const { dock } = setup();

    press(tab(dock, 'lista'), 'Shift+Enter');

    expect(draw(dock)).toBe('H[>>(mapa lista* eventos) V[(camara*) (plano*)]]');
  });

  it('Escape devuelve a su sitio el grupo maximizado', () => {
    const { dock } = setup();
    dock.maximizeGroup('izq');

    const event = press(tab(dock, 'mapa'), 'Escape');

    expect(dock.maximizedGroup).toBeUndefined();
    expect(event.defaultPrevented).toBe(true);
  });

  it('sin nada maximizado, Escape no es suyo', () => {
    const { dock } = setup();

    expect(press(tab(dock, 'mapa'), 'Escape').defaultPrevented).toBe(false);
  });

  it('dentro del contenido de un panel, Escape es del contenido', () => {
    const { dock } = setup();
    dock.updatePanel('mapa', { component: 'campo' });
    dock.maximizeGroup('izq');

    const event = press(find(dock, '.dock-panel[data-panel-id="mapa"] input'), 'Escape');

    expect(dock.maximizedGroup?.id).toBe('izq');
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('keyboard: ventanas', () => {
  it('Alt+Enter saca el panel a una ventana, y el foco va con él', () => {
    const { dock } = setup();

    const event = press(tab(dock, 'lista'), 'Alt+Enter');

    expect(dock.windows).toHaveLength(1);
    expect(getWindowOf(dock.model.state, groupOf(dock, 'lista') ?? '')).toBe(dock.windows[0]);
    expect(dock.findGroup('izq')?.panels.map((panel) => panel.id)).toEqual(['mapa', 'eventos']);
    expect(document.activeElement).toBe(tab(dock, 'lista'));
    expect(event.defaultPrevented).toBe(true);
  });

  it('desde una ventana, lo devuelve al layout, a su derecha', () => {
    const { dock } = setup({ layout: layout(true) });

    press(tab(dock, 'nota'), 'Alt+Enter');

    expect(draw(dock)).toBe('H[(mapa* lista eventos) V[(camara*) (plano*)] >(nota*)]');
    expect(document.activeElement).toBe(tab(dock, 'nota'));
  });

  it('con el layout principal vacío, la ventana pasa a ser el layout', () => {
    const { dock } = setup({ layout: { version: 1, windows: layout(true).windows } });

    press(tab(dock, 'nota'), 'Alt+Enter');

    expect(draw(dock)).toBe('>(nota*)');
  });

  it('Alt+flecha mueve la ventana del panel, sin sacarla del dock', () => {
    const { dock } = setup({ layout: layout(true) });
    const position = () => [dock.windows[0].x, dock.windows[0].y];

    const event = press(tab(dock, 'nota'), 'Alt+ArrowRight');
    expect(position()).toEqual([116, 50]);
    expect(event.defaultPrevented).toBe(true);

    press(tab(dock, 'nota'), 'Alt+ArrowDown');
    expect(position()).toEqual([116, 66]);

    for (let times = 0; times < 5; times++) press(tab(dock, 'nota'), 'Alt+ArrowUp');
    expect(position()).toEqual([116, 0]);

    for (let times = 0; times < 30; times++) press(tab(dock, 'nota'), 'Alt+ArrowRight');
    expect(position()).toEqual([400, 0]);
  });

  it('Alt+Mayús+flecha le cambia el tamaño, entre el mínimo de sus grupos y el borde del dock', () => {
    const { dock } = setup({ layout: layout(true) });
    const size = () => [dock.windows[0].width, dock.windows[0].height];

    const event = press(tab(dock, 'nota'), 'Alt+Shift+ArrowRight');
    expect(size()).toEqual([416, 300]);
    expect(event.defaultPrevented).toBe(true);

    press(tab(dock, 'nota'), 'Alt+Shift+ArrowUp');
    expect(size()).toEqual([416, 284]);

    for (let times = 0; times < 30; times++) press(tab(dock, 'nota'), 'Alt+Shift+ArrowLeft');
    for (let times = 0; times < 30; times++) press(tab(dock, 'nota'), 'Alt+Shift+ArrowUp');
    // Los mínimos de un grupo, por defecto.
    expect(size()).toEqual([100, 80]);

    for (let times = 0; times < 60; times++) press(tab(dock, 'nota'), 'Alt+Shift+ArrowRight');
    for (let times = 0; times < 60; times++) press(tab(dock, 'nota'), 'Alt+Shift+ArrowDown');
    expect(size()).toEqual([700, 550]);
    expect([dock.windows[0].x, dock.windows[0].y]).toEqual([100, 50]);
  });

  it('un panel que no está en una ventana no tiene ventana que mover', () => {
    const { dock } = setup({ layout: layout(true) });

    expect(press(tab(dock, 'mapa'), 'Alt+ArrowRight').defaultPrevented).toBe(false);
    expect(press(tab(dock, 'mapa'), 'Alt+Shift+ArrowRight').defaultPrevented).toBe(false);
    expect(dock.windows[0]).toMatchObject({ x: 100, y: 50, width: 400, height: 300 });
  });

  it('con el dock bloqueado no cambia de tamaño, pero se mueve', () => {
    const { dock } = setup({ layout: layout(true), locked: true });

    expect(press(tab(dock, 'nota'), 'Alt+Shift+ArrowRight').defaultPrevented).toBe(false);
    expect(dock.windows[0].width).toBe(400);

    press(tab(dock, 'nota'), 'Alt+ArrowRight');
    expect(dock.windows[0].x).toBe(116);
  });

  it('con `dragAndDrop` en false no se mueve, pero cambia de tamaño', () => {
    const { dock } = setup({ layout: layout(true), dragAndDrop: false });

    expect(press(tab(dock, 'nota'), 'Alt+ArrowRight').defaultPrevented).toBe(false);
    expect(dock.windows[0].x).toBe(100);

    press(tab(dock, 'nota'), 'Alt+Shift+ArrowRight');
    expect(dock.windows[0].width).toBe(416);
  });

  it('la que tiene el grupo maximizado ni se mueve ni cambia de tamaño', () => {
    const { dock } = setup({ layout: layout(true) });
    dock.maximizeGroup('flota');

    expect(press(tab(dock, 'nota'), 'Alt+ArrowRight').defaultPrevented).toBe(false);
    expect(press(tab(dock, 'nota'), 'Alt+Shift+ArrowRight').defaultPrevented).toBe(false);
    expect(dock.windows[0]).toMatchObject({ x: 100, y: 50, width: 400, height: 300 });
  });
});

describe('keyboard: en una ventana que se pinta fuera del dock', () => {
  /**
   * El dock de siempre, con la ventana `w1` (el grupo `flota` y el panel
   * `nota`) pintada por otro plugin en una raíz propia.
   *
   * @param {DockOptions & { another?: boolean }} [options] Con `another`, esa
   *   raíz está en otra ventana del navegador.
   */
  function setupHosted({ another = false, ...options } = {}) {
    /** @type {PluginContext | undefined} */
    let received;
    const result = setup({
      layout: layout(true),
      ...options,
      plugins: [keyboard(), (context) => void (received = context)],
    });
    if (!received) throw new Error('El plugin no ha recibido su contexto');

    const frame = another ? document.body.appendChild(document.createElement('iframe')) : null;
    const doc = frame?.contentDocument ?? document;
    const view = /** @type {Window} */ (doc.defaultView);
    // jsdom no sabe poner delante una ventana.
    const raise = vi.spyOn(view, 'focus').mockImplementation(() => {});

    const host = doc.body.appendChild(doc.createElement('div'));
    const hosted = received.hostWindow('w1', host);
    hosted.layout(500, 400);

    /** @param {string} selector */
    const inside = (selector) => {
      const element = hosted.element.querySelector(selector);
      if (!element) throw new Error(`No hay ningún elemento "${selector}" en la ventana`);
      return /** @type {HTMLElement} */ (element);
    };
    return { ...result, hosted, inside, doc, raise };
  }

  const NOTE_TAB = '.dock-tab[data-panel-id="nota"]';
  const NOTE_CONTENT = '.dock-panels > .dock-panel[data-panel-id="nota"]';

  it('los atajos valen dentro de ella', () => {
    const { dock, inside } = setupHosted();

    const event = press(inside(NOTE_TAB), 'Shift+Enter');

    expect(dock.maximizedGroup?.id).toBe('flota');
    expect(event.defaultPrevented).toBe(true);
  });

  it('F6 pasa por sus grupos, y el foco entra en ella', () => {
    const { dock, inside } = setupHosted();

    press(tab(dock, 'plano'), 'F6');

    expect(dock.activeGroup?.id).toBe('flota');
    expect(document.activeElement).toBe(inside(NOTE_TAB));

    press(inside(NOTE_TAB), 'F6');

    expect(document.activeElement).toBe(tab(dock, 'mapa'));
  });

  it('Tab pasa de su pestaña a su contenido, y Mayús+Tab vuelve', () => {
    const { inside } = setupHosted();

    press(inside(NOTE_TAB), 'Tab');
    expect(document.activeElement).toBe(inside(NOTE_CONTENT));

    press(inside(NOTE_CONTENT), 'Shift+Tab');
    expect(document.activeElement).toBe(inside(NOTE_TAB));
  });

  it('Mayús+flecha recorre su tira de pestañas', () => {
    const { dock, inside } = setupHosted();
    dock.movePanel('lista', { groupId: 'flota' });

    press(inside('.dock-tab[data-panel-id="lista"]'), 'Shift+ArrowLeft');

    expect(dock.findGroup('flota')?.panels.map((panel) => panel.id)).toEqual(['lista', 'nota']);
    expect(document.activeElement).toBe(inside('.dock-tab[data-panel-id="lista"]'));
  });

  it('donde se escribe de derecha a izquierda, la recorre al revés', () => {
    const { dock, inside, hosted } = setupHosted();
    dock.movePanel('lista', { groupId: 'flota' });
    // Solo esa raíz: la dirección es la de donde está el foco.
    hosted.element.style.direction = 'rtl';

    press(inside(NOTE_TAB), 'Shift+ArrowLeft');

    expect(dock.findGroup('flota')?.panels.map((panel) => panel.id)).toEqual(['lista', 'nota']);
  });

  it('ni se mueve ni cambia de tamaño con el teclado: eso es cosa del sistema', () => {
    const { dock, inside } = setupHosted();

    const moved = press(inside(NOTE_TAB), 'Alt+ArrowRight');
    const resized = press(inside(NOTE_TAB), 'Alt+Shift+ArrowRight');

    expect(dock.findWindow('w1')).toMatchObject({ x: 100, y: 50, width: 400, height: 300 });
    expect(moved.defaultPrevented).toBe(false);
    expect(resized.defaultPrevented).toBe(false);
  });

  it('Alt+Enter devuelve el panel al layout, y el foco va con él', () => {
    const { dock, inside } = setupHosted();

    press(inside(NOTE_TAB), 'Alt+Enter');

    expect(draw(dock)).toBe('H[(mapa* lista eventos) V[(camara*) (plano*)] >(nota*)]');
    expect(document.activeElement).toBe(tab(dock, 'nota'));
  });

  it('las teclas de un dock que está dentro de uno de sus paneles no son suyas', () => {
    const { inside } = setupHosted();
    const nested = inside(NOTE_CONTENT).appendChild(document.createElement('div'));
    nested.className = 'dock-root';
    const inner = nested.appendChild(document.createElement('button'));
    inner.className = 'dock-group-header';

    const event = press(inner, 'F6');

    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(inner);
  });

  it('cuando deja de pintarse fuera, su raíz deja de escuchar', () => {
    const { hosted } = setupHosted();
    const remove = vi.spyOn(hosted.element, 'removeEventListener');

    hosted.dispose();

    expect(remove).toHaveBeenCalledWith('keydown', expect.any(Function));
  });

  describe('en otra ventana del navegador', () => {
    it('F6 lleva el foco a su pestaña y le pide a esa ventana que pase delante', () => {
      const { dock, inside, doc, raise } = setupHosted({ another: true });

      press(tab(dock, 'plano'), 'F6');

      expect(doc.activeElement).toBe(inside(NOTE_TAB));
      expect(raise).toHaveBeenCalledTimes(1);
    });

    it('con el foco ya en ella, no se lo vuelve a pedir', () => {
      const { inside, doc, raise } = setupHosted({ another: true });

      press(inside(NOTE_TAB), 'Tab');

      expect(doc.activeElement).toBe(inside(NOTE_CONTENT));
      expect(raise).not.toHaveBeenCalled();
    });

    it('de vuelta al dock, se lo pide a la ventana del dock', () => {
      const { dock, inside } = setupHosted({ another: true });
      const raise = vi.spyOn(window, 'focus').mockImplementation(() => {});
      // jsdom da siempre por enfocado su documento principal.
      vi.spyOn(document, 'hasFocus').mockReturnValue(false);

      press(inside(NOTE_TAB), 'F6');

      expect(document.activeElement).toBe(tab(dock, 'mapa'));
      expect(raise).toHaveBeenCalledTimes(1);
    });
  });
});

describe('keyboard: opciones', () => {
  it('`keys` cambia un atajo y deja los demás como están', () => {
    const { dock } = setup({ keyboard: { keys: { focusNext: 'Ctrl+Alt+n' } } });

    expect(press(tab(dock, 'mapa'), 'F6').defaultPrevented).toBe(false);
    expect(dock.activeGroup?.id).toBe('izq');

    press(tab(dock, 'mapa'), 'Ctrl+Alt+n');
    expect(dock.activeGroup?.id).toBe('arriba');

    press(tab(dock, 'camara'), 'Shift+F6');
    expect(dock.activeGroup?.id).toBe('izq');
  });

  it('una letra es la misma tecla con Mayús y sin ella', () => {
    const { dock } = setup({ keyboard: { keys: { focusNext: 'Shift+n' } } });

    press(tab(dock, 'mapa'), 'Shift+N');

    expect(dock.activeGroup?.id).toBe('arriba');
  });

  it('los modificadores se pueden escribir en cualquier orden', () => {
    const { dock } = setup({ keyboard: { keys: { split: 'Shift+Ctrl' } } });

    press(tab(dock, 'lista'), 'Ctrl+Shift+ArrowRight');

    expect(draw(dock)).toBe('H[(mapa* eventos) >(lista*) V[(camara*) (plano*)]]');
  });

  it('los atajos con flecha cambian de modificadores', () => {
    const { dock } = setup({ keyboard: { keys: { move: 'Ctrl+Alt' } } });

    expect(press(tab(dock, 'mapa'), 'Shift+ArrowRight').defaultPrevented).toBe(false);
    press(tab(dock, 'mapa'), 'Ctrl+Alt+ArrowRight');

    expect(draw(dock)).toBe('H[>(lista mapa* eventos) V[(camara*) (plano*)]]');
  });

  it('con `null`, el atajo no existe', () => {
    const { dock } = setup({ keyboard: { keys: { move: null, content: null } } });

    expect(press(tab(dock, 'mapa'), 'Shift+ArrowRight').defaultPrevented).toBe(false);
    expect(press(tab(dock, 'mapa'), 'Tab').defaultPrevented).toBe(false);
    expect(draw(dock)).toBe('H[>(mapa* lista eventos) V[(camara*) (plano*)]]');
  });

  it('las flechas sin modificador siguen siendo de la tira de pestañas', () => {
    const { dock } = setup();

    press(tab(dock, 'mapa'), 'ArrowRight');

    expect(document.activeElement).toBe(tab(dock, 'lista'));
    expect(draw(dock)).toBe('H[>(mapa* lista eventos) V[(camara*) (plano*)]]');
  });

  it('al retirarlo deja de atender las teclas', () => {
    /** @type {PluginContext | undefined} */
    let context;
    const { dock } = setup({ plugins: [(received) => void (context = received)] });
    if (!context) throw new Error('El plugin no ha recibido su contexto');
    const installed = keyboard()(context);
    press(tab(dock, 'mapa'), 'F6');
    expect(dock.activeGroup?.id).toBe('arriba');

    installed?.dispose();

    expect(press(tab(dock, 'camara'), 'F6').defaultPrevented).toBe(false);
    expect(dock.activeGroup?.id).toBe('arriba');
  });
});
