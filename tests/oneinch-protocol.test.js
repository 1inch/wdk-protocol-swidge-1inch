import { inspect } from 'node:util'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, jest, test } from '@jest/globals'

import { MaximumFeeExceededError, NoSuchElementError, ProviderError, TimeoutError } from '@tetherto/wdk-wallet'
import { AccountRequiredError, InvalidTokenError, ProviderRequiredError, SwapError, SwidgeError, SwidgeErrorReason, SwidgeProtocol, ValueError } from '@tetherto/wdk-wallet/protocols'

import OneInchProtocol, {
  ApprovalTimeoutError,
  CrossChainNotSupportedError,
  ExactOutputNotSupportedError,
  NATIVE_TOKEN_ADDRESS,
  OneInchApiError,
  OneInchFeeLimitExceededError,
  SUPPORTED_CHAINS,
  TransactionRevertedError
} from '../index.js'

import { callsTo, jsonResponse, stubFetch } from './helpers/fetch-stub.js'

const CHAIN_ID = 42161
const USDT0 = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9'
const USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const USDT_ETHEREUM = '0xdAC17F958D2ee523a2206206994597C13D831ec7'
const USDC_ETHEREUM = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
const ACCOUNT = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'
const ROUTER = '0x111111125421cA6dc452d289314280a0f8842A65'
const REFERRER = '0x1234567890123456789012345678901234567890'
const RECIPIENT = '0x2222222222222222222222222222222222222222'
const SWAP_HASH = `0x${'ab'.repeat(32)}`
const APPROVE_HASH = `0x${'cd'.repeat(32)}`
const RESET_HASH = `0x${'ef'.repeat(32)}`

const AMOUNT = 1_000_000n

const QUOTE = { dstAmount: '999000', feeAmount: '500', feeToken: USDT0, feePercent: '0.05', gas: 200000 }

const GAS_PRICE_EIP1559 = {
  baseFee: '20036000',
  low: { maxPriorityFeePerGas: '1000000', maxFeePerGas: '21036000' },
  medium: { maxPriorityFeePerGas: '23041400', maxFeePerGas: '43077400' },
  high: { maxPriorityFeePerGas: '30000000', maxFeePerGas: '60000000' },
  instant: { maxPriorityFeePerGas: '46082800', maxFeePerGas: '86154800' }
}

const GAS_PRICE_LEGACY = { standard: '100000000', fast: '100000000', instant: '105000000' }

const NETWORK_FEE = 200000n * 43077400n

const SWAP = {
  dstAmount: '998000',
  tx: { from: ACCOUNT, to: ROUTER, data: '0xdeadbeef', value: '0', gas: 250000, gasPrice: '40000000' }
}

const TOKENS = {
  [USDT0.toLowerCase()]: { address: USDT0, symbol: 'USD₮0', name: 'USD₮0', decimals: 6, logoURI: 'x', tags: [], isWhitelisted: true },
  [USDC.toLowerCase()]: { address: USDC, symbol: 'USDC', name: 'USD Coin', decimals: 6 }
}

const originalFetch = globalThis.fetch

function routes (overrides = {}) {
  return {
    '/quote': QUOTE,
    '/swap': SWAP,
    '/approve/spender': { address: ROUTER },
    '/approve/allowance': { allowance: '0' },
    '/token/v1.7/42161': TOKENS,
    '/token/v1.7/56': TOKENS,
    '/gas-price/v1.6/42161': GAS_PRICE_EIP1559,
    '/gas-price/v1.6/56': GAS_PRICE_LEGACY,
    '/gas-price/v1.6/1': GAS_PRICE_EIP1559,
    ...overrides
  }
}

function fullAccount (overrides = {}) {
  return {
    getAddress: jest.fn(async () => ACCOUNT),
    sendTransaction: jest.fn(async () => ({ hash: SWAP_HASH, fee: 12345n })),
    approve: jest.fn(async ({ amount }) => ({ hash: amount === 0n ? RESET_HASH : APPROVE_HASH, fee: 777n })),
    getAllowance: jest.fn(async () => 0n),
    waitForTransaction: jest.fn(async (hash) => ({ hash, finality: 'confirmed', success: true })),
    getTransaction: jest.fn(),
    ...overrides
  }
}

function query (call) {
  return Object.fromEntries(call.url.searchParams.entries())
}

const consoleMethods = ['log', 'info', 'warn', 'error', 'debug', 'trace']
const consoleSpies = []

beforeAll(() => {
  for (const method of consoleMethods) {
    consoleSpies.push(jest.spyOn(console, method))
  }
})

afterEach(() => {
  globalThis.fetch = originalFetch
})

afterAll(() => {
  for (const spy of consoleSpies) {
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  }
})

describe('OneInchProtocol', () => {
  let account, protocol, fetch

  beforeEach(() => {
    fetch = stubFetch(routes())

    account = fullAccount()

    protocol = new OneInchProtocol(account, { chainId: CHAIN_ID, apiKey: 'test-key' })
  })

  describe('constructor', () => {
    test('extends SwidgeProtocol and accepts an api key', () => {
      expect(protocol).toBeInstanceOf(SwidgeProtocol)
    })

    test('accepts a proxy baseUrl without an api key', async () => {
      const proxied = new OneInchProtocol(undefined, { chainId: CHAIN_ID, baseUrl: 'https://proxy.example.com/1inch/' })

      await proxied.getSupportedTokens()

      const [url, init] = fetch.mock.calls[0]
      expect(url).toBe('https://proxy.example.com/1inch/token/v1.7/42161')
      expect(init.headers.Authorization).toBeUndefined()
    })

    test.each([
      'https://proxy.example.com',
      'HTTPS://proxy.example.com/1inch/',
      'http://localhost',
      'http://localhost:8080/1inch/',
      'http://127.0.0.1:3000',
      'http://[::1]:8080/'
    ])('accepts baseUrl %p together with an apiKey', (baseUrl) => {
      expect(() => new OneInchProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'k', baseUrl })).not.toThrow()
    })

    test('accepts a plain http proxy baseUrl without an apiKey', () => {
      expect(() => new OneInchProtocol(undefined, { chainId: CHAIN_ID, baseUrl: 'http://proxy.internal:8080' })).not.toThrow()
    })

    test.each([['https://api.1inch.com.proxy.example.com'], ['https://my-api.1inch.company.example']])('accepts proxy baseUrl %p that only looks like a 1inch gateway without an apiKey', (baseUrl) => {
      expect(() => new OneInchProtocol(undefined, { chainId: CHAIN_ID, baseUrl })).not.toThrow()
    })

    test.each([[42161n], ['42161']])('accepts chainId %p as bigint or numeric string', (chainId) => {
      expect(() => new OneInchProtocol(undefined, { chainId, apiKey: 'k' })).not.toThrow()
    })

    test.each([
      ['missing chainId', { apiKey: 'k' }, 'config.chainId is required'],
      ['non-numeric chainId', { chainId: 'arbitrum', apiKey: 'k' }, 'not a positive integer'],
      ['fractional chainId', { chainId: 1.5, apiKey: 'k' }, 'not a positive integer'],
      ['negative chainId', { chainId: -1, apiKey: 'k' }, 'not a positive integer'],
      ['unsupported chainId', { chainId: 5, apiKey: 'k' }, 'is not supported'],
      ['neither apiKey nor baseUrl', { chainId: CHAIN_ID }, 'Pass config.apiKey'],
      ['empty apiKey', { chainId: CHAIN_ID, apiKey: '' }, 'config.apiKey must be'],
      ['non-string apiKey', { chainId: CHAIN_ID, apiKey: 42 }, 'config.apiKey must be'],
      ['non-http baseUrl', { chainId: CHAIN_ID, baseUrl: 'ftp://proxy.example.com' }, 'config.baseUrl'],
      ['baseUrl with query', { chainId: CHAIN_ID, baseUrl: 'https://proxy.example.com/?key=1' }, 'config.baseUrl'],
      ['plain http baseUrl with an apiKey', { chainId: CHAIN_ID, apiKey: 'k', baseUrl: 'http://proxy.example.com' }, 'must use https'],
      ['http look-alike of localhost with an apiKey', { chainId: CHAIN_ID, apiKey: 'k', baseUrl: 'http://localhost.evil.com' }, 'must use https'],
      ['http look-alike of 127.0.0.1 with an apiKey', { chainId: CHAIN_ID, apiKey: 'k', baseUrl: 'http://127.0.0.1.evil.com:8080' }, 'must use https'],
      ['1inch gateway baseUrl without an apiKey', { chainId: CHAIN_ID, baseUrl: 'https://api.1inch.com' }, 'needs config.apiKey'],
      ['1inch staging gateway baseUrl without an apiKey', { chainId: CHAIN_ID, baseUrl: 'https://API-STAGING.1inch.com/' }, 'needs config.apiKey'],
      ['legacy 1inch gateway baseUrl without an apiKey', { chainId: CHAIN_ID, baseUrl: 'https://api.1inch.dev:443' }, 'needs config.apiKey'],
      ['fee above 3%', { chainId: CHAIN_ID, apiKey: 'k', fee: 0.031, referrer: REFERRER }, 'config.fee'],
      ['zero fee', { chainId: CHAIN_ID, apiKey: 'k', fee: 0, referrer: REFERRER }, 'config.fee'],
      ['fee as percent string', { chainId: CHAIN_ID, apiKey: 'k', fee: '1', referrer: REFERRER }, 'config.fee'],
      ['fee without referrer', { chainId: CHAIN_ID, apiKey: 'k', fee: 0.01 }, 'config.referrer is required'],
      ['invalid referrer', { chainId: CHAIN_ID, apiKey: 'k', fee: 0.01, referrer: '0x123' }, 'config.referrer'],
      ['zero defaultSlippage', { chainId: CHAIN_ID, apiKey: 'k', defaultSlippage: 0 }, 'config.defaultSlippage'],
      ['defaultSlippage above 50%', { chainId: CHAIN_ID, apiKey: 'k', defaultSlippage: 0.51 }, 'config.defaultSlippage'],
      ['defaultSlippage as percent', { chainId: CHAIN_ID, apiKey: 'k', defaultSlippage: '0.5' }, 'config.defaultSlippage'],
      ['negative maxNetworkFeeBps', { chainId: CHAIN_ID, apiKey: 'k', maxNetworkFeeBps: -1 }, 'config.maxNetworkFeeBps'],
      ['negative bigint maxProtocolFeeBps', { chainId: CHAIN_ID, apiKey: 'k', maxProtocolFeeBps: -1n }, 'config.maxProtocolFeeBps'],
      ['string maxProtocolFeeBps', { chainId: CHAIN_ID, apiKey: 'k', maxProtocolFeeBps: '10' }, 'config.maxProtocolFeeBps'],
      ['zero timeoutMs', { chainId: CHAIN_ID, apiKey: 'k', timeoutMs: 0 }, 'config.timeoutMs'],
      ['negative timeoutMs', { chainId: CHAIN_ID, apiKey: 'k', timeoutMs: -1 }, 'config.timeoutMs'],
      ['fractional timeoutMs', { chainId: CHAIN_ID, apiKey: 'k', timeoutMs: 1.5 }, 'config.timeoutMs'],
      ['string timeoutMs', { chainId: CHAIN_ID, apiKey: 'k', timeoutMs: '1000' }, 'config.timeoutMs'],
      ['NaN timeoutMs', { chainId: CHAIN_ID, apiKey: 'k', timeoutMs: NaN }, 'config.timeoutMs']
    ])('throws ValueError for %s', (_, config, message) => {
      expect(() => new OneInchProtocol(undefined, config)).toThrow(ValueError)
      expect(() => new OneInchProtocol(undefined, config)).toThrow(message)
    })

    test('makes no request', () => {
      expect(fetch).not.toHaveBeenCalled()
    })

    test('passes timeoutMs to the API client, 30000 ms by default', () => {
      expect(protocol._api._timeoutMs).toBe(30_000)
      expect(new OneInchProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'k', timeoutMs: 5000 })._api._timeoutMs).toBe(5000)
    })

    test('surfaces an API timeout as a TIMEOUT OneInchApiError from quoteSwidge', async () => {
      globalThis.fetch = jest.fn((url, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))))
      const quick = new OneInchProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'k', timeoutMs: 20 })

      const error = await quick.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

      expect(error).toBeInstanceOf(OneInchApiError)
      expect(error).toMatchObject({ status: 0, code: 'TIMEOUT' })
    })

    test('keeps the api key only inside the API client, out of the stored configuration', async () => {
      const keyed = new OneInchProtocol(account, { chainId: CHAIN_ID, apiKey: 'nested-secret-key', referrer: REFERRER })

      expect(keyed._config).not.toHaveProperty('apiKey')
      expect(keyed._config).toMatchObject({ chainId: CHAIN_ID, referrer: REFERRER })
      expect(inspect(keyed._api, { depth: null, showHidden: true })).not.toContain('nested-secret-key')
      expect(JSON.stringify(keyed._config)).not.toContain('nested-secret-key')

      await keyed.getSupportedTokens()
      expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer nested-secret-key')
    })
  })

  describe('quoteSwidge', () => {
    test('should successfully quote a swidge operation (exact-in) without an account', async () => {
      const readOnly = new OneInchProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'test-key' })

      const quote = await readOnly.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      expect(quote).toEqual({
        fromTokenAmount: AMOUNT,
        toTokenAmount: 999000n,
        toTokenAmountMin: 994005n,
        fees: [
          {
            type: 'network',
            amount: NETWORK_FEE,
            token: NATIVE_TOKEN_ADDRESS,
            chain: CHAIN_ID,
            included: false,
            description: expect.stringContaining('ETH')
          },
          { type: 'protocol', amount: 500n, token: USDT0, chain: CHAIN_ID, included: true, description: '1inch fee' }
        ]
      })

      const [quoteCall] = callsTo(fetch, '/quote')
      expect(quoteCall.url.pathname).toBe('/swap/v6.1/42161/quote')
      expect(query(quoteCall)).toEqual({ src: USDT0, dst: USDC, amount: '1000000', includeGas: 'true' })
      expect(quoteCall.init.headers.Authorization).toBe('Bearer test-key')
      expect(callsTo(fetch, '/gas-price/v1.6/42161')).toHaveLength(1)
    })

    test('should throw ExactOutputNotSupportedError for an exact-out quote', async () => {
      await expect(protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, toTokenAmount: AMOUNT })).rejects.toThrow(ExactOutputNotSupportedError)
      expect(fetch).not.toHaveBeenCalled()
    })

    test('estimates the network fee with the legacy standard gas price', async () => {
      const bsc = new OneInchProtocol(undefined, { chainId: 56, apiKey: 'k' })

      const quote = await bsc.quoteSwidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: AMOUNT })

      expect(quote.fees[0]).toMatchObject({ type: 'network', amount: 200000n * 100000000n, chain: 56, description: expect.stringContaining('BNB') })
    })

    test('omits the network fee and skips the gas price request when the quote has no gas estimate', async () => {
      stubFetch(routes({ '/quote': { ...QUOTE, gas: undefined } }))

      const quote = await protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      expect(quote.fees.map(fee => fee.type)).toEqual(['protocol'])
      expect(callsTo(globalThis.fetch, '/gas-price/v1.6/42161')).toHaveLength(0)
    })

    test('omits the protocol fee when the 1inch fee is zero', async () => {
      stubFetch(routes({ '/quote': { ...QUOTE, feeAmount: '0' } }))

      const quote = await protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      expect(quote.fees.map(fee => fee.type)).toEqual(['network'])
    })

    test('sends the integrator fee as a percent and lists it as an affiliate fee, without the referrer', async () => {
      const withFee = new OneInchProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'k', fee: 0.01, referrer: REFERRER })

      const quote = await withFee.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      expect(query(callsTo(fetch, '/quote')[0])).toEqual({ src: USDT0, dst: USDC, amount: '1000000', fee: '1', includeGas: 'true' })
      expect(quote.fees[2]).toEqual({ type: 'affiliate', amount: 10000n, token: USDT0, chain: CHAIN_ID, included: true, description: 'Integrator fee' })
    })

    test('derives toTokenAmountMin from the call slippage, then the configured default', async () => {
      const quote = await protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT, slippage: 0.01 })
      expect(quote.toTokenAmountMin).toBe(989010n)

      const configured = new OneInchProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'k', defaultSlippage: 0.02 })
      const configuredQuote = await configured.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })
      expect(configuredQuote.toTokenAmountMin).toBe(979020n)
    })

    test('uses minAmountOut as toTokenAmountMin', async () => {
      const quote = await protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT, minAmountOut: 990000n })

      expect(quote.toTokenAmountMin).toBe(990000n)
    })

    test.each(['native', 'ETH', 'eth', '0x0000000000000000000000000000000000000000', NATIVE_TOKEN_ADDRESS.toLowerCase()])(
      'maps the native-token alias %p to the 1inch sentinel',
      async (alias) => {
        await protocol.quoteSwidge({ fromToken: alias, toToken: USDC, fromTokenAmount: AMOUNT })

        expect(query(callsTo(fetch, '/quote')[0]).src).toBe(NATIVE_TOKEN_ADDRESS)
      }
    )

    test('rejects an empty token with InvalidTokenError instead of treating it as the native token', async () => {
      await expect(protocol.quoteSwidge({ fromToken: '', toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow(InvalidTokenError)
      await expect(protocol.quoteSwidge({ fromToken: USDT0, toToken: '', fromTokenAmount: AMOUNT })).rejects.toThrow(InvalidTokenError)
      expect(fetch).not.toHaveBeenCalled()
    })

    test('accepts toChain equal to the configured chain and amounts as digit strings or numbers', async () => {
      await expect(protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: '1000000', toChain: '42161' })).resolves.toBeDefined()
      await expect(protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: 1000000, toChain: 42161 })).resolves.toBeDefined()
    })

    test.each([
      ['has neither medium.maxFeePerGas nor standard', () => ({ baseFee: '1' })],
      ['has an unreadable gas price', () => ({ medium: { maxFeePerGas: '-1' } })],
      ['answers with HTTP 500', () => jsonResponse({ error: 'Internal Server Error' }, { status: 500 })],
      ['cannot be reached', () => { throw new TypeError('fetch failed') }]
    ])('quotes without the network fee line when the gas price endpoint %s', async (_, handler) => {
      stubFetch(routes({ '/gas-price/v1.6/42161': handler }))

      const quote = await protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      expect(quote.fees.map(fee => fee.type)).toEqual(['protocol'])
      expect(quote.toTokenAmount).toBe(999000n)
    })

    test('propagates an unexpected non-API error raised while reading the gas price', async () => {
      const failure = new TypeError('bug')
      protocol._getGasPrice = jest.fn(async () => { throw failure })

      await expect(protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toBe(failure)
    })

    test('omits the protocol fee line when the quote reports no 1inch fee', async () => {
      stubFetch(routes({ '/quote': { dstAmount: '999000', gas: 200000 } }))

      const quote = await protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      expect(quote.fees.map(fee => fee.type)).toEqual(['network'])
    })

    test('throws OneInchApiError when the quote has no dstAmount', async () => {
      stubFetch(routes({ '/quote': { feeAmount: '0' } }))

      const error = await protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

      expect(error).toBeInstanceOf(OneInchApiError)
      expect(error.code).toBe('INVALID_RESPONSE')
    })

    test('propagates 1inch API errors', async () => {
      stubFetch(routes({ '/quote': jsonResponse({ code: 'INSUFFICIENT_LIQUIDITY', description: 'insufficient liquidity' }, { status: 400 }) }))

      const error = await protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

      expect(error).toBeInstanceOf(OneInchApiError)
      expect(error).toBeInstanceOf(ProviderError)
      expect(error.code).toBe('INSUFFICIENT_LIQUIDITY')
    })
  })

  describe('option validation (before any request or transaction)', () => {
    const base = { fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }

    const cases = [
      ['options is not an object', null, ValueError],
      ['toTokenAmount (exact output)', { ...base, toTokenAmount: 1n }, ExactOutputNotSupportedError],
      ['toTokenAmount without fromTokenAmount', { fromToken: USDT0, toToken: USDC, toTokenAmount: 1n }, ExactOutputNotSupportedError],
      ['another toChain', { ...base, toChain: 137 }, CrossChainNotSupportedError],
      ['a chain name as toChain', { ...base, toChain: 'polygon' }, CrossChainNotSupportedError],
      ['missing fromTokenAmount', { fromToken: USDT0, toToken: USDC }, ValueError],
      ['zero fromTokenAmount', { ...base, fromTokenAmount: 0n }, ValueError],
      ['negative fromTokenAmount', { ...base, fromTokenAmount: -1 }, ValueError],
      ['fractional fromTokenAmount', { ...base, fromTokenAmount: 1.5 }, ValueError],
      ['exponent string fromTokenAmount', { ...base, fromTokenAmount: '1e6' }, ValueError],
      ['zero slippage', { ...base, slippage: 0 }, ValueError],
      ['slippage above 50%', { ...base, slippage: 0.51 }, ValueError],
      ['slippage as string', { ...base, slippage: '0.01' }, ValueError],
      ['zero minAmountOut', { ...base, minAmountOut: 0n }, ValueError],
      ['invalid recipient', { ...base, recipient: 'bob' }, ValueError],
      ['token symbol as fromToken', { ...base, fromToken: 'USDT' }, InvalidTokenError],
      ['non-string toToken', { ...base, toToken: 123 }, InvalidTokenError],
      ['short address toToken', { ...base, toToken: '0x1234' }, InvalidTokenError],
      ['same token on both sides', { ...base, toToken: USDT0.toLowerCase() }, ValueError],
      ['two native aliases', { ...base, fromToken: 'eth', toToken: NATIVE_TOKEN_ADDRESS }, ValueError]
    ]

    test.each(cases)('quoteSwidge rejects %s', async (_, options, ErrorClass) => {
      await expect(protocol.quoteSwidge(options)).rejects.toThrow(ErrorClass)
      expect(fetch).not.toHaveBeenCalled()
    })

    test.each(cases)('swidge rejects %s before any approve, sendTransaction or request', async (_, options, ErrorClass) => {
      await expect(protocol.swidge(options)).rejects.toThrow(ErrorClass)
      expect(fetch).not.toHaveBeenCalled()
      expect(account.getAddress).not.toHaveBeenCalled()
      expect(account.approve).not.toHaveBeenCalled()
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test.each([
      ['negative maxNetworkFeeBps', { maxNetworkFeeBps: -1 }],
      ['string maxProtocolFeeBps', { maxProtocolFeeBps: '5' }]
    ])('swidge rejects a per-call %s before any request', async (_, config) => {
      await expect(protocol.swidge(base, config)).rejects.toThrow(ValueError)
      expect(fetch).not.toHaveBeenCalled()
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })
  })

  describe('swidge', () => {
    test('should successfully perform a swidge operation (exact-in), approving the exact amount before building the swap', async () => {
      const events = []
      account.approve.mockImplementation(async () => { events.push('approve'); return { hash: APPROVE_HASH, fee: 777n } })
      account.waitForTransaction.mockImplementation(async (hash) => { events.push('wait'); return { hash, finality: 'confirmed', success: true } })
      account.sendTransaction.mockImplementation(async () => { events.push('send'); return { hash: SWAP_HASH, fee: 12345n } })
      fetch = stubFetch(routes({ '/swap': () => { events.push('swap-request'); return SWAP } }))

      const result = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      expect(events).toEqual(['approve', 'wait', 'swap-request', 'send'])
      expect(account.getAllowance).toHaveBeenCalledWith(USDT0, ROUTER)
      expect(account.approve).toHaveBeenCalledWith({ token: USDT0, spender: ROUTER, amount: AMOUNT })
      expect(account.waitForTransaction).toHaveBeenCalledWith(APPROVE_HASH)
      expect(account.sendTransaction).toHaveBeenCalledWith({ to: ROUTER, value: 0n, data: '0xdeadbeef', gasLimit: 250000n, gasPrice: 40000000n })

      expect(result).toEqual({
        id: `${CHAIN_ID}:${SWAP_HASH}`,
        hash: SWAP_HASH,
        fees: [
          { type: 'network', amount: 12345n, token: NATIVE_TOKEN_ADDRESS, chain: CHAIN_ID, included: false, description: expect.stringContaining('swap transaction') },
          { type: 'network', amount: 777n, token: NATIVE_TOKEN_ADDRESS, chain: CHAIN_ID, included: false, description: expect.stringContaining(APPROVE_HASH) },
          { type: 'protocol', amount: 500n, token: USDT0, chain: CHAIN_ID, included: true, description: '1inch fee' }
        ],
        transactions: [
          { hash: APPROVE_HASH, chain: CHAIN_ID, type: 'approval' },
          { hash: SWAP_HASH, chain: CHAIN_ID, type: 'source' }
        ],
        fromTokenAmount: AMOUNT,
        toTokenAmount: 998000n,
        toTokenAmountMin: 993010n
      })

      const [swapCall] = callsTo(fetch, '/swap')
      expect(swapCall.url.pathname).toBe('/swap/v6.1/42161/swap')
      expect(query(swapCall)).toEqual({ src: USDT0, dst: USDC, amount: '1000000', from: ACCOUNT, origin: ACCOUNT, slippage: '0.5' })
    })

    test('should throw ExactOutputNotSupportedError for an exact-out swidge', async () => {
      await expect(protocol.swidge({ fromToken: USDT0, toToken: USDC, toTokenAmount: AMOUNT })).rejects.toThrow(ExactOutputNotSupportedError)
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('sends minReturn instead of slippage when minAmountOut is set', async () => {
      const result = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT, minAmountOut: 990000n, slippage: 0.01 })

      const params = query(callsTo(fetch, '/swap')[0])
      expect(params.minReturn).toBe('990000')
      expect(params.slippage).toBeUndefined()
      expect(result.toTokenAmountMin).toBe(990000n)
    })

    test('converts the call slippage to a percent', async () => {
      await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT, slippage: 0.0125 })

      expect(query(callsTo(fetch, '/swap')[0]).slippage).toBe('1.25')
    })

    test('sends the recipient as receiver', async () => {
      await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT, recipient: RECIPIENT })

      expect(query(callsTo(fetch, '/swap')[0]).receiver).toBe(RECIPIENT)
    })

    test('sends fee and referrer on /swap and fee only on /quote', async () => {
      const withFee = new OneInchProtocol(account, { chainId: CHAIN_ID, apiKey: 'k', fee: 0.0025, referrer: REFERRER })

      const result = await withFee.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      const quoteParams = query(callsTo(fetch, '/quote')[0])
      expect(quoteParams.fee).toBe('0.25')
      expect(quoteParams.referrer).toBeUndefined()

      const swapParams = query(callsTo(fetch, '/swap')[0])
      expect(swapParams.fee).toBe('0.25')
      expect(swapParams.referrer).toBe(REFERRER)

      expect(result.fees.find(fee => fee.type === 'affiliate')).toMatchObject({ amount: 2500n, token: USDT0 })
    })

    test('skips the approval when the allowance already covers the amount', async () => {
      account.getAllowance.mockResolvedValue(AMOUNT)

      const result = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      expect(account.approve).not.toHaveBeenCalled()
      expect(account.waitForTransaction).not.toHaveBeenCalled()
      expect(result.transactions).toEqual([{ hash: SWAP_HASH, chain: CHAIN_ID, type: 'source' }])
      expect(result.fees.filter(fee => fee.type === 'network')).toHaveLength(1)
    })

    test('sells the native token without allowance requests, resolving the router before building the swap', async () => {
      const events = []
      stubFetch(routes({
        '/approve/spender': () => { events.push('spender'); return { address: ROUTER } },
        '/swap': () => { events.push('swap-request'); return { ...SWAP, tx: { ...SWAP.tx, value: '1000000' } } }
      }))

      await protocol.swidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: AMOUNT })

      expect(events).toEqual(['spender', 'swap-request'])
      expect(account.getAllowance).not.toHaveBeenCalled()
      expect(account.approve).not.toHaveBeenCalled()
      expect(account.sendTransaction).toHaveBeenCalledWith({ to: ROUTER, value: 1000000n, data: '0xdeadbeef', gasLimit: 250000n, gasPrice: 40000000n })
    })

    test('treats a missing transaction value as zero and falls back to the swap estimate when the account reports no fee', async () => {
      stubFetch(routes({ '/swap': { ...SWAP, tx: { ...SWAP.tx, value: undefined } } }))
      account.getAllowance.mockResolvedValue(AMOUNT)
      account.sendTransaction.mockResolvedValue({ hash: SWAP_HASH })

      const result = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      expect(account.sendTransaction).toHaveBeenCalledWith({ to: ROUTER, value: 0n, data: '0xdeadbeef', gasLimit: 250000n, gasPrice: 40000000n })
      expect(result.fees[0].amount).toBe(250000n * 40000000n)
    })

    test('fetches the router address once per protocol instance', async () => {
      await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })
      await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      expect(callsTo(fetch, '/approve/spender')).toHaveLength(1)
    })

    test('reads the allowance from the API when the account cannot', async () => {
      delete account.getAllowance
      stubFetch(routes({ '/approve/allowance': { allowance: '1000000' } }))

      await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

      expect(query(callsTo(globalThis.fetch, '/approve/allowance')[0])).toEqual({ tokenAddress: USDT0, walletAddress: ACCOUNT })
      expect(account.approve).not.toHaveBeenCalled()
    })

    test('resets a non-zero USD₮ allowance on Ethereum to zero before approving', async () => {
      const ethereum = new OneInchProtocol(account, { chainId: 1, apiKey: 'k' })
      account.getAllowance.mockResolvedValue(5n)
      stubFetch(routes({ '/quote': { ...QUOTE, feeToken: USDT_ETHEREUM } }))

      const result = await ethereum.swidge({ fromToken: USDT_ETHEREUM, toToken: USDC_ETHEREUM, fromTokenAmount: AMOUNT })

      expect(account.approve.mock.calls).toEqual([
        [{ token: USDT_ETHEREUM, spender: ROUTER, amount: 0n }],
        [{ token: USDT_ETHEREUM, spender: ROUTER, amount: AMOUNT }]
      ])
      expect(account.waitForTransaction.mock.calls).toEqual([[RESET_HASH], [APPROVE_HASH]])
      expect(result.transactions.map(tx => tx.type)).toEqual(['approval', 'approval', 'source'])
    })

    test('does not reset a zero USD₮ allowance on Ethereum', async () => {
      const ethereum = new OneInchProtocol(account, { chainId: 1, apiKey: 'k' })

      await ethereum.swidge({ fromToken: USDT_ETHEREUM, toToken: USDC_ETHEREUM, fromTokenAmount: AMOUNT })

      expect(account.approve).toHaveBeenCalledTimes(1)
    })

    test('should throw if the account is read-only', async () => {
      const readOnly = new OneInchProtocol({ getAddress: jest.fn(async () => ACCOUNT) }, { chainId: CHAIN_ID, apiKey: 'k' })

      await expect(readOnly.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow(AccountRequiredError)
      expect(fetch).not.toHaveBeenCalled()
    })

    test('throws AccountRequiredError without an account', async () => {
      const unbound = new OneInchProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'k' })

      await expect(unbound.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow(AccountRequiredError)
      expect(fetch).not.toHaveBeenCalled()
    })

    test('throws AccountRequiredError before sending anything when an approval is needed but the account cannot approve', async () => {
      delete account.approve

      await expect(protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow(AccountRequiredError)
      expect(account.sendTransaction).not.toHaveBeenCalled()
      expect(callsTo(fetch, '/swap')).toHaveLength(0)
    })

    test('throws AccountRequiredError when the account can neither wait for nor read a transaction', async () => {
      delete account.waitForTransaction

      await expect(protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow(AccountRequiredError)
      expect(account.approve).not.toHaveBeenCalled()
    })

    test('throws TransactionRevertedError with the approval when the approval reverts, and sends no swap', async () => {
      account.waitForTransaction.mockResolvedValue({ hash: APPROVE_HASH, finality: 'confirmed', success: false })

      const error = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

      expect(error).toBeInstanceOf(TransactionRevertedError)
      expect(error.hash).toBe(APPROVE_HASH)
      expect(error.transactions).toEqual([{ hash: APPROVE_HASH, chain: CHAIN_ID, type: 'approval' }])
      expect(callsTo(fetch, '/swap')).toHaveLength(0)
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('throws TransactionRevertedError when the approval is dropped', async () => {
      account.waitForTransaction.mockResolvedValue({ hash: APPROVE_HASH, finality: 'dropped' })

      await expect(protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow(TransactionRevertedError)
    })

    test('throws ApprovalTimeoutError with the cause and the approval when waiting times out', async () => {
      const timeout = new TimeoutError('timed out')
      account.waitForTransaction.mockRejectedValue(timeout)

      const error = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

      expect(error).toBeInstanceOf(ApprovalTimeoutError)
      expect(error).toBeInstanceOf(TimeoutError)
      expect(error.cause).toBe(timeout)
      expect(error.transactions).toEqual([{ hash: APPROVE_HASH, chain: CHAIN_ID, type: 'approval' }])
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('attaches the sent approvals to any other error thrown while waiting', async () => {
      const failure = new Error('rpc down')
      account.waitForTransaction.mockRejectedValue(failure)

      const error = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

      expect(error).toBe(failure)
      expect(error.transactions).toEqual([{ hash: APPROVE_HASH, chain: CHAIN_ID, type: 'approval' }])
    })

    describe('without waitForTransaction (receipt polling)', () => {
      beforeEach(() => {
        delete account.waitForTransaction
        protocol._receiptPollIntervalMs = 1
      })

      test('polls getTransactionReceipt until the approval is mined', async () => {
        account.getTransactionReceipt = jest.fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ status: 1 })

        await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

        expect(account.getTransactionReceipt).toHaveBeenCalledTimes(2)
        expect(account.sendTransaction).toHaveBeenCalled()
      })

      test('throws TransactionRevertedError on a failed receipt', async () => {
        account.getTransactionReceipt = jest.fn(async () => ({ status: 0 }))

        await expect(protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow(TransactionRevertedError)
        expect(account.sendTransaction).not.toHaveBeenCalled()
      })

      test('throws ApprovalTimeoutError when no receipt appears in time', async () => {
        account.getTransactionReceipt = jest.fn(async () => null)
        protocol._receiptTimeoutMs = 5

        const error = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

        expect(error).toBeInstanceOf(ApprovalTimeoutError)
        expect(error.transactions).toHaveLength(1)
        expect(account.sendTransaction).not.toHaveBeenCalled()
      })
    })

    describe('allowance lag after an approval', () => {
      const notEnoughAllowance = () => jsonResponse({ code: 'NOT_ENOUGH_ALLOWANCE', description: 'Not enough allowance' }, { status: 400 })

      beforeEach(() => {
        protocol._allowanceRetryDelayMs = 0
      })

      test('retries /swap when the API does not see the confirmed approval yet', async () => {
        let attempts = 0
        stubFetch(routes({ '/swap': () => (++attempts < 3 ? notEnoughAllowance() : SWAP) }))

        const result = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

        expect(attempts).toBe(3)
        expect(result.hash).toBe(SWAP_HASH)
      })

      test('gives up after the configured retries and reports the approval', async () => {
        stubFetch(routes({ '/swap': notEnoughAllowance }))

        const error = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

        expect(error).toBeInstanceOf(OneInchApiError)
        expect(error.code).toBe('NOT_ENOUGH_ALLOWANCE')
        expect(error.transactions).toEqual([{ hash: APPROVE_HASH, chain: CHAIN_ID, type: 'approval' }])
        expect(callsTo(globalThis.fetch, '/swap')).toHaveLength(4)
        expect(account.sendTransaction).not.toHaveBeenCalled()
      })

      test('does not retry when no approval was sent', async () => {
        account.getAllowance.mockResolvedValue(AMOUNT)
        stubFetch(routes({ '/swap': notEnoughAllowance }))

        const error = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

        expect(error.code).toBe('NOT_ENOUGH_ALLOWANCE')
        expect(error.transactions).toBeUndefined()
        expect(callsTo(globalThis.fetch, '/swap')).toHaveLength(1)
      })
    })

    test('throws OneInchApiError and sends nothing when /swap returns no usable transaction', async () => {
      account.getAllowance.mockResolvedValue(AMOUNT)
      stubFetch(routes({ '/swap': { dstAmount: '1', tx: { to: 'nope', data: '0x' } } }))

      const error = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

      expect(error).toBeInstanceOf(OneInchApiError)
      expect(error.code).toBe('INVALID_RESPONSE')
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    describe('minimum output threshold', () => {
      test('rejects a minAmountOut above the quoted output with SwidgeError before any approval or /swap', async () => {
        const error = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT, minAmountOut: 999001n }).catch(e => e)

        expect(error).toBeInstanceOf(SwidgeError)
        expect(error.reason).toBe(SwidgeErrorReason.COULD_NOT_MET_THRESHOLD)
        expect(callsTo(fetch, '/approve/spender')).toHaveLength(0)
        expect(callsTo(fetch, '/swap')).toHaveLength(0)
        expect(account.approve).not.toHaveBeenCalled()
        expect(account.sendTransaction).not.toHaveBeenCalled()
      })

      test('accepts a minAmountOut equal to the quoted output', async () => {
        await expect(protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT, minAmountOut: 999000n })).resolves.toMatchObject({ hash: SWAP_HASH })
      })

      test('quoteSwidge stays informational and returns the unmet minAmountOut as toTokenAmountMin', async () => {
        const quote = await protocol.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT, minAmountOut: 2_000_000n })

        expect(quote).toMatchObject({ toTokenAmount: 999000n, toTokenAmountMin: 2_000_000n })
      })

      test('inherited swap() wraps the threshold SwidgeError in a SwapError', async () => {
        const error = await protocol.swap({ tokenIn: USDT0, tokenOut: USDC, tokenInAmount: AMOUNT, minAmountOut: 2_000_000n }).catch(e => e)

        expect(error).toBeInstanceOf(SwapError)
        expect(error.cause).toBeInstanceOf(SwidgeError)
      })
    })

    describe('balance pre-check', () => {
      test('rejects an ERC-20 sale above the token balance with SwidgeError before any approval', async () => {
        account.getTokenBalance = jest.fn(async () => AMOUNT - 1n)

        const error = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

        expect(error).toBeInstanceOf(SwidgeError)
        expect(error.reason).toBe(SwidgeErrorReason.INSUFFICIENT_TOKEN_BALANCE)
        expect(account.getTokenBalance).toHaveBeenCalledWith(USDT0)
        expect(callsTo(fetch, '/approve/spender')).toHaveLength(0)
        expect(account.approve).not.toHaveBeenCalled()
        expect(account.sendTransaction).not.toHaveBeenCalled()
      })

      test('rejects a native sale above the native balance with SwidgeError and does not read token balances', async () => {
        account.getBalance = jest.fn(async () => AMOUNT - 1n)
        account.getTokenBalance = jest.fn(async () => AMOUNT)

        const error = await protocol.swidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

        expect(error).toMatchObject({ name: 'SwidgeError', reason: SwidgeErrorReason.INSUFFICIENT_TOKEN_BALANCE })
        expect(account.getTokenBalance).not.toHaveBeenCalled()
        expect(account.sendTransaction).not.toHaveBeenCalled()
      })

      test.each([
        ['an ERC-20 sale', { fromToken: USDT0 }, {}],
        ['a native sale', { fromToken: 'native' }, { value: '1000000' }]
      ])('proceeds with %s when the balance covers the amount exactly', async (_, options, tx) => {
        account.getTokenBalance = jest.fn(async () => AMOUNT)
        account.getBalance = jest.fn(async () => AMOUNT)
        stubFetch(routes({ '/swap': { ...SWAP, tx: { ...SWAP.tx, ...tx } } }))

        await expect(protocol.swidge({ toToken: USDC, fromTokenAmount: AMOUNT, ...options })).resolves.toMatchObject({ hash: SWAP_HASH })
      })
    })

    describe('swap response checks (before anything is sent)', () => {
      const OTHER_ROUTER = '0x3333333333333333333333333333333333333333'

      test.each([
        ['an ERC-20 sale whose tx.to is another contract', { fromToken: USDT0 }, { to: OTHER_ROUTER }, 'UNEXPECTED_SWAP_TARGET'],
        ['a native sale whose tx.to is another contract', { fromToken: 'native' }, { to: OTHER_ROUTER, value: '1000000' }, 'UNEXPECTED_SWAP_TARGET'],
        ['an ERC-20 sale with a non-zero value', { fromToken: USDT0 }, { value: '1' }, 'UNEXPECTED_SWAP_VALUE'],
        ['a native sale with a value below the amount', { fromToken: 'native' }, { value: '999999' }, 'UNEXPECTED_SWAP_VALUE'],
        ['a native sale without a value', { fromToken: 'native' }, { value: undefined }, 'UNEXPECTED_SWAP_VALUE']
      ])('rejects %s with OneInchApiError and sends nothing', async (_, options, tx, code) => {
        account.getAllowance.mockResolvedValue(AMOUNT)
        stubFetch(routes({ '/swap': { ...SWAP, tx: { ...SWAP.tx, ...tx } } }))

        const error = await protocol.swidge({ toToken: USDC, fromTokenAmount: AMOUNT, ...options }).catch(e => e)

        expect(error).toBeInstanceOf(OneInchApiError)
        expect(error).toMatchObject({ code, status: 200 })
        expect(error.transactions).toBeUndefined()
        expect(account.sendTransaction).not.toHaveBeenCalled()
      })

      test('compares the router address case-insensitively', async () => {
        stubFetch(routes({ '/swap': { ...SWAP, tx: { ...SWAP.tx, to: ROUTER.toLowerCase() } } }))

        await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

        expect(account.sendTransaction).toHaveBeenCalledWith(expect.objectContaining({ to: ROUTER.toLowerCase() }))
      })

      test('rejects a swap without dstAmount after an approval, reporting the approval and sending nothing', async () => {
        stubFetch(routes({ '/swap': { tx: SWAP.tx } }))

        const error = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

        expect(error).toMatchObject({ name: 'OneInchApiError', code: 'INVALID_RESPONSE' })
        expect(error.transactions).toEqual([{ hash: APPROVE_HASH, chain: CHAIN_ID, type: 'approval' }])
        expect(account.sendTransaction).not.toHaveBeenCalled()
      })

      test('sends the swap with 1inch gas limit and gas price even when no fee cap is set', async () => {
        await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })

        expect(account.sendTransaction).toHaveBeenCalledWith(expect.objectContaining({ gasLimit: 250000n, gasPrice: 40000000n }))
      })
    })

    test('throws OneInchApiError when the spender response has no address', async () => {
      stubFetch(routes({ '/approve/spender': { address: null } }))

      const error = await protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }).catch(e => e)

      expect(error.code).toBe('INVALID_RESPONSE')
      expect(account.approve).not.toHaveBeenCalled()
    })

    test('inherited swap() delegates to swidge and sums the fees', async () => {
      const result = await protocol.swap({ tokenIn: USDT0, tokenOut: USDC, tokenInAmount: AMOUNT })

      expect(result).toEqual({ hash: `${CHAIN_ID}:${SWAP_HASH}`, fee: 12345n + 777n + 500n, tokenInAmount: AMOUNT, tokenOutAmount: 998000n })
    })

    test('inherited quoteSwap() delegates to quoteSwidge and sums the fees', async () => {
      const result = await protocol.quoteSwap({ tokenIn: USDT0, tokenOut: USDC, tokenInAmount: AMOUNT })

      expect(result).toEqual({ fee: NETWORK_FEE + 500n, tokenInAmount: AMOUNT, tokenOutAmount: 999000n })
    })

    test('inherited bridge() is rejected as cross-chain before any request', async () => {
      await expect(protocol.bridge({ token: USDT0, targetChain: 1, recipient: RECIPIENT, amount: AMOUNT })).rejects.toThrow(CrossChainNotSupportedError)
      expect(fetch).not.toHaveBeenCalled()
    })
  })

  describe('fee caps', () => {
    const options = { fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT }

    const nativeToUsdt = (dstAmount) => (url) => url.searchParams.get('src') === NATIVE_TOKEN_ADDRESS ? { dstAmount } : QUOTE

    const assertNothingSent = (fetchMock) => {
      expect(account.approve).not.toHaveBeenCalled()
      expect(account.sendTransaction).not.toHaveBeenCalled()
      expect(callsTo(fetchMock, '/swap')).toHaveLength(0)
    }

    test('should throw if the swidge fees exceed the max protocol fee configuration', async () => {
      const capped = new OneInchProtocol(account, { chainId: CHAIN_ID, apiKey: 'k', maxProtocolFeeBps: 4 })

      const error = await capped.swidge(options).catch(e => e)

      expect(error).toBeInstanceOf(OneInchFeeLimitExceededError)
      expect(error).toBeInstanceOf(MaximumFeeExceededError)
      expect(error).toMatchObject({ feeType: 'protocol', actualBps: 5, limitBps: 4 })
      assertNothingSent(fetch)
    })

    test('accepts a protocol fee equal to the cap', async () => {
      const capped = new OneInchProtocol(account, { chainId: CHAIN_ID, apiKey: 'k', maxProtocolFeeBps: 5n })

      await expect(capped.swidge(options)).resolves.toMatchObject({ hash: SWAP_HASH })
    })

    test('rejects fail-closed when the protocol fee is not in the sell token', async () => {
      stubFetch(routes({ '/quote': { ...QUOTE, feeToken: USDC } }))

      const error = await protocol.swidge(options, { maxProtocolFeeBps: 100 }).catch(e => e)

      expect(error).toMatchObject({ feeType: 'protocol', actualBps: null, limitBps: 100 })
      assertNothingSent(globalThis.fetch)
    })

    test('should throw if the swidge fees exceed the max network fee configuration (converted into sell-token units)', async () => {
      stubFetch(routes({ '/quote': nativeToUsdt('20000') }))

      const error = await protocol.swidge(options, { maxNetworkFeeBps: 100 }).catch(e => e)

      expect(error).toBeInstanceOf(OneInchFeeLimitExceededError)
      expect(error).toMatchObject({ feeType: 'network', actualBps: 200, limitBps: 100 })

      const conversion = callsTo(globalThis.fetch, '/quote').map(query).find(params => params.src === NATIVE_TOKEN_ADDRESS)
      expect(conversion).toEqual({ src: NATIVE_TOKEN_ADDRESS, dst: USDT0, amount: NETWORK_FEE.toString() })
      assertNothingSent(globalThis.fetch)
    })

    test('rejects fail-closed when the native-to-sell-token conversion fails', async () => {
      stubFetch(routes({
        '/quote': (url) => url.searchParams.get('src') === NATIVE_TOKEN_ADDRESS
          ? jsonResponse({ code: 'INSUFFICIENT_LIQUIDITY' }, { status: 400 })
          : QUOTE
      }))

      const error = await protocol.swidge(options, { maxNetworkFeeBps: 100 }).catch(e => e)

      expect(error).toMatchObject({ feeType: 'network', actualBps: null, limitBps: 100 })
      expect(error.cause).toBeInstanceOf(OneInchApiError)
      assertNothingSent(globalThis.fetch)
    })

    test('rejects fail-closed with a per-call protocol cap when the quote reports no 1inch fee', async () => {
      stubFetch(routes({ '/quote': { dstAmount: '999000', feeToken: USDT0, gas: 200000 } }))

      const error = await protocol.swidge(options, { maxProtocolFeeBps: 100 }).catch(e => e)

      expect(error).toBeInstanceOf(OneInchFeeLimitExceededError)
      expect(error).toMatchObject({ feeType: 'protocol', actualBps: null, limitBps: 100 })
      assertNothingSent(globalThis.fetch)
    })

    test('swaps without a protocol cap when the quote reports no 1inch fee', async () => {
      stubFetch(routes({ '/quote': { dstAmount: '999000', gas: 200000 } }))

      const result = await protocol.swidge(options)

      expect(result.fees.map(fee => fee.type)).toEqual(['network', 'network'])
    })

    test('rejects fail-closed with a network cap when the gas price endpoint fails', async () => {
      stubFetch(routes({ '/gas-price/v1.6/42161': jsonResponse({ error: 'Bad Gateway' }, { status: 502 }) }))

      const error = await protocol.swidge(options, { maxNetworkFeeBps: 100 }).catch(e => e)

      expect(error).toMatchObject({ name: 'OneInchFeeLimitExceededError', feeType: 'network', actualBps: null, limitBps: 100 })
      assertNothingSent(globalThis.fetch)
    })

    test('rejects fail-closed when the quote has no gas estimate', async () => {
      stubFetch(routes({ '/quote': { ...QUOTE, gas: undefined } }))

      const error = await protocol.swidge(options, { maxNetworkFeeBps: 100 }).catch(e => e)

      expect(error).toMatchObject({ feeType: 'network', actualBps: null })
      assertNothingSent(globalThis.fetch)
    })

    test('compares the network fee directly when selling the native token', async () => {
      const error = await protocol.swidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: 10n ** 18n }, { maxNetworkFeeBps: 0.05 }).catch(e => e)

      expect(error).toMatchObject({ feeType: 'network', actualBps: 0.08, limitBps: 0.05 })
      expect(callsTo(fetch, '/quote')).toHaveLength(1)
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('per-call caps override the configured caps', async () => {
      const capped = new OneInchProtocol(account, { chainId: CHAIN_ID, apiKey: 'k', maxProtocolFeeBps: 1 })

      await expect(capped.swidge(options)).rejects.toThrow(OneInchFeeLimitExceededError)
      await expect(capped.swidge(options, { maxProtocolFeeBps: 10 })).resolves.toMatchObject({ hash: SWAP_HASH })
    })

    test('re-checks the network fee of the built swap with the same conversion rate, after the approval', async () => {
      stubFetch(routes({
        '/quote': nativeToUsdt('20'),
        '/swap': { ...SWAP, tx: { ...SWAP.tx, gasPrice: '4000000000000' } }
      }))

      const error = await protocol.swidge(options, { maxNetworkFeeBps: 1 }).catch(e => e)

      expect(error).toBeInstanceOf(OneInchFeeLimitExceededError)
      expect(error.feeType).toBe('network')
      expect(error.actualBps).toBeGreaterThan(1)
      expect(error.transactions).toEqual([{ hash: APPROVE_HASH, chain: CHAIN_ID, type: 'approval' }])
      expect(callsTo(globalThis.fetch, '/quote')).toHaveLength(2)
      expect(account.sendTransaction).not.toHaveBeenCalled()
    })

    test('executes when both caps are met', async () => {
      stubFetch(routes({ '/quote': nativeToUsdt('20') }))

      const result = await protocol.swidge(options, { maxNetworkFeeBps: 1, maxProtocolFeeBps: 5 })

      expect(result.hash).toBe(SWAP_HASH)
    })
  })

  describe('getSwidgeStatus', () => {
    test('should successfully return the status of an operation', async () => {
      account.getTransaction.mockResolvedValue({ hash: SWAP_HASH, finality: 'confirmed', success: true })

      const status = await protocol.getSwidgeStatus(`${CHAIN_ID}:${SWAP_HASH}`)

      expect(status).toEqual({ status: 'completed', transactions: [{ hash: SWAP_HASH, chain: CHAIN_ID, type: 'source' }] })
      expect(account.getTransaction).toHaveBeenCalledWith(SWAP_HASH)
      expect(fetch).not.toHaveBeenCalled()
    })

    test('should successfully return the status of an operation by filtering the source and target chain', async () => {
      account.getTransaction.mockResolvedValue({ hash: SWAP_HASH, finality: 'pending' })

      const status = await protocol.getSwidgeStatus(SWAP_HASH, { fromChain: CHAIN_ID, toChain: CHAIN_ID })

      expect(status.status).toBe('pending')
    })

    test.each([
      [{ finality: 'final', success: true }, 'completed'],
      [{ finality: 'final', success: false }, 'failed'],
      [{ finality: 'confirmed', success: false }, 'failed'],
      [{ finality: 'confirmed' }, 'pending'],
      [{ finality: 'pending' }, 'pending'],
      [{ finality: 'dropped' }, 'failed'],
      [{ finality: 'something-new' }, 'pending']
    ])('maps %p to %s', async (transaction, expected) => {
      account.getTransaction.mockResolvedValue({ hash: SWAP_HASH, ...transaction })

      expect((await protocol.getSwidgeStatus(SWAP_HASH)).status).toBe(expected)
    })

    test('should throw if no operation exists for the given id', async () => {
      account.getTransaction.mockRejectedValue(new NoSuchElementError(`No transaction found for '${SWAP_HASH}'.`))

      await expect(protocol.getSwidgeStatus(`${CHAIN_ID}:${SWAP_HASH}`)).rejects.toThrow(NoSuchElementError)
    })

    test('propagates provider failures', async () => {
      account.getTransaction.mockRejectedValue(new ProviderError('rpc down', { reason: 'NETWORK_ERROR' }))

      await expect(protocol.getSwidgeStatus(SWAP_HASH)).rejects.toThrow(ProviderError)
    })

    test.each([
      ['a number', 123],
      ['garbage', 'abc'],
      ['a short hash', `${CHAIN_ID}:0x1234`],
      ['a non-numeric chain', `arbitrum:${SWAP_HASH}`],
      ['an empty string', '']
    ])('throws ValueError for %s', async (_, id) => {
      await expect(protocol.getSwidgeStatus(id)).rejects.toThrow(ValueError)
      expect(account.getTransaction).not.toHaveBeenCalled()
    })

    test('throws ValueError for an id on another chain', async () => {
      await expect(protocol.getSwidgeStatus(`1:${SWAP_HASH}`)).rejects.toThrow(ValueError)
      await expect(protocol.getSwidgeStatus(SWAP_HASH, { fromChain: 1 })).rejects.toThrow(ValueError)
    })

    test('throws ProviderRequiredError without an account', async () => {
      const unbound = new OneInchProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'k' })

      await expect(unbound.getSwidgeStatus(SWAP_HASH)).rejects.toThrow(ProviderRequiredError)
    })

    test('throws ProviderRequiredError when the account cannot read transactions', async () => {
      const blind = new OneInchProtocol({ getAddress: async () => ACCOUNT }, { chainId: CHAIN_ID, apiKey: 'k' })

      await expect(blind.getSwidgeStatus(SWAP_HASH)).rejects.toThrow(ProviderRequiredError)
    })

    test.each([
      [{ status: 1 }, 'completed'],
      [{ status: 0 }, 'failed']
    ])('falls back to getTransactionReceipt: %p is %s', async (receipt, expected) => {
      const legacy = new OneInchProtocol({ getTransactionReceipt: jest.fn(async () => receipt) }, { chainId: CHAIN_ID, apiKey: 'k' })

      expect((await legacy.getSwidgeStatus(SWAP_HASH)).status).toBe(expected)
    })

    test('throws NoSuchElementError instead of pending when a receipt-only account finds no receipt', async () => {
      const legacy = new OneInchProtocol({ getTransactionReceipt: jest.fn(async () => null) }, { chainId: CHAIN_ID, apiKey: 'k' })

      const error = await legacy.getSwidgeStatus(SWAP_HASH).catch(e => e)

      expect(error).toBeInstanceOf(NoSuchElementError)
      expect(error.message).toContain('cannot tell a pending transaction from an unknown one')
      expect(error.message).toContain('getTransaction()')
    })

    describe('with getTransactionByHash and no getTransaction', () => {
      test('throws NoSuchElementError for an unknown hash without reading the receipt', async () => {
        const getTransactionReceipt = jest.fn()
        const legacy = new OneInchProtocol({ getTransactionByHash: jest.fn(async () => null), getTransactionReceipt }, { chainId: CHAIN_ID, apiKey: 'k' })

        await expect(legacy.getSwidgeStatus(SWAP_HASH)).rejects.toThrow(NoSuchElementError)
        expect(getTransactionReceipt).not.toHaveBeenCalled()
      })

      test.each([
        [null, 'pending'],
        [{ status: 1 }, 'completed'],
        [{ status: 0 }, 'failed']
      ])('reads the receipt of a known transaction: %p is %s', async (receipt, expected) => {
        const getTransactionByHash = jest.fn(async () => ({ hash: SWAP_HASH }))
        const legacy = new OneInchProtocol({ getTransactionByHash, getTransactionReceipt: jest.fn(async () => receipt) }, { chainId: CHAIN_ID, apiKey: 'k' })

        expect((await legacy.getSwidgeStatus(SWAP_HASH)).status).toBe(expected)
        expect(getTransactionByHash).toHaveBeenCalledWith(SWAP_HASH)
      })

      test('reports a known transaction as pending when the account cannot read receipts', async () => {
        const legacy = new OneInchProtocol({ getTransactionByHash: jest.fn(async () => ({ hash: SWAP_HASH })) }, { chainId: CHAIN_ID, apiKey: 'k' })

        expect((await legacy.getSwidgeStatus(SWAP_HASH)).status).toBe('pending')
      })
    })
  })

  describe('getSupportedChains', () => {
    test('should successfully return supported chains', async () => {
      const chains = await protocol.getSupportedChains()

      expect(chains).toHaveLength(17)
      expect(chains).toContainEqual({ id: 42161, name: 'Arbitrum', type: 'evm', nativeToken: 'ETH' })
      expect(chains).toContainEqual({ id: 5042, name: 'Arc', type: 'evm', nativeToken: 'USDC' })
      expect(chains.every(chain => chain.type === 'evm')).toBe(true)
      expect(chains.map(chain => chain.id)).toEqual(SUPPORTED_CHAINS.map(chain => chain.id))
      expect(fetch).not.toHaveBeenCalled()
    })

    test('returns copies that callers can mutate safely', async () => {
      const chains = await protocol.getSupportedChains()
      chains[0].name = 'changed'

      expect((await protocol.getSupportedChains())[0].name).toBe('Ethereum')
    })
  })

  describe('getSupportedTokens', () => {
    test('should successfully return supported tokens', async () => {
      const tokens = await protocol.getSupportedTokens()

      expect(tokens).toEqual([
        { token: USDT0, address: USDT0, chain: CHAIN_ID, symbol: 'USD₮0', decimals: 6, name: 'USD₮0' },
        { token: USDC, address: USDC, chain: CHAIN_ID, symbol: 'USDC', decimals: 6, name: 'USD Coin' }
      ])
      expect(callsTo(fetch, '/42161')[0].url.pathname).toBe('/token/v1.7/42161')
    })

    test('should filter tokens by chain when options are provided', async () => {
      const tokens = await protocol.getSupportedTokens({ fromChain: 56, toChain: '56' })

      expect(callsTo(fetch, '/56')[0].url.pathname).toBe('/token/v1.7/56')
      expect(tokens.every(token => token.chain === 56)).toBe(true)
    })

    test('throws CrossChainNotSupportedError when toChain differs', async () => {
      await expect(protocol.getSupportedTokens({ toChain: 137 })).rejects.toThrow(CrossChainNotSupportedError)
      expect(fetch).not.toHaveBeenCalled()
    })

    test.each([[5], ['arbitrum']])('throws ValueError for the unsupported chain %p', async (fromChain) => {
      await expect(protocol.getSupportedTokens({ fromChain })).rejects.toThrow(ValueError)
      expect(fetch).not.toHaveBeenCalled()
    })

    test('leaves out tokens the Tokens API marks as not whitelisted', async () => {
      stubFetch(routes({ '/token/v1.7/42161': { ...TOKENS, [USDT0.toLowerCase()]: { ...TOKENS[USDT0.toLowerCase()], isWhitelisted: false } } }))

      const tokens = await protocol.getSupportedTokens()

      expect(tokens.map(token => token.address)).toEqual([USDC])
    })

    test('leaves out tokens the Tokens API flags as trading-restricted', async () => {
      stubFetch(routes({ '/token/v1.7/42161': { ...TOKENS, [USDC.toLowerCase()]: { ...TOKENS[USDC.toLowerCase()], tradingRestricted: true } } }))

      const tokens = await protocol.getSupportedTokens()

      expect(tokens.map(token => token.address)).toEqual([USDT0])
    })

    test('returns an empty list for an empty token map', async () => {
      stubFetch(routes({ '/token/v1.7/42161': {} }))

      await expect(protocol.getSupportedTokens()).resolves.toEqual([])
    })

    test('throws OneInchApiError when the response is not a map of token infos', async () => {
      stubFetch(routes({ '/token/v1.7/42161': { foo: 1 } }))

      await expect(protocol.getSupportedTokens()).rejects.toMatchObject({ name: 'OneInchApiError', code: 'INVALID_RESPONSE' })
    })

    test('propagates 1inch API errors', async () => {
      stubFetch(routes({ '/token/v1.7/42161': jsonResponse({ error: 'Unauthorized' }, { status: 401 }) }))

      await expect(protocol.getSupportedTokens()).rejects.toMatchObject({ name: 'OneInchApiError', reason: 'UNAUTHORIZED' })
    })
  })
})
