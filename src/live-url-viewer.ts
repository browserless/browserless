import type { Connection, KeyInput, Protocol } from 'puppeteer-core';
import {
  LiveLink,
  LiveURLEndReason,
  LiveURLViewer,
  Logger,
  attachHeartbeat,
  getPageEndpoint,
  listPageTargetIds,
} from '@browserless.io/browserless';
import { type RawData, WebSocket } from 'ws';
import { CDPSessionEvent } from 'puppeteer-core/internal/api/CDPSession.js';
import { connectCDP } from './bql/cdp.js';
import { setTimeout as delay } from 'node:timers/promises';
import { _keyDefinitions as keyDefinitions } from 'puppeteer-core/internal/common/USKeyboardLayout.js';

const MAX_BUFFERED_BYTES = 4_000_000;
const MAX_QUEUED_MOVES = 20;
const RELEASE_TIMEOUT_MS = 1_000;
// Input can stay pending for as long as the page is busy.
const DONE_TIMEOUT_MS = 10_000;
const DONE_INTERVAL_MS = 20;
const TAKEOVER_TIMEOUT_MS = 1_000;
const TAKEOVER_INTERVAL_MS = 50;

const ALT = 1;
const CTRL = 2;
const META = 4;
const SHIFT = 8;

const NAMED_KEYS = [
  'Enter',
  'Tab',
  'Escape',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Shift',
];
const SHORTCUT_KEYS = ['a', 'c', 'x', 'y', 'z'];
const MOUSE_EVENTS = {
  down: 'mousePressed',
  up: 'mouseReleased',
  move: 'mouseMoved',
  wheel: 'mouseWheel',
} as const;
const MOUSE_BUTTONS = ['left', 'right'];
// The bits of these two buttons in `MouseEvent.buttons`.
const MOUSE_BUTTONS_MASK = 3;

type Message = Record<string, unknown>;

const number = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;

/**
 * Decides which keys a viewer may press. Every other combination could reach
 * the browser itself, for example its history or its developer tools. Pasted
 * text arrives as a `text` message, so no key and no button may paste.
 */
export const isAllowedViewerKey = (message: Message): boolean => {
  const { key } = message;
  if (typeof key !== 'string') return false;
  const modifiers = number(message.modifiers);
  if (modifiers & ALT) return false;
  if (modifiers & (CTRL | META)) {
    return modifiers & SHIFT
      ? key.toLowerCase() === 'z'
      : SHORTCUT_KEYS.includes(key.toLowerCase());
  }
  return NAMED_KEYS.includes(key) || /^\P{C}$/u.test(key);
};

/** Tells the page why the link does not work, and closes its socket. */
export const endLiveViewer = (
  client: WebSocket,
  reason: LiveURLEndReason | 'notFound' | 'busy',
): void => {
  client.send(JSON.stringify({ type: 'ended', reason }));
  client.close(1000);
};

/** One connected person: streams the page and forwards their input. */
export class LiveViewerSession implements LiveURLViewer {
  protected cdp?: Connection;
  protected closed = false;
  protected size = '';
  // Input runs strictly in order. An embedded page loses letters otherwise.
  protected input: Promise<unknown> = Promise.resolve();
  protected queued = 0;
  protected queuedBytes = 0;
  protected pressedKeys = new Map<
    string,
    Protocol.Input.DispatchKeyEventRequest
  >();
  protected pressedButtons = new Map<
    string,
    Protocol.Input.DispatchMouseEventRequest
  >();

  constructor(
    protected readonly link: LiveLink,
    protected readonly client: WebSocket,
    protected readonly logger: Logger,
  ) {}

  public async start(): Promise<void> {
    const { link, client } = this;
    // After a reload, the old socket can close later than the new one opens.
    const deadline = Date.now() + TAKEOVER_TIMEOUT_MS;
    while (!link.attach(this)) {
      if (link.reason || Date.now() > deadline) {
        endLiveViewer(client, link.reason ?? 'busy');
        return;
      }
      await delay(TAKEOVER_INTERVAL_MS, undefined, { ref: false });
      if (client.readyState !== WebSocket.OPEN) return;
    }
    const stopHeartbeat = attachHeartbeat(client, this.logger);
    client.once('close', () => {
      stopHeartbeat();
      this.close();
    });
    // A failed socket closes later. The next viewer must not wait for that.
    client.once('error', () => this.close());
    client.on('message', (data) => this.receive(data));

    try {
      const cdp = await connectCDP(
        getPageEndpoint(link.browserEndpoint, link.targetId),
      );
      if (this.closed) return cdp.dispose();
      await this.stream(cdp);
    } catch (error) {
      if (this.closed) return;
      this.logger.warn(`Live URL viewer could not start: ${error}`);
      const pages = await listPageTargetIds(link.browserEndpoint).catch(() => [
        link.targetId,
      ]);
      if (pages.includes(link.targetId)) client.close(1011);
      else link.end('closed');
    }
  }

  /** Called by the link when it has ended. */
  public end(reason: LiveURLEndReason): void {
    endLiveViewer(this.client, reason);
    this.close();
  }

  /** Called by the link when a dialog opens or closes in the page. */
  public showDialog(dialog: LiveLink['dialog']): void {
    this.send(
      dialog
        ? {
            type: 'dialog',
            kind: dialog.type,
            message: dialog.message,
            value: dialog.defaultPrompt,
          }
        : { type: 'dialogClosed' },
    );
  }

  protected async stream(cdp: Connection): Promise<void> {
    const { interactable, instructions, quality, type } = this.link.options;
    this.cdp = cdp;
    cdp.on(CDPSessionEvent.Disconnected, () => {
      if (!this.closed) this.link.end('closed');
    });
    cdp.on('Page.screencastFrame', (frame) => this.sendFrame(frame));
    this.send({
      type: 'ready',
      interactable,
      instructions: instructions ?? null,
      doneLabel: interactable && instructions ? 'Done' : null,
    });
    if (this.link.dialog) this.showDialog(this.link.dialog);
    await Promise.all([
      cdp.send('Page.enable'),
      cdp.send('Page.bringToFront'),
      cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }),
      cdp.send('Page.startScreencast', {
        format: type,
        quality,
        maxWidth: 1920,
        maxHeight: 1080,
      }),
    ]);
  }

  protected send(message: Message): void {
    this.client.send(JSON.stringify(message));
  }

  protected sendFrame({
    data,
    metadata: { deviceWidth: width, deviceHeight: height },
    sessionId,
  }: Protocol.Page.ScreencastFrameEvent): void {
    // Always acknowledge. The browser stops sending frames otherwise.
    this.cdp?.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    if (this.client.bufferedAmount > MAX_BUFFERED_BYTES) return;
    const size = JSON.stringify({ type: 'size', width, height });
    if (size !== this.size) {
      this.size = size;
      this.client.send(size);
    }
    this.client.send(Buffer.from(data, 'base64'));
  }

  protected receive(data: RawData): void {
    const { interactable, instructions } = this.link.options;
    if (this.closed || !interactable) return;
    const raw = data.toString();
    let message: Message;
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    switch (message?.type) {
      case 'done':
        if (instructions) void this.done();
        return;
      case 'dialog':
        // Skips the queue, because an open dialog blocks all other input.
        this.link.answerDialog(
          message.accept === true,
          typeof message.text === 'string' ? message.text : undefined,
        );
        return;
      case 'mouse':
        if (message.event === 'move' && this.queued >= MAX_QUEUED_MOVES) return;
        return this.enqueue(raw.length, () => this.mouse(message));
      case 'key':
        return this.enqueue(raw.length, () => this.key(message));
      case 'text':
        return this.enqueue(raw.length, () => this.text(message));
    }
  }

  /** Ends the link after the input before it, unless a dialog blocks that. */
  protected async done(): Promise<void> {
    const deadline = Date.now() + DONE_TIMEOUT_MS;
    let pending = true;
    void this.input.then(() => (pending = false));
    do {
      await delay(DONE_INTERVAL_MS, undefined, { ref: false });
    } while (pending && !this.link.dialog && Date.now() < deadline);
    this.link.end('userDone');
  }

  protected enqueue(bytes: number, work: () => Promise<unknown>): void {
    if (this.queuedBytes + bytes > MAX_BUFFERED_BYTES) return;
    this.queued++;
    this.queuedBytes += bytes;
    this.input = this.input
      .then(() => (this.closed ? undefined : work()))
      .catch(() => {})
      .finally(() => {
        this.queued--;
        this.queuedBytes -= bytes;
      });
  }

  protected async mouse(message: Message): Promise<void> {
    const type = Object.hasOwn(MOUSE_EVENTS, String(message.event))
      ? MOUSE_EVENTS[message.event as keyof typeof MOUSE_EVENTS]
      : null;
    if (!type) return;
    const button = String(message.button);
    const clicks = type === 'mousePressed' || type === 'mouseReleased';
    if (clicks && !MOUSE_BUTTONS.includes(button)) return;

    const event: Protocol.Input.DispatchMouseEventRequest = {
      type,
      x: number(message.x),
      y: number(message.y),
      button: MOUSE_BUTTONS.includes(button)
        ? (button as Protocol.Input.MouseButton)
        : 'none',
      buttons: number(message.buttons) & MOUSE_BUTTONS_MASK,
      clickCount: clicks ? number(message.clickCount) || 1 : 0,
      modifiers: this.modifiers(message),
      ...(type === 'mouseWheel' && {
        deltaX: number(message.deltaX),
        deltaY: number(message.deltaY),
      }),
    };
    if (type === 'mousePressed') {
      this.pressedButtons.set(button, { ...event, type: 'mouseReleased' });
    } else if (type === 'mouseReleased') {
      this.pressedButtons.delete(button);
    }
    await this.cdp?.send('Input.dispatchMouseEvent', event);
  }

  protected async key(message: Message): Promise<void> {
    if (!isAllowedViewerKey(message)) return;
    const key = message.key as string;
    await this.press(key, this.modifiers(message), message.down === true);
  }

  protected async text({ text }: Message): Promise<void> {
    if (typeof text !== 'string' || !text) return;
    // A single character gets real key events, so that a page can react to it.
    if (/^[ -~]$/.test(text)) {
      await this.press(text, 0, true);
      await this.press(text, 0, false);
    } else {
      await this.cdp?.send('Input.insertText', { text });
    }
  }

  protected async press(
    key: string,
    modifiers: number,
    down: boolean,
  ): Promise<void> {
    // The key code decides what the browser does. Never take it from a viewer.
    const definition = keyDefinitions[key as KeyInput];
    if (!definition) {
      if (down) await this.cdp?.send('Input.insertText', { text: key });
      return;
    }
    const text =
      modifiers & CTRL
        ? undefined
        : (definition.text ?? (key.length === 1 ? key : undefined));
    const event = {
      key,
      code: definition.code,
      windowsVirtualKeyCode: definition.keyCode,
      // Shift+Escape opens the task manager of the browser.
      modifiers: key === 'Escape' ? 0 : modifiers,
    };
    if (down) this.pressedKeys.set(key, { ...event, type: 'keyUp' });
    else this.pressedKeys.delete(key);
    await this.cdp?.send('Input.dispatchKeyEvent', {
      ...event,
      type: down ? (text ? 'keyDown' : 'rawKeyDown') : 'keyUp',
      ...(down && text && { text }),
    });
  }

  /** The browser runs on Linux, where Ctrl does what Meta does on a Mac. */
  protected modifiers(message: Message): number {
    const modifiers = number(message.modifiers);
    return (modifiers & (ALT | SHIFT)) | (modifiers & (CTRL | META) ? CTRL : 0);
  }

  protected close(): void {
    if (this.closed) return;
    this.closed = true;
    this.link.detach(this);
    const { cdp } = this;
    if (!cdp) return;
    // Nothing may stay pressed in the page when the viewer is gone.
    Promise.race([
      Promise.allSettled([
        ...[...this.pressedKeys.values()].map((event) =>
          cdp.send('Input.dispatchKeyEvent', event),
        ),
        ...[...this.pressedButtons.values()].map((event) =>
          cdp.send('Input.dispatchMouseEvent', event),
        ),
        cdp.send('Page.stopScreencast'),
      ]),
      delay(RELEASE_TIMEOUT_MS, undefined, { ref: false }),
    ]).then(() => cdp.dispose());
  }
}
