#!/usr/bin/env node
import { cp, rm } from 'node:fs/promises';

export async function syncPublicAssets() {
  const destination = new URL('../static/assets', import.meta.url);
  await rm(destination, { recursive: true, force: true });
  await cp(new URL('../assets/', import.meta.url), destination, {
    recursive: true,
  });
}

if (import.meta.main) {
  // tsc emits JavaScript, not the GraphQL files read by the schema loader.
  await cp(
    new URL('../src/bql/schema/base/', import.meta.url),
    new URL('../build/bql/schema/base/', import.meta.url),
    { recursive: true },
  );
  await syncPublicAssets();
}
