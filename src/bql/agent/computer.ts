import { BadRequest } from '../../utils.js';
import { _keyDefinitions } from 'puppeteer-core/internal/common/USKeyboardLayout.js';

type Params = Record<string, unknown>;
type Size = { width: number; height: number };
type Point = { x: number; y: number };
type View = { css: Size; image: Size };
type Command = [method: string, params: Params];
const tools = [
  'computer_toolset_20260801',
  'computer_20251124',
  'computer',
  'computer_use',
] as const;
type Tool = (typeof tools)[number];

export interface Host {
  run(method: string, params: Params): Promise<Params>;
  followTab(start?: boolean): Promise<void>;
  measure(): Promise<Size & Point & { ratio: number }>;
  view?: View;
}

class Unsupported extends Error {}

const record = (value: unknown): Params =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Params)
    : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const nameOf = (value: unknown) =>
  typeof value === 'string' && value ? value : '(missing)';

const aliases = new Map(
  Object.entries({
    ctrl: 'Control',
    control: 'Control',
    alt: 'Alt',
    option: 'Alt',
    shift: 'Shift',
    cmd: 'Meta',
    command: 'Meta',
    meta: 'Meta',
    super: 'Meta',
    win: 'Meta',
    windows: 'Meta',
    enter: 'Enter',
    return: 'Enter',
    kp_enter: 'Enter',
    esc: 'Escape',
    del: 'Delete',
    ins: 'Insert',
    space: 'Space',
    up: 'ArrowUp',
    down: 'ArrowDown',
    left: 'ArrowLeft',
    right: 'ArrowRight',
    page_up: 'PageUp',
    pgup: 'PageUp',
    prior: 'PageUp',
    page_down: 'PageDown',
    pgdn: 'PageDown',
    next: 'PageDown',
    plus: '+',
    minus: '-',
  }),
);
const puppeteerKeys = new Map(
  Object.keys(_keyDefinitions).map((key) => [key.toLowerCase(), key]),
);

function keys(value: unknown, modifiersOnly = false): string[] {
  const names =
    typeof value === 'string' ? value.split(/\+(?=.)/) : list(value);
  if (!names.length && !modifiersOnly)
    throw new BadRequest('The action has no keys');
  return names.map((name) => {
    const lower = nameOf(name).toLowerCase();
    const key =
      aliases.get(lower) ??
      (lower.length === 1 ? lower : puppeteerKeys.get(lower));
    if (!key) throw new Unsupported(`Key "${nameOf(name)}" is not supported`);
    if (modifiersOnly && !['Alt', 'Control', 'Meta', 'Shift'].includes(key)) {
      throw new Unsupported(`"${key}" cannot be held during a mouse action`);
    }
    return key;
  });
}

function imageSize(tool: Tool, { width, height }: Size): Size {
  if (tool === 'computer' || tool === 'computer_use') return { width, height };
  const newer = tool === 'computer_toolset_20260801';
  let scale = Math.min(1, (newer ? 2576 : 1568) / Math.max(width, height));
  for (;;) {
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    if (
      newer ? Math.ceil(w / 28) * Math.ceil(h / 28) <= 4784 : w * h <= 1150000
    ) {
      return { width: w, height: h };
    }
    scale *= 0.99;
  }
}

function coordinate(x: unknown, y: unknown): Point {
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    throw new BadRequest('The action has no usable coordinates');
  }
  return { x, y };
}

function direction(value: unknown, amount: unknown, fallback: number): Params {
  const distance = amount ?? fallback;
  if (
    typeof distance !== 'number' ||
    !Number.isFinite(distance) ||
    distance < 0
  ) {
    throw new BadRequest('Invalid scroll amount');
  }
  switch (value) {
    case 'up':
      return { deltaX: 0, deltaY: -distance };
    case 'down':
      return { deltaX: 0, deltaY: distance };
    case 'left':
      return { deltaX: -distance, deltaY: 0 };
    case 'right':
      return { deltaX: distance, deltaY: 0 };
    default:
      throw new BadRequest('Invalid scroll direction');
  }
}

function duration(seconds: unknown): number {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    throw new BadRequest('Invalid duration');
  }
  return Math.min(seconds, 300) * 1000;
}

function textCommand(text: unknown): Command {
  if (typeof text !== 'string') throw new BadRequest('The action has no text');
  return ['type', { text, delay: [0, 0] }];
}

type Action = { name: string; params: Params; malformed?: boolean };

function parseCall(tool: Tool, value: unknown) {
  const block = record(value);
  const params = record(
    tool === 'computer_use' ? block.arguments : block.input,
  );
  let actions: Action[];
  if (tool === 'computer') {
    actions = Array.isArray(block.actions)
      ? block.actions.map((value: unknown) => {
          const params = record(value);
          return {
            name: nameOf(params.type),
            params,
            malformed: typeof params.type !== 'string',
          };
        })
      : [{ name: '(missing)', params: {}, malformed: true }];
  } else {
    const name = tool === 'computer_20251124' ? params.action : block.name;
    actions = [
      { name: nameOf(name), params, malformed: typeof name !== 'string' },
    ];
  }
  const checks =
    tool === 'computer'
      ? list(block.pending_safety_checks)
      : tool === 'computer_use' &&
          record(params.safety_decision).decision === 'require_confirmation'
        ? [params.safety_decision]
        : [];
  return { block, actions, checks, id: block.call_id ?? block.id ?? null };
}

function translate(
  tool: Tool,
  { name, params: p }: Action,
  view: View,
): Command[] {
  const grid =
    tool === 'computer_use' ? { width: 1000, height: 1000 } : view.image;
  const point = (x: unknown, y: unknown) => {
    const xy = coordinate(x, y);
    return {
      x: (xy.x * view.css.width) / grid.width,
      y: (xy.y * view.css.height) / grid.height,
    };
  };
  const pair = (value: unknown) => {
    const [x, y] = list(value);
    return point(x, y);
  };
  const modifiers = (value: unknown) =>
    value === undefined ? {} : { modifiers: keys(value, true) };

  if (tool === 'computer') {
    const mouse = () => ({ ...point(p.x, p.y), ...modifiers(p.keys) });
    switch (name) {
      case 'click': {
        const button = p.button === 'wheel' ? 'middle' : p.button;
        if (
          button !== undefined &&
          !['left', 'right', 'middle', 'back', 'forward'].some(
            (b) => b === button,
          )
        ) {
          throw new Unsupported('Unsupported mouse button');
        }
        return [
          [
            'click',
            { ...mouse(), ...(button === undefined ? {} : { button }) },
          ],
        ];
      }
      case 'double_click':
        return [['click', { ...mouse(), clickCount: 2 }]];
      case 'move':
        return [['hover', mouse()]];
      case 'drag':
        return [
          [
            'drag',
            {
              path: list(p.path).map((v) =>
                Array.isArray(v) ? pair(v) : point(record(v).x, record(v).y),
              ),
              ...modifiers(p.keys),
            },
          ],
        ];
      case 'scroll': {
        const delta = point(p.scroll_x, p.scroll_y);
        return [['scroll', { ...mouse(), deltaX: delta.x, deltaY: delta.y }]];
      }
      case 'keypress':
        return [['pressKey', { keys: keys(p.keys) }]];
      case 'type':
        return [textCommand(p.text)];
      case 'wait':
        return [['waitForTimeout', { time: 2000 }]];
      case 'screenshot':
        return [];
    }
  } else if (tool === 'computer_use') {
    const xy = () => point(p.x, p.y);
    switch (name) {
      case 'click':
        return [['click', xy()]];
      case 'double_click':
        return [['click', { ...xy(), clickCount: 2 }]];
      case 'triple_click':
        return [['click', { ...xy(), clickCount: 3 }]];
      case 'middle_click':
        return [['click', { ...xy(), button: 'middle' }]];
      case 'right_click':
        return [['click', { ...xy(), button: 'right' }]];
      case 'mouse_down':
        return [['click', { ...xy(), action: 'down' }]];
      case 'mouse_up':
        return [['click', { ...xy(), action: 'up' }]];
      case 'move':
        return [['hover', xy()]];
      case 'type':
        return [
          ...(p.x !== undefined || p.y !== undefined
            ? [['click', xy()] as Command]
            : []),
          textCommand(p.text),
          ...(p.press_enter === true
            ? [['pressKey', { keys: ['Enter'] }] as Command]
            : []),
        ];
      case 'drag_and_drop':
        return [
          [
            'drag',
            { path: [point(p.start_x, p.start_y), point(p.end_x, p.end_y)] },
          ],
        ];
      case 'scroll':
        return [
          [
            'scroll',
            { ...xy(), ...direction(p.direction, p.magnitude_in_pixels, 300) },
          ],
        ];
      case 'press_key':
        return [['pressKey', { keys: keys(p.key) }]];
      case 'hotkey':
        return [['pressKey', { keys: keys(p.keys) }]];
      case 'key_down':
        return [['pressKey', { keys: keys(p.key), action: 'down' }]];
      case 'key_up':
        return [['pressKey', { keys: keys(p.key), action: 'up' }]];
      case 'wait':
        return [['waitForTimeout', { time: duration(p.seconds ?? 1) }]];
      case 'take_screenshot':
        return [];
      case 'go_back':
        return [['back', {}]];
      case 'go_forward':
        return [['forward', {}]];
      case 'navigate': {
        if (typeof p.url !== 'string' || !p.url)
          throw new BadRequest('The action has no URL');
        return [['goto', { url: p.url }]];
      }
    }
  } else {
    const xy = () => (p.coordinate === undefined ? {} : pair(p.coordinate));
    const mouse = () => ({ ...xy(), ...modifiers(p.text) });
    switch (name) {
      case 'screenshot':
      case 'zoom':
        return [];
      case 'left_click':
        return [['click', { ...mouse(), button: 'left' }]];
      case 'right_click':
        return [['click', { ...mouse(), button: 'right' }]];
      case 'middle_click':
        return [['click', { ...mouse(), button: 'middle' }]];
      case 'double_click':
        return [['click', { ...mouse(), clickCount: 2 }]];
      case 'triple_click':
        return [['click', { ...mouse(), clickCount: 3 }]];
      case 'left_click_drag':
        return [
          [
            'drag',
            {
              path: [pair(p.start_coordinate), pair(p.coordinate)],
              ...modifiers(p.text),
            },
          ],
        ];
      case 'mouse_move':
        return [['hover', pair(p.coordinate)]];
      case 'left_mouse_down':
        return [['click', { ...mouse(), action: 'down' }]];
      case 'left_mouse_up':
        return [['click', { ...mouse(), action: 'up' }]];
      case 'cursor_position':
        return [['pointerPosition', {}]];
      case 'scroll': {
        const amount = p.scroll_amount ?? 3;
        if (typeof amount !== 'number')
          throw new BadRequest('Invalid scroll amount');
        return [
          [
            'scroll',
            { ...mouse(), ...direction(p.scroll_direction, amount * 100, 300) },
          ],
        ];
      }
      case 'type':
        return [textCommand(p.text)];
      case 'key':
        return [
          [
            'pressKey',
            {
              keys: keys(p.text),
              ...(p.repeat === undefined ? {} : { repeat: p.repeat }),
            },
          ],
        ];
      case 'hold_key':
        return [
          ['pressKey', { keys: keys(p.text), duration: duration(p.duration) }],
        ];
      case 'wait':
        return [['waitForTimeout', { time: duration(p.duration) }]];
    }
  }
  throw new Unsupported(`Action "${name}" is not supported`);
}

async function capture(host: Host, tool: Tool, zoom?: unknown, isZoom = false) {
  const { x, y, width, height, ratio } = await host.measure();
  const css = { width, height };
  const image = imageSize(tool, css);
  let clip = { x, y, width, height, scale: image.width / width / ratio };
  if (isZoom) {
    const region = list(zoom);
    const view = host.view!;
    const start = coordinate(region[0], region[1]);
    const end = coordinate(region[2], region[3]);
    if (
      region.length !== 4 ||
      end.x <= start.x ||
      end.y <= start.y ||
      start.x < 0 ||
      start.y < 0 ||
      end.x > view.image.width ||
      end.y > view.image.height
    ) {
      throw new BadRequest(
        'Expected four increasing coordinates within the screenshot',
      );
    }
    const sx = view.css.width / view.image.width;
    const sy = view.css.height / view.image.height;
    const w = (end.x - start.x) * sx;
    const h = (end.y - start.y) * sy;
    clip = {
      x: x + start.x * sx,
      y: y + start.y * sy,
      width: w,
      height: h,
      scale: Math.min(image.width / w, image.height / h) / ratio,
    };
  }
  const { base64 } = await host.run('screenshot', { type: 'png', clip });
  if (typeof base64 !== 'string')
    throw new Error('Screenshot returned no image');
  if (!isZoom) {
    const header = Buffer.from(base64.slice(0, 32), 'base64');
    if (header.length >= 24 && header.toString('ascii', 12, 16) === 'IHDR') {
      image.width = header.readUInt32BE(16);
      image.height = header.readUInt32BE(20);
    }
    host.view = { css, image };
  }
  return base64;
}

export async function runComputerCalls(
  host: Host,
  params: Params,
): Promise<Params> {
  const tool = tools.find((tool) => tool === params.tool);
  if (!tool) throw new BadRequest(`tool must be one of: ${tools.join(', ')}`);
  if (!Array.isArray(params.calls))
    throw new BadRequest("calls must be an array of the provider's tool calls");
  const calls = (params.calls as unknown[]).map((value) =>
    parseCall(tool, value),
  );
  const safetyChecks = calls.flatMap(({ checks }) => checks);
  if (safetyChecks.length && params.acknowledgeSafetyChecks !== true) {
    return { tool, output: [], errors: [], safetyChecks };
  }

  await host.followTab(true);
  if (!calls.length) {
    const screenshot = await capture(host, tool);
    const { url } = await host.run('url', {});
    return {
      tool,
      output: [],
      errors: [],
      url,
      screen: host.view!.image,
      screenshot,
    };
  }
  if (!host.view) {
    const { width, height } = await host.measure();
    const css = { width, height };
    host.view = { css, image: imageSize(tool, css) };
  }
  const claude =
    tool === 'computer_toolset_20260801' || tool === 'computer_20251124';
  type ActionError = {
    callId: unknown;
    index: number;
    action: string;
    code: 'unsupported' | 'failed' | 'not_run';
    message: string;
  };
  const errors: ActionError[] = [];
  const results: { text: string; image?: string; error?: string }[] = [];
  let lastSuccess: (typeof results)[number] | undefined;
  for (const call of calls) {
    const result: (typeof results)[number] = { text: 'OK' };
    results.push(result);
    for (const [index, action] of call.actions.entries()) {
      let code: ActionError['code'] = 'not_run';
      let message =
        'Not executed: an earlier computer action in this turn failed.';
      if (!errors.length) {
        try {
          if (action.malformed) throw new BadRequest('The call has no action');
          if (
            claude &&
            (action.name === 'screenshot' || action.name === 'zoom')
          ) {
            result.image = await capture(
              host,
              tool,
              action.params.region,
              action.name === 'zoom',
            );
            await host.followTab();
          } else {
            for (const [method, p] of translate(tool, action, host.view!)) {
              if (method === 'click' && p.x === undefined) {
                const { x, y } = await host.run('pointerPosition', {});
                await host.followTab();
                if (x === null || y === null)
                  throw new BadRequest(
                    'Move the pointer first: it has no position yet',
                  );
                Object.assign(p, coordinate(x, y));
              }
              const response = await host.run(method, p);
              await host.followTab();
              if (method === 'pointerPosition') {
                const { x, y } = response;
                if (x === null || y === null)
                  throw new BadRequest(
                    'Move the pointer first: it has no position yet',
                  );
                const xy = coordinate(x, y);
                const { css, image } = host.view!;
                result.text = `X=${Math.round((xy.x * image.width) / css.width)}, Y=${Math.round((xy.y * image.height) / css.height)}`;
              }
            }
          }
          lastSuccess = result;
          continue;
        } catch (error) {
          code = error instanceof Unsupported ? 'unsupported' : 'failed';
          message = error instanceof Error ? error.message : String(error);
        }
      }
      errors.push({
        callId: call.id,
        index,
        action: action.name,
        code,
        message,
      });
      result.error ??= message;
    }
  }

  await host.run('waitForTimeout', { time: 300 });
  try {
    await host.run('waitForFunction', {
      fn: 'document.readyState !== "loading"',
      timeout: 3000,
    });
  } catch (error) {
    if (!(error instanceof Error) || !/timeout/i.test(error.message))
      throw error;
  }
  await host.followTab();
  const finalImage = claude ? undefined : await capture(host, tool);
  if (
    claude &&
    lastSuccess &&
    !lastSuccess.image &&
    lastSuccess.text === 'OK'
  ) {
    lastSuccess.image = await capture(host, tool);
  }
  const { url } = await host.run('url', {});
  const output = calls.map(({ block, id, checks, actions }, index) => {
    const { text, image, error } = results[index];
    if (tool === 'computer') {
      return {
        type: 'computer_call_output',
        call_id: id,
        output: {
          type: 'computer_screenshot',
          detail: 'original',
          image_url: `data:image/png;base64,${finalImage}`,
        },
        ...(checks.length ? { acknowledged_safety_checks: checks } : {}),
      };
    }
    if (tool === 'computer_use') {
      return {
        type: 'function_result',
        name: actions[0].name,
        call_id: id,
        result: [
          {
            type: 'text',
            text: JSON.stringify({
              url,
              ...(error ? { error } : {}),
              ...(checks.length ? { safety_acknowledgement: true } : {}),
            }),
          },
          { type: 'image', data: finalImage, mime_type: 'image/png' },
        ],
      };
    }
    return {
      type: 'tool_result',
      tool_use_id: id,
      ...(typeof block.toolset_name === 'string'
        ? { toolset_name: block.toolset_name }
        : {}),
      ...(error ? { is_error: true } : {}),
      content: [
        { type: 'text', text: error ?? text },
        ...(!error && image
          ? [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: 'image/png',
                  data: image,
                },
              },
            ]
          : []),
      ],
    };
  });
  return { tool, output, errors, url, screen: host.view!.image };
}
