// @vitest-environment node
import { getPanels } from '@chinampa/core';
import { createElement as h } from 'react';
import { renderToString } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Dock } from './dock.js';
import { useActivePanel, useLayoutState } from './hooks.js';
import { Texto, twoGroups } from './testing.js';

// Sin jsdom: aquí no existe `document`, como en un servidor de verdad.

it('en el servidor pinta solo su contenedor: el dock se monta en el navegador', () => {
  expect(typeof document).toBe('undefined');

  const html = renderToString(
    h(Dock, { className: 'area', defaultLayout: twoGroups(), components: { texto: Texto } }),
  );

  expect(html).toBe('<div class="area"></div>');
});

it('en el servidor los hooks leen un layout vacío', () => {
  function Barra() {
    const panels = useLayoutState(getPanels, null);
    const active = useActivePanel(null);
    return h('output', null, `${panels.length} paneles, activo: ${active?.title ?? 'ninguno'}`);
  }

  expect(renderToString(h(Barra))).toBe('<output>0 paneles, activo: ninguno</output>');
});
