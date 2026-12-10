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

import { ProviderErrorReason } from '@tetherto/wdk-wallet'

import { DEFAULT_BASE_URL, DEFAULT_TIMEOUT_MS } from './constants.js'
import { OneInchApiError } from './errors.js'

/** @typedef {Record<string, string | number | bigint | boolean | null | undefined>} QueryParams */

/**
 * @typedef {Object} OneInchApiClientOptions
 * @property {string} [apiKey] - The 1inch Business Portal API key, sent as `Authorization: Bearer <apiKey>`.
 * @property {string} [baseUrl] - The API base URL (default: 'https://api.1inch.com').
 * @property {number} [timeoutMs] - The time limit of each request, in milliseconds (default: 30000).
 */

/**
 * Thin `fetch` wrapper over the 1inch Classic Swap API v6.1 and the Gas Price API v1.6.
 */
export default class OneInchApiClient {
  #apiKey

  /**
   * Creates a new 1inch API client.
   *
   * @param {OneInchApiClientOptions} [options] - The client options.
   */
  constructor ({ apiKey, baseUrl = DEFAULT_BASE_URL, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    this.#apiKey = apiKey

    /** @private */
    this._baseUrl = baseUrl.replace(/\/+$/, '')

    /** @private */
    this._timeoutMs = timeoutMs
  }

  /**
   * Fetches an exact-input quote: `GET /swap/v6.1/{chainId}/quote`.
   *
   * @param {number} chainId - The chain id.
   * @param {QueryParams} params - The query parameters (`src`, `dst`, `amount`, `fee`, `includeGas`, ...).
   * @returns {Promise<any>} The parsed response body.
   * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
   */
  async quote (chainId, params) {
    return await this._get(`/swap/v6.1/${chainId}/quote`, params)
  }

  /**
   * Builds swap calldata: `GET /swap/v6.1/{chainId}/swap`.
   *
   * @param {number} chainId - The chain id.
   * @param {QueryParams} params - The query parameters (quote parameters plus `from`, `origin`, `slippage` or `minReturn`, ...).
   * @returns {Promise<any>} The parsed response body.
   * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
   */
  async swap (chainId, params) {
    return await this._get(`/swap/v6.1/${chainId}/swap`, params)
  }

  /**
   * Fetches the 1inch router address that must be approved to spend ERC-20 tokens: `GET /swap/v6.1/{chainId}/approve/spender`.
   *
   * @param {number} chainId - The chain id.
   * @returns {Promise<any>} The parsed response body (`{ address }`).
   * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
   */
  async spender (chainId) {
    return await this._get(`/swap/v6.1/${chainId}/approve/spender`)
  }

  /**
   * Fetches the router's allowance for a wallet: `GET /swap/v6.1/{chainId}/approve/allowance`.
   *
   * @param {number} chainId - The chain id.
   * @param {QueryParams} params - The query parameters (`tokenAddress`, `walletAddress`).
   * @returns {Promise<any>} The parsed response body (`{ allowance }`).
   * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
   */
  async allowance (chainId, params) {
    return await this._get(`/swap/v6.1/${chainId}/approve/allowance`, params)
  }

  /**
   * Fetches 1inch's whitelisted tokens on a chain: `GET /swap/v6.1/{chainId}/tokens`, which serves the Tokens API whitelist.
   *
   * @param {number} chainId - The chain id.
   * @returns {Promise<any>} The parsed response body (`{ tokens: { [address]: TokenInfo } }`).
   * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
   */
  async tokens (chainId) {
    return await this._get(`/swap/v6.1/${chainId}/tokens`)
  }

  /**
   * Fetches current gas prices: `GET /gas-price/v1.6/{chainId}`.
   *
   * @param {number} chainId - The chain id.
   * @returns {Promise<any>} The parsed response body (EIP-1559 tiers or legacy `standard`/`fast`/`instant`).
   * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
   */
  async gasPrice (chainId) {
    return await this._get(`/gas-price/v1.6/${chainId}`)
  }

  /** @private */
  async _get (path, params = {}) {
    const query = Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
      .join('&')

    const url = `${this._baseUrl}${path}${query ? `?${query}` : ''}`

    const headers = { Accept: 'application/json' }

    if (this.#apiKey) {
      headers.Authorization = `Bearer ${this.#apiKey}`
    }

    // Bare does not define AbortController itself (@tetherto/wdk-wallet installs it); without one the timer only stops waiting.
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined

    let timedOut = false

    let timer

    const deadline = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true
        controller?.abort()
        reject(new Error(`Timed out after ${this._timeoutMs} ms.`))
      }, this._timeoutMs)
    })

    let response, text

    try {
      const init = controller ? { method: 'GET', headers, signal: controller.signal } : { method: 'GET', headers }

      response = await Promise.race([fetch(url, init), deadline])

      text = await Promise.race([response.text(), deadline])
    } catch (error) {
      throw this._transportError(path, error, timedOut)
    } finally {
      clearTimeout(timer)
    }

    const requestId = response.headers?.get?.('x-request-id') ?? undefined

    let body

    try {
      body = text ? JSON.parse(text) : undefined
    } catch {
      body = undefined
    }

    if (!response.ok) {
      const code = body?.code ?? body?.error ?? `HTTP_${response.status}`

      const description = body?.description ?? body?.error ?? body?.message

      throw new OneInchApiError(`The 1inch API request to '${path}' failed with status ${response.status} (${code})${description ? `: ${description}` : ''}`, {
        status: response.status,
        code: String(code),
        reason: OneInchApiClient._reasonOf(response.status),
        description,
        meta: body?.meta,
        requestId
      })
    }

    if (body === undefined || body === null || typeof body !== 'object') {
      throw new OneInchApiError(`The 1inch API request to '${path}' returned a response that is not a JSON object.`, {
        status: response.status,
        code: 'INVALID_RESPONSE',
        requestId
      })
    }

    return body
  }

  /** @private */
  _transportError (path, error, timedOut) {
    if (timedOut) {
      return new OneInchApiError(`The 1inch API request to '${path}' timed out after ${this._timeoutMs} ms.`, {
        status: 0,
        code: 'TIMEOUT',
        reason: ProviderErrorReason.REQUEST_TIMEOUT,
        cause: error
      })
    }

    return new OneInchApiError(`The 1inch API request to '${path}' failed: ${error?.message ?? error}`, {
      status: 0,
      code: 'NETWORK_ERROR',
      reason: ProviderErrorReason.NETWORK_ERROR,
      cause: error
    })
  }

  /** @private */
  static _reasonOf (status) {
    if (status === 401 || status === 402) return ProviderErrorReason.UNAUTHORIZED
    if (status === 403) return ProviderErrorReason.FORBIDDEN
    if (status === 408 || status === 504) return ProviderErrorReason.REQUEST_TIMEOUT
    if (status >= 500) return ProviderErrorReason.INTERNAL_SERVER_ERROR
    return undefined
  }
}
