import { afterEach, describe, expect, it } from 'vitest';
import { createDock } from './dock.js';

afterEach(() => {
  document.body.replaceChildren();
});

function createContainer(doc = document) {
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  return container;
}

describe('createDock', () => {
  it('monta el elemento raíz dentro del contenedor', () => {
    const container = createContainer();

    const dock = createDock(container);

    expect(dock.element.parentElement).toBe(container);
    expect(dock.element.className).toBe('dock-root');
  });

  it('añade las clases de `className` a la clase base', () => {
    const dock = createDock(createContainer(), { className: 'mi-tema' });

    expect(dock.element.className).toBe('dock-root mi-tema');
  });

  it('crea el elemento en el documento del contenedor, no en el global', () => {
    const otherDocument = document.implementation.createHTMLDocument('popout');

    const dock = createDock(createContainer(otherDocument));

    expect(dock.element.ownerDocument).toBe(otherDocument);
  });

  it('dispose desmonta el elemento y se puede llamar dos veces', () => {
    const container = createContainer();
    const dock = createDock(container);

    dock.dispose();
    dock.dispose();

    expect(container.childElementCount).toBe(0);
  });

  it('dispose destruye también el bus del dock', async () => {
    const dock = createDock(createContainer());

    dock.dispose();

    await expect(dock.bus.request('map:pick')).rejects.toMatchObject({ code: 'disposed' });
  });
});
