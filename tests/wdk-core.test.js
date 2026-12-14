import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals'

import WDK from '@tetherto/wdk'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'
import { SwidgeProtocol } from '@tetherto/wdk-wallet/protocols'

import OneInchProtocol, { NATIVE_TOKEN_ADDRESS } from '../index.js'

import { callsTo, stubFetch } from './helpers/fetch-stub.js'

const MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const CHAIN_ID = 42161
const USDT0 = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9'
const USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const ROUTER = '0x111111125421cA6dc452d289314280a0f8842A65'
const SWAP_HASH = `0x${'ab'.repeat(32)}`
const APPROVE_HASH = `0x${'cd'.repeat(32)}`

const QUOTE = { dstAmount: '999000', feeAmount: '500', feeToken: USDT0, gas: 200000 }
const GAS_PRICE = { baseFee: '20036000', medium: { maxPriorityFeePerGas: '23041400', maxFeePerGas: '43077400' } }

const originalFetch = globalThis.fetch

describe('WDK Core integration', () => {
  let rpc, wdk, account, fetch

  beforeEach(async () => {
    rpc = { request: jest.fn(async ({ method }) => { throw new Error(`Unexpected RPC call: ${method}`) }) }

    fetch = stubFetch({
      '/quote': QUOTE,
      '/gas-price/v1.6/42161': GAS_PRICE,
      '/approve/spender': { address: ROUTER },
      '/swap': (url) => ({
        dstAmount: '998000',
        tx: { from: url.searchParams.get('from'), to: ROUTER, data: '0x12aa3caf', value: '0', gas: 250000, gasPrice: '40000000' }
      })
    })

    wdk = new WDK(MNEMONIC)
      .registerWallet('arbitrum', WalletManagerEvm, { provider: rpc, chainId: CHAIN_ID })
      .registerProtocol('arbitrum', '1inch', OneInchProtocol, { chainId: CHAIN_ID, apiKey: 'test-key' })

    account = await wdk.getAccount('arbitrum', 0)
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    wdk.dispose()
  })

  test('Core returns this protocol, bound to the derived account, from one copy of @tetherto/wdk-wallet', async () => {
    const protocol = account.getSwidgeProtocol('1inch')

    expect(protocol).toBeInstanceOf(OneInchProtocol)
    expect(protocol).toBeInstanceOf(SwidgeProtocol)
    expect(protocol._account).toBe(account)
    expect(await account.getAddress()).toBe('0x9858EfFD232B4033E47d90003D41EC34EcaEda94')
  })

  test('Core files the module under swidge protocols, not swap protocols', () => {
    expect(() => account.getSwapProtocol('1inch')).toThrow('No swap protocol registered for label: 1inch.')
  })

  test('quoteSwap through Core uses the 1inch quote and gas price endpoints and no RPC', async () => {
    const protocol = account.getSwidgeProtocol('1inch')

    const quote = await protocol.quoteSwap({ tokenIn: USDT0, tokenOut: USDC, tokenInAmount: 1_000_000n })

    expect(quote).toEqual({ fee: 200000n * 43077400n + 500n, tokenInAmount: 1_000_000n, tokenOutAmount: 999000n })
    expect(callsTo(fetch, '/quote')[0].url.pathname).toBe('/swap/v6.1/42161/quote')
    expect(callsTo(fetch, '/gas-price/v1.6/42161')).toHaveLength(1)
    expect(rpc.request).not.toHaveBeenCalled()
  })

  test('swidge through Core drives the real EVM account methods (approve, wait, send)', async () => {
    const address = await account.getAddress()
    const getTokenBalance = jest.spyOn(account, 'getTokenBalance').mockResolvedValue(1_000_000n)
    const getAllowance = jest.spyOn(account, 'getAllowance').mockResolvedValue(0n)
    const approve = jest.spyOn(account, 'approve').mockResolvedValue({ hash: APPROVE_HASH, fee: 1n })
    const waitForTransaction = jest.spyOn(account, 'waitForTransaction').mockResolvedValue({ hash: APPROVE_HASH, finality: 'confirmed', success: true })
    const sendTransaction = jest.spyOn(account, 'sendTransaction').mockResolvedValue({ hash: SWAP_HASH, fee: 2n })

    const result = await account.getSwidgeProtocol('1inch').swidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: 1_000_000n })

    expect(getTokenBalance).toHaveBeenCalledWith(USDT0)
    expect(getAllowance).toHaveBeenCalledWith(USDT0, ROUTER)
    expect(approve).toHaveBeenCalledWith({ token: USDT0, spender: ROUTER, amount: 1_000_000n })
    expect(waitForTransaction).toHaveBeenCalledWith(APPROVE_HASH)
    expect(sendTransaction).toHaveBeenCalledWith({ to: ROUTER, value: 0n, data: '0x12aa3caf', gasLimit: 250000n, gasPrice: 40000000n })
    expect(callsTo(fetch, '/swap')[0].url.searchParams.get('from')).toBe(address)
    expect(result.id).toBe(`${CHAIN_ID}:${SWAP_HASH}`)
    expect(result.transactions.map(tx => tx.type)).toEqual(['approval', 'source'])
  })

  test('getSwidgeStatus through Core reads the real account getTransaction', async () => {
    const getTransaction = jest.spyOn(account, 'getTransaction').mockResolvedValue({ hash: SWAP_HASH, finality: 'final', success: true })

    const status = await account.getSwidgeProtocol('1inch').getSwidgeStatus(`${CHAIN_ID}:${SWAP_HASH}`)

    expect(getTransaction).toHaveBeenCalledWith(SWAP_HASH)
    expect(status.status).toBe('completed')
  })

  test('native-token aliases reach the API as the 1inch sentinel through Core', async () => {
    await account.getSwidgeProtocol('1inch').quoteSwidge({ fromToken: 'native', toToken: USDC, fromTokenAmount: 10n ** 15n })

    expect(callsTo(fetch, '/quote')[0].url.searchParams.get('src')).toBe(NATIVE_TOKEN_ADDRESS)
  })
})
