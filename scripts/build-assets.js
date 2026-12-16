#!/usr/bin/env node
/* global process */
import { cp, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export async function syncPublicAssets() {
  const destination = new URL('../static/assets', import.meta.url);
  await rm(destination, { recursive: true, force: true });
  await cp(new URL('../assets/', import.meta.url), destination, {
    recursive: true,
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  // tsc emits JavaScript, not the GraphQL files read by the schema loader.
  await cp(
    new URL('../src/bql/schema/base/', import.meta.url),
    new URL('../build/bql/schema/base/', import.meta.url),
    { recursive: true },
  );
  await syncPublicAssets();
}
