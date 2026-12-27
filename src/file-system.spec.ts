import { Config, FileSystem, noop } from '@browserless.io/browserless';
import { rejects } from 'node:assert/strict';
import { readFile, unlink, writeFile } from 'fs/promises';
import { expect } from 'chai';

const filePath = '/tmp/_browserless_test_fs_';

class CustomConfig extends Config {
  public override getAESKey(): Buffer {
    return Buffer.from('synthetic-sdk-key-for-fs!');
  }
}

describe('File-System', () => {
  afterEach(async () => unlink(filePath).catch(noop));

  it('rejects encrypted writes when constructed without a token', async () => {
    const config = new Config();
    config.setToken(null);
    const f = new FileSystem(config);

    await rejects(f.append(filePath, 'first', true), /token/i);
    config.setToken('test-token-configured-later');
    await rejects(f.append(filePath, 'second', true), /token/i);
    await rejects(readFile(filePath), { code: 'ENOENT' });
  });

  it('rejects encrypted writes when the configured token yields the legacy key', async () => {
    const config = new Config();
    config.setToken('browserless');
    const f = new FileSystem(config);

    await rejects(f.append(filePath, 'entry', true), /token/i);
    await rejects(readFile(filePath), { code: 'ENOENT' });
  });

  it('saves and encodes files', async () => {
    const mySecretContents = 'pony-foo';
    const config = new Config();
    config.setToken('browserless.io');
    const f = new FileSystem(config);

    await f.append(filePath, mySecretContents, true);

    expect(await new FileSystem(config).read(filePath, true)).to.eql([
      mySecretContents,
    ]);
    const rawText = (await readFile(filePath)).toString();

    expect(rawText).to.match(/^v2\./);
    expect(rawText).to.not.include(mySecretContents);
  });

  it('reads an existing file and preserves its entries on append', async () => {
    const config = new Config();
    config.setToken('test-original-persistence-token');
    // A file written by the previous format with the synthetic token above.
    await writeFile(
      filePath,
      '71da1e5bb742ae943cf3e1fbf1076ea5.31323334353637383930616263646566',
    );
    const writer = new FileSystem(config);
    expect(await writer.read(filePath, true)).to.eql(['saved café']);

    await writer.append(filePath, 'new 🐎', true);

    expect(await readFile(filePath, 'utf8')).to.match(/^v2\./);
    expect(await new FileSystem(config).read(filePath, true)).to.eql([
      'saved café',
      'new 🐎',
    ]);
  });

  it('uses the SDK key even without a token and after token rotation', async () => {
    const config = new CustomConfig();
    config.setToken(null);
    const writer = new FileSystem(config);
    await writer.append(filePath, 'with SDK key', true);
    const [, salt, iv] = (await readFile(filePath, 'utf8')).split('.');
    await writer.append(filePath, 'second entry', true);
    const [, nextSalt, nextIv] = (await readFile(filePath, 'utf8')).split('.');
    expect(nextSalt).to.equal(salt);
    expect(nextIv).not.to.equal(iv);

    config.setToken('replacement-token');
    expect(await new FileSystem(config).read(filePath, true)).to.eql([
      'with SDK key',
      'second entry',
    ]);
  });

  it('reads v1 files written with the token even when an SDK key is set', async () => {
    const config = new CustomConfig();
    config.setToken('test-original-persistence-token');
    await writeFile(
      filePath,
      'v1.6005f0e6848d9723630db02186982326.a183f0c2a89e5a71fb15d2e8.06f31b03f47a0560c14760.5f8a7f30581d1645cfd08dbf34c1e327',
    );
    expect(await new FileSystem(config).read(filePath, true)).to.eql([
      'saved by v1',
    ]);
  });

  it('requires the original token to read a new encrypted file', async () => {
    const config = new Config();
    config.setToken('test-original-persistence-token');
    await new FileSystem(config).append(filePath, 'saved', true);

    config.setToken('unrelated-test-token');
    await rejects(new FileSystem(config).read(filePath, true));
  });

  it('keeps existing encrypted files readable after a token change', async () => {
    const config = new Config();
    config.setToken('test-original-persistence-token');
    const reader = new FileSystem(config);
    const writer = new FileSystem(config);
    await writer.append(filePath, 'before', true);

    config.setToken('test-replacement-token');
    await writer.append(filePath, 'after', true);

    expect(await reader.read(filePath, true)).to.eql(['before', 'after']);
  });

  it('saves files without encoding', async () => {
    const mySecretContents = 'pony-foo';
    const config = new Config();
    config.setToken(null);
    const f = new FileSystem(config);

    await f.append(filePath, mySecretContents, false);

    expect(await f.read(filePath, false)).to.eql([mySecretContents]);
    const rawText = (await readFile(filePath)).toString();

    expect(rawText.toString()).to.include(mySecretContents);
  });

  it('appends newlines to files and encodes them', async () => {
    const mySecretContents = 'pony-foo';
    const moreSecretContents = 'pony-pony-foo-foo';
    const config = new Config();
    config.setToken('browserless.io');
    const f = new FileSystem(config);

    await f.append(filePath, mySecretContents, true);

    expect(await f.read(filePath, true)).to.eql([mySecretContents]);

    await f.append(filePath, moreSecretContents, true);

    expect(await f.read(filePath, true)).to.eql([
      mySecretContents,
      moreSecretContents,
    ]);
    const rawText = (await readFile(filePath)).toString();

    expect(rawText).to.not.include(mySecretContents);
    expect(rawText).to.not.include(moreSecretContents);
  });

  it('appends newlines to files and does not encode them', async () => {
    const mySecretContents = 'pony-foo';
    const moreSecretContents = 'pony-pony-foo-foo';
    const config = new Config();
    config.setToken('browserless.io');
    const f = new FileSystem(config);

    await f.append(filePath, mySecretContents, false);

    expect(await f.read(filePath, false)).to.eql([mySecretContents]);

    await f.append(filePath, moreSecretContents, false);

    expect(await f.read(filePath, false)).to.eql([
      mySecretContents,
      moreSecretContents,
    ]);
    const rawText = (await readFile(filePath)).toString();

    expect(rawText).to.include(mySecretContents);
    expect(rawText).to.include(moreSecretContents);
  });
});
