import type { Connection } from 'puppeteer-core';

/** Opens a raw CDP connection to a browser or to one of its pages. */
export const connectCDP = async (url: string): Promise<Connection> => {
  const { Connection: RawConnection } = await import('puppeteer-core');
  const { NodeWebSocketTransport } =
    await import('puppeteer-core/internal/node/NodeWebSocketTransport.js');
  const logger = () => undefined;
  const transport = await NodeWebSocketTransport.create(url, undefined, logger);
  const Constructor = RawConnection as unknown as new (
    ...args: unknown[]
  ) => Connection;
  return new Constructor(
    url,
    transport,
    undefined,
    undefined,
    undefined,
    undefined,
    logger,
  );
};
