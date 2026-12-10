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
    /** @private */
    private static _reasonOf;
    /**
     * Creates a new 1inch API client.
     *
     * @param {OneInchApiClientOptions} [options] - The client options.
     */
    constructor({ apiKey, baseUrl, timeoutMs }?: OneInchApiClientOptions);
    /** @private */
    private _baseUrl;
    /** @private */
    private _timeoutMs;
    /**
     * Fetches an exact-input quote: `GET /swap/v6.1/{chainId}/quote`.
     *
     * @param {number} chainId - The chain id.
     * @param {QueryParams} params - The query parameters (`src`, `dst`, `amount`, `fee`, `includeGas`, ...).
     * @returns {Promise<any>} The parsed response body.
     * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
     */
    quote(chainId: number, params: QueryParams): Promise<any>;
    /**
     * Builds swap calldata: `GET /swap/v6.1/{chainId}/swap`.
     *
     * @param {number} chainId - The chain id.
     * @param {QueryParams} params - The query parameters (quote parameters plus `from`, `origin`, `slippage` or `minReturn`, ...).
     * @returns {Promise<any>} The parsed response body.
     * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
     */
    swap(chainId: number, params: QueryParams): Promise<any>;
    /**
     * Fetches the 1inch router address that must be approved to spend ERC-20 tokens: `GET /swap/v6.1/{chainId}/approve/spender`.
     *
     * @param {number} chainId - The chain id.
     * @returns {Promise<any>} The parsed response body (`{ address }`).
     * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
     */
    spender(chainId: number): Promise<any>;
    /**
     * Fetches the router's allowance for a wallet: `GET /swap/v6.1/{chainId}/approve/allowance`.
     *
     * @param {number} chainId - The chain id.
     * @param {QueryParams} params - The query parameters (`tokenAddress`, `walletAddress`).
     * @returns {Promise<any>} The parsed response body (`{ allowance }`).
     * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
     */
    allowance(chainId: number, params: QueryParams): Promise<any>;
    /**
     * Fetches 1inch's whitelisted tokens on a chain: `GET /swap/v6.1/{chainId}/tokens`, which serves the Tokens API whitelist.
     *
     * @param {number} chainId - The chain id.
     * @returns {Promise<any>} The parsed response body (`{ tokens: { [address]: TokenInfo } }`).
     * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
     */
    tokens(chainId: number): Promise<any>;
    /**
     * Fetches current gas prices: `GET /gas-price/v1.6/{chainId}`.
     *
     * @param {number} chainId - The chain id.
     * @returns {Promise<any>} The parsed response body (EIP-1559 tiers or legacy `standard`/`fast`/`instant`).
     * @throws {OneInchApiError} If the request fails or times out (`code: 'TIMEOUT'`).
     */
    gasPrice(chainId: number): Promise<any>;
    /** @private */
    private _get;
    /** @private */
    private _transportError;
    #private;
}
export type QueryParams = Record<string, string | number | bigint | boolean | null | undefined>;
export type OneInchApiClientOptions = {
    /**
     * - The 1inch Business Portal API key, sent as `Authorization: Bearer <apiKey>`.
     */
    apiKey?: string;
    /**
     * - The API base URL (default: 'https://api.1inch.com').
     */
    baseUrl?: string;
    /**
     * - The time limit of each request, in milliseconds (default: 30000).
     */
    timeoutMs?: number;
};
