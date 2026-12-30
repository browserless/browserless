import assert from 'node:assert/strict';
import { BrowserQL, type Context } from '@browserless.io/browserless';

describe('BQL module names', () => {
  for (const name of [
    '',
    ' ',
    'two names',
    'two,names',
    'bad\n',
    'bad\r',
    'bad\t',
    'bad\0',
    'café',
    '東京',
  ]) {
    it(`rejects ${JSON.stringify(name)} during construction`, () => {
      assert.throws(
        () => new BrowserQL({ modules: [{ name, typeDefs: '' }] }),
        /Invalid module name.*HTTP token/,
      );
    });
  }

  it('accepts HTTP token punctuation and preserves discovery names', async () => {
    const name = "a!#$%&'*+-.^_`|~09AZ";
    const service = new BrowserQL({ modules: [{ name, typeDefs: '' }] });
    assert.deepEqual(service.capabilities, ['core', name]);
  });

  it('still rejects reserved and duplicate module names', () => {
    for (const names of [['core'], ['same', 'same']]) {
      assert.throws(
        () =>
          new BrowserQL({
            modules: names.map((name) => ({ name, typeDefs: '' })),
          }),
        /Duplicate.*module name/,
      );
    }
  });
});

describe('BQL capability names', () => {
  for (const name of ['bad\n', '東京', 'two,names', '']) {
    it(`rejects ${JSON.stringify(name)} during construction`, () => {
      assert.throws(
        () => new BrowserQL({ capabilities: [name] }),
        /Invalid capability name.*HTTP token/,
      );
    });
  }
});

it('passes pointer options and path points to the browser API', async () => {
  const calls: Record<string, unknown> = {};
  const record = (method: string) => (args: unknown) => {
    calls[method] = { ...(args as object) };
    return { x: 18, y: 31 };
  };
  const context = {
    getBrowser: async () => ({
      click: record('click'),
      hover: record('hover'),
      scroll: record('scroll'),
      drag: record('drag'),
      pointerPosition: () => ({ x: 18, y: 31 }),
    }),
  } as unknown as Context;
  const result = await new BrowserQL().execute(
    {
      query: `mutation {
    click(x: 7, y: 9, button: back, action: up, clickCount: 2, modifiers: [Control], coordinates: screenshot) { x }
    hover(x: 6, y: 10, modifiers: [Meta], coordinates: screenshot) { y }
    scroll(deltaX: -2.5, deltaY: 24, modifiers: [Alt], coordinates: screenshot) { x }
    drag(path: [{x: 4, y: 2}, {x: 18, y: 31}], button: middle, modifiers: [Shift], coordinates: screenshot) { y }
    pointerPosition { x y }
  }`,
    },
    context,
  );
  assert.equal(result.errors, undefined);
  assert.deepEqual(
    { ...(result.data?.pointerPosition as object) },
    { x: 18, y: 31 },
  );
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), {
    click: {
      x: 7,
      y: 9,
      button: 'back',
      action: 'up',
      clickCount: 2,
      modifiers: ['Control'],
      coordinates: 'screenshot',
      scroll: true,
      visible: false,
      wait: true,
    },
    hover: {
      x: 6,
      y: 10,
      modifiers: ['Meta'],
      coordinates: 'screenshot',
      scroll: true,
      visible: false,
      wait: true,
    },
    scroll: {
      deltaX: -2.5,
      deltaY: 24,
      modifiers: ['Alt'],
      coordinates: 'screenshot',
      throughPage: false,
      visible: false,
      wait: true,
    },
    drag: {
      path: [
        { x: 4, y: 2 },
        { x: 18, y: 31 },
      ],
      button: 'middle',
      modifiers: ['Shift'],
      coordinates: 'screenshot',
    },
  });
});
