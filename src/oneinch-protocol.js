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

import { TimeoutError } from '@tetherto/wdk-wallet'
import { AccountRequiredError, InvalidTokenError, NoSuchElementError, ProviderRequiredError, SwidgeError, SwidgeErrorReason, SwidgeProtocol, ValueError } from '@tetherto/wdk-wallet/protocols'

import OneInchApiClient from './api-client.js'
import { DEFAULT_SLIPPAGE, DEFAULT_TIMEOUT_MS, MAX_INTEGRATOR_FEE, MAX_SLIPPAGE, NATIVE_TOKEN_ADDRESS, NATIVE_TOKEN_ALIASES, SUPPORTED_CHAINS, USDT_ETHEREUM_ADDRESS } from './constants.js'
import { ApprovalTimeoutError, CrossChainNotSupportedError, ExactOutputNotSupportedError, OneInchApiError, OneInchFeeLimitExceededError, TransactionRevertedError } from './errors.js'

/** @typedef {import('@tetherto/wdk-wallet').IWalletAccount} IWalletAccount */
/** @typedef {import('@tetherto/wdk-wallet').IWalletAccountReadOnly} IWalletAccountReadOnly */

/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeOptions} SwidgeOptions */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeQuote} SwidgeQuote */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeResult} SwidgeResult */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeFee} SwidgeFee */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeTransaction} SwidgeTransaction */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeProtocolConfig} SwidgeProtocolConfig */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeStatusOptions} SwidgeStatusOptions */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeStatusResult} SwidgeStatusResult */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedChain} SwidgeSupportedChain */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedToken} SwidgeSupportedToken */
/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedTokensOptions} SwidgeSupportedTokensOptions */

/**
 * @typedef {Object} OneInchProtocolConfig
 * @property {number | bigint | string} chainId - The EVM chain id of the bound account; must be one of the supported chains.
 * @property {string} [apiKey] - The 1inch Business Portal API key, sent as `Authorization: Bearer <apiKey>`. Required unless `baseUrl` points to a proxy that adds the key.
 * @property {string} [baseUrl] - The API base URL (default: 'https://api.1inch.com'). A proxy must forward `/swap/v6.1/*`, `/gas-price/v1.6/*` and `/token/v1.7/*`. Must be https when `apiKey` is set, except for `http://localhost`, `http://127.0.0.1` and `http://[::1]` (any port).
 * @property {number} [fee] - The integrator fee as a decimal fraction of the input amount (e.g. 0.01 for 1%), 0 < fee ≤ 0.03. Requires `referrer`.
 * @property {string} [referrer] - The address that receives the integrator fee.
 * @property {number} [defaultSlippage] - The slippage tolerance as a decimal fraction used when a call sets none (default: 0.005, i.e. 0.5%), 0 < x ≤ 0.5.
 * @property {number | bigint} [maxNetworkFeeBps] - The maximum estimated network fee in basis points of the input amount (enforced fail-closed).
 * @property {number | bigint} [maxProtocolFeeBps] - The maximum 1inch fee in basis points of the input amount (enforced fail-closed).
 * @property {number} [timeoutMs] - The time limit of each 1inch API request, in milliseconds (default: 30000); a request that
 * exceeds it fails with an {@link OneInchApiError} of code `TIMEOUT`.
 */

/**
 * @typedef {Object} SwidgeRequest
 * @property {string} fromToken - The normalized sell token address.
 * @property {string} toToken - The normalized buy token address.
 * @property {bigint} amount - The exact input amount (in base unit).
 * @property {number} slippage - The slippage tolerance as a decimal fraction (e.g. 0.005 for 0.5%).
 * @property {bigint} [minAmountOut] - The caller's minimum output amount (in base unit).
 * @property {string} [recipient] - The address that receives the output tokens.
 */

/**
 * @typedef {Object} QuoteDetails
 * @property {bigint} dstAmount - The expected output amount, net of all fees.
 * @property {bigint | undefined} networkFee - The estimated network fee in native-token base units, if the API returned a gas estimate and a readable gas price.
 * @property {bigint | undefined} protocolFee - The 1inch fee (in base units of `feeToken`), if the quote reported one.
 * @property {string} feeToken - The token the 1inch fee is taken in.
 * @property {SwidgeFee[]} fees - The itemised fees.
 */

/**
 * @typedef {Object} FeeCaps
 * @property {number} [maxNetworkFeeBps] - The network fee cap in basis points.
 * @property {number} [maxProtocolFeeBps] - The protocol fee cap in basis points.
 */

/**
 * @typedef {Object} NativeConversion
 * @property {bigint} native - An amount of the native token (in base unit).
 * @property {bigint} sell - The equivalent amount of the sell token (in base unit).
 */

const ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/

const TX_HASH_REGEX = /^0x[0-9a-fA-F]{64}$/

const BASE_URL_REGEX = /^https?:\/\/[^\s/?#]+[^\s?#]*$/i

const HTTPS_URL_REGEX = /^https:\/\//i

const LOOPBACK_HTTP_URL_REGEX = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i

const ONEINCH_GATEWAY_URL_REGEX = /^https?:\/\/api(-staging)?\.1inch\.(com|dev)(:\d+)?(\/|$)/i

const MICROS = 1_000_000n

/**
 * WDK swidge protocol for same-chain EVM token swaps through the 1inch Classic Swap API v6.1.
 *
 * Only exact-input swaps on the configured chain are supported: cross-chain routes and exact-output amounts are rejected.
 *
 * @extends {SwidgeProtocol}
 */
export default class OneInchProtocol extends SwidgeProtocol {
  /**
   * Creates a new 1inch swidge protocol without binding it to a wallet account (quotes and discovery only).
   *
   * @overload
   * @param {undefined} [account] - The wallet account to use to interact with the protocol.
   * @param {OneInchProtocolConfig} [config] - The 1inch protocol configuration.
   * @throws {ValueError} If the configuration is not valid (e.g. an unsupported chainId, an apiKey with a plain http baseUrl, or a non-positive timeoutMs).
   */

  /**
   * Creates a new read-only 1inch swidge protocol (quotes, discovery and status).
   *
   * @overload
   * @param {IWalletAccountReadOnly} account - The wallet account to use to interact with the protocol.
   * @param {OneInchProtocolConfig} [config] - The 1inch protocol configuration.
   * @throws {ValueError} If the configuration is not valid (e.g. an unsupported chainId, an apiKey with a plain http baseUrl, or a non-positive timeoutMs).
   */

  /**
   * Creates a new 1inch swidge protocol.
   *
   * @overload
   * @param {IWalletAccount} account - The wallet account to use to interact with the protocol.
   * @param {OneInchProtocolConfig} [config] - The 1inch protocol configuration.
   * @throws {ValueError} If the configuration is not valid (e.g. an unsupported chainId, an apiKey with a plain http baseUrl, or a non-positive timeoutMs).
   */
  constructor (account, config = {}) {
    super(account, config)

    const { apiKey, ...settings } = config

    /**
     * The 1inch protocol configuration, without the API key (only the API client keeps it, in a private field).
     *
     * @protected
     * @type {Omit<OneInchProtocolConfig, 'apiKey'>}
     */
    this._config = settings

    /**
     * The configured chain id.
     *
     * @protected
     * @type {number}
     */
    this._chainId = OneInchProtocol._parseConfiguredChain(config.chainId)

    OneInchProtocol._assertCredentials(config)

    /**
     * The integrator fee in millionths of the input amount (0 when no fee is configured).
     *
     * @protected
     * @type {number}
     */
    this._feeMicros = OneInchProtocol._parseIntegratorFee(config)

    /**
     * The slippage tolerance used when a call sets none, as a decimal fraction (e.g. 0.005 for 0.5%).
     *
     * @protected
     * @type {number}
     */
    this._defaultSlippage = config.defaultSlippage === undefined
      ? DEFAULT_SLIPPAGE
      : OneInchProtocol._parseSlippage(config.defaultSlippage, 'config.defaultSlippage')

    /**
     * The fee caps configured at construction.
     *
     * @protected
     * @type {FeeCaps}
     */
    this._caps = {
      maxNetworkFeeBps: OneInchProtocol._parseCap(config.maxNetworkFeeBps, 'config.maxNetworkFeeBps'),
      maxProtocolFeeBps: OneInchProtocol._parseCap(config.maxProtocolFeeBps, 'config.maxProtocolFeeBps')
    }

    /**
     * The 1inch API client.
     *
     * @protected
     * @type {OneInchApiClient}
     */
    this._api = new OneInchApiClient({ apiKey, baseUrl: config.baseUrl, timeoutMs: OneInchProtocol._parseTimeout(config.timeoutMs) })

    /**
     * The 1inch router address (fetched once, on the first ERC-20 sale).
     *
     * @protected
     * @type {string | undefined}
     */
    this._spender = undefined

    /**
     * The poll cadence, in milliseconds, used to wait for an approval when the account has no `waitForTransaction`.
     *
     * @protected
     * @type {number}
     */
    this._receiptPollIntervalMs = 2_000

    /**
     * The time budget, in milliseconds, for an approval to be confirmed when the account has no `waitForTransaction`.
     *
     * @protected
     * @type {number}
     */
    this._receiptTimeoutMs = 180_000

    /**
     * How many times `/swap` is retried when the API does not see a just-confirmed approval yet.
     *
     * @protected
     * @type {number}
     */
    this._allowanceRetries = 3

    /**
     * The delay, in milliseconds, between those retries.
     *
     * @protected
     * @type {number}
     */
    this._allowanceRetryDelayMs = 2_000
  }

  /**
   * Quotes an exact-input swap on the configured chain. Needs no account.
   *
   * Calls `GET /swap/v6.1/{chainId}/quote` and, when the quote has a gas estimate, `GET /gas-price/v1.6/{chainId}`. If the gas
   * price request fails, the quote is returned without the network fee line. If the quote reports no 1inch fee, the protocol fee
   * line is omitted.
   *
   * @param {SwidgeOptions} options - The swidge options.
   * @returns {Promise<SwidgeQuote>} The quoted swidge details.
   * @throws {ValueError} If the swidge options are not valid.
   * @throws {InvalidTokenError} If the from or to token is not a valid token address or native-token alias.
   * @throws {ExactOutputNotSupportedError} If `toTokenAmount` is set.
   * @throws {CrossChainNotSupportedError} If `toChain` differs from the configured chain.
   * @throws {OneInchApiError} If a 1inch API request fails.
   */
  async quoteSwidge (options) {
    const request = this._parseSwidgeOptions(options)

    const quote = await this._quote(request)

    return {
      fromTokenAmount: request.amount,
      toTokenAmount: quote.dstAmount,
      toTokenAmountMin: this._getMinAmountOut(request, quote.dstAmount),
      fees: quote.fees
    }
  }

  /**
   * Executes an exact-input swap on the configured chain.
   *
   * Order of operations: validate, quote and check fee caps, resolve the 1inch router, approve the exact sell amount if the
   * allowance is short (and wait for confirmation), build the swap with `GET /swap/v6.1/{chainId}/swap`, validate the whole
   * swap response (router, value, amounts) and re-check the network fee cap, then send the swap with 1inch's gas limit and gas
   * price, so the signed maximum cost equals the checked network fee. Nothing is sent when a validation or a fee cap fails.
   *
   * @param {SwidgeOptions} options - The swidge options.
   * @param {SwidgeProtocolConfig} [config] - Per-call fee caps; each overrides the cap set at construction.
   * @returns {Promise<SwidgeResult>} The swidge result; `id` is `<chainId>:<swap tx hash>`.
   * @throws {ValueError} If the swidge options or the fee caps are not valid.
   * @throws {InvalidTokenError} If the from or to token is not a valid token address or native-token alias.
   * @throws {ExactOutputNotSupportedError} If `toTokenAmount` is set.
   * @throws {CrossChainNotSupportedError} If `toChain` differs from the configured chain.
   * @throws {AccountRequiredError} If the protocol is not bound to a full account, or the account cannot approve and wait for an ERC-20 approval.
   * @throws {SwidgeError} If the quoted output is below `minAmountOut` (reason `COULD_NOT_MET_THRESHOLD`), or the account's
   * balance of the sell token is below the sell amount (reason `INSUFFICIENT_TOKEN_BALANCE`).
   * @throws {OneInchFeeLimitExceededError} If a fee exceeds its cap, or a capped fee cannot be evaluated (the quote reports no
   * 1inch fee, or the network fee estimate is unavailable).
   * @throws {OneInchApiError} If a 1inch API request fails, or the swap response is unreadable (`INVALID_RESPONSE`), targets a
   * contract other than the 1inch router (`UNEXPECTED_SWAP_TARGET`) or carries a value other than the one requested
   * (`UNEXPECTED_SWAP_VALUE`).
   * @throws {TransactionRevertedError} If an approval transaction reverts or is dropped.
   * @throws {ApprovalTimeoutError} If an approval transaction is not confirmed in time.
   */
  async swidge (options, config) {
    const request = this._parseSwidgeOptions(options)

    const caps = this._resolveCaps(config)

    if (!this._account || typeof this._account.sendTransaction !== 'function') {
      throw new AccountRequiredError('Swaps require the protocol to be bound to a full wallet account that can send transactions.')
    }

    const from = await this._account.getAddress()

    const quote = await this._quote(request)

    if (request.minAmountOut !== undefined && request.minAmountOut > quote.dstAmount) {
      throw new SwidgeError(`The quoted output of ${quote.dstAmount} is below minAmountOut (${request.minAmountOut}); nothing was sent.`, {
        reason: SwidgeErrorReason.COULD_NOT_MET_THRESHOLD
      })
    }

    const conversion = await this._checkFeeLimits(caps, request, quote)

    await this._assertSufficientBalance(request)

    /** @type {SwidgeTransaction[]} */
    const transactions = []

    try {
      const spender = await this._getSpender()

      const approvals = this._isNativeToken(request.fromToken)
        ? []
        : await this._ensureAllowance(request, from, spender, transactions)

      const swap = await this._buildSwap(request, from, approvals.length > 0)

      const { tx, toTokenAmount } = this._validateSwap(request, swap, spender)

      const swapNetworkFee = tx.gas * tx.gasPrice

      if (caps.maxNetworkFeeBps !== undefined) {
        const { amount } = await this._toSellTokenUnits(request, swapNetworkFee, conversion, caps.maxNetworkFeeBps)

        OneInchProtocol._assertWithinCap('network', amount, request.amount, caps.maxNetworkFeeBps)
      }

      const { hash, fee } = await this._account.sendTransaction({
        to: tx.to,
        value: tx.value,
        data: tx.data,
        gasLimit: tx.gas,
        gasPrice: tx.gasPrice
      })

      transactions.push({ hash, chain: this._chainId, type: 'source' })

      return {
        id: `${this._chainId}:${hash}`,
        hash,
        fees: this._getExecutionFees(quote.fees, typeof fee === 'bigint' ? fee : swapNetworkFee, approvals),
        transactions,
        fromTokenAmount: request.amount,
        toTokenAmount,
        toTokenAmountMin: this._getMinAmountOut(request, toTokenAmount)
      }
    } catch (error) {
      if (transactions.length > 0 && error instanceof Error && error.transactions === undefined) {
        error.transactions = [...transactions]
      }

      throw error
    }
  }

  /**
   * Retrieves the status of a swap from the chain, through the bound account.
   *
   * Uses the account's `getTransaction` when available. Otherwise it uses `getTransactionByHash` (an unknown hash is an error)
   * followed by the receipt, and as a last resort `getTransactionReceipt` alone, which cannot tell a pending transaction from an
   * unknown one, so a missing receipt is reported as an error rather than as `pending`.
   *
   * @param {string} id - The swidge id returned by {@link swidge} (`<chainId>:<txHash>`), or a bare transaction hash.
   * @param {SwidgeStatusOptions} [options] - `fromChain` sets the chain of a bare transaction hash (default: the configured chain).
   * @returns {Promise<SwidgeStatusResult>} The current status: `pending`, `completed` or `failed`.
   * @throws {ValueError} If the id is malformed or targets a chain other than the configured one.
   * @throws {ProviderRequiredError} If the protocol is not bound to an account that can read transactions.
   * @throws {NoSuchElementError} If the chain has no record of the transaction (from the account, from `getTransactionByHash`
   * returning null, or from `getTransactionReceipt` returning null on an account that has nothing else).
   * @throws {ProviderError} If the account's provider fails to fetch the transaction.
   */
  async getSwidgeStatus (id, options = {}) {
    const { chainId, hash } = this._parseSwidgeId(id, options)

    const account = this._account

    const canGetTransaction = typeof account?.getTransaction === 'function'

    const canGetTransactionByHash = typeof account?.getTransactionByHash === 'function'

    const canGetReceipt = typeof account?.getTransactionReceipt === 'function'

    if (!canGetTransaction && !canGetTransactionByHash && !canGetReceipt) {
      throw new ProviderRequiredError('Swap status is read from the chain: bind the protocol to an account connected to a provider.')
    }

    /** @type {SwidgeTransaction[]} */
    const transactions = [{ hash, chain: chainId, type: 'source' }]

    if (canGetTransaction) {
      const transaction = await account.getTransaction(hash)

      return { status: OneInchProtocol._statusOfFinality(transaction), transactions }
    }

    if (canGetTransactionByHash) {
      const transaction = await account.getTransactionByHash(hash)

      if (!transaction) {
        throw new NoSuchElementError(`No transaction found for '${hash}' on chain ${chainId}.`)
      }

      const receipt = canGetReceipt ? await account.getTransactionReceipt(hash) : null

      if (!receipt) {
        return { status: 'pending', transactions }
      }

      return { status: OneInchProtocol._isSuccessfulReceipt(receipt) ? 'completed' : 'failed', transactions }
    }

    const receipt = await account.getTransactionReceipt(hash)

    if (!receipt) {
      throw new NoSuchElementError(
        `No receipt found for '${hash}' on chain ${chainId}. This account cannot tell a pending transaction from an unknown one: ` +
        'use an account with getTransaction() (WDK EVM accounts have it) to see pending swaps.'
      )
    }

    return { status: OneInchProtocol._isSuccessfulReceipt(receipt) ? 'completed' : 'failed', transactions }
  }

  /**
   * Retrieves the EVM chains served by the 1inch Classic Swap API v6.1. Makes no request.
   *
   * @returns {Promise<SwidgeSupportedChain[]>} The supported chains.
   */
  async getSupportedChains () {
    return SUPPORTED_CHAINS.map(chain => ({ ...chain }))
  }

  /**
   * Retrieves 1inch's whitelisted tokens on a chain from the Tokens API: `GET /token/v1.7/{chainId}`.
   *
   * @param {SwidgeSupportedTokensOptions} [options] - `fromChain` selects the chain (default: the configured chain); `toChain`, if set, must equal it.
   * @returns {Promise<SwidgeSupportedToken[]>} The supported tokens.
   * @throws {ValueError} If the chain is not supported.
   * @throws {CrossChainNotSupportedError} If `toChain` differs from the selected chain.
   * @throws {OneInchApiError} If the 1inch API request fails.
   */
  async getSupportedTokens (options = {}) {
    const chainId = options.fromChain == null ? this._chainId : OneInchProtocol._parseChainId(options.fromChain)

    if (chainId === null || !OneInchProtocol._isSupportedChain(chainId)) {
      throw new ValueError(`Chain '${options.fromChain}' is not supported by the 1inch Classic Swap API.`)
    }

    if (options.toChain != null && OneInchProtocol._parseChainId(options.toChain) !== chainId) {
      throw new CrossChainNotSupportedError(options.toChain, chainId)
    }

    const response = await this._api.tokens(chainId)

    const tokens = Object.values(response)

    if (!tokens.every(OneInchProtocol._isTokenInfo)) {
      throw OneInchProtocol._invalidResponse('tokens', 'the response is not a map of token infos')
    }

    return tokens.filter(token => token.isWhitelisted !== false && token.tradingRestricted !== true).map(token => ({
      token: token.address,
      address: token.address,
      chain: chainId,
      symbol: token.symbol,
      decimals: token.decimals,
      name: token.name
    }))
  }

  /**
   * Validates swidge options and normalizes them into a request. Makes no request.
   *
   * @protected
   * @param {SwidgeOptions} options - The swidge options.
   * @returns {SwidgeRequest} The normalized request.
   * @throws {ValueError} If the options are not valid.
   * @throws {InvalidTokenError} If a token is not a valid token address or native-token alias.
   * @throws {ExactOutputNotSupportedError} If `toTokenAmount` is set.
   * @throws {CrossChainNotSupportedError} If `toChain` differs from the configured chain.
   */
  _parseSwidgeOptions (options) {
    if (!options || typeof options !== 'object') {
      throw new ValueError('The swidge options must be an object.')
    }

    if (options.toTokenAmount != null) {
      throw new ExactOutputNotSupportedError()
    }

    if (options.toChain != null && OneInchProtocol._parseChainId(options.toChain) !== this._chainId) {
      throw new CrossChainNotSupportedError(options.toChain, this._chainId)
    }

    if (options.fromTokenAmount == null) {
      throw new ValueError('fromTokenAmount is required: pass the exact amount of the sell token (in base unit).')
    }

    const amount = OneInchProtocol._parsePositiveAmount(options.fromTokenAmount, 'fromTokenAmount')

    const slippage = options.slippage == null
      ? this._defaultSlippage
      : OneInchProtocol._parseSlippage(options.slippage, 'slippage')

    const minAmountOut = options.minAmountOut == null
      ? undefined
      : OneInchProtocol._parsePositiveAmount(options.minAmountOut, 'minAmountOut')

    if (options.recipient != null && !OneInchProtocol._isAddress(options.recipient)) {
      throw new ValueError(`recipient '${options.recipient}' is not a valid EVM address.`)
    }

    const fromToken = OneInchProtocol._normalizeToken(options.fromToken, 'fromToken')

    const toToken = OneInchProtocol._normalizeToken(options.toToken, 'toToken')

    if (fromToken.toLowerCase() === toToken.toLowerCase()) {
      throw new ValueError('fromToken and toToken must be different tokens.')
    }

    return { fromToken, toToken, amount, slippage, minAmountOut, recipient: options.recipient ?? undefined }
  }

  /**
   * Fetches a quote and the network fee estimate, and itemises the fees.
   *
   * @protected
   * @param {SwidgeRequest} request - The normalized request.
   * @returns {Promise<QuoteDetails>} The quote details.
   * @throws {OneInchApiError} If a 1inch API request fails or returns an unreadable response.
   */
  async _quote (request) {
    const response = await this._api.quote(this._chainId, {
      src: request.fromToken,
      dst: request.toToken,
      amount: request.amount,
      fee: this._getFeePercent(),
      includeGas: true
    })

    const dstAmount = OneInchProtocol._readAmount(response.dstAmount, 'dstAmount')

    const protocolFee = response.feeAmount == null ? undefined : OneInchProtocol._readAmount(response.feeAmount, 'feeAmount')

    const feeToken = typeof response.feeToken === 'string' ? response.feeToken : request.fromToken

    const gasPrice = response.gas == null ? undefined : await this._getGasPriceOrUndefined()

    const networkFee = gasPrice === undefined
      ? undefined
      : OneInchProtocol._readAmount(response.gas, 'gas') * gasPrice

    /** @type {SwidgeFee[]} */
    const fees = []

    if (networkFee !== undefined) {
      fees.push({
        type: 'network',
        amount: networkFee,
        token: NATIVE_TOKEN_ADDRESS,
        chain: this._chainId,
        included: false,
        description: `Estimated network fee in ${this._getNativeSymbol()} (gas estimate × medium max fee per gas, an upper bound)`
      })
    }

    if (protocolFee !== undefined && protocolFee > 0n) {
      fees.push({ type: 'protocol', amount: protocolFee, token: feeToken, chain: this._chainId, included: true, description: '1inch fee' })
    }

    if (this._feeMicros > 0) {
      fees.push({
        type: 'affiliate',
        amount: request.amount * BigInt(this._feeMicros) / MICROS,
        token: request.fromToken,
        chain: this._chainId,
        included: true,
        description: 'Integrator fee'
      })
    }

    return { dstAmount, networkFee, protocolFee, feeToken, fees }
  }

  /**
   * Fetches the gas price used for network fee estimates: `medium.maxFeePerGas` on EIP-1559 chains, `standard` on legacy chains.
   *
   * @protected
   * @returns {Promise<bigint>} The gas price (in native-token base units per gas).
   * @throws {OneInchApiError} If the request fails or the response has neither field.
   */
  async _getGasPrice () {
    const response = await this._api.gasPrice(this._chainId)

    const gasPrice = response.medium?.maxFeePerGas ?? response.standard

    if (gasPrice == null) {
      throw OneInchProtocol._invalidResponse('gas price', 'the response has neither medium.maxFeePerGas nor standard')
    }

    return OneInchProtocol._readAmount(gasPrice, 'gas price')
  }

  /**
   * Fetches the gas price like {@link _getGasPrice}, but returns undefined when the request fails or the response is
   * unreadable, so a quote can still be returned without its network fee estimate.
   *
   * @protected
   * @returns {Promise<bigint | undefined>} The gas price, or undefined if it is unavailable.
   */
  async _getGasPriceOrUndefined () {
    try {
      return await this._getGasPrice()
    } catch (error) {
      if (error instanceof OneInchApiError) return undefined

      throw error
    }
  }

  /**
   * Resolves the effective fee caps of a swidge call.
   *
   * @protected
   * @param {SwidgeProtocolConfig} [config] - The per-call configuration.
   * @returns {FeeCaps} The effective caps.
   * @throws {ValueError} If a cap is not a non-negative number.
   */
  _resolveCaps (config) {
    return {
      maxNetworkFeeBps: config?.maxNetworkFeeBps === undefined
        ? this._caps.maxNetworkFeeBps
        : OneInchProtocol._parseCap(config.maxNetworkFeeBps, 'maxNetworkFeeBps'),
      maxProtocolFeeBps: config?.maxProtocolFeeBps === undefined
        ? this._caps.maxProtocolFeeBps
        : OneInchProtocol._parseCap(config.maxProtocolFeeBps, 'maxProtocolFeeBps')
    }
  }

  /**
   * Checks the quoted fees against the caps, fail-closed. Runs before any transaction is sent.
   *
   * @protected
   * @param {FeeCaps} caps - The effective caps.
   * @param {SwidgeRequest} request - The normalized request.
   * @param {QuoteDetails} quote - The quote details.
   * @returns {Promise<NativeConversion | undefined>} The native-to-sell-token rate used for the network cap, reused by the re-check.
   * @throws {OneInchFeeLimitExceededError} If a fee exceeds its cap, or a capped fee cannot be evaluated.
   */
  async _checkFeeLimits (caps, request, quote) {
    if (caps.maxProtocolFeeBps !== undefined) {
      if (quote.protocolFee === undefined || quote.feeToken.toLowerCase() !== request.fromToken.toLowerCase()) {
        throw new OneInchFeeLimitExceededError('protocol', null, caps.maxProtocolFeeBps)
      }

      OneInchProtocol._assertWithinCap('protocol', quote.protocolFee, request.amount, caps.maxProtocolFeeBps)
    }

    if (caps.maxNetworkFeeBps === undefined) {
      return undefined
    }

    if (quote.networkFee === undefined) {
      throw new OneInchFeeLimitExceededError('network', null, caps.maxNetworkFeeBps)
    }

    const { amount, conversion } = await this._toSellTokenUnits(request, quote.networkFee, undefined, caps.maxNetworkFeeBps)

    OneInchProtocol._assertWithinCap('network', amount, request.amount, caps.maxNetworkFeeBps)

    return conversion
  }

  /**
   * Converts a native-token amount into sell-token units: directly when selling the native token, with a known rate when one
   * is given, otherwise with a `GET /swap/v6.1/{chainId}/quote` from the native token to the sell token.
   *
   * @protected
   * @param {SwidgeRequest} request - The normalized request.
   * @param {bigint} nativeAmount - The amount to convert (in native-token base units).
   * @param {NativeConversion | undefined} conversion - A known rate.
   * @param {number} limitBps - The cap being evaluated, reported if the conversion fails.
   * @returns {Promise<{ amount: bigint, conversion: NativeConversion | undefined }>} The converted amount and the rate used.
   * @throws {OneInchFeeLimitExceededError} If the conversion quote fails (fail-closed).
   */
  async _toSellTokenUnits (request, nativeAmount, conversion, limitBps) {
    if (this._isNativeToken(request.fromToken)) {
      return { amount: nativeAmount, conversion }
    }

    if (conversion && conversion.native > 0n) {
      return { amount: nativeAmount * conversion.sell / conversion.native, conversion }
    }

    if (nativeAmount === 0n) {
      return { amount: 0n, conversion }
    }

    try {
      const response = await this._api.quote(this._chainId, { src: NATIVE_TOKEN_ADDRESS, dst: request.fromToken, amount: nativeAmount })

      const sell = OneInchProtocol._readAmount(response.dstAmount, 'dstAmount')

      return { amount: sell, conversion: { native: nativeAmount, sell } }
    } catch (error) {
      throw new OneInchFeeLimitExceededError('network', null, limitBps, { cause: error })
    }
  }

  /**
   * Checks that the account holds the sell amount, with `getTokenBalance` for an ERC-20 sale or `getBalance` for a native sale.
   * Skipped when the account has no such method.
   *
   * @protected
   * @param {SwidgeRequest} request - The normalized request.
   * @returns {Promise<void>}
   * @throws {SwidgeError} If the balance is below the sell amount (reason `INSUFFICIENT_TOKEN_BALANCE`).
   */
  async _assertSufficientBalance (request) {
    const account = this._account

    const native = this._isNativeToken(request.fromToken)

    let balance

    if (native && typeof account.getBalance === 'function') {
      balance = BigInt(await account.getBalance())
    } else if (!native && typeof account.getTokenBalance === 'function') {
      balance = BigInt(await account.getTokenBalance(request.fromToken))
    } else {
      return
    }

    if (balance < request.amount) {
      throw new SwidgeError(`The account holds ${balance} of ${request.fromToken}, less than the sell amount of ${request.amount}; nothing was sent.`, {
        reason: SwidgeErrorReason.INSUFFICIENT_TOKEN_BALANCE
      })
    }
  }

  /**
   * Makes sure the 1inch router may spend the sell amount, approving the exact amount when the allowance is short.
   * Each approval is pushed to `transactions` as soon as it is sent and waited for before returning.
   *
   * @protected
   * @param {SwidgeRequest} request - The normalized request.
   * @param {string} from - The account address.
   * @param {string} spender - The 1inch router address.
   * @param {SwidgeTransaction[]} transactions - The transactions sent so far; approvals are appended.
   * @returns {Promise<{ hash: string, fee: bigint | undefined }[]>} The approvals sent (empty if the allowance sufficed).
   * @throws {AccountRequiredError} If an approval is needed but the account cannot approve or wait for a transaction.
   * @throws {OneInchApiError} If a 1inch API request fails.
   * @throws {TransactionRevertedError} If an approval reverts or is dropped.
   * @throws {ApprovalTimeoutError} If an approval is not confirmed in time.
   */
  async _ensureAllowance (request, from, spender, transactions) {
    const allowance = await this._getAllowance(request.fromToken, from, spender)

    if (allowance >= request.amount) {
      return []
    }

    const account = this._account

    if (typeof account.approve !== 'function' || (typeof account.waitForTransaction !== 'function' && typeof account.getTransactionReceipt !== 'function')) {
      throw new AccountRequiredError('Selling this token needs an ERC-20 approval: the account must support approve() and waitForTransaction() (or getTransactionReceipt()).')
    }

    const approvals = []

    const mustResetAllowance = this._chainId === 1 &&
      request.fromToken.toLowerCase() === USDT_ETHEREUM_ADDRESS.toLowerCase() &&
      allowance > 0n

    if (mustResetAllowance) {
      approvals.push(await this._approve(request.fromToken, spender, 0n, transactions))
    }

    approvals.push(await this._approve(request.fromToken, spender, request.amount, transactions))

    return approvals
  }

  /**
   * Sends one approval, records it and waits for its confirmation.
   *
   * @protected
   * @param {string} token - The token address.
   * @param {string} spender - The 1inch router address.
   * @param {bigint} amount - The allowance to set.
   * @param {SwidgeTransaction[]} transactions - The transactions sent so far; the approval is appended.
   * @returns {Promise<{ hash: string, fee: bigint | undefined }>} The approval hash and fee.
   * @throws {TransactionRevertedError} If the approval reverts or is dropped.
   * @throws {ApprovalTimeoutError} If the approval is not confirmed in time.
   */
  async _approve (token, spender, amount, transactions) {
    const { hash, fee } = await this._account.approve({ token, spender, amount })

    transactions.push({ hash, chain: this._chainId, type: 'approval' })

    await this._waitForConfirmation(hash, transactions)

    return { hash, fee: typeof fee === 'bigint' ? fee : undefined }
  }

  /**
   * Waits until a transaction is confirmed, with the account's `waitForTransaction` when available, otherwise by polling
   * `getTransactionReceipt`.
   *
   * @protected
   * @param {string} hash - The transaction hash.
   * @param {SwidgeTransaction[]} transactions - The transactions sent so far, attached to any error.
   * @returns {Promise<void>}
   * @throws {TransactionRevertedError} If the transaction reverts or is dropped.
   * @throws {ApprovalTimeoutError} If the transaction is not confirmed in time.
   */
  async _waitForConfirmation (hash, transactions) {
    const account = this._account

    if (typeof account.waitForTransaction === 'function') {
      let receipt

      try {
        receipt = await account.waitForTransaction(hash)
      } catch (error) {
        if (error instanceof TimeoutError || error?.name === 'TimeoutError') {
          throw new ApprovalTimeoutError(hash, { transactions: [...transactions], cause: error })
        }

        throw error
      }

      if (receipt?.finality === 'dropped' || receipt?.success === false) {
        throw new TransactionRevertedError(hash, { transactions: [...transactions] })
      }

      return
    }

    const deadline = Date.now() + this._receiptTimeoutMs

    while (true) {
      const receipt = await account.getTransactionReceipt(hash)

      if (receipt) {
        if (OneInchProtocol._isSuccessfulReceipt(receipt)) return

        throw new TransactionRevertedError(hash, { transactions: [...transactions] })
      }

      if (Date.now() >= deadline) {
        throw new ApprovalTimeoutError(hash, { transactions: [...transactions] })
      }

      await OneInchProtocol._sleep(this._receiptPollIntervalMs)
    }
  }

  /**
   * Builds the swap transaction with `GET /swap/v6.1/{chainId}/swap`. When an approval was just confirmed, a
   * `NOT_ENOUGH_ALLOWANCE` answer (the API's node lagging behind) is retried a few times.
   *
   * @protected
   * @param {SwidgeRequest} request - The normalized request.
   * @param {string} from - The account address.
   * @param {boolean} approved - Whether an approval was just confirmed.
   * @returns {Promise<any>} The swap response.
   * @throws {OneInchApiError} If the request fails.
   */
  async _buildSwap (request, from, approved) {
    const params = {
      src: request.fromToken,
      dst: request.toToken,
      amount: request.amount,
      from,
      origin: from,
      receiver: request.recipient,
      fee: this._getFeePercent(),
      referrer: this._config.referrer
    }

    if (request.minAmountOut === undefined) {
      params.slippage = OneInchProtocol._toPercent(request.slippage)
    } else {
      params.minReturn = request.minAmountOut
    }

    for (let attempt = 0; ; attempt++) {
      try {
        return await this._api.swap(this._chainId, params)
      } catch (error) {
        const lagging = approved && error instanceof OneInchApiError && error.code === 'NOT_ENOUGH_ALLOWANCE'

        if (!lagging || attempt >= this._allowanceRetries) throw error

        await OneInchProtocol._sleep(this._allowanceRetryDelayMs)
      }
    }
  }

  /**
   * Reads and checks the whole `/swap` response before anything is sent: the transaction fields and output amount must be
   * readable, the transaction must call the 1inch router, and its value must be zero for an ERC-20 sale or exactly the sell
   * amount for a native sale.
   *
   * @protected
   * @param {SwidgeRequest} request - The normalized request.
   * @param {any} swap - The `/swap` response.
   * @param {string} spender - The 1inch router address.
   * @returns {{ tx: { to: string, data: string, value: bigint, gas: bigint, gasPrice: bigint }, toTokenAmount: bigint }} The checked transaction and output amount.
   * @throws {OneInchApiError} If the response is unreadable (`INVALID_RESPONSE`), targets another contract
   * (`UNEXPECTED_SWAP_TARGET`) or carries an unexpected value (`UNEXPECTED_SWAP_VALUE`).
   */
  _validateSwap (request, swap, spender) {
    const tx = OneInchProtocol._readSwapTransaction(swap)

    const toTokenAmount = OneInchProtocol._readAmount(swap.dstAmount, 'dstAmount')

    if (tx.to.toLowerCase() !== spender.toLowerCase()) {
      throw new OneInchApiError(`The 1inch swap transaction targets ${tx.to}, not the 1inch router ${spender}; nothing was sent.`, {
        status: 200,
        code: 'UNEXPECTED_SWAP_TARGET'
      })
    }

    const expectedValue = this._isNativeToken(request.fromToken) ? request.amount : 0n

    if (tx.value !== expectedValue) {
      throw new OneInchApiError(`The 1inch swap transaction carries a value of ${tx.value} wei instead of ${expectedValue}; nothing was sent.`, {
        status: 200,
        code: 'UNEXPECTED_SWAP_VALUE'
      })
    }

    return { tx, toTokenAmount }
  }

  /**
   * Returns the fees of an executed swap: the quoted 1inch and integrator fees, the swap's network fee and one network fee
   * per approval.
   *
   * @protected
   * @param {SwidgeFee[]} quotedFees - The fees itemised at quote time.
   * @param {bigint} swapNetworkFee - The swap transaction's network fee (in native-token base units).
   * @param {{ hash: string, fee: bigint | undefined }[]} approvals - The approvals sent.
   * @returns {SwidgeFee[]} The fees.
   */
  _getExecutionFees (quotedFees, swapNetworkFee, approvals) {
    const native = this._getNativeSymbol()

    /** @type {SwidgeFee[]} */
    const fees = [{
      type: 'network',
      amount: swapNetworkFee,
      token: NATIVE_TOKEN_ADDRESS,
      chain: this._chainId,
      included: false,
      description: `Network fee of the swap transaction in ${native} (maximum cost as signed)`
    }]

    for (const { hash, fee } of approvals) {
      if (fee !== undefined) {
        fees.push({
          type: 'network',
          amount: fee,
          token: NATIVE_TOKEN_ADDRESS,
          chain: this._chainId,
          included: false,
          description: `Network fee of the approval transaction ${hash} in ${native}`
        })
      }
    }

    return [...fees, ...quotedFees.filter(fee => fee.type !== 'network')]
  }

  /**
   * Returns the 1inch router address, fetched once with `GET /swap/v6.1/{chainId}/approve/spender`.
   *
   * @protected
   * @returns {Promise<string>} The router address.
   * @throws {OneInchApiError} If the request fails or returns no valid address.
   */
  async _getSpender () {
    if (this._spender === undefined) {
      const { address } = await this._api.spender(this._chainId)

      if (!OneInchProtocol._isAddress(address)) {
        throw OneInchProtocol._invalidResponse('approve/spender', 'the response has no valid address')
      }

      this._spender = address
    }

    return this._spender
  }

  /**
   * Returns the router's allowance, from the account when it can read allowances, otherwise from
   * `GET /swap/v6.1/{chainId}/approve/allowance`.
   *
   * @protected
   * @param {string} token - The token address.
   * @param {string} owner - The account address.
   * @param {string} spender - The router address.
   * @returns {Promise<bigint>} The allowance (in base unit).
   * @throws {OneInchApiError} If the API request fails.
   */
  async _getAllowance (token, owner, spender) {
    if (typeof this._account.getAllowance === 'function') {
      return BigInt(await this._account.getAllowance(token, spender))
    }

    const { allowance } = await this._api.allowance(this._chainId, { tokenAddress: token, walletAddress: owner })

    return OneInchProtocol._readAmount(allowance, 'allowance')
  }

  /**
   * Parses a swidge id (`<chainId>:<txHash>` or a bare hash) into its chain and hash.
   *
   * @protected
   * @param {string} id - The swidge id.
   * @param {SwidgeStatusOptions} options - The status options.
   * @returns {{ chainId: number, hash: string }} The chain and hash.
   * @throws {ValueError} If the id is malformed or targets a chain other than the configured one.
   */
  _parseSwidgeId (id, options) {
    if (typeof id !== 'string') {
      throw new ValueError('The swidge id must be a string.')
    }

    const separator = id.indexOf(':')

    const hash = separator === -1 ? id : id.slice(separator + 1)

    const chain = separator === -1 ? (options.fromChain ?? this._chainId) : id.slice(0, separator)

    if (!TX_HASH_REGEX.test(hash)) {
      throw new ValueError(`Invalid swidge id '${id}': expected '<chainId>:<0x-prefixed 32-byte transaction hash>' or a bare transaction hash.`)
    }

    const chainId = OneInchProtocol._parseChainId(chain)

    if (chainId === null) {
      throw new ValueError(`Invalid swidge id '${id}': '${chain}' is not a chain id.`)
    }

    if (chainId !== this._chainId) {
      throw new ValueError(`The swidge id targets chain ${chainId}, but the protocol is bound to chain ${this._chainId}.`)
    }

    return { chainId, hash }
  }

  /**
   * Returns the integrator fee as the percent string the 1inch API expects, or undefined when no fee is configured.
   *
   * @protected
   * @returns {string | undefined} The fee percent.
   */
  _getFeePercent () {
    return this._feeMicros > 0 ? OneInchProtocol._toPercent(this._feeMicros / 1e6) : undefined
  }

  /**
   * Returns the minimum output: the caller's `minAmountOut`, else the output reduced by the slippage tolerance.
   *
   * @protected
   * @param {SwidgeRequest} request - The normalized request.
   * @param {bigint} dstAmount - The expected output amount.
   * @returns {bigint} The minimum output amount.
   */
  _getMinAmountOut (request, dstAmount) {
    if (request.minAmountOut !== undefined) {
      return request.minAmountOut
    }

    return dstAmount * (MICROS - BigInt(Math.round(request.slippage * 1e6))) / MICROS
  }

  /**
   * Returns the configured chain's native token symbol.
   *
   * @protected
   * @returns {string} The symbol.
   */
  _getNativeSymbol () {
    return SUPPORTED_CHAINS.find(chain => chain.id === this._chainId).nativeToken
  }

  /**
   * Returns whether a normalized token address is the native-token sentinel.
   *
   * @protected
   * @param {string} token - The normalized token address.
   * @returns {boolean} True for the native token.
   */
  _isNativeToken (token) {
    return token === NATIVE_TOKEN_ADDRESS
  }

  /** @private */
  static _parseConfiguredChain (value) {
    if (value == null) {
      throw new ValueError('config.chainId is required: pass the EVM chain id of the bound account (e.g. 42161 for Arbitrum).')
    }

    const chainId = OneInchProtocol._parseChainId(value)

    if (chainId === null) {
      throw new ValueError(`config.chainId '${value}' is not a positive integer chain id.`)
    }

    if (!OneInchProtocol._isSupportedChain(chainId)) {
      throw new ValueError(`config.chainId ${chainId} is not supported by the 1inch Classic Swap API. Supported chains: ${SUPPORTED_CHAINS.map(chain => chain.id).join(', ')}.`)
    }

    return chainId
  }

  /** @private */
  static _assertCredentials (config) {
    if (config.apiKey !== undefined && (typeof config.apiKey !== 'string' || config.apiKey === '')) {
      throw new ValueError('config.apiKey must be a non-empty string.')
    }

    if (config.baseUrl !== undefined && (typeof config.baseUrl !== 'string' || !BASE_URL_REGEX.test(config.baseUrl))) {
      throw new ValueError(`config.baseUrl '${config.baseUrl}' must be an http(s) URL without query string or fragment.`)
    }

    if (config.apiKey !== undefined && config.baseUrl !== undefined &&
      !HTTPS_URL_REGEX.test(config.baseUrl) && !LOOPBACK_HTTP_URL_REGEX.test(config.baseUrl)) {
      throw new ValueError(
        `config.baseUrl '${config.baseUrl}' must use https when config.apiKey is set, so the key is not sent in clear text ` +
        '(plain http is allowed only for localhost, 127.0.0.1 and [::1]).'
      )
    }

    if (config.apiKey === undefined && config.baseUrl === undefined) {
      throw new ValueError('Pass config.apiKey (a 1inch Business Portal key), or config.baseUrl pointing to a proxy that adds the key.')
    }

    if (config.apiKey === undefined && ONEINCH_GATEWAY_URL_REGEX.test(config.baseUrl)) {
      throw new ValueError(
        `config.baseUrl '${config.baseUrl}' is a 1inch API gateway, which needs config.apiKey (a 1inch Business Portal key). ` +
        'Leave out config.apiKey only when config.baseUrl points to your own proxy that adds the key.'
      )
    }
  }

  /** @private */
  static _parseTimeout (value) {
    if (value === undefined) {
      return DEFAULT_TIMEOUT_MS
    }

    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new ValueError(`config.timeoutMs '${value}' must be a positive integer number of milliseconds.`)
    }

    return value
  }

  /** @private */
  static _parseIntegratorFee (config) {
    if (config.referrer !== undefined && !OneInchProtocol._isAddress(config.referrer)) {
      throw new ValueError(`config.referrer '${config.referrer}' is not a valid EVM address.`)
    }

    if (config.fee === undefined) {
      return 0
    }

    const micros = typeof config.fee === 'number' && Number.isFinite(config.fee) ? Math.round(config.fee * 1e6) : NaN

    if (!(micros >= 1 && config.fee <= MAX_INTEGRATOR_FEE)) {
      throw new ValueError(`config.fee must be a decimal between 0.000001 and ${MAX_INTEGRATOR_FEE} (e.g. 0.01 for 1%).`)
    }

    if (config.referrer === undefined) {
      throw new ValueError('config.referrer is required when config.fee is set: it is the address that receives the integrator fee.')
    }

    return micros
  }

  /** @private */
  static _parseSlippage (value, name) {
    const valid = typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAX_SLIPPAGE

    if (!valid || Math.round(value * 1e6) < 1) {
      throw new ValueError(`${name} must be a decimal between 0.000001 and ${MAX_SLIPPAGE} (e.g. 0.005 for 0.5%).`)
    }

    return value
  }

  /** @private */
  static _parseCap (value, name) {
    if (value === undefined) {
      return undefined
    }

    const valid = (typeof value === 'number' && Number.isFinite(value) && value >= 0) || (typeof value === 'bigint' && value >= 0n)

    if (!valid) {
      throw new ValueError(`${name} must be a non-negative number of basis points.`)
    }

    return Number(value)
  }

  /** @private */
  static _parsePositiveAmount (value, name) {
    let amount

    if (typeof value === 'bigint') {
      amount = value
    } else if (typeof value === 'number' && Number.isSafeInteger(value)) {
      amount = BigInt(value)
    } else if (typeof value === 'string' && /^\d+$/.test(value)) {
      amount = BigInt(value)
    } else {
      throw new ValueError(`${name} must be an integer amount in base units (bigint, safe integer or digit string).`)
    }

    if (amount <= 0n) {
      throw new ValueError(`${name} must be greater than 0.`)
    }

    return amount
  }

  /** @private */
  static _parseChainId (value) {
    let chainId = null

    if (typeof value === 'number') {
      chainId = value
    } else if (typeof value === 'bigint' && value <= BigInt(Number.MAX_SAFE_INTEGER)) {
      chainId = Number(value)
    } else if (typeof value === 'string' && /^\d+$/.test(value)) {
      chainId = Number(value)
    }

    return Number.isSafeInteger(chainId) && chainId > 0 ? chainId : null
  }

  /** @private */
  static _isSupportedChain (chainId) {
    return SUPPORTED_CHAINS.some(chain => chain.id === chainId)
  }

  /** @private */
  static _normalizeToken (token, name) {
    if (typeof token !== 'string') {
      throw new InvalidTokenError(`${name} must be a token address string or a native-token alias.`)
    }

    if (NATIVE_TOKEN_ALIASES.has(token.toLowerCase())) {
      return NATIVE_TOKEN_ADDRESS
    }

    if (!ADDRESS_REGEX.test(token)) {
      throw new InvalidTokenError(`${name} '${token}' is not a valid token address (0x followed by 40 hex characters) or native-token alias.`)
    }

    return token
  }

  /** @private */
  static _isTokenInfo (token) {
    return OneInchProtocol._isAddress(token?.address) && typeof token.symbol === 'string' && Number.isInteger(token.decimals)
  }

  /** @private */
  static _isAddress (value) {
    return typeof value === 'string' && ADDRESS_REGEX.test(value)
  }

  /** @private */
  static _toPercent (decimal) {
    return String(Math.round(decimal * 1e6) / 1e4)
  }

  /** @private */
  static _assertWithinCap (feeType, fee, amount, limitBps) {
    const actualBps = Number(fee * MICROS / amount) / 100

    if (actualBps > limitBps) {
      throw new OneInchFeeLimitExceededError(feeType, actualBps, limitBps)
    }
  }

  /** @private */
  static _readSwapTransaction (swap) {
    const tx = swap?.tx

    if (!tx || !OneInchProtocol._isAddress(tx.to) || typeof tx.data !== 'string' || !/^0x[0-9a-fA-F]*$/.test(tx.data)) {
      throw OneInchProtocol._invalidResponse('swap', 'the response has no valid tx')
    }

    return {
      to: tx.to,
      data: tx.data,
      value: tx.value == null ? 0n : OneInchProtocol._readAmount(tx.value, 'tx.value'),
      gas: OneInchProtocol._readAmount(tx.gas, 'tx.gas'),
      gasPrice: OneInchProtocol._readAmount(tx.gasPrice, 'tx.gasPrice')
    }
  }

  /** @private */
  static _readAmount (value, field) {
    if (typeof value === 'bigint' && value >= 0n) return value

    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value)

    if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value)

    throw OneInchProtocol._invalidResponse(field, `'${value}' is not a non-negative integer`)
  }

  /** @private */
  static _invalidResponse (field, detail) {
    return new OneInchApiError(`The 1inch API returned an unreadable ${field}: ${detail}.`, { status: 200, code: 'INVALID_RESPONSE' })
  }

  /** @private */
  static _statusOfFinality (transaction) {
    switch (transaction?.finality) {
      case 'dropped':
        return 'failed'
      case 'confirmed':
      case 'final':
        if (transaction.success === true) return 'completed'
        if (transaction.success === false) return 'failed'
        return 'pending'
      default:
        return 'pending'
    }
  }

  /** @private */
  static _isSuccessfulReceipt (receipt) {
    return receipt.status === 1 || receipt.status === 1n || receipt.status === true || receipt.status === '0x1'
  }

  /** @private */
  static _sleep (ms) {
    return new Promise(resolve => setTimeout(resolve, ms))
  }
}
