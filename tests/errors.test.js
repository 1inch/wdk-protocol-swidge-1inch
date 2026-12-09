import { describe, expect, test } from '@jest/globals'

import { MaximumFeeExceededError, ProviderError, TimeoutError, WdkError } from '@tetherto/wdk-wallet'

import {
  ApprovalTimeoutError,
  CrossChainNotSupportedError,
  ExactOutputNotSupportedError,
  OneInchApiError,
  OneInchFeeLimitExceededError,
  TransactionRevertedError
} from '../src/errors.js'

const TRANSACTIONS = [{ hash: '0xa', chain: 1, type: 'approval' }]

describe('errors', () => {
  test('OneInchApiError extends ProviderError and keeps the API details', () => {
    const cause = new Error('x')
    const error = new OneInchApiError('msg', { status: 400, code: 'C', reason: 'R', description: 'd', meta: { a: 1 }, requestId: 'id', cause })

    expect(error).toBeInstanceOf(ProviderError)
    expect(error.name).toBe('OneInchApiError')
    expect(error).toMatchObject({ message: 'msg', status: 400, code: 'C', reason: 'R', description: 'd', meta: { a: 1 }, requestId: 'id', cause })
  })

  test('CrossChainNotSupportedError extends WdkError', () => {
    const error = new CrossChainNotSupportedError(137, 1)

    expect(error).toBeInstanceOf(WdkError)
    expect(error.name).toBe('CrossChainNotSupportedError')
    expect(error.requestedChain).toBe(137)
    expect(error.configuredChain).toBe(1)
    expect(error.message).toContain('137')
  })

  test('ExactOutputNotSupportedError extends WdkError', () => {
    const error = new ExactOutputNotSupportedError()

    expect(error).toBeInstanceOf(WdkError)
    expect(error.name).toBe('ExactOutputNotSupportedError')
    expect(error.message).toContain('fromTokenAmount')
  })

  test('OneInchFeeLimitExceededError extends MaximumFeeExceededError', () => {
    const error = new OneInchFeeLimitExceededError('network', 12.5, 10, { transactions: TRANSACTIONS })

    expect(error).toBeInstanceOf(MaximumFeeExceededError)
    expect(error.name).toBe('OneInchFeeLimitExceededError')
    expect(error).toMatchObject({ feeType: 'network', actualBps: 12.5, limitBps: 10, transactions: TRANSACTIONS })
    expect(error.message).toBe('The network fee (12.5 bps) exceeds the configured maximum of 10 bps.')
  })

  test('OneInchFeeLimitExceededError explains a fee that could not be evaluated', () => {
    const error = new OneInchFeeLimitExceededError('protocol', null, 5)

    expect(error.actualBps).toBeNull()
    expect(error.transactions).toBeUndefined()
    expect(error.message).toContain('could not be evaluated')
  })

  test('TransactionRevertedError extends WdkError and keeps the hash and transactions', () => {
    const error = new TransactionRevertedError('0xa', { transactions: TRANSACTIONS })

    expect(error).toBeInstanceOf(WdkError)
    expect(error.name).toBe('TransactionRevertedError')
    expect(error.hash).toBe('0xa')
    expect(error.transactions).toBe(TRANSACTIONS)
  })

  test('ApprovalTimeoutError extends the WDK TimeoutError and keeps the hash, transactions and cause', () => {
    const cause = new TimeoutError('slow')
    const error = new ApprovalTimeoutError('0xa', { transactions: TRANSACTIONS, cause })

    expect(error).toBeInstanceOf(TimeoutError)
    expect(error.name).toBe('ApprovalTimeoutError')
    expect(error.hash).toBe('0xa')
    expect(error.transactions).toBe(TRANSACTIONS)
    expect(error.cause).toBe(cause)
  })
})
