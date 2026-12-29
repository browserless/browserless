import {
  BQL_LIVE_URL_DEFAULTS,
  type Context,
  type LiveURLCompletion,
  createLiveURL,
  endLiveURL,
  getFinalPathSegment,
  onLiveURLComplete,
} from '@browserless.io/browserless';
import { defineBQLModule } from './module.js';

const typeDefs = /* GraphQL */ `
  extend type Mutation {
    """
    Returns a live URL that lets a person watch the browser, and by default control it.

    A one-off BrowserQL request closes its browser when it returns, and the link ends with it. Use a WebSocket session to keep the browser open while the person works. A new link replaces the open one.
    """
    liveURL(
      """
      The tab to show, as listed by windows. Defaults to the current tab.
      """
      targetId: String
      """
      How long the link works, in milliseconds. Defaults to 30 seconds.
      """
      timeout: Float
      """
      Allow the person to click and type.
      """
      interactable: Boolean = true
      """
      The image format of the stream.
      """
      type: LiveURLStreamType = jpeg
      """
      The image quality from 1 to 100. Ignored for png.
      """
      quality: Int = 70
      """
      Plain text that tells the person what to do. An interactable link with instructions also has a Done button.
      """
      instructions: StringOrInstructions
    ): LiveURLResponse
    """
    Closes a live URL. The browser keeps running.
    """
    closeLiveURL(
      """
      The ID of the live URL to close.
      """
      liveURLId: String!
    ): CloseLiveURLResponse!
  }

  extend type Subscription {
    """
    Streams one completion per live URL of this session.
    """
    liveComplete: LiveURLCompleteEvent!
  }

  enum LiveURLStreamType {
    jpeg
    png
  }

  type LiveURLResponse {
    """
    The browser ID for GET and DELETE /browser/{id}/live/{liveURLId}.
    """
    browserId: String!
    """
    Always null, because sessions have no fixed end.
    """
    browserExpiresAt: Float
    """
    The tab that the link shows.
    """
    targetId: String
    """
    The ID of the live URL.
    """
    liveURLId: String
    """
    The address to give to the person. Anyone who has it can use it.
    """
    liveURL: String
    """
    The applied lifetime in milliseconds.
    """
    timeout: Float
  }

  type CloseLiveURLResponse {
    """
    The ID of the closed live URL.
    """
    liveURLId: String!
  }

  type LiveURLCompleteEvent {
    """
    The ID of the live URL.
    """
    liveURLId: String!
    """
    Why the live URL is complete.
    """
    reason: LiveURLCompleteReason!
    """
    The tab that the link showed.
    """
    targetId: String!
  }

  enum LiveURLCompleteReason {
    """
    The link reached its timeout.
    """
    timeout
    """
    The link was closed or replaced, or its tab was closed.
    """
    closed
    """
    The person clicked Done.
    """
    userDone
    """
    The person left. The link stays open until it ends.
    """
    viewerDisconnected
  }

  """
  Plain text instructions.
  """
  scalar StringOrInstructions
`;

const browserIdOf = (context: Context): string =>
  getFinalPathSegment(context.getBrowserInstance().wsEndpoint() ?? '') ?? '';

/** Adds live URLs to BrowserQL and to the agent commands. */
export const liveURLModule = defineBQLModule({
  name: 'live',
  typeDefs,
  resolvers: {
    Mutation: {
      liveURL: async (_source, args: Record<string, unknown>, context) => {
        // GraphQL treats an explicit null as "not given".
        const options = Object.fromEntries(
          Object.entries(args).filter(([, value]) => value !== null),
        );
        // The schema fills in a quality, and png does not have one.
        if (options.type === 'png') delete options.quality;
        options.targetId ??=
          (await context.getBrowser()).getCurrentTargetId() ?? undefined;
        return createLiveURL(
          context.getBrowserInstance(),
          options,
          BQL_LIVE_URL_DEFAULTS,
          context.getConfig().getExternalAddress(),
        );
      },
      closeLiveURL: (_source, { liveURLId }, context) => {
        if (endLiveURL(browserIdOf(context), liveURLId) === 'unknown') {
          throw new Error('Unknown liveURLId for this session.');
        }
        return { liveURLId };
      },
    },
  },
  subscriptionResolvers: {
    liveComplete: async (_source, _args, context) => {
      const events: LiveURLCompletion[] = [];
      let closed = false;
      let wake = () => {};
      let unregister = () => {};
      const unsubscribe = onLiveURLComplete(browserIdOf(context), (event) => {
        events.push(event);
        wake();
      });
      const close = async () => {
        closed = true;
        unsubscribe();
        unregister();
        wake();
        return { done: true as const, value: undefined };
      };
      try {
        unregister = context.onClose(close);
      } catch (error) {
        await close();
        throw error;
      }
      return {
        async next() {
          while (!closed && !events.length) {
            await new Promise<void>((resolve) => (wake = resolve));
          }
          return closed
            ? close()
            : { done: false, value: { liveComplete: events.shift() } };
        },
        return: close,
        [Symbol.asyncIterator]() {
          return this;
        },
      };
    },
  },
});
