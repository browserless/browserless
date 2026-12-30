import { type AddressInfo, createServer } from 'node:net';
import {
  BQL_LIVE_URL_DEFAULTS,
  BadRequest,
  ChromiumCDP,
  LiveURLDefaults,
  NotFound,
  REST_LIVE_URL_DEFAULTS,
  createLiveURL,
  listBrowserPages,
  parseLiveURLOptions,
} from '@browserless.io/browserless';
import { expect } from 'chai';
import { once } from 'node:events';

const PAID_OPTIONS = [
  'mode',
  'detached',
  'fileUpload',
  'resizable',
  'showBrowserInterface',
  'allowUserNavigation',
  'allowCloseBrowser',
  'showTimer',
  'instructionsTitle',
  'instructionsFormat',
  'instructionsLayout',
  'steps',
  'currentStep',
  'doneLabel',
  'failLabel',
  'requesterName',
  'captureScale',
  'compressed',
  'emulateComponents',
];

describe('parseLiveURLOptions', () => {
  const parse = (
    input: unknown,
    defaults: LiveURLDefaults = REST_LIVE_URL_DEFAULTS,
  ) => parseLiveURLOptions(input, defaults);

  const refuses = (input: unknown, message: string) => {
    expect(() => parse(input), JSON.stringify(input)).to.throw(
      BadRequest,
      message,
    );
  };

  it('fills in the REST defaults when nothing is given', () => {
    for (const input of [undefined, null, '', {}, { timeout: undefined }]) {
      expect(parse(input)).to.deep.equal({
        targetId: undefined,
        interactable: false,
        timeout: 900_000,
        quality: 70,
        type: 'jpeg',
        instructions: undefined,
      });
    }
  });

  it('fills in the BrowserQL defaults when nothing is given', () => {
    expect(parse({}, BQL_LIVE_URL_DEFAULTS)).to.deep.equal({
      targetId: undefined,
      interactable: true,
      timeout: 30_000,
      quality: 70,
      type: 'jpeg',
      instructions: undefined,
    });
  });

  it('keeps valid values', () => {
    const options = {
      targetId: 'ABC',
      interactable: true,
      timeout: 1,
      quality: 1,
      type: 'jpeg',
      instructions: 'Type the code',
    };
    expect(parse(options)).to.deep.equal(options);
    expect(parse({ quality: 100 }).quality).to.equal(100);
    expect(parse({ interactable: false }).interactable).to.equal(false);
    expect(parse({ type: 'png' }).type).to.equal('png');
    expect(parse({ type: 'png', quality: 100 }).type).to.equal('png');
  });

  it('caps the timeout at the longest one that is allowed', () => {
    expect(parse({ timeout: 900_000 }).timeout).to.equal(900_000);
    expect(parse({ timeout: 900_001 }).timeout).to.equal(900_000);
    const longest = 2_147_483_647;
    for (const timeout of [longest, longest + 1]) {
      expect(parse({ timeout }, BQL_LIVE_URL_DEFAULTS).timeout).to.equal(
        longest,
      );
    }
  });

  it('trims and cuts the instructions', () => {
    expect(parse({ instructions: ' x ' }).instructions).to.equal('x');
    expect(parse({ instructions: '  ' }).instructions).to.equal(undefined);
    expect(
      parse({ instructions: 'x'.repeat(2049) }).instructions,
    ).to.have.length(2048);
  });

  it('refuses a body that is not an object', () => {
    for (const input of [[], [{}], 'text', 1, true]) {
      refuses(input, 'Request body must be a JSON object.');
    }
  });

  it('refuses wrong types and values', () => {
    for (const targetId of [1, null, {}]) {
      refuses({ targetId }, `The 'targetId' value must be a string.`);
    }
    for (const interactable of ['yes', 1, null]) {
      refuses({ interactable }, `The 'interactable' value must be a boolean.`);
    }
    for (const type of ['webp', 'JPEG', 1, null]) {
      refuses({ type }, `The 'type' value must be "jpeg" or "png".`);
    }
    for (const quality of [0, -1, 101, 1.5, '70', null, NaN]) {
      refuses({ quality }, '"quality" must be between "1" or "100"');
    }
    for (const timeout of [0, -1, 1.5, '1000', null, NaN, Infinity]) {
      refuses(
        { timeout },
        `The 'timeout' value must be a whole number of milliseconds greater than 0. Received "${timeout}".`,
      );
    }
    for (const instructions of [{ text: 'x' }, ['x'], 1, null]) {
      refuses({ instructions }, `The 'instructions' value must be a string.`);
    }
  });

  it('refuses a low quality for png', () => {
    for (const quality of [1, 50, 99]) {
      refuses(
        { type: 'png', quality },
        '"type" must be "jpeg" when setting a quality',
      );
    }
    refuses(
      { type: 'png', quality: 101 },
      '"quality" must be between "1" or "100"',
    );
  });

  it('refuses every option that it does not know by name', () => {
    for (const name of [...PAID_OPTIONS, 'toString', 'unknown']) {
      for (const value of [true, null, 0, '']) {
        refuses(
          { [name]: value },
          `"${name}" is not available in open source Browserless.`,
        );
      }
      expect(() => parse({ [name]: undefined })).to.not.throw();
    }
  });
});

describe('A browser that has just stopped', () => {
  it('is reported as not found', async () => {
    const server = createServer().listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    server.close();
    await once(server, 'close');
    // The address outlives the process for a moment.
    const browser = Object.create(ChromiumCDP.prototype, {
      wsEndpoint: {
        value: () => `ws://127.0.0.1:${port}/devtools/browser/x`,
      },
    }) as ChromiumCDP;
    for (const work of [
      () => listBrowserPages(browser),
      () => createLiveURL(browser, {}, REST_LIVE_URL_DEFAULTS, 'http://x'),
    ]) {
      const error = await work().then(
        () => null,
        (reason) => reason,
      );
      expect(error).to.be.instanceOf(NotFound);
      expect(error.message).to.equal('The browser or the tab has just closed.');
    }
  });
});
