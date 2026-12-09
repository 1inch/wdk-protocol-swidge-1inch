// Copyright 2026 1inch
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

'use strict'

import { MaximumFeeExceededError, ProviderError, TimeoutError, WdkError } from '@tetherto/wdk-wallet'

/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeTransaction} SwidgeTransaction */

/**
 * @typedef {Object} OneInchApiErrorOptions
 * @property {number} status - The HTTP status code, or 0 when no response was received.
 * @property {string} code - The 1inch error code (e.g. 'INSUFFICIENT_LIQUIDITY'), or a synthetic code ('HTTP_<status>', 'NETWORK_ERROR', 'INVALID_RESPONSE').
 * @property {string} [reason] - The WDK provider error reason (see `ProviderErrorReason`), if one applies.
 * @property {string} [description] - The human-readable description returned by the API.
 * @property {unknown} [meta] - The `meta` field of the API error body.
 * @property {string} [requestId] - The value of the `x-request-id` response header.
 * @property {unknown} [cause] - The underlying error.
 */

/**
 * @typedef {Object} TransactionErrorDetails
 * @property {SwidgeTransaction[]} [transactions] - The transactions already broadcast when the error occurred.
 * @property {unknown} [cause] - The underlying error.
 */

/**
 * Thrown when a 1inch API request fails: a non-2xx response, a network failure, or a response the module cannot read.
 */
export class OneInchApiError extends ProviderError {
  /**
   * Creates a new 1inch API error.
   *
   * @param {string} message - The error's message.
   * @param {OneInchApiErrorOptions} options - The error's details.
   */
  constructor (message, { status, code, reason, description, meta, requestId, cause }) {
    super(message, { reason, cause })

    this.name = 'OneInchApiError'

    /**
     * The HTTP status code, or 0 when no response was received.
     *
     * @type {number}
     */
    this.status = status

    /**
     * The 1inch error code, or a synthetic code when the API did not return one.
     *
     * @type {string}
     */
    this.code = code

    /**
     * The human-readable description returned by the API.
     *
     * @type {string | undefined}
     */
    this.description = description

    /**
     * The `meta` field of the API error body.
     *
     * @type {unknown}
     */
    this.meta = meta

    /**
     * The value of the `x-request-id` response header, to quote when contacting 1inch support.
     *
     * @type {string | undefined}
     */
    this.requestId = requestId
  }
}

/**
 * Thrown when an operation targets a chain other than the one the protocol is configured for.
 */
export class CrossChainNotSupportedError extends WdkError {
  /**
   * Creates a new cross-chain not supported error.
   *
   * @param {string | number | bigint} requestedChain - The chain the caller asked for.
   * @param {number} configuredChain - The chain the protocol is configured for.
   */
  constructor (requestedChain, configuredChain) {
    super(`Cross-chain swaps are not supported: the target chain (${requestedChain}) must equal the configured chain (${configuredChain}).`)

    this.name = 'CrossChainNotSupportedError'

    /**
     * The chain the caller asked for.
     *
     * @type {string | number | bigint}
     */
    this.requestedChain = requestedChain

    /**
     * The chain the protocol is configured for.
     *
     * @type {number}
     */
    this.configuredChain = configuredChain
  }
}

/**
 * Thrown when the caller asks for an exact output amount (`toTokenAmount`): the 1inch Classic Swap API only quotes exact input.
 */
export class ExactOutputNotSupportedError extends WdkError {
  /**
   * Creates a new exact output not supported error.
   */
  constructor () {
    super('Exact-output swaps are not supported: pass fromTokenAmount (exact input) instead of toTokenAmount.')

    this.name = 'ExactOutputNotSupportedError'
  }
}

/**
 * Thrown when a quoted fee exceeds a configured cap, or when a cap is configured but the fee cannot be evaluated (fail-closed).
 */
export class OneInchFeeLimitExceededError extends MaximumFeeExceededError {
  /**
   * Creates a new fee limit exceeded error.
   *
   * @param {'network' | 'protocol'} feeType - The capped fee.
   * @param {number | null} actualBps - The fee in basis points of the input amount, or null if it could not be evaluated.
   * @param {number} limitBps - The configured cap in basis points.
   * @param {TransactionErrorDetails} [details] - The transactions already broadcast, if any.
   */
  constructor (feeType, actualBps, limitBps, { transactions, cause } = {}) {
    super(
      actualBps === null
        ? `The ${feeType} fee could not be evaluated against the configured maximum of ${limitBps} bps; the swap was rejected.`
        : `The ${feeType} fee (${actualBps} bps) exceeds the configured maximum of ${limitBps} bps.`,
      { cause }
    )

    this.name = 'OneInchFeeLimitExceededError'

    /**
     * The capped fee.
     *
     * @type {'network' | 'protocol'}
     */
    this.feeType = feeType

    /**
     * The fee in basis points of the input amount, or null if it could not be evaluated.
     *
     * @type {number | null}
     */
    this.actualBps = actualBps

    /**
     * The configured cap in basis points.
     *
     * @type {number}
     */
    this.limitBps = limitBps

    /**
     * The transactions already broadcast (approvals) when the cap was hit.
     *
     * @type {SwidgeTransaction[] | undefined}
     */
    this.transactions = transactions
  }
}

/**
 * Thrown when a transaction the swap depends on (an ERC-20 approval) reverts or is dropped.
 */
export class TransactionRevertedError extends WdkError {
  /**
   * Creates a new transaction reverted error.
   *
   * @param {string} hash - The hash of the failed transaction.
   * @param {TransactionErrorDetails} [details] - The transactions already broadcast, if any.
   */
  constructor (hash, { transactions, cause } = {}) {
    super(`Transaction '${hash}' reverted or was dropped.`, { cause })

    this.name = 'TransactionRevertedError'

    /**
     * The hash of the failed transaction.
     *
     * @type {string}
     */
    this.hash = hash

    /**
     * The transactions already broadcast, including the failed one.
     *
     * @type {SwidgeTransaction[] | undefined}
     */
    this.transactions = transactions
  }
}

/**
 * Thrown when an approval transaction is not confirmed in time; the swap transaction was not sent.
 */
export class ApprovalTimeoutError extends TimeoutError {
  /**
   * Creates a new approval timeout error.
   *
   * @param {string} hash - The hash of the approval transaction.
   * @param {TransactionErrorDetails} [details] - The transactions already broadcast, if any.
   */
  constructor (hash, { transactions, cause } = {}) {
    super(`Timed out waiting for the approval transaction '${hash}' to be confirmed; the swap was not sent.`)

    this.name = 'ApprovalTimeoutError'

    /**
     * The underlying error.
     *
     * @type {unknown}
     */
    this.cause = cause

    /**
     * The hash of the approval transaction.
     *
     * @type {string}
     */
    this.hash = hash

    /**
     * The transactions already broadcast, including the pending approval.
     *
     * @type {SwidgeTransaction[] | undefined}
     */
    this.transactions = transactions
  }
}
