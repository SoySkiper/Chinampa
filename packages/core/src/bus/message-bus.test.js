import { describe, expect, it, vi } from 'vitest';
import { BusError, MessageBus } from './message-bus.js';

/**
 * @typedef {{ lat: number, lng: number }} Point
 *
 * @typedef {{
 *   'map:moved': Point,
 *   'map:ready': undefined,
 * }} AppEvents
 *
 * @typedef {{
 *   'map:pick': (options?: { near: Point }) => Point,
 *   'geocode:reverse': (point: Point) => string,
 * }} AppRequests
 */

/** @returns {MessageBus<AppEvents, AppRequests>} */
function createBus() {
  return new MessageBus();
}

/** Espera a que se resuelvan las promesas ya encoladas. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('MessageBus: avisos', () => {
  it('entrega el payload a quienes escuchan el tema', () => {
    const listener = vi.fn();
    const bus = createBus();
    bus.on('map:moved', listener);

    bus.emit('map:moved', { lat: 1, lng: 2 });

    expect(listener).toHaveBeenCalledWith({ lat: 1, lng: 2 });
  });

  it('no entrega avisos de otros temas', () => {
    const listener = vi.fn();
    const bus = createBus();
    bus.on('map:moved', listener);

    bus.emit('map:ready');

    expect(listener).not.toHaveBeenCalled();
  });

  it('emitir sin nadie escuchando no hace nada', () => {
    const bus = createBus();

    expect(() => bus.emit('map:ready')).not.toThrow();
  });

  it('una suscripción retirada deja de recibir', () => {
    const listener = vi.fn();
    const bus = createBus();
    const subscription = bus.on('map:moved', listener);

    subscription.dispose();
    bus.emit('map:moved', { lat: 1, lng: 2 });

    expect(listener).not.toHaveBeenCalled();
  });

  it('un listener que lanza no interrumpe a los demás', () => {
    const error = new Error('fallo');
    const onListenerError = vi.fn();
    const next = vi.fn();
    /** @type {MessageBus<AppEvents, AppRequests>} */
    const bus = new MessageBus({ onListenerError });
    bus.on('map:ready', () => {
      throw error;
    });
    bus.on('map:ready', next);

    bus.emit('map:ready');

    expect(next).toHaveBeenCalled();
    expect(onListenerError).toHaveBeenCalledWith(error);
  });
});

describe('MessageBus: peticiones', () => {
  it('devuelve el resultado del handler', async () => {
    const bus = createBus();
    bus.handle('geocode:reverse', (point) => `Calle ${point.lat}, ${point.lng}`);

    await expect(bus.request('geocode:reverse', { lat: 1, lng: 2 })).resolves.toBe('Calle 1, 2');
  });

  it('espera a un handler asíncrono', async () => {
    const bus = createBus();
    bus.handle('geocode:reverse', async () => 'Calle Mayor 1');

    await expect(bus.request('geocode:reverse', { lat: 1, lng: 2 })).resolves.toBe('Calle Mayor 1');
  });

  it('flujo de pick: el formulario espera hasta que el mapa elige un punto', async () => {
    const bus = createBus();
    /** @type {(point: Point) => void} */
    let userClicksOn = () => {};
    // Panel del mapa: entra en modo pick y responde cuando el usuario hace clic.
    bus.handle('map:pick', () => new Promise((resolve) => (userClicksOn = resolve)));
    const onPicked = vi.fn();

    // Panel del formulario: pide el punto para rellenar la dirección.
    const request = bus.request('map:pick').then(onPicked);
    await flush();
    expect(onPicked).not.toHaveBeenCalled();

    userClicksOn({ lat: 40.4, lng: -3.7 });
    await request;

    expect(onPicked).toHaveBeenCalledWith({ lat: 40.4, lng: -3.7 });
  });

  it('rechaza con no-handler si nadie atiende el tema', async () => {
    const bus = createBus();

    await expect(bus.request('map:pick')).rejects.toMatchObject({
      name: 'BusError',
      code: 'no-handler',
    });
  });

  it('rechaza con el error del handler, lance o devuelva una promesa rechazada', async () => {
    const error = new Error('sin cobertura');
    const bus = createBus();
    const sync = bus.handle('geocode:reverse', () => {
      throw error;
    });

    await expect(bus.request('geocode:reverse', { lat: 1, lng: 2 })).rejects.toBe(error);

    sync.dispose();
    bus.handle('geocode:reverse', () => Promise.reject(error));

    await expect(bus.request('geocode:reverse', { lat: 1, lng: 2 })).rejects.toBe(error);
  });

  it('no admite dos handlers para el mismo tema', () => {
    const bus = createBus();
    bus.handle('map:pick', () => ({ lat: 0, lng: 0 }));

    expect(() => bus.handle('map:pick', () => ({ lat: 1, lng: 1 }))).toThrow(BusError);
  });

  it('tras retirar un handler se puede registrar otro', async () => {
    const bus = createBus();
    bus.handle('map:pick', () => ({ lat: 0, lng: 0 })).dispose();
    bus.handle('map:pick', () => ({ lat: 1, lng: 1 }));

    await expect(bus.request('map:pick')).resolves.toEqual({ lat: 1, lng: 1 });
  });

  it('cancelar con signal rechaza la petición y avisa al handler', async () => {
    const bus = createBus();
    /** @type {{ signal?: AbortSignal }} */
    const seen = {};
    bus.handle('map:pick', (_options, { signal }) => {
      seen.signal = signal;
      return new Promise(() => {});
    });
    const controller = new AbortController();
    const request = bus.request('map:pick', undefined, { signal: controller.signal });

    controller.abort();

    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen.signal?.aborted).toBe(true);
  });

  it('con un signal ya abortado no llega a llamar al handler', async () => {
    const handler = vi.fn(() => ({ lat: 0, lng: 0 }));
    const bus = createBus();
    bus.handle('map:pick', handler);

    const request = bus.request('map:pick', undefined, { signal: AbortSignal.abort() });

    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('retirar el handler rechaza sus peticiones en curso con handler-removed', async () => {
    const bus = createBus();
    /** @type {{ signal?: AbortSignal }} */
    const seen = {};
    const registration = bus.handle('map:pick', (_options, { signal }) => {
      seen.signal = signal;
      return new Promise(() => {});
    });
    const request = bus.request('map:pick');

    registration.dispose();

    await expect(request).rejects.toMatchObject({ code: 'handler-removed' });
    expect(seen.signal?.aborted).toBe(true);
  });

  it('una respuesta que llega tras cancelar se ignora', async () => {
    const bus = createBus();
    /** @type {(point: Point) => void} */
    let respond = () => {};
    bus.handle('map:pick', () => new Promise((resolve) => (respond = resolve)));
    const controller = new AbortController();
    const request = bus.request('map:pick', undefined, { signal: controller.signal });

    controller.abort();
    respond({ lat: 1, lng: 1 });

    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('MessageBus: dispose', () => {
  it('rechaza con disposed las peticiones en curso', async () => {
    const bus = createBus();
    bus.handle('map:pick', () => new Promise(() => {}));
    const request = bus.request('map:pick');

    bus.dispose();

    await expect(request).rejects.toMatchObject({ code: 'disposed' });
  });

  it('después no entrega avisos ni registra nada', async () => {
    const listener = vi.fn();
    const bus = createBus();
    bus.on('map:ready', listener);

    bus.dispose();
    bus.dispose();
    bus.on('map:ready', listener);
    bus.handle('map:pick', () => ({ lat: 0, lng: 0 }));
    bus.emit('map:ready');

    expect(listener).not.toHaveBeenCalled();
    await expect(bus.request('map:pick')).rejects.toMatchObject({ code: 'disposed' });
  });
});

describe('MessageBus: tipos', () => {
  it('tsc rechaza temas y payloads que no encajan con los mapas', () => {
    const bus = createBus();
    bus.handle('map:pick', () => ({ lat: 0, lng: 0 }));
    bus.handle('geocode:reverse', () => 'Calle Mayor 1');

    // @ts-expect-error El tema no existe en AppEvents.
    bus.emit('map:cerrado');
    // @ts-expect-error A `map:moved` le falta el payload.
    bus.emit('map:moved');
    // @ts-expect-error El payload de `map:moved` es un Point.
    bus.emit('map:moved', 'aquí');
    // @ts-expect-error A `geocode:reverse` le falta el payload.
    bus.request('geocode:reverse').catch(() => {});

    bus.dispose();
    // @ts-expect-error El resultado de `map:pick` es un Point, no un string.
    bus.handle('map:pick', () => 'aquí');

    expect(true).toBe(true);
  });
});
