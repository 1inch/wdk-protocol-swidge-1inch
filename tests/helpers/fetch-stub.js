import { jest } from '@jest/globals'

export function jsonResponse (body, { status = 200, headers = {} } = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers }
  })
}

export function stubFetch (routes) {
  const fetch = jest.fn(async (url) => {
    const { pathname } = new URL(url)

    for (const [suffix, handler] of Object.entries(routes)) {
      if (pathname.endsWith(suffix)) {
        const result = typeof handler === 'function' ? await handler(new URL(url)) : handler

        return result instanceof Response ? result : jsonResponse(result)
      }
    }

    throw new Error(`Unexpected fetch: ${url}`)
  })

  globalThis.fetch = fetch

  return fetch
}

export function calledPaths (fetch) {
  return fetch.mock.calls.map(([url]) => new URL(url).pathname)
}

export function callsTo (fetch, suffix) {
  return fetch.mock.calls
    .map(([url, init]) => ({ url: new URL(url), init }))
    .filter(({ url }) => url.pathname.endsWith(suffix))
}
