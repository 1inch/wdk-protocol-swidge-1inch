import { inspect } from 'node:util'

import { afterEach, describe, expect, jest, test } from '@jest/globals'

import { ProviderError, ProviderErrorReason } from '@tetherto/wdk-wallet'

import OneInchApiClient from '../src/api-client.js'
import { OneInchApiError } from '../src/errors.js'

import { jsonResponse, stubFetch } from './helpers/fetch-stub.js'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('OneInchApiClient', () => {
  describe('requests', () => {
    test('quote calls /swap/v6.1/{chainId}/quote with the bearer key, skipping undefined and null params', async () => {
      const fetch = stubFetch({ '/quote': { dstAmount: '1' } })
      const client = new OneInchApiClient({ apiKey: 'test-key' })

      const body = await client.quote(42161, { src: '0xa', dst: '0xb', amount: 10n, includeGas: true, fee: undefined, other: null })

      expect(body).toEqual({ dstAmount: '1' })
      const [url, init] = fetch.mock.calls[0]
      expect(url).toBe('https://api.1inch.com/swap/v6.1/42161/quote?src=0xa&dst=0xb&amount=10&includeGas=true')
      expect(init.method).toBe('GET')
      expect(init.headers).toEqual({ Accept: 'application/json', Authorization: 'Bearer test-key' })
    })

    test('swap calls /swap/v6.1/{chainId}/swap', async () => {
      const fetch = stubFetch({ '/swap': { tx: {} } })
      await new OneInchApiClient({ apiKey: 'k' }).swap(1, { from: '0xf' })
      expect(fetch.mock.calls[0][0]).toBe('https://api.1inch.com/swap/v6.1/1/swap?from=0xf')
    })

    test('spender calls /approve/spender', async () => {
      const fetch = stubFetch({ '/approve/spender': { address: '0x1' } })
      await new OneInchApiClient({ apiKey: 'k' }).spender(56)
      expect(fetch.mock.calls[0][0]).toBe('https://api.1inch.com/swap/v6.1/56/approve/spender')
    })

    test('allowance calls /approve/allowance', async () => {
      const fetch = stubFetch({ '/approve/allowance': { allowance: '0' } })
      await new OneInchApiClient({ apiKey: 'k' }).allowance(56, { tokenAddress: '0xt', walletAddress: '0xw' })
      expect(fetch.mock.calls[0][0]).toBe('https://api.1inch.com/swap/v6.1/56/approve/allowance?tokenAddress=0xt&walletAddress=0xw')
    })

    test('tokens calls the Tokens API v1.7', async () => {
      const fetch = stubFetch({ '/token/v1.7/8453': {} })
      await new OneInchApiClient({ apiKey: 'k' }).tokens(8453)
      expect(fetch.mock.calls[0][0]).toBe('https://api.1inch.com/token/v1.7/8453')
    })

    test('gasPrice calls /gas-price/v1.6/{chainId}', async () => {
      const fetch = stubFetch({ '/gas-price/v1.6/42161': { baseFee: '1' } })
      await new OneInchApiClient({ apiKey: 'k' }).gasPrice(42161)
      expect(fetch.mock.calls[0][0]).toBe('https://api.1inch.com/gas-price/v1.6/42161')
    })

    test('uses a custom base url without a trailing slash and sends no Authorization header without a key', async () => {
      const fetch = stubFetch({ '/token/v1.7/1': {} })
      await new OneInchApiClient({ baseUrl: 'https://proxy.example.com/1inch///' }).tokens(1)
      const [url, init] = fetch.mock.calls[0]
      expect(url).toBe('https://proxy.example.com/1inch/token/v1.7/1')
      expect(init.headers).toEqual({ Accept: 'application/json' })
    })

    test('url-encodes query values', async () => {
      const fetch = stubFetch({ '/quote': { dstAmount: '1' } })
      await new OneInchApiClient({ apiKey: 'k' }).quote(1, { 'a b': 'c&d' })
      expect(fetch.mock.calls[0][0]).toBe('https://api.1inch.com/swap/v6.1/1/quote?a%20b=c%26d')
    })
  })

  describe('errors', () => {
    test('maps a 1inch error body to OneInchApiError with code, description, meta and request id', async () => {
      stubFetch({
        '/quote': jsonResponse(
          { statusCode: 400, error: 'Bad Request', code: 'INSUFFICIENT_LIQUIDITY', description: 'insufficient liquidity', meta: [{ type: 'toTokenAmount', value: '0' }] },
          { status: 400, headers: { 'x-request-id': 'req-1' } }
        )
      })

      const error = await new OneInchApiClient({ apiKey: 'k' }).quote(1, {}).catch(e => e)

      expect(error).toBeInstanceOf(OneInchApiError)
      expect(error).toBeInstanceOf(ProviderError)
      expect(error.name).toBe('OneInchApiError')
      expect(error.status).toBe(400)
      expect(error.code).toBe('INSUFFICIENT_LIQUIDITY')
      expect(error.description).toBe('insufficient liquidity')
      expect(error.meta).toEqual([{ type: 'toTokenAmount', value: '0' }])
      expect(error.requestId).toBe('req-1')
      expect(error.reason).toBeUndefined()
      expect(error.message).toContain('INSUFFICIENT_LIQUIDITY')
    })

    test.each([
      [401, ProviderErrorReason.UNAUTHORIZED],
      [402, ProviderErrorReason.UNAUTHORIZED],
      [403, ProviderErrorReason.FORBIDDEN],
      [408, ProviderErrorReason.REQUEST_TIMEOUT],
      [504, ProviderErrorReason.REQUEST_TIMEOUT],
      [500, ProviderErrorReason.INTERNAL_SERVER_ERROR],
      [503, ProviderErrorReason.INTERNAL_SERVER_ERROR],
      [429, undefined]
    ])('maps HTTP %i to reason %s', async (status, reason) => {
      stubFetch({ '/token/v1.7/1': jsonResponse({ message: 'nope' }, { status }) })

      const error = await new OneInchApiClient({ apiKey: 'k' }).tokens(1).catch(e => e)

      expect(error).toBeInstanceOf(OneInchApiError)
      expect(error.status).toBe(status)
      expect(error.reason).toBe(reason)
      expect(error.code).toBe(`HTTP_${status}`)
      expect(error.description).toBe('nope')
    })

    test('uses the body error field as code and description when no code is given', async () => {
      stubFetch({ '/token/v1.7/1': jsonResponse({ error: 'Payment Required' }, { status: 402 }) })

      const error = await new OneInchApiClient({}).tokens(1).catch(e => e)

      expect(error.code).toBe('Payment Required')
      expect(error.description).toBe('Payment Required')
    })

    test('handles a non-JSON error body', async () => {
      stubFetch({ '/token/v1.7/1': new Response('<html>bad gateway</html>', { status: 502 }) })

      const error = await new OneInchApiClient({}).tokens(1).catch(e => e)

      expect(error.code).toBe('HTTP_502')
      expect(error.description).toBeUndefined()
      expect(error.reason).toBe(ProviderErrorReason.INTERNAL_SERVER_ERROR)
    })

    test('wraps a fetch rejection as a NETWORK_ERROR with the cause', async () => {
      const cause = new TypeError('fetch failed')
      globalThis.fetch = jest.fn(async () => { throw cause })

      const error = await new OneInchApiClient({}).tokens(1).catch(e => e)

      expect(error).toBeInstanceOf(OneInchApiError)
      expect(error.status).toBe(0)
      expect(error.code).toBe('NETWORK_ERROR')
      expect(error.reason).toBe(ProviderErrorReason.NETWORK_ERROR)
      expect(error.cause).toBe(cause)
    })

    test('rejects a 2xx response that is not JSON with INVALID_RESPONSE', async () => {
      stubFetch({ '/token/v1.7/1': new Response('not json', { status: 200 }) })

      const error = await new OneInchApiClient({}).tokens(1).catch(e => e)

      expect(error).toBeInstanceOf(OneInchApiError)
      expect(error.code).toBe('INVALID_RESPONSE')
      expect(error.status).toBe(200)
    })

    test('rejects an empty 2xx response with INVALID_RESPONSE', async () => {
      stubFetch({ '/token/v1.7/1': new Response('', { status: 200 }) })

      const error = await new OneInchApiClient({}).tokens(1).catch(e => e)

      expect(error.code).toBe('INVALID_RESPONSE')
    })

    test('wraps a failing body read as a NETWORK_ERROR with the cause', async () => {
      const cause = new TypeError('terminated')
      globalThis.fetch = jest.fn(async () => ({ ok: true, status: 200, headers: new Headers(), text: async () => { throw cause } }))

      const error = await new OneInchApiClient({}).tokens(1).catch(e => e)

      expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR', cause })
    })
  })

  describe('timeout', () => {
    const untilAborted = (signal) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason))
    })

    afterEach(() => {
      jest.useRealTimers()
    })

    test('aborts a request that does not answer within timeoutMs with a TIMEOUT OneInchApiError', async () => {
      const fetch = jest.fn((url, { signal }) => untilAborted(signal))
      globalThis.fetch = fetch

      const error = await new OneInchApiClient({ timeoutMs: 20 }).tokens(1).catch(e => e)

      expect(error).toBeInstanceOf(OneInchApiError)
      expect(error).toBeInstanceOf(ProviderError)
      expect(error.status).toBe(0)
      expect(error.code).toBe('TIMEOUT')
      expect(error.reason).toBe(ProviderErrorReason.REQUEST_TIMEOUT)
      expect(error.message).toContain('timed out after 20 ms')
      expect(error.cause).toBeDefined()
      expect(fetch.mock.calls[0][1].signal.aborted).toBe(true)
    })

    test('times out after 30000 ms by default', async () => {
      jest.useFakeTimers()
      globalThis.fetch = jest.fn((url, { signal }) => untilAborted(signal))

      let settled = false
      const pending = new OneInchApiClient({}).tokens(1).catch(e => e).finally(() => { settled = true })

      await jest.advanceTimersByTimeAsync(29_999)
      expect(settled).toBe(false)

      await jest.advanceTimersByTimeAsync(1)
      expect((await pending).code).toBe('TIMEOUT')
    })

    test('times out even when fetch ignores the abort signal', async () => {
      globalThis.fetch = jest.fn(() => new Promise(() => {}))

      const error = await new OneInchApiClient({ timeoutMs: 20 }).tokens(1).catch(e => e)

      expect(error).toMatchObject({ status: 0, code: 'TIMEOUT', reason: ProviderErrorReason.REQUEST_TIMEOUT })
    })

    test('times out without passing a signal on runtimes without AbortController (Bare)', async () => {
      const { AbortController } = globalThis
      globalThis.AbortController = undefined
      const fetch = jest.fn(() => new Promise(() => {}))
      globalThis.fetch = fetch

      try {
        const error = await new OneInchApiClient({ timeoutMs: 20 }).tokens(1).catch(e => e)

        expect(error.code).toBe('TIMEOUT')
        expect(fetch.mock.calls[0][1]).not.toHaveProperty('signal')
      } finally {
        globalThis.AbortController = AbortController
      }
    })

    test('also times out while reading a response body that never ends', async () => {
      globalThis.fetch = jest.fn(async (url, { signal }) => ({ ok: true, status: 200, headers: new Headers(), text: () => untilAborted(signal) }))

      const error = await new OneInchApiClient({ timeoutMs: 20 }).tokens(1).catch(e => e)

      expect(error.code).toBe('TIMEOUT')
    })

    test.each([
      ['a successful response', () => stubFetch({ '/token/v1.7/1': {} })],
      ['a failed request', () => { globalThis.fetch = jest.fn(async () => { throw new TypeError('fetch failed') }) }]
    ])('clears its timer after %s', async (_, stub) => {
      jest.useFakeTimers()
      stub()

      await new OneInchApiClient({}).tokens(1).catch(() => {})

      expect(jest.getTimerCount()).toBe(0)
    })
  })

  describe('api key', () => {
    test('is not exposed through JSON.stringify or util.inspect', () => {
      const client = new OneInchApiClient({ apiKey: 'client-secret-key' })

      expect(JSON.stringify(client)).not.toContain('client-secret-key')
      expect(inspect(client, { depth: null, showHidden: true })).not.toContain('client-secret-key')
      expect(Object.values(client)).not.toContain('client-secret-key')
    })
  })
})
