import { LiveLink, Logger } from '@browserless.io/browserless';
import { LiveViewerSession, isAllowedViewerKey } from './live-url-viewer.js';
import type { Connection } from 'puppeteer-core';
import { EventEmitter } from 'node:events';
import { WebSocket } from 'ws';
import { expect } from 'chai';
import { setTimeout as sleep } from 'node:timers/promises';

const ALT = 1;
const CTRL = 2;
const META = 4;
const SHIFT = 8;

describe('isAllowedViewerKey', () => {
  const allowed = (key: unknown, modifiers = 0) =>
    isAllowedViewerKey({ type: 'key', down: true, key, modifiers });

  it('allows printable characters and the editing keys', () => {
    for (const key of [
      ...['a', 'Z', '1', ' ', '/', 'ö', '€', '😀'],
      ...['Enter', 'Tab', 'Escape', 'Backspace', 'Delete'],
      ...['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
      ...['Home', 'End', 'PageUp', 'PageDown', 'Shift'],
    ]) {
      expect(allowed(key), key).to.equal(true);
      expect(allowed(key, SHIFT), `Shift+${key}`).to.equal(true);
    }
  });

  it('allows only the editing shortcuts with Ctrl and Meta', () => {
    for (const modifier of [CTRL, META]) {
      for (const key of ['a', 'c', 'x', 'y', 'z', 'A', 'Z']) {
        expect(allowed(key, modifier), key).to.equal(true);
      }
      expect(allowed('z', modifier | SHIFT)).to.equal(true);
      expect(allowed('Z', modifier | SHIFT)).to.equal(true);
      for (const key of ['a', 'c', 'i', 'j', 'n', 't', 'x', 'y', 'Delete']) {
        expect(allowed(key, modifier | SHIFT), `Shift+${key}`).to.equal(false);
      }
      for (const key of [
        ...['d', 'f', 'h', 'j', 'l', 'n', 'o', 'p', 'r', 's', 't', 'u', 'v'],
        ...['w', '1', '+', 'Tab', 'Enter', 'ArrowLeft', 'Home', 'Escape'],
      ]) {
        expect(allowed(key, modifier), key).to.equal(false);
      }
    }
  });

  it('drops every Alt combination', () => {
    for (const key of ['a', 'z', 'ArrowLeft', 'ArrowRight', 'Home', 'Tab']) {
      for (const modifiers of [ALT, ALT | CTRL, ALT | META, ALT | SHIFT]) {
        expect(allowed(key, modifiers), key).to.equal(false);
      }
    }
  });

  it('drops function keys, other keys and malformed messages', () => {
    for (const key of [
      ...Array.from({ length: 24 }, (_, index) => `F${index + 1}`),
      ...['ContextMenu', 'BrowserBack', 'Control', 'Alt', 'Meta', 'Dead'],
      ...['Insert', 'Copy', 'Cut', 'Paste', 'NumpadDecimal', 'Numpad0'],
      ...['', 'ab', '\n', '\u0000', undefined, null, 1, {}, ['a']],
    ]) {
      expect(allowed(key), String(key)).to.equal(false);
      expect(allowed(key, SHIFT), `Shift+${key}`).to.equal(false);
    }
  });
});

describe('LiveViewerSession', () => {
  class Session extends LiveViewerSession {
    public async click(message: Record<string, unknown>) {
      const events: unknown[] = [];
      this.cdp = {
        send: async (_method: string, params: unknown) => events.push(params),
      } as unknown as Connection;
      await this.mouse({ type: 'mouse', x: 1, y: 2, ...message });
      return events;
    }
    public acknowledged: number[] = [];
    public frame(sessionId: number) {
      this.cdp = {
        send: async (_method: string, params: { sessionId: number }) =>
          this.acknowledged.push(params.sessionId),
      } as unknown as Connection;
      this.sendFrame({
        data: Buffer.from('picture').toString('base64'),
        metadata: { deviceWidth: 800, deviceHeight: 600 },
        sessionId,
      } as unknown as Parameters<LiveViewerSession['sendFrame']>[0]);
    }
  }

  const makeViewer = () => ({ end: () => {}, showDialog: () => {} });

  const create = (bufferedAmount: number) => {
    const sent: unknown[] = [];
    const client = Object.assign(new EventEmitter(), {
      bufferedAmount,
      close: () => {},
      readyState: WebSocket.OPEN as number,
      send: (data: unknown) => sent.push(data),
    }) as unknown as WebSocket;
    const link = new LiveLink('browser', 'target', 'ws://127.0.0.1:1/x', {
      interactable: false,
      timeout: 5_000,
      quality: 70,
      type: 'jpeg',
    });
    const session = new Session(link, client, new Logger('test'));
    return { client, link, sent, session };
  };

  it('sends a frame, and its size only when that changes', () => {
    const { sent, session } = create(4_000_000);
    session.frame(1);
    session.frame(2);
    expect(session.acknowledged).to.deep.equal([1, 2]);
    expect(sent.map(String)).to.deep.equal([
      '{"type":"size","width":800,"height":600}',
      'picture',
      'picture',
    ]);
  });

  it('acknowledges a frame that a slow viewer does not get', () => {
    const { sent, session } = create(4_000_001);
    session.frame(1);
    expect(session.acknowledged).to.deep.equal([1]);
    expect(sent).to.deep.equal([]);
  });

  it('forwards the left and the right button only', async () => {
    const { link, session } = create(0);
    for (const button of ['left', 'right']) {
      const events = await session.click({ event: 'down', button, buttons: 7 });
      expect(events, button).to.have.length(1);
      expect(events[0]).to.include({ button, buttons: 3 });
    }
    for (const button of ['middle', 'back', 'none', undefined]) {
      for (const event of ['down', 'up']) {
        const events = await session.click({ event, button, buttons: 4 });
        expect(events, `${event} ${button}`).to.deep.equal([]);
      }
    }
    const [move] = await session.click({ event: 'move', button: 'middle' });
    expect(move).to.include({ type: 'mouseMoved', button: 'none' });
    link.end('closed');
  });

  it('lets a viewer reload, even when its old socket closes late', async () => {
    const { client, link, sent, session } = create(0);
    const old = makeViewer();
    link.attach(old);
    session.start();
    await sleep(300);
    expect(sent).to.deep.equal([]);
    link.detach(old);
    await sleep(300);
    expect(link.status().viewerCount).to.equal(1);
    expect(sent).to.deep.equal([]);
    client.emit('close');
  });

  it('tells a second viewer that the browser is taken', async () => {
    const { link, sent, session } = create(0);
    link.attach(makeViewer());
    await session.start();
    expect(sent).to.deep.equal(['{"type":"ended","reason":"busy"}']);
    link.end('closed');
  });

  it('forgets a second viewer that leaves while it waits', async () => {
    const { client, link, sent, session } = create(0);
    const first = makeViewer();
    link.attach(first);
    const started = session.start();
    (client as { readyState: number }).readyState = WebSocket.CLOSED;
    link.detach(first);
    await started;
    expect(link.status().viewerCount).to.equal(0);
    expect(sent).to.deep.equal([]);
  });

  it('frees the place of a viewer whose socket fails', () => {
    const { client, link, session } = create(0);
    session.start();
    expect(link.status().viewerCount).to.equal(1);
    client.emit('error', new Error('Max payload size exceeded'));
    expect(link.status().viewerCount).to.equal(0);
    client.emit('close');
  });
});
