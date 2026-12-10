import {
  Browserless,
  Config,
  InvalidConfig,
  Logger,
  Metrics,
  Telemetry,
} from '@browserless.io/browserless';

(async () => {
  const config = new Config();
  const metrics = new Metrics();
  const browserless = new Browserless({ config, metrics });
  // The OSS Dockerfiles set the image name; source dev/watch runs do not.
  const telemetry = process.env.BROWSERLESS_IMAGE
    ? new Telemetry(config, metrics)
    : undefined;
  const logger = new Logger('index.js');
  let exitCode = 0;
  browserless
    .start()
    .then(() => telemetry?.start())
    .catch((err) => {
      // Only invalid config fails the process; anything else keeps the
      // existing unhandled-rejection behavior.
      if (!(err instanceof InvalidConfig)) throw err;
      // console.error, not the logger: DEBUG can silence the logger.
      console.error(`Failed to start: ${err.message}`);
      exitCode = 1;
      process.exit(exitCode);
    });

  process
    .on('unhandledRejection', async (reason, promise) => {
      console.error('Unhandled Rejection at:', promise, 'reason:', reason);
    })
    .once('uncaughtException', async (err, origin) => {
      console.error('Unhandled exception at:', origin, 'error:', err);
      await telemetry?.stop();
      await browserless.stop();
      process.exit(1);
    })
    .once('SIGTERM', async () => {
      logger.info(`SIGTERM received, saving and closing down`);
      await telemetry?.stop();
      await browserless.stop();
      process.exit(0);
    })
    .once('SIGINT', async () => {
      logger.info(`SIGINT received, saving and closing down`);
      await telemetry?.stop();
      await browserless.stop();
      process.exit(0);
    })
    .once('SIGHUP', async () => {
      logger.info(`SIGHUP received, saving and closing down`);
      await telemetry?.stop();
      await browserless.stop();
      process.exit(0);
    })
    .once('SIGUSR2', async () => {
      logger.info(`SIGUSR2 received, saving and closing down`);
      await telemetry?.stop();
      await browserless.stop();
      process.exit(0);
    })
    .once('exit', () => {
      logger.info(`Process is finished, exiting`);
      process.exit(exitCode);
    });
})();
