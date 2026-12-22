import {
  BrowserInstance,
  Config,
  Logger,
  Request,
} from '@browserless.io/browserless';
import { expect } from 'chai';
import Sinon from 'sinon';

import functionHandler from './handler.js';

const runHandler = async (
  options: Parameters<typeof functionHandler>[2],
): Promise<{ browserWSEndpoint: string; gotoURL: string }> => {
  const config = new Config();
  const logger = {
    debug: Sinon.stub(),
    error: Sinon.stub(),
    trace: Sinon.stub(),
    warn: Sinon.stub(),
  } as unknown as Logger;
  const page = {
    close: Sinon.stub().resolves(),
    evaluate: Sinon.stub().resolves({ contentType: 'text/plain', payload: '' }),
    goto: Sinon.stub().resolves(),
    on: Sinon.stub(),
    removeAllListeners: Sinon.stub(),
    setRequestInterception: Sinon.stub().resolves(),
  };
  const browser = {
    newPage: Sinon.stub().resolves(page),
    wsEndpoint: () => 'ws://127.0.0.1:9222/devtools/browser/abc123',
  } as unknown as BrowserInstance;
  const req = {
    body: 'export default async () => {}',
    headers: {},
  } as unknown as Request;

  await functionHandler(config, logger, options)(req, browser);

  return {
    browserWSEndpoint: page.evaluate.firstCall.args[1],
    gotoURL: page.goto.firstCall.args[0],
  };
};

describe('function handler', () => {
  afterEach(() => Sinon.restore());

  it('uses the server address when no override is given', async () => {
    const config = new Config();
    const { browserWSEndpoint, gotoURL } = await runHandler({
      connectToken: 'secret',
    });

    expect(gotoURL).to.equal(
      new URL('/function/index.html', config.getServerAddress()).href,
    );
    expect(browserWSEndpoint).to.equal(
      new URL(
        '/function/connect/abc123/?token=secret',
        config.getServerWebSocketAddress(),
      ).href,
    );
  });

  it('routes the page and its WebSocket through an overridden address', async () => {
    const { browserWSEndpoint, gotoURL } = await runHandler({
      connectToken: 'secret',
      serverAddress: 'http://127.0.0.1:12345',
    });

    expect(gotoURL).to.equal('http://127.0.0.1:12345/function/index.html');
    expect(browserWSEndpoint).to.equal(
      'ws://127.0.0.1:12345/function/connect/abc123/?token=secret',
    );
  });

  it('uses a secure WebSocket for an HTTPS override', async () => {
    const { browserWSEndpoint, gotoURL } = await runHandler({
      connectToken: 'secret',
      serverAddress: 'https://browserless.example:8443',
    });

    expect(gotoURL).to.equal(
      'https://browserless.example:8443/function/index.html',
    );
    expect(browserWSEndpoint).to.equal(
      'wss://browserless.example:8443/function/connect/abc123/?token=secret',
    );
  });

  it('keeps the server address when the override is null', async () => {
    const config = new Config();
    const { gotoURL } = await runHandler({
      connectToken: null,
      serverAddress: null,
    });

    expect(gotoURL).to.equal(
      new URL('/function/index.html', config.getServerAddress()).href,
    );
  });
});
