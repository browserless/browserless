/**
 * The page that a person opens. It is embedded here, because a file in
 * `static/` would be reachable with live URLs switched off.
 */
export const liveViewerPage = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Live view</title>
<link rel="icon" href="data:,">
<style>
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { height: 100%; margin: 0; }
  body {
    display: flex; flex-direction: column; overflow: hidden;
    background: #16181d; color: #f2f3f5; font: 16px/1.5 system-ui, sans-serif;
  }
  header {
    display: flex; align-items: center; gap: 16px; padding: 12px 16px;
    background: #23262e;
  }
  #instructions {
    flex: 1; max-height: 30vh; overflow: auto; white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  button {
    padding: 8px 20px; border: 0; border-radius: 6px; cursor: pointer;
    background: #4c7dff; color: #fff; font: inherit;
  }
  button.secondary { background: #4a4f5c; }
  button:focus-visible, input:focus-visible { outline: 2px solid #fff; }
  main {
    position: relative; flex: 1; min-height: 0; display: flex;
    align-items: center; justify-content: center; overflow: hidden;
  }
  canvas { display: block; touch-action: none; }
  #keys {
    position: absolute; top: 0; left: 0; width: 1px; height: 1px; padding: 0;
    border: 0; opacity: 0; resize: none;
  }
  #status { margin: 0; padding: 24px; font-size: 20px; text-align: center; }
  #dialog {
    position: absolute; top: 24px; width: min(420px, calc(100% - 32px));
    padding: 20px; border-radius: 8px; background: #fff; color: #16181d;
    box-shadow: 0 8px 40px rgba(0, 0, 0, .5);
  }
  #message {
    margin: 0 0 16px; max-height: 40vh; overflow: auto; white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  #answer { width: 100%; margin-bottom: 16px; padding: 8px; font: inherit; }
</style>
</head>
<body>
<header id="bar" hidden>
  <div id="instructions"></div>
  <button id="done" type="button" title="Press F6 to move here"
    aria-keyshortcuts="F6" hidden></button>
</header>
<main id="main">
  <p id="status" role="status">Connecting…</p>
  <canvas id="screen" hidden></canvas>
  <textarea id="keys" aria-label="Keyboard input for the live view"
    autocapitalize="off" autocomplete="off" autocorrect="off"
    spellcheck="false" tabindex="-1"></textarea>
  <form id="dialog" role="dialog" aria-labelledby="message" hidden>
    <p id="message"></p>
    <input id="answer" aria-labelledby="message" autocomplete="off">
    <button id="accept">OK</button>
    <button id="dismiss" class="secondary" type="button">Cancel</button>
  </form>
</main>
<script>
(() => {
  'use strict';
  const element = (id) => document.getElementById(id);
  const main = element('main');
  const status = element('status');
  const screen = element('screen');
  const keys = element('keys');
  const dialog = element('dialog');
  const context = screen.getContext('2d');

  const endings = {
    notFound: 'This link is not valid.',
    busy: 'Someone else is already viewing this browser.',
    closed: 'This live view was closed.',
    timeout: 'This link has expired.',
    userDone: 'Thanks, you are done.',
    lost: 'Connection lost.',
  };
  const namedKeys = [
    'Enter', 'Tab', 'Escape', 'Backspace', 'Delete', 'ArrowUp', 'ArrowDown',
    'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Shift',
  ];

  let size = { width: 1, height: 1 };
  let interactable = false;
  let ended = false;
  let socket;

  const end = (reason) => {
    if (ended) return;
    ended = true;
    status.textContent = endings[reason] || endings.closed;
    status.hidden = false;
    screen.hidden = true;
    dialog.hidden = true;
    element('bar').hidden = true;
  };
  const send = (message) => {
    if (!ended && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  };

  const fit = () => {
    const scale = Math.min(
      main.clientWidth / size.width,
      main.clientHeight / size.height,
      1,
    );
    screen.style.width = size.width * scale + 'px';
    screen.style.height = size.height * scale + 'px';
  };
  addEventListener('resize', fit);
  new ResizeObserver(fit).observe(main);

  let received = 0;
  let drawn = 0;
  const draw = async (data) => {
    const order = ++received;
    const image = await createImageBitmap(new Blob([data])).catch(() => null);
    // Pictures can finish decoding in another order than they arrived in.
    if (image && !ended && order > drawn) {
      drawn = order;
      screen.width = image.width;
      screen.height = image.height;
      context.drawImage(image, 0, 0);
      if (screen.hidden) {
        status.hidden = true;
        screen.hidden = false;
        fit();
      }
    }
    if (image) image.close();
  };

  const closeDialog = () => {
    dialog.hidden = true;
    keys.focus({ preventScroll: true });
  };
  const answerDialog = (accept) => {
    send({ type: 'dialog', accept, text: element('answer').value });
    closeDialog();
  };
  dialog.addEventListener('submit', (event) => {
    event.preventDefault();
    answerDialog(true);
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') answerDialog(false);
  });
  element('dismiss').addEventListener('click', () => answerDialog(false));

  const handlers = {
    size: (message) => {
      size = message;
      fit();
    },
    ready: (message) => {
      interactable = message.interactable;
      element('instructions').textContent = message.instructions || '';
      element('done').textContent = message.doneLabel || '';
      element('done').hidden = !message.doneLabel;
      element('bar').hidden = !message.instructions;
      if (interactable) keys.focus({ preventScroll: true });
      fit();
    },
    dialog: ({ kind, message, value }) => {
      element('message').textContent = message || 'Leave this page?';
      element('answer').hidden = kind !== 'prompt';
      element('answer').value = value || '';
      element('accept').hidden = !interactable;
      element('dismiss').hidden = !interactable || kind === 'alert';
      dialog.hidden = false;
      if (interactable) {
        element(kind === 'prompt' ? 'answer' : 'accept').focus();
      }
    },
    dialogClosed: closeDialog,
    ended: (message) => end(message.reason),
  };

  element('done').addEventListener('click', () => send({ type: 'done' }));

  const modifiersOf = (event) =>
    (event.altKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) |
    (event.metaKey ? 4 : 0) | (event.shiftKey ? 8 : 0);

  const buttons = { 0: 'left', 2: 'right' };
  let click = { time: 0, x: 0, y: 0, button: -1, count: 0 };
  let move = null;
  const flushMove = () => {
    if (move) send(move);
    move = null;
  };
  const mouse = (name, event, extra) => {
    const area = screen.getBoundingClientRect();
    return Object.assign({
      type: 'mouse',
      event: name,
      x: ((event.clientX - area.left) / area.width) * size.width,
      y: ((event.clientY - area.top) / area.height) * size.height,
      button: buttons[event.button] || 'none',
      buttons: event.buttons,
      clickCount: 0,
      modifiers: modifiersOf(event),
    }, extra);
  };
  const press = (event) => {
    const repeated =
      event.timeStamp - click.time < 500 && click.button === event.button &&
      Math.hypot(event.clientX - click.x, event.clientY - click.y) < 5;
    click = {
      time: event.timeStamp,
      x: event.clientX,
      y: event.clientY,
      button: event.button,
      count: repeated ? (click.count % 3) + 1 : 1,
    };
    flushMove();
    send(mouse('down', event, { clickCount: click.count }));
  };

  // A finger can tap, scroll or drag, so its press waits until that is clear.
  // To scroll, it moves up or down at once. Every other way drags.
  let touch = null;
  const pressTouch = () => {
    const { start } = touch;
    touch = null;
    keys.focus({ preventScroll: true });
    press(start);
    return start;
  };
  const moveTouch = (event) => {
    const { start, last } = touch;
    if (last === start) {
      const aside = Math.abs(event.clientX - start.clientX);
      const along = Math.abs(event.clientY - start.clientY);
      if (Math.hypot(aside, along) < 10) return;
      if (aside > along || event.timeStamp - start.timeStamp > 500) {
        pressTouch();
        return;
      }
    }
    const from = mouse('wheel', last);
    const to = mouse('wheel', event);
    send(mouse('wheel', start, {
      button: 'none',
      buttons: 0,
      deltaX: from.x - to.x,
      deltaY: from.y - to.y,
    }));
    touch.last = event;
  };

  // A second finger does nothing.
  const ignored = (event) =>
    !interactable || (event.pointerType === 'touch' && !event.isPrimary);
  // Pointer events only. Mouse events do not follow a cancelled pointerdown.
  screen.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (ignored(event)) return;
    if (event.pointerType === 'touch') {
      touch = { start: event, last: event };
      return;
    }
    keys.focus({ preventScroll: true });
    if (!buttons[event.button]) return;
    screen.setPointerCapture(event.pointerId);
    press(event);
  });
  screen.addEventListener('pointerup', (event) => {
    if (ignored(event) || !buttons[event.button]) return;
    if (touch && touch.last !== touch.start) {
      touch = null;
      return;
    }
    const at = touch ? pressTouch() : event;
    flushMove();
    send(mouse('up', at, { buttons: event.buttons, clickCount: click.count }));
  });
  // The system can take the pointer away. That sends no pointerup.
  screen.addEventListener('pointercancel', (event) => {
    if (ignored(event)) return;
    if (touch) {
      touch = null;
      return;
    }
    const { x: clientX, y: clientY, button, count: clickCount } = click;
    if (!buttons[button]) return;
    flushMove();
    send(mouse('up', { clientX, clientY, button, buttons: 0 }, { clickCount }));
  });
  screen.addEventListener('pointermove', (event) => {
    if (ignored(event)) return;
    if (touch) moveTouch(event);
    if (touch) return;
    if (!move) requestAnimationFrame(flushMove);
    // Without the held button, a move selects no text and drags no element.
    const button =
      event.buttons & 1 ? 'left' : event.buttons & 2 ? 'right' : 'none';
    move = mouse('move', event, { button });
  });
  screen.addEventListener('wheel', (event) => {
    event.preventDefault();
    if (!interactable) return;
    const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 800 : 1;
    send(mouse('wheel', event, {
      button: 'none',
      deltaX: event.deltaX * unit,
      deltaY: event.deltaY * unit,
    }));
  }, { passive: false });
  screen.addEventListener('contextmenu', (event) => event.preventDefault());

  const sendText = () => {
    if (keys.value) send({ type: 'text', text: keys.value });
    keys.value = '';
  };
  const held = new Set();
  const sendKey = (key, down, event) =>
    send({ type: 'key', key, down, modifiers: modifiersOf(event) });
  const shortcutOf = (event) => {
    const key = /^[a-z]$/i.test(event.key)
      ? event.key.toLowerCase()
      : (/^Key([A-Z])$/.exec(event.code) || ['', ''])[1].toLowerCase();
    return (event.shiftKey ? ['z'] : ['a', 'c', 'x', 'y', 'z']).includes(key)
      ? key
      : null;
  };
  keys.addEventListener('keydown', (event) => {
    // Letters such as "ö" have no key event of their own. They arrive as text.
    if (event.isComposing || event.getModifierState('AltGraph')) return;
    const command = event.ctrlKey || event.metaKey;
    // Tab goes to the streamed page, so the keyboard needs another way out.
    if (event.key === 'F6' && !element('done').hidden) {
      event.preventDefault();
      element('done').focus();
      return;
    }
    if (namedKeys.includes(event.key)) {
      event.preventDefault();
      if (command || event.altKey) return;
      held.add(event.key);
      sendKey(event.key, true, event);
      return;
    }
    const shortcut = command && !event.altKey && shortcutOf(event);
    if (!shortcut) return;
    event.preventDefault();
    // A Mac sends no keyup while Command is held down.
    sendKey(shortcut, true, event);
    sendKey(shortcut, false, event);
  });
  keys.addEventListener('keyup', (event) => {
    if (event.isComposing || !namedKeys.includes(event.key)) return;
    event.preventDefault();
    // Always sent, so that no key stays down when a modifier was added.
    held.delete(event.key);
    send({ type: 'key', key: event.key, down: false, modifiers: 0 });
  });
  // Another element or window gets the keyup when the focus moves there.
  keys.addEventListener('blur', () => {
    for (const key of held) {
      send({ type: 'key', key, down: false, modifiers: 0 });
    }
    held.clear();
  });
  keys.addEventListener('input', (event) => {
    if (!event.isComposing) sendText();
  });
  keys.addEventListener('compositionend', sendText);
  keys.addEventListener('paste', (event) => {
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain');
    if (text) send({ type: 'text', text });
  });

  const id = new URLSearchParams(location.search).get('i');
  if (!id) return end('notFound');
  // The path of this page is kept, because the server can have a path prefix.
  const address = new URL(
    location.origin + location.pathname.replace(/\/*$/, '/') +
    encodeURIComponent(id),
  );
  address.protocol = address.protocol.replace('http', 'ws');
  socket = new WebSocket(address);
  socket.binaryType = 'arraybuffer';
  socket.addEventListener('message', ({ data }) => {
    if (typeof data !== 'string') return draw(data);
    const message = JSON.parse(data);
    if (Object.hasOwn(handlers, message.type)) handlers[message.type](message);
  });
  socket.addEventListener('close', () => end('lost'));
})();
</script>
</body>
</html>
`;
