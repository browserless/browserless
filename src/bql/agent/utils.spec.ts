import { expect } from 'chai';
import type { WebSocket } from 'ws';
import {
  CDPSocketClosedError,
  errorTypeForAgent,
  parseEnvelope,
} from './utils.js';

const run = (raw: string) => {
  const sent: unknown[] = [];
  const reasons: string[] = [];
  const client = {
    send: (data: string) => sent.push(JSON.parse(data)),
  } as unknown as WebSocket;
  const result = parseEnvelope(Buffer.from(raw), client, (reason) =>
    reasons.push(reason),
  );
  return { result, sent, reasons };
};

describe('parseEnvelope', function () {
  for (const raw of [
    'null',
    '[]',
    '[1]',
    '1',
    '"x"',
    'true',
    '{"id":1}',
    '{"id":{},"method":"goto"}',
    '{"id":1,"method":{"toString":1}}',
    '{"id":1,"method":["goto"]}',
  ]) {
    it(`rejects ${raw} without throwing`, function () {
      const { result, sent, reasons } = run(raw);
      expect(result).to.equal(null);
      expect(reasons).to.deep.equal(['missing_id_or_method']);
      expect(sent).to.have.length(1);
    });
  }

  it('echoes a valid id on rejection and null otherwise', function () {
    expect((run('{"id":7}').sent[0] as { id: unknown }).id).to.equal(7);
    expect((run('{"id":{}}').sent[0] as { id: unknown }).id).to.equal(null);
  });

  it('rejects invalid JSON', function () {
    const { result, reasons } = run('{');
    expect(result).to.equal(null);
    expect(reasons).to.deep.equal(['invalid_json']);
  });

  it('accepts a well-formed envelope', function () {
    const { result, sent } = run('{"id":"a","method":"goto","params":{}}');
    expect(result).to.deep.equal({ id: 'a', method: 'goto', params: {} });
    expect(sent).to.have.length(0);
  });
});

describe('errorTypeForAgent', () => {
  it('reports unsupported iframe selectors as invalid parameters', () => {
    expect(
      errorTypeForAgent(
        new Error('Deep iframe selectors are not supported'),
        'click',
      ),
    ).to.deep.equal({
      code: 'INVALID_PARAMS',
      message:
        'Deep iframe selectors are not supported. This feature may require Browserless cloud or enterprise.',
      retryable: false,
    });
  });

  it('distinguishes timeouts, browser exits and unknown failures', () => {
    for (const [error, method, expected] of [
      [
        new Error('Timeout waiting for DOM selector'),
        'click',
        'SELECTOR_NOT_FOUND',
      ],
      [new Error('Navigation timeout'), 'goto', 'NAVIGATION_TIMEOUT'],
      [
        new CDPSocketClosedError('Runtime.evaluate', {
          url: 'ws://localhost/devtools/browser/test',
        }),
        'evaluate',
        'BROWSER_CRASHED',
      ],
      [new Error('Unexpected failure'), 'click', 'INTERNAL_ERROR'],
    ] as const) {
      expect(errorTypeForAgent(error, method).code).to.equal(expected);
    }
  });
});
