/* global fetch, console, process */
import { cp, mkdtemp, rm } from 'fs/promises';
import { Readable } from 'stream';
import { existsSync } from 'fs';
import { join } from 'path';
import os from 'os';
import { pipeline } from 'stream/promises';

import { deleteAsync } from 'del';
import gunzip from 'gunzip-maybe';
import tar from 'tar-fs';

const registryURL = 'https://registry.npmjs.org/@browserless.io/debugger/';
const debuggerDir = join(process.cwd(), 'static', 'debugger');

const lastFromArr = (arr) => arr[arr.length - 1];
const dlAndExtract = async (url, staging) => {
  const response = await fetch(url);
  await pipeline(
    // @ts-ignore
    Readable.fromWeb(response.body),
    gunzip(),
    tar.extract(staging),
  );
};

const getLatestVersion = async () => {
  const response = await fetch(registryURL);
  const json = await response.json();
  const latest = lastFromArr(Object.keys(json.versions));
  return json.versions[latest];
};

(async () => {
  if (existsSync(debuggerDir)) {
    await deleteAsync(debuggerDir);
  }

  const dist = await getLatestVersion()
    .then((version) => version.dist.tarball)
    .catch((error) => {
      console.error(`Couldn't fetch latest debugger version: ${error.message}`);
      process.exit(1);
    });

  const staging = await mkdtemp(join(os.tmpdir(), 'browserless-debugger-'));
  try {
    await dlAndExtract(dist, staging).catch((error) => {
      throw new Error(`Couldn't download debugger: ${error.message}`);
    });
    await cp(join(staging, 'package', 'static'), debuggerDir, {
      recursive: true,
    });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(`An error occurred: ${error.message}`);
  process.exit(1);
});
