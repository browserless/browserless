import * as http from 'http';
import { expect } from 'chai';
import {
  shimLegacyRequests,
  moveTokenToHeader,
} from '@browserless.io/browserless';

describe('Request Shimming', () => {
  describe('headless', () => {
    it('converts headless true', () => {
      const url = 'wss://localhost?headless=true';
      const final = 'wss://localhost/?launch={"headless":true}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('converts headless false', () => {
      const url = 'wss://localhost?headless=false';
      const final = 'wss://localhost/?launch={"headless":false}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('converts headless shell', () => {
      const url = 'wss://localhost?headless=shell';
      const final = 'wss://localhost/?launch={"headless":"shell"}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('does not convert headless options when already set in launch params', () => {
      const url = 'wss://localhost?headless=false&launch={"headless":"shell"}';
      const final = 'wss://localhost/?launch={"headless":"shell"}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('converts legacy headless into prior specified launch options', () => {
      const url = 'wss://localhost?headless=true&launch={"args":["--cool"]}';
      const final =
        'wss://localhost/?launch={"args":["--cool"],"headless":true}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });
  });

  describe('stealth', () => {
    it('converts stealth true', () => {
      const url = 'wss://localhost?stealth=true';
      const final = 'wss://localhost/?launch={"stealth":true}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('converts stealth false', () => {
      const url = 'wss://localhost?stealth=false';
      const final = 'wss://localhost/?launch={"stealth":false}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('does not convert stealth options when already set in launch params', () => {
      const url = 'wss://localhost?stealth=false&launch={"stealth":true}';
      const final = 'wss://localhost/?launch={"stealth":true}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('converts legacy stealth into prior specified launch options', () => {
      const url = 'wss://localhost?stealth=true&launch={"args":["--cool"]}';
      const final =
        'wss://localhost/?launch={"args":["--cool"],"stealth":true}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });
  });

  describe('slowMo', () => {
    it('converts slowMo', () => {
      const url = 'wss://localhost?slowMo=100';
      const final = 'wss://localhost/?launch={"slowMo":100}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('does not convert slowMo options when already set in launch params', () => {
      const url = 'wss://localhost?slowMo=100&launch={"slowMo":500}';
      const final = 'wss://localhost/?launch={"slowMo":500}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('converts legacy slowMo into prior specified launch options', () => {
      const url = 'wss://localhost?slowMo=500&launch={"args":["--cool"]}';
      const final = 'wss://localhost/?launch={"args":["--cool"],"slowMo":500}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });
  });

  describe('ignoreDefaultArgs', () => {
    it('converts ignoreDefaultArgs true', () => {
      const url = 'wss://localhost?ignoreDefaultArgs=true';
      const final = 'wss://localhost/?launch={"ignoreDefaultArgs":true}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('converts ignoreDefaultArgs false', () => {
      const url = 'wss://localhost?ignoreDefaultArgs=false';
      const final = 'wss://localhost/?launch={"ignoreDefaultArgs":false}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('does not convert ignoreDefaultArgs options when already set in launch params', () => {
      const url =
        'wss://localhost?ignoreDefaultArgs=false&launch={"ignoreDefaultArgs":true}';
      const final = 'wss://localhost/?launch={"ignoreDefaultArgs":true}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('converts legacy ignoreDefaultArgs into prior specified launch options', () => {
      const url =
        'wss://localhost?ignoreDefaultArgs&launch={"args":["--cool"]}';
      const final =
        'wss://localhost/?launch={"args":["--cool"],"ignoreDefaultArgs":true}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('handles array options', () => {
      const url = 'wss://localhost?ignoreDefaultArgs=one,two,three';
      const final =
        'wss://localhost/?launch={"ignoreDefaultArgs":["one","two","three"]}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });
  });

  describe('no params', () => {
    it('does not alter URLS when no params are set', () => {
      const url = 'wss://localhost';
      const final = 'wss://localhost/';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('does not alter URLS when unknown params are set', () => {
      const url = 'wss://localhost?silly=banana';
      const final = 'wss://localhost/?silly=banana';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });
  });

  describe('insecure certs', () => {
    it('converts ignoreHTTPSErrors to acceptInsecureCerts', () => {
      const url = 'wss://localhost?ignoreHTTPSErrors';
      const final = 'wss://localhost/?launch={"acceptInsecureCerts":true}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });

    it('acceptInsecureCerts takes precedence over ignoreHTTPSErrors', () => {
      const url =
        'wss://localhost?ignoreHTTPSErrors&launch={"acceptInsecureCerts":false}';
      const final = 'wss://localhost/?launch={"acceptInsecureCerts":false}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });
  });

  describe('CLI switches', () => {
    for (const encoding of ['json', 'base64']) {
      it(`preserves explicit launch arguments with legacy switches (${encoding})`, () => {
        const url = new URL('wss://localhost?--lang=fr&--window-size=800,600');
        const launch = JSON.stringify({
          args: ['--lang=de', '--user-agent=a=b'],
        });
        url.searchParams.set(
          'launch',
          encoding === 'base64'
            ? Buffer.from(launch).toString('base64')
            : launch,
        );

        const shimmed = shimLegacyRequests(url);
        expect(JSON.parse(shimmed.searchParams.get('launch')!)).to.deep.equal({
          args: ['--lang=de', '--user-agent=a=b', '--window-size=800,600'],
        });
        expect(shimmed.searchParams.has('--lang')).to.equal(false);
        expect(shimmed.searchParams.has('--window-size')).to.equal(false);
        const normalized = shimmed.href;
        expect(shimLegacyRequests(shimmed).href).to.equal(normalized);
      });
    }
  });

  describe('malformed launch', () => {
    it('falls back to an empty launch object when launch is not a JSON object', () => {
      // `?launch="foo"` parses to the primitive string "foo"; a legacy param
      // triggers the shim, which then writes onto the parsed launch value. It
      // must fall back to {} rather than throw on the non-object.
      const url = 'wss://localhost?stealth=true&launch="foo"';
      const final = 'wss://localhost/?launch={"stealth":true}';
      const shimmed = shimLegacyRequests(new URL(url));

      expect(decodeURIComponent(shimmed.href)).to.equal(final);
    });
  });

  describe('token shimming', () => {
    for (const [url, expected] of [
      [
        '/profile/%2E/download?token=12345&timeout=5000',
        '/profile/%2E/download?timeout=5000',
      ],
      ['/profile/%2E%2E/download?token=12345', '/profile/%2E%2E/download'],
      ['wss://localhost?token=12345', '/'],
      [
        'https://localhost/profile/%2E/download?token=12345',
        '/profile/%2E/download',
      ],
    ]) {
      it(`preserves the raw pathname in ${url}`, () => {
        const request = {
          url,
          headers: {},
        } as unknown as http.IncomingMessage;

        expect(moveTokenToHeader(request)).to.equal(expected);
        expect(request.headers.authorization).to.equal('Bearer 12345');
      });
    }

    it('converts token query parameters to an authorization header', () => {
      const url = 'wss://localhost?token=12345';
      const shimmed = moveTokenToHeader({
        url,
        headers: {},
      } as unknown as http.IncomingMessage);

      expect(shimmed).not.to.include('?token=');
    });

    it('converts the token to a proper header', () => {
      const url = 'wss://localhost?token=12345';
      const request = { url, headers: {} } as unknown as http.IncomingMessage;

      moveTokenToHeader(request);

      expect(request.headers.authorization).to.eql('Bearer 12345');
    });

    it('does no conversion if an authorization header is already present', () => {
      const oldAuth = 'Bearer foo-bar';
      const url = 'wss://localhost?token=12345';
      const request = {
        url,
        headers: { authorization: oldAuth },
      } as unknown as http.IncomingMessage;

      const shimmed = moveTokenToHeader(request);

      expect(shimmed).not.to.include('?token=');
      expect(request.headers.authorization).to.eql(oldAuth);
    });

    it('preserves the query token separately, even when an unrelated header already exists (#5636)', () => {
      const url = 'wss://localhost?token=12345';
      const request = {
        url,
        headers: { authorization: 'Bearer unrelated-value' },
      } as unknown as http.IncomingMessage & { queryToken?: string };

      moveTokenToHeader(request);

      // The pre-existing, unrelated header wins for the header slot, but the
      // query-supplied token must still be recoverable downstream - not
      // silently discarded just because a header was already present.
      expect(request.queryToken).to.equal('12345');
      expect(request.headers.authorization).to.equal('Bearer unrelated-value');
    });

    it('moves the raw token into a configured token header, leaving Authorization alone (#5636)', () => {
      const request = {
        url: '/config?token=12345',
        headers: { authorization: 'Basic cHJveHk6bG9naW4=' },
      } as unknown as http.IncomingMessage & { tokenHeader?: string };

      expect(moveTokenToHeader(request, 'x-browserless-token')).to.equal(
        '/config',
      );
      expect(request.headers['x-browserless-token']).to.equal('12345');
      expect(request.headers.authorization).to.equal('Basic cHJveHk6bG9naW4=');
      expect(request.tokenHeader).to.equal('x-browserless-token');

      // A token header the client already sent still wins.
      const withHeader = {
        url: '/config?token=12345',
        headers: { 'x-browserless-token': 'abcde' },
      } as unknown as http.IncomingMessage;
      moveTokenToHeader(withHeader, 'x-browserless-token');
      expect(withHeader.headers['x-browserless-token']).to.equal('abcde');
    });

    it('strips an empty token parameter and leaves the header alone', () => {
      const request = {
        url: '/sessions?token=&x=1',
        headers: { authorization: 'Bearer abc' },
      } as unknown as http.IncomingMessage & { queryToken?: string };

      expect(moveTokenToHeader(request)).to.equal('/sessions?x=1');
      expect(request.headers.authorization).to.equal('Bearer abc');
      expect(request.queryToken).to.be.undefined;
    });

    it('does not set queryToken when no token was supplied in the query', () => {
      const request = {
        url: '/debugger/',
        headers: {},
      } as unknown as http.IncomingMessage & { queryToken?: string };

      moveTokenToHeader(request);

      expect(request.queryToken).to.be.undefined;
    });
  });
});
