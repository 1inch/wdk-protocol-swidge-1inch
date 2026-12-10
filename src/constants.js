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

/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedChain} SwidgeSupportedChain */

/**
 * The address the 1inch API uses for the chain's native token.
 *
 * @type {string}
 */
export const NATIVE_TOKEN_ADDRESS = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'

/**
 * Token identifiers (lower case) that callers may pass to mean "the chain's native token".
 *
 * @type {ReadonlySet<string>}
 */
export const NATIVE_TOKEN_ALIASES = new Set([
  'native',
  'eth',
  '0x0000000000000000000000000000000000000000',
  NATIVE_TOKEN_ADDRESS.toLowerCase()
])

/**
 * The USD₮ contract on Ethereum mainnet, which rejects changing a non-zero allowance to another non-zero value.
 *
 * @type {string}
 */
export const USDT_ETHEREUM_ADDRESS = '0xdAC17F958D2ee523a2206206994597C13D831ec7'

/**
 * The default 1inch Business Portal API base URL.
 *
 * @type {string}
 */
export const DEFAULT_BASE_URL = 'https://api.1inch.com'

/**
 * The default time limit of a 1inch API request, in milliseconds.
 *
 * @type {number}
 */
export const DEFAULT_TIMEOUT_MS = 30_000

/**
 * The slippage tolerance used when neither the call nor the configuration sets one (0.5%).
 *
 * @type {number}
 */
export const DEFAULT_SLIPPAGE = 0.005

/**
 * The highest slippage tolerance the module accepts (50%), as a decimal fraction (0.5).
 *
 * @type {number}
 */
export const MAX_SLIPPAGE = 0.5

/**
 * The highest integrator fee the 1inch Classic Swap API accepts (3%), as a decimal fraction (0.03).
 *
 * @type {number}
 */
export const MAX_INTEGRATOR_FEE = 0.03

/**
 * The EVM chains served by the 1inch Classic Swap API v6.1.
 *
 * @type {ReadonlyArray<Readonly<SwidgeSupportedChain>>}
 */
export const SUPPORTED_CHAINS = Object.freeze([
  { id: 1, name: 'Ethereum', type: 'evm', nativeToken: 'ETH' },
  { id: 10, name: 'Optimism', type: 'evm', nativeToken: 'ETH' },
  { id: 25, name: 'Cronos', type: 'evm', nativeToken: 'CRO' },
  { id: 56, name: 'BNB Chain', type: 'evm', nativeToken: 'BNB' },
  { id: 100, name: 'Gnosis', type: 'evm', nativeToken: 'xDAI' },
  { id: 130, name: 'Unichain', type: 'evm', nativeToken: 'ETH' },
  { id: 137, name: 'Polygon', type: 'evm', nativeToken: 'POL' },
  { id: 143, name: 'Monad', type: 'evm', nativeToken: 'MON' },
  { id: 146, name: 'Sonic', type: 'evm', nativeToken: 'S' },
  { id: 324, name: 'zkSync Era', type: 'evm', nativeToken: 'ETH' },
  { id: 999, name: 'HyperEVM', type: 'evm', nativeToken: 'HYPE' },
  { id: 4663, name: 'Robinhood Chain', type: 'evm', nativeToken: 'ETH' },
  { id: 5042, name: 'Arc', type: 'evm', nativeToken: 'USDC' },
  { id: 8453, name: 'Base', type: 'evm', nativeToken: 'ETH' },
  { id: 42161, name: 'Arbitrum', type: 'evm', nativeToken: 'ETH' },
  { id: 43114, name: 'Avalanche', type: 'evm', nativeToken: 'AVAX' },
  { id: 59144, name: 'Linea', type: 'evm', nativeToken: 'ETH' }
].map(chain => Object.freeze(chain)))
