/** @typedef {import('@tetherto/wdk-wallet/protocols').SwidgeSupportedChain} SwidgeSupportedChain */
/**
 * The address the 1inch API uses for the chain's native token.
 *
 * @type {string}
 */
export const NATIVE_TOKEN_ADDRESS: string;
/**
 * Token identifiers (lower case) that callers may pass to mean "the chain's native token".
 *
 * @type {ReadonlySet<string>}
 */
export const NATIVE_TOKEN_ALIASES: ReadonlySet<string>;
/**
 * The USD₮ contract on Ethereum mainnet, which rejects changing a non-zero allowance to another non-zero value.
 *
 * @type {string}
 */
export const USDT_ETHEREUM_ADDRESS: string;
/**
 * The default 1inch Business Portal API base URL.
 *
 * @type {string}
 */
export const DEFAULT_BASE_URL: string;
/**
 * The default time limit of a 1inch API request, in milliseconds.
 *
 * @type {number}
 */
export const DEFAULT_TIMEOUT_MS: number;
/**
 * The slippage tolerance used when neither the call nor the configuration sets one (0.5%).
 *
 * @type {number}
 */
export const DEFAULT_SLIPPAGE: number;
/**
 * The highest slippage tolerance the module accepts (50%), as a decimal fraction (0.5).
 *
 * @type {number}
 */
export const MAX_SLIPPAGE: number;
/**
 * The highest integrator fee the 1inch Classic Swap API accepts (3%), as a decimal fraction (0.03).
 *
 * @type {number}
 */
export const MAX_INTEGRATOR_FEE: number;
/**
 * The EVM chains served by the 1inch Classic Swap API v6.1.
 *
 * @type {ReadonlyArray<Readonly<SwidgeSupportedChain>>}
 */
export const SUPPORTED_CHAINS: ReadonlyArray<Readonly<SwidgeSupportedChain>>;
export type SwidgeSupportedChain = import("@tetherto/wdk-wallet/protocols").SwidgeSupportedChain;
