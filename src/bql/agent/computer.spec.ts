import { strict as assert } from 'node:assert';
import { runComputerCalls, type Host } from './computer.js';

describe('computerAction', () => {
  function fixture() {
    const commands: [string, Record<string, unknown>][] = [];
    const host: Host = {
      async run(method, params) {
        commands.push([method, params]);
        if (method === 'screenshot') return { base64: 'fixture-png' };
        if (method === 'pointerPosition') return { x: 70, y: 55 };
        return { url: 'https://example.com' };
      },
      async followTab() {},
      async measure() {
        return { x: 0, y: 50, width: 3000, height: 1600, ratio: 2 };
      },
    };
    return { host, commands };
  }

  const xy = { x: 80, y: 40 };
  const path = [xy, { x: 120, y: 90 }];
  const claudeCases = [
    [
      'screenshot',
      {},
      'screenshot',
      {
        type: 'png',
        clip: { x: 0, y: 50, width: 800, height: 400, scale: 0.5 },
      },
    ],
    [
      'zoom',
      { region: [80, 40, 280, 140] },
      'screenshot',
      {
        type: 'png',
        clip: { x: 80, y: 90, width: 200, height: 100, scale: 2 },
      },
    ],
    [
      'left_click',
      { coordinate: [80, 40], text: 'shift' },
      'click',
      { ...xy, button: 'left', modifiers: ['Shift'] },
    ],
    [
      'right_click',
      { coordinate: [80, 40] },
      'click',
      { ...xy, button: 'right' },
    ],
    [
      'middle_click',
      { coordinate: [80, 40] },
      'click',
      { ...xy, button: 'middle' },
    ],
    [
      'double_click',
      { coordinate: [80, 40] },
      'click',
      { ...xy, clickCount: 2 },
    ],
    [
      'triple_click',
      { coordinate: [80, 40] },
      'click',
      { ...xy, clickCount: 3 },
    ],
    [
      'left_click_drag',
      { start_coordinate: [80, 40], coordinate: [120, 90], text: 'Alt' },
      'drag',
      { path, modifiers: ['Alt'] },
    ],
    ['mouse_move', { coordinate: [80, 40] }, 'hover', xy],
    ['left_mouse_down', {}, 'click', { x: 70, y: 55, action: 'down' }],
    ['left_mouse_up', {}, 'click', { x: 70, y: 55, action: 'up' }],
    ['cursor_position', {}, 'pointerPosition', {}],
    [
      'scroll',
      { scroll_direction: 'left', scroll_amount: 2 },
      'scroll',
      { deltaX: -200, deltaY: 0 },
    ],
    ['type', { text: 'sample' }, 'type', { text: 'sample', delay: [0, 0] }],
    [
      'key',
      { text: 'CTRL++', repeat: 2 },
      'pressKey',
      { keys: ['Control', '+'], repeat: 2 },
    ],
    [
      'hold_key',
      { text: 'BackSpace', duration: 1.25 },
      'pressKey',
      { keys: ['Backspace'], duration: 1250 },
    ],
    ['wait', { duration: 500 }, 'waitForTimeout', { time: 300000 }],
  ] as const;
  const openaiCases = [
    [
      'click',
      { ...xy, button: 'wheel', keys: ['ctrl'] },
      'click',
      { ...xy, button: 'middle', modifiers: ['Control'] },
    ],
    ['double_click', xy, 'click', { ...xy, clickCount: 2 }],
    ['move', xy, 'hover', xy],
    [
      'drag',
      { path: [[80, 40], path[1]], keys: ['Shift'] },
      'drag',
      { path, modifiers: ['Shift'] },
    ],
    [
      'scroll',
      { ...xy, scroll_x: -73, scroll_y: 200 },
      'scroll',
      { ...xy, deltaX: -73, deltaY: 200 },
    ],
    ['keypress', { keys: ['WIN', 'F5'] }, 'pressKey', { keys: ['Meta', 'F5'] }],
    ['type', { text: 'sample' }, 'type', { text: 'sample', delay: [0, 0] }],
    ['wait', {}, 'waitForTimeout', { time: 2000 }],
    ['screenshot', {}, 'waitForTimeout', { time: 300 }],
  ] as const;
  const grid = { x: 100, y: 100 };
  const geminiCases = [
    ['click', grid, 'click', xy],
    ['double_click', grid, 'click', { ...xy, clickCount: 2 }],
    ['triple_click', grid, 'click', { ...xy, clickCount: 3 }],
    ['middle_click', grid, 'click', { ...xy, button: 'middle' }],
    ['right_click', grid, 'click', { ...xy, button: 'right' }],
    ['mouse_down', grid, 'click', { ...xy, action: 'down' }],
    ['mouse_up', grid, 'click', { ...xy, action: 'up' }],
    ['move', grid, 'hover', xy],
    [
      'type',
      { ...grid, text: 'sample', press_enter: true },
      'type',
      { text: 'sample', delay: [0, 0] },
    ],
    [
      'drag_and_drop',
      { start_x: 100, start_y: 100, end_x: 150, end_y: 225 },
      'drag',
      { path },
    ],
    [
      'scroll',
      { ...grid, direction: 'down' },
      'scroll',
      { ...xy, deltaX: 0, deltaY: 300 },
    ],
    ['press_key', { key: 'esc' }, 'pressKey', { keys: ['Escape'] }],
    [
      'hotkey',
      { keys: ['option', 'pgdn'] },
      'pressKey',
      { keys: ['Alt', 'PageDown'] },
    ],
    [
      'key_down',
      { key: 'Left' },
      'pressKey',
      { keys: ['ArrowLeft'], action: 'down' },
    ],
    [
      'key_up',
      { key: 'Left' },
      'pressKey',
      { keys: ['ArrowLeft'], action: 'up' },
    ],
    ['wait', {}, 'waitForTimeout', { time: 1000 }],
    ['take_screenshot', {}, 'waitForTimeout', { time: 300 }],
    ['go_back', {}, 'back', {}],
    ['go_forward', {}, 'forward', {}],
    [
      'navigate',
      { url: 'https://example.com' },
      'goto',
      { url: 'https://example.com' },
    ],
  ] as const;

  for (const [tool, cases] of [
    ['computer_toolset_20260801', claudeCases],
    ['computer_20251124', claudeCases],
    ['computer', openaiCases],
    ['computer_use', geminiCases],
  ] as const) {
    for (const [name, input, method, expected] of cases) {
      it(`maps ${tool} ${name}`, async () => {
        const { host, commands } = fixture();
        host.measure = async () => ({
          x: 0,
          y: 50,
          width: 800,
          height: 400,
          ratio: 2,
        });
        const call =
          tool === 'computer'
            ? { call_id: 'id', actions: [{ type: name, ...input }] }
            : tool === 'computer_use'
              ? { call_id: 'id', name, arguments: input }
              : tool === 'computer_20251124'
                ? { id: 'id', input: { action: name, ...input } }
                : { id: 'id', name, toolset_name: 'computer', input };
        const result = await runComputerCalls(host, { tool, calls: [call] });
        assert.deepEqual(result.errors, []);
        assert.deepEqual(
          commands.find(([called]) => called === method),
          [method, expected],
        );
        if (tool === 'computer_use' && name === 'type') {
          assert.deepEqual(commands.slice(0, 3), [
            ['click', xy],
            ['type', expected],
            ['pressKey', { keys: ['Enter'] }],
          ]);
        }
      });
    }
  }

  it('normalizes aliases and preserves case for keys in Puppeteer’s table', async () => {
    const { host, commands } = fixture();
    const keys = [
      'ctrl',
      'control',
      'alt',
      'option',
      'SHIFT',
      'cmd',
      'command',
      'meta',
      'super',
      'win',
      'windows',
      'enter',
      'return',
      'kp_enter',
      'esc',
      'del',
      'ins',
      'space',
      'up',
      'down',
      'left',
      'right',
      'page_up',
      'pgup',
      'prior',
      'page_down',
      'pgdn',
      'next',
      'plus',
      'minus',
      'F5',
      'A',
    ];
    await runComputerCalls(host, {
      tool: 'computer',
      calls: [{ call_id: 'keys', actions: [{ type: 'keypress', keys }] }],
    });
    assert.deepEqual(commands[0], [
      'pressKey',
      {
        keys: [
          'Control',
          'Control',
          'Alt',
          'Alt',
          'Shift',
          'Meta',
          'Meta',
          'Meta',
          'Meta',
          'Meta',
          'Meta',
          'Enter',
          'Enter',
          'Enter',
          'Escape',
          'Delete',
          'Insert',
          'Space',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'PageUp',
          'PageUp',
          'PageUp',
          'PageDown',
          'PageDown',
          'PageDown',
          '+',
          '-',
          'F5',
          'a',
        ],
      },
    ]);
  });

  it('uses the last image dimensions after a resize and returns exact Claude results', async () => {
    const { host, commands } = fixture();
    await runComputerCalls(host, {
      tool: 'computer_toolset_20260801',
      calls: [],
    });
    host.measure = async () => ({
      x: 0,
      y: 0,
      width: 600,
      height: 500,
      ratio: 1,
    });
    commands.length = 0;
    const result = await runComputerCalls(host, {
      tool: 'computer_toolset_20260801',
      calls: [
        {
          id: 'worked',
          name: 'left_click',
          toolset_name: 'computer',
          input: { coordinate: [1288, 687] },
        },
        {
          id: 'failed',
          name: 'mouse_move',
          input: { coordinate: [1288, '687'] },
        },
        {
          id: 'skipped',
          name: 'left_click',
          toolset_name: 'computer',
          input: {},
        },
      ],
    });
    assert.deepEqual(commands[0], [
      'click',
      { x: 1500, y: 800, button: 'left' },
    ]);
    assert.deepEqual(result.screen, { width: 600, height: 500 });
    assert.deepEqual(result.output, [
      {
        type: 'tool_result',
        tool_use_id: 'worked',
        toolset_name: 'computer',
        content: [
          { type: 'text', text: 'OK' },
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/png',
              data: 'fixture-png',
            },
          },
        ],
      },
      {
        type: 'tool_result',
        tool_use_id: 'failed',
        is_error: true,
        content: [
          { type: 'text', text: 'The action has no usable coordinates' },
        ],
      },
      {
        type: 'tool_result',
        tool_use_id: 'skipped',
        toolset_name: 'computer',
        is_error: true,
        content: [
          {
            type: 'text',
            text: 'Not executed: an earlier computer action in this turn failed.',
          },
        ],
      },
    ]);
  });

  it('sizes the two Claude tool versions differently at device scale 2', async () => {
    for (const [tool, width, height] of [
      ['computer_toolset_20260801', 2576, 1374],
      ['computer_20251124', 1461, 779],
    ] as const) {
      const { host, commands } = fixture();
      const result = await runComputerCalls(host, { tool, calls: [] });
      assert.deepEqual(result.screen, { width, height });
      assert.deepEqual(commands[0], [
        'screenshot',
        {
          type: 'png',
          clip: { x: 0, y: 50, width: 3000, height: 1600, scale: width / 6000 },
        },
      ]);
      assert.equal(result.screenshot, 'fixture-png');
    }
  });

  it('stops an entire OpenAI batch for safety and acknowledges only the checked call', async () => {
    const { host, commands } = fixture();
    const checks = [{ id: 'approval', code: 'fixture' }];
    const params = {
      tool: 'computer',
      calls: [
        { call_id: 'first', actions: [{ type: 'click', x: 24, y: 40 }] },
        {
          call_id: 'second',
          pending_safety_checks: checks,
          actions: [{ type: 'screenshot' }],
        },
      ],
    };
    assert.deepEqual(await runComputerCalls(host, params), {
      tool: 'computer',
      errors: [],
      output: [],
      safetyChecks: checks,
    });
    assert.deepEqual(commands, []);
    const result = await runComputerCalls(host, {
      ...params,
      acknowledgeSafetyChecks: true,
    });
    const output = {
      type: 'computer_screenshot',
      detail: 'original',
      image_url: 'data:image/png;base64,fixture-png',
    };
    assert.deepEqual(result.output, [
      { type: 'computer_call_output', call_id: 'first', output },
      {
        type: 'computer_call_output',
        call_id: 'second',
        output,
        acknowledged_safety_checks: checks,
      },
    ]);
  });

  it('converts Gemini grid positions and skips every action after an unsupported one', async () => {
    const { host, commands } = fixture();
    const run = host.run;
    host.run = (method, params) => {
      if (method === 'waitForFunction')
        throw new Error('Execution context was destroyed');
      return run(method, params);
    };
    const result = await runComputerCalls(host, {
      tool: 'computer_use',
      calls: [
        { call_id: 'first', name: 'click', arguments: { x: 375, y: 800 } },
        { call_id: 'second', name: 'click_at', arguments: {} },
        { call_id: 'third', name: 'move', arguments: { x: 500, y: 500 } },
      ],
    });
    assert.deepEqual(commands[0], ['click', { x: 1125, y: 1280 }]);
    assert.ok(!commands.some(([method]) => method === 'hover'));
    assert.deepEqual(result.errors, [
      {
        callId: 'second',
        index: 0,
        action: 'click_at',
        code: 'unsupported',
        message: 'Action "click_at" is not supported',
      },
      {
        callId: 'third',
        index: 0,
        action: 'move',
        code: 'not_run',
        message:
          'Not executed: an earlier computer action in this turn failed.',
      },
    ]);
  });
});
