import { strict as assert } from 'node:assert';
import {
  attachFiles,
  inferMimeType,
  resolveMaxFileTransferBytes,
} from './files.js';

describe('Agent file transfers', () => {
  it('rejects disabled file inputs by default', () => {
    const input = { tagName: 'INPUT', type: 'file', disabled: true, files: [] };
    assert.deepEqual(
      attachFiles.call(input as unknown as HTMLInputElement, [
        { content: 'YQ==' },
      ]),
      {
        ok: false,
        error: 'InvalidTarget',
      },
    );
    assert.deepEqual(input.files, []);
  });

  it('honors a valid cap and uses the default or ceiling otherwise', () => {
    for (const [header, mib] of [
      ['10', 10],
      ['0', 50],
      ['abc', 50],
      ['500', 50],
    ] as const) {
      assert.equal(resolveMaxFileTransferBytes(header), mib * 1024 * 1024);
    }
    assert.equal(inferMimeType('sample.CSV'), 'text/csv');
    assert.equal(inferMimeType('sample.unknown'), 'application/octet-stream');
  });
});
