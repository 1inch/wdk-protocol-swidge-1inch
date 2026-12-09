import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'

import { inspect } from 'node:util'

import { InvalidTokenError, ValueError } from '@tetherto/wdk-wallet/protocols'

import OneInchProtocol, { OneInchApiError, OneInchFeeLimitExceededError } from '../index.js'

import { jsonResponse, stubFetch } from './helpers/fetch-stub.js'

const CHAIN_ID = 42161
const USDT0 = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9'
const USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const ACCOUNT = '0x9858EfFD232B4033E47d90003D41EC34EcaEda94'
const ROUTER = '0x111111125421cA6dc452d289314280a0f8842A65'
const OTHER_ROUTER = '0x3333333333333333333333333333333333333333'
const SWAP_HASH = `0x${'ab'.repeat(32)}`
const APPROVE_HASH = `0x${'cd'.repeat(32)}`

const AMOUNT = 1_000_000n
const ONE_ETH = 10n ** 18n

const QUOTE = { dstAmount: '999000', feeAmount: '500', feeToken: USDT0, feePercent: '0.05', gas: 200000 }

const GAS_PRICE_EIP1559 = {
  baseFee: '20036000',
  low: { maxPriorityFeePerGas: '1000000', maxFeePerGas: '21036000' },
  medium: { maxPriorityFeePerGas: '23041400', maxFeePerGas: '43077400' },
  high: { maxPriorityFeePerGas: '30000000', maxFeePerGas: '60000000' },
  instant: { maxPriorityFeePerGas: '46082800', maxFeePerGas: '86154800' }
}

const SWAP = {
  dstAmount: '998000',
  tx: { from: ACCOUNT, to: ROUTER, data: '0xdeadbeef', value: '0', gas: 250000, gasPrice: '40000000' }
}

const originalFetch = globalThis.fetch

function routes (overrides = {}) {
  return {
    '/quote': QUOTE,
    '/swap': SWAP,
    '/approve/spender': { address: ROUTER },
    '/approve/allowance': { allowance: '0' },
    '/gas-price/v1.6/42161': GAS_PRICE_EIP1559,
    ...overrides
  }
}

function fullAccount (overrides = {}) {
  return {
    getAddress: jest.fn(async () => ACCOUNT),
    sendTransaction: jest.fn(async () => ({ hash: SWAP_HASH, fee: 12345n })),
    approve: jest.fn(async () => ({ hash: APPROVE_HASH, fee: 777n })),
    getAllowance: jest.fn(async () => 0n),
    waitForTransaction: jest.fn(async (hash) => ({ hash, finality: 'confirmed', success: true })),
    getTransaction: jest.fn(),
    ...overrides
  }
}

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('OneInchProtocol review proof', () => {
  let account, protocol

  beforeEach(() => {
    stubFetch(routes())

    account = fullAccount()

    protocol = new OneInchProtocol(account, { chainId: CHAIN_ID, apiKey: 'test-key' })
  })

  test('rejects a swap whose tx.to differs from the approved router (review H1)', async () => {
    stubFetch(routes({ '/swap': { ...SWAP, tx: { ...SWAP.tx, to: OTHER_ROUTER } } }))

    await expect(protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow()
    expect(account.sendTransaction).not.toHaveBeenCalled()
  })

  test('rejects an ERC-20 sell whose swap carries a non-zero tx.value (review H2a)', async () => {
    stubFetch(routes({ '/swap': { ...SWAP, tx: { ...SWAP.tx, value: '1000000000000000000' } } }))

    await expect(protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow()
    expect(account.sendTransaction).not.toHaveBeenCalled()
  })

  test('rejects a native sell whose tx.value exceeds the requested amount (review H2b)', async () => {
    stubFetch(routes({ '/swap': { ...SWAP, tx: { ...SWAP.tx, value: String(ONE_ETH + 1n) } } }))

    await expect(protocol.swidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: ONE_ETH })).rejects.toThrow()
    expect(account.sendTransaction).not.toHaveBeenCalled()
  })

  test('rejects with OneInchFeeLimitExceededError when the quote has no fee fields and maxProtocolFeeBps is set (review M1)', async () => {
    stubFetch(routes({ '/quote': { dstAmount: '999000', gas: 200000 } }))

    const capped = new OneInchProtocol(account, { chainId: CHAIN_ID, apiKey: 'test-key', maxProtocolFeeBps: 10 })

    await expect(capped.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow(OneInchFeeLimitExceededError)
    expect(account.approve).not.toHaveBeenCalled()
    expect(account.sendTransaction).not.toHaveBeenCalled()
  })

  test('sends the swap with the gas limit and gas price the network fee cap was checked against (review M2)', async () => {
    stubFetch(routes({ '/swap': { ...SWAP, tx: { ...SWAP.tx, value: String(ONE_ETH) } } }))

    await protocol.swidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: ONE_ETH }, { maxNetworkFeeBps: 50 })

    expect(account.sendTransaction).toHaveBeenCalledWith(expect.objectContaining({ gasLimit: 250000n, gasPrice: 40000000n }))
  })

  test('rejects before broadcasting when the swap response has no dstAmount (review M3)', async () => {
    stubFetch(routes({ '/swap': { tx: SWAP.tx } }))

    await expect(protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow(OneInchApiError)
    expect(account.sendTransaction).not.toHaveBeenCalled()
  })

  test('rejects an empty fromToken with InvalidTokenError (review M6)', async () => {
    await expect(protocol.quoteSwidge({ fromToken: '', toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow(InvalidTokenError)
  })

  test('throws ValueError for a plain http non-localhost baseUrl together with an apiKey (review M7)', () => {
    expect(() => new OneInchProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'test-key', baseUrl: 'http://proxy.example.com' })).toThrow(ValueError)
  })

  test('rejects a minAmountOut above the quoted dstAmount before approving (review L2)', async () => {
    await expect(protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT, minAmountOut: 2_000_000n })).rejects.toThrow()
    expect(account.approve).not.toHaveBeenCalled()
    expect(account.sendTransaction).not.toHaveBeenCalled()
  })

  test('rejects the status of an unknown transaction when the account only has getTransactionReceipt (review L3)', async () => {
    const receiptOnly = {
      getAddress: jest.fn(async () => ACCOUNT),
      sendTransaction: jest.fn(),
      getTransactionReceipt: jest.fn(async () => null)
    }

    const receiptProtocol = new OneInchProtocol(receiptOnly, { chainId: CHAIN_ID, apiKey: 'test-key' })

    await expect(receiptProtocol.getSwidgeStatus(`${CHAIN_ID}:${SWAP_HASH}`)).rejects.toThrow()
  })

  test('quotes without the network fee when the gas price endpoint fails and no fee cap is set (review L4)', async () => {
    stubFetch(routes({ '/gas-price/v1.6/42161': jsonResponse({ error: 'Internal Server Error' }, { status: 500 }) }))

    const readOnly = new OneInchProtocol(undefined, { chainId: CHAIN_ID, apiKey: 'test-key' })

    await expect(readOnly.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).resolves.toMatchObject({
      fromTokenAmount: AMOUNT,
      toTokenAmount: 999000n
    })
  })

  test('rejects an ERC-20 sell when the token balance is below the amount before approving (review L5)', async () => {
    account.getTokenBalance = jest.fn(async () => AMOUNT - 1n)

    await expect(protocol.swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: AMOUNT })).rejects.toThrow()
    expect(account.approve).not.toHaveBeenCalled()
    expect(account.sendTransaction).not.toHaveBeenCalled()
  })

  test('does not expose the api key through JSON.stringify or util.inspect (review L7)', () => {
    const apiKey = 'proof-secret-api-key-123'

    const keyed = new OneInchProtocol(undefined, { chainId: CHAIN_ID, apiKey })

    expect(JSON.stringify(keyed)).not.toContain(apiKey)
    expect(inspect(keyed, { depth: null, showHidden: true })).not.toContain(apiKey)
  })
})
