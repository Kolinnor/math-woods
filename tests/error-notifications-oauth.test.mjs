import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as filters from '../lib/client-error-filter.ts';
import * as oauthUtils from '../lib/oauth-utils.ts';
import { RateLimitError } from '../lib/rate-limit.ts';
import * as bundleErrors from '../lib/chunk-load-error.ts';
import { fr } from '../lib/i18n/dictionaries/fr.ts';
import { en } from '../lib/i18n/dictionaries/en.ts';

const require = createRequire(import.meta.url);
function load(file, modules, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX
  } }).outputText;
  vm.runInNewContext(code, { exports, Date, URL, console: { error() {} }, ...globals,
    require: name => {
      if (name in modules) return modules[name];
      if (['@prisma/client', 'node:crypto', 'react/jsx-runtime'].includes(name)) return require(name);
      throw new Error('Unmocked module: ' + name);
    }
  });
  return exports;
}
const crawler = 'Mozilla/5.0 Chrome/145 Safari/537.36 (compatible; meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))';

test('only explicit anonymous Meta crawler identities are classified as crawler reports', () => {
  for (const userAgent of [crawler, 'facebookexternalhit/1.1', 'Facebot', 'meta-externalfetcher/1.1']) {
    assert.equal(filters.isMetaCrawlerErrorReport({ userAgent }), true);
    assert.equal(filters.isMetaCrawlerErrorReport({ userAgent, userId: 7 }), false);
  }
  for (const userAgent of [null, '', 'Mozilla/5.0 Chrome/145 Safari/537.36', 'UnknownBot/1', 'not-meta-externalagent/1', 'https://example.com/meta-externalagent/1']) {
    assert.equal(filters.isMetaCrawlerErrorReport({ userAgent }), false);
  }
});

const antidote = {
  ua: 'Chrome', user: { id: 8 }, source: 'unhandledrejection', message: 'No tile at position 97',
  stack: [
    'Error: No tile at position 97',
    '    at x.resolveBlock (https://mathwoods.org/_next/static/chunks/editor.js:1:12)',
    '    at y.domAtPos (https://mathwoods.org/_next/static/chunks/editor.js:1:31)',
    '    at z.domAtPos (https://mathwoods.org/_next/static/chunks/editor.js:1:70)',
    '    at a.DonneRange (chrome-extension://abc/antidote-codemirror.js:6:8760)'
  ].join('\n')
};

test('injected and crawler errors remain stored, ordinary errors still notify, rate limits still apply', async () => {
  for (const scenario of [
    { ...antidote, notifications: 0 },
    { ...antidote, stack: antidote.stack.replace('chrome-extension://abc/', 'https://mathwoods.org/'), notifications: 1 },
    { ...antidote, stack: antidote.stack.replace('at a.DonneRange', 'at app.edit (https://mathwoods.org/app.js:1:1)\n    at a.DonneRange'), notifications: 1 },
    { ...antidote, stack: null, notifications: 1 },
    { ...antidote, source: 'next.error-boundary', notifications: 1 },
    { ...antidote, message: 'Another editor exception', notifications: 1 },
    { ua: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Brave', user: {id: 8}, notifications: 0, source: 'window.error', message: "ReferenceError: Can't find variable: __firefox__", stack: 'global code@https://mathwoods.org/problems:1:12' },
    { ua: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Brave', user: {id: 8}, notifications: 1, source: 'window.error', message: "ReferenceError: Can't find variable: __firefox__", stack: 'at https://mathwoods.org/_next/static/chunks/app.js:1:12' },
    { ua: crawler, user: null, notifications: 0 },
    { ua: crawler, user: null, notifications: 0, message: 'network error' },
    { ua: crawler, user: null, notifications: 1, message: 'An error occurred in the Server Components render.' },
    { ua: 'Mozilla/5.0', user: null, notifications: 1 },
    { ua: 'UnknownBot/1', user: null, notifications: 1 },
    { ua: crawler, user: { id: 8 }, notifications: 1 },
    { ua: crawler, user: null, notifications: 0, limited: true }
  ]) {
    const stored = [], sent = [];
    let ownerQueries = 0;
    const route = load('app/api/error-reports/route.ts', {
      'next/headers': { headers: async () => new Headers({ 'user-agent': scenario.ua }) },
      'next/server': { NextResponse: { json: (data, init) => Response.json(data, init) } },
      '@/lib/auth': { getCurrentUser: async () => scenario.user },
      '@/lib/client-error-filter': filters,
      '@/lib/db': { prisma: {
        errorReport: { create: async ({ data }) => { stored.push(data); return { id: 123 }; } },
        user: { findMany: async () => { ownerQueries++; return [{ id: 1 }]; } }
      } },
      '@/lib/notifications': { createNotification: async input => { sent.push(input); } },
      '@/lib/rate-limit': { assertRateLimit: async () => { if (scenario.limited) throw new Error('limited'); } },
      '@/lib/security': { sanitizeReportPath: path => path }
    });
    const response = await route.POST(new Request('https://mathwoods.invalid/api/error-reports', {
      method: 'POST', body: JSON.stringify({ message: scenario.message ?? 'Loading chunk 7395 failed.', path: '/login', source: scenario.source ?? 'next.global-error-boundary', stack: scenario.stack })
    }));
    assert.equal(response.status, scenario.limited ? 429 : 200);
    assert.equal(stored.length, scenario.limited ? 0 : 1);
    if (!scenario.limited) {
      assert.equal(stored[0].userAgent, scenario.ua);
      assert.equal(stored[0].message, scenario.message ?? 'Loading chunk 7395 failed.');
    }
    assert.equal(sent.length, scenario.notifications);
    assert.equal(ownerQueries, scenario.notifications);
  }
});

function oauthModule(token) {
  return load('lib/oauth.ts', {
    'next/headers': { cookies: async () => ({ get: () => token ? { value: token } : undefined }) },
    'openid-client': {},
    '@/lib/auth': { createSession: () => { throw new Error('Must not authenticate'); } },
    '@/lib/db': { prisma: { oAuthAttempt: { findFirst: async ({ where }) => {
      assert.ok(where.expiresAt.gt instanceof Date);
      assert.equal(where.provider, 'GOOGLE');
      return null;
    } } } },
    '@/lib/oauth-utils': oauthUtils
  }, { process: { env: { GOOGLE_OAUTH_CLIENT_ID: 'test-id', GOOGLE_OAUTH_CLIENT_SECRET: 'test-secret' } } });
}

test('missing and expired OAuth attempts have a specific error and never authenticate', async () => {
  for (const token of [null, 'expired-token']) {
    const oauth = oauthModule(token);
    await assert.rejects(oauth.finishOAuthCallback('google', new URL('https://mathwoods.invalid/api/auth/google/callback')),
      error => error instanceof oauth.OAuthAttemptExpiredError);
  }
});

test('callback distinguishes expiration, deactivation and other failures, preserving successful redirects', async () => {
  const oauth = oauthModule(null);
  for (const [error, expected] of [
    [new oauth.OAuthAttemptExpiredError(), '/login?oauthError=expired'],
    [new oauth.OAuthAccountDeactivatedError(), '/login?oauthError=deactivated'],
    [new Error('Invalid OAuth state'), '/login?oauthError=failed'],
    [null, '/problems']
  ]) {
    let cleared = 0;
    const route = load('app/api/auth/[provider]/callback/route.ts', {
      'next/server': { NextResponse: { redirect: url => Response.redirect(url, 307) } },
      '@/lib/oauth': { ...oauth, parseOAuthProvider: oauthUtils.parseOAuthProvider,
        finishOAuthCallback: async () => { if (error) throw error; return '/problems'; },
        clearOAuthCookie: async () => { cleared++; },
        oauthAppUrl: path => new URL(path, 'https://mathwoods.invalid') }
    });
    const response = await route.GET({ nextUrl: new URL('https://mathwoods.invalid/api/auth/google/callback') }, { params: Promise.resolve({ provider: 'google' }) });
    assert.equal(response.headers.get('location'), 'https://mathwoods.invalid' + expected);
    assert.equal(cleared, error ? 1 : 0);
  }
});

test('OAuth starts only on navigation and distinguishes throttling from a provider failure', async () => {
  const calls = [], errors = [];
  let failure;
  const route = load('app/api/auth/[provider]/start/route.ts', {
    'next/server': { NextResponse: Response },
    '@/lib/request-security': { clientAddressFromHeaders: () => 'local' },
    '@/lib/rate-limit': { RateLimitError, assertRateLimit: async (...args) => {
      calls.push(args);
      if (failure instanceof RateLimitError) throw failure;
    } },
    '@/lib/oauth': { ...oauthUtils, oauthAppUrl: path => new URL(path, 'https://mathwoods.invalid'),
      beginOAuth: async (provider, { mode, returnTo }) => {
        calls.push([provider, mode, returnTo]);
        if (failure) throw failure;
        return new URL('https://provider.invalid/sign-in');
      } }
  }, { console: { error: (...args) => errors.push(args) } });
  const start = (query = '', headers = {}, method = 'GET') => route.GET({
    nextUrl: new URL('https://mathwoods.invalid/api/auth/google/start?' + query), headers: new Headers(headers), method
  }, { params: Promise.resolve({ provider: 'google' }) });
  for (const headers of [
    { rsc: '1' }, { 'next-router-prefetch': '1' }, { purpose: 'prefetch' }, { 'sec-purpose': 'prefetch;prerender' }
  ]) {
    const response = await start('', headers);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await start('', {}, 'HEAD')).status, 204);
  assert.deepEqual(calls, []);
  const login = 'returnTo=%2Fconcepts%3Fpage%3D2';
  const link = 'mode=link';
  assert.equal((await start(login)).headers.get('location'), 'https://provider.invalid/sign-in');
  assert.deepEqual(calls, [['oauth-start:local', 20, 600000], ['google', 'login', '/concepts?page=2']]);
  failure = new RateLimitError();
  assert.equal((await start(login)).headers.get('location'), 'https://mathwoods.invalid/login?oauthError=rate-limited&' + login);
  assert.equal((await start(link)).headers.get('location'), 'https://mathwoods.invalid/settings?oauth=rate-limited');
  assert.equal((await start('returnTo=https://other.invalid')).headers.get('location'), 'https://mathwoods.invalid/login?oauthError=rate-limited');
  assert.equal(calls.length, 5);
  assert.equal(errors.length, 0);
  failure = new Error('Provider unavailable');
  assert.equal((await start()).headers.get('location'), 'https://mathwoods.invalid/login?oauthError=unavailable');
  assert.equal((await start(link)).headers.get('location'), 'https://mathwoods.invalid/settings?oauth=failed');
  assert.equal(errors.length, 2);
});

test('login renders localized OAuth guidance and starts sign-in via a native link', async () => {
  for (const dictionary of [fr, en]) {
    const page = load('app/login/page.tsx', {
      'next/link': { default: 'mock-next-link' }, '@/components/ForestPageLayout': { ForestPageLayout: 'main' },
      '@/components/OAuthProviderIcon': { OAuthProviderIcon: 'i' }, '@/lib/actions/auth-actions': {},
      '@/lib/i18n/server': { getTranslations: async () => dictionary },
      '@/lib/math-levels': { MATH_LEVEL_OPTIONS: [] }, '@/lib/user-display': { DISPLAY_NAME_MAX_LENGTH: 80 },
      '@/lib/oauth': { safeReturnTo: oauthUtils.safeReturnTo, configuredOAuthProviders: () => [{ key: 'google', label: 'Google' }] }
    }).default;
    const tree = JSON.stringify(await page({ searchParams: Promise.resolve({ oauthError: 'expired' }) }));
    assert.ok(tree.includes(dictionary.auth.errors.oauthExpired));
    assert.ok(tree.includes('/api/auth/google/start?returnTo=%2F'));
    assert.ok(!tree.includes(dictionary.auth.errors.oauthFailed));
    const limited = await page({ searchParams: Promise.resolve({ oauthError: 'rate-limited', returnTo: '/concepts' }) });
    const links = [];
    JSON.stringify(limited, (_, value) => {
      if (value?.props?.href?.startsWith('/api/auth/')) links.push([value.type, value.props.href]);
      return value;
    });
    assert.deepEqual(links, [['a', '/api/auth/google/start?returnTo=%2Fconcepts']]);
    assert.ok(JSON.stringify(limited).includes(dictionary.auth.errors.tooManySignIns));
  }
});


test('injected browser signatures are narrow and never hide application or server errors', () => {
  const base = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7_8 like Mac OS X) AppleWebKit/605.1.15 Brave', source: 'window.error', stack: 'global code@https://mathwoods.org/problems:1:19\n    at browser error event (https://mathwoods.org/problems:1:19)' };
  for (const message of [
    "ReferenceError: Can't find variable: __firefox__",
    "ReferenceError: Can't find variable: DarkReader",
    "TypeError: undefined is not an object (evaluating 'window.__firefox__.reader')",
    "TypeError: undefined is not an object (evaluating 'window.__firefox__.refresh_youtube_quality_0DD88D11A0414F209C3D07230C65BA5A')",
    "TypeError: undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')"
  ]) {
    const input = {...base, message};
    assert.equal(filters.isKnownInjectedBrowserScriptError(input), true);
    for (const override of [{userAgent:'Firefox'}, {source:'next.error-boundary'}, {stack:null}, {stack:'global code@https://mathwoods.org/_next/static/chunks/app.js:1:19'}, {message:'TypeError: page failed'}, {message: message + ' unrelated failure'}]) {
      assert.equal(filters.isKnownInjectedBrowserScriptError({...input, ...override}), false);
    }
  }
});

test('only actual bundle failures auto-reload, interrupted streams retry on demand', () => {
  for (const file of ['app/error.tsx', 'app/global-error.tsx']) {
    for (const [message, kind] of [
      ['Connection closed.', 'request'], ['network error', 'request'], ['Load failed', 'request'],
      ['Ordinary render error', 'reset'], ['Loading chunk 2806 failed.', 'bundle'],
      ['Failed to fetch dynamically imported module: https://mathwoods.org/_next/static/chunks/lazy.js', 'bundle']
    ]) {
      let reports = 0, reloads = 0, resets = 0;
      const Page = load(file, {
        react: { useEffect: callback => callback() }, './globals.css': {},
        '@/lib/chunk-load-error': bundleErrors,
        '@/components/SiteErrorPage': { SiteErrorPage: 'error-page' },
        '@/components/ErrorReporter': { reportClientError: () => { reports++; } }
      }, {
        window: { location: { pathname: '/concepts', reload: () => { reloads++; } } },
        sessionStorage: { getItem: () => null, setItem() {} }
      }).default;
      const error = new Error(message);
      error.stack = 't@https://mathwoods.org/_next/static/chunks/runtime.js:1:164631';
      const tree = Page({ error, reset: () => { resets++; } });
      if (kind === 'bundle') {
        assert.deepEqual([reports, reloads], [0, 1]);
      } else {
        assert.deepEqual([reports, reloads], [1, 0]);
        const page = file === 'app/error.tsx' ? tree : tree.props.children.props.children.props.children;
        page.props.onRetry();
        assert.deepEqual([resets, reloads], kind === 'request' ? [0, 1] : [1, 0]);
      }
    }
  }
});
