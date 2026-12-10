/**
 * WDK swidge protocol for same-chain EVM token swaps through the 1inch Classic Swap API v6.1.
 *
 * Only exact-input swaps on the configured chain are supported: cross-chain routes and exact-output amounts are rejected.
 *
 * @extends {SwidgeProtocol}
 */
export default class OneInchProtocol extends SwidgeProtocol {
    /** @private */
    private static _parseConfiguredChain;
    /** @private */
    private static _assertCredentials;
    /** @private */
    private static _parseTimeout;
    /** @private */
    private static _parseIntegratorFee;
    /** @private */
    private static _parseSlippage;
    /** @private */
    private static _parseCap;
    /** @private */
    private static _parsePositiveAmount;
    /** @private */
    private static _parseChainId;
    /** @private */
    private static _isSupportedChain;
    /** @private */
    private static _normalizeToken;
    /** @private */
    private static _isTokenInfo;
    /** @private */
    private static _isAddress;
    /** @private */
    private static _toPercent;
    /** @private */
    private static _assertWithinCap;
    /** @private */
    private static _readSwapTransaction;
    /** @private */
    private static _readAmount;
    /** @private */
    private static _invalidResponse;
    /** @private */
    private static _statusOfFinality;
    /** @private */
    private static _isSuccessfulReceipt;
    /** @private */
    private static _sleep;
    /**
     * Creates a new 1inch swidge protocol without binding it to a wallet account (quotes and discovery only).
     *
     * @overload
     * @param {undefined} [account] - The wallet account to use to interact with the protocol.
     * @param {OneInchProtocolConfig} [config] - The 1inch protocol configuration.
     * @throws {ValueError} If the configuration is not valid (e.g. an unsupported chainId, an apiKey with a plain http baseUrl, or a non-positive timeoutMs).
     */
    constructor(account?: undefined, config?: OneInchProtocolConfig);
    /**
     * Creates a new read-only 1inch swidge protocol (quotes, discovery and status).
     *
     * @overload
     * @param {IWalletAccountReadOnly} account - The wallet account to use to interact with the protocol.
     * @param {OneInchProtocolConfig} [config] - The 1inch protocol configuration.
     * @throws {ValueError} If the configuration is not valid (e.g. an unsupported chainId, an apiKey with a plain http baseUrl, or a non-positive timeoutMs).
     */
    constructor(account: IWalletAccountReadOnly, config?: OneInchProtocolConfig);
    /**
     * Creates a new 1inch swidge protocol.
     *
     * @overload
     * @param {IWalletAccount} account - The wallet account to use to interact with the protocol.
     * @param {OneInchProtocolConfig} [config] - The 1inch protocol configuration.
     * @throws {ValueError} If the configuration is not valid (e.g. an unsupported chainId, an apiKey with a plain http baseUrl, or a non-positive timeoutMs).
     */
    constructor(account: IWalletAccount, config?: OneInchProtocolConfig);
    /**
     * The configured chain id.
     *
     * @protected
     * @type {number}
     */
    protected _chainId: number;
    /**
     * The integrator fee in millionths of the input amount (0 when no fee is configured).
     *
     * @protected
     * @type {number}
     */
    protected _feeMicros: number;
    /**
     * The slippage tolerance used when a call sets none, as a decimal fraction (e.g. 0.005 for 0.5%).
     *
     * @protected
     * @type {number}
     */
    protected _defaultSlippage: number;
    /**
     * The fee caps configured at construction.
     *
     * @protected
     * @type {FeeCaps}
     */
    protected _caps: FeeCaps;
    /**
     * The 1inch API client.
     *
     * @protected
     * @type {OneInchApiClient}
     */
    protected _api: OneInchApiClient;
    /**
     * The 1inch router address (fetched once, on the first ERC-20 sale).
     *
     * @protected
     * @type {string | undefined}
     */
    protected _spender: string | undefined;
    /**
     * The poll cadence, in milliseconds, used to wait for an approval when the account has no `waitForTransaction`.
     *
     * @protected
     * @type {number}
     */
    protected _receiptPollIntervalMs: number;
    /**
     * The time budget, in milliseconds, for an approval to be confirmed when the account has no `waitForTransaction`.
     *
     * @protected
     * @type {number}
     */
    protected _receiptTimeoutMs: number;
    /**
     * How many times `/swap` is retried when the API does not see a just-confirmed approval yet.
     *
     * @protected
     * @type {number}
     */
    protected _allowanceRetries: number;
    /**
     * The delay, in milliseconds, between those retries.
     *
     * @protected
     * @type {number}
     */
    protected _allowanceRetryDelayMs: number;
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
    protected _parseSwidgeOptions(options: SwidgeOptions): SwidgeRequest;
    /**
     * Fetches a quote and the network fee estimate, and itemises the fees.
     *
     * @protected
     * @param {SwidgeRequest} request - The normalized request.
     * @returns {Promise<QuoteDetails>} The quote details.
     * @throws {OneInchApiError} If a 1inch API request fails or returns an unreadable response.
     */
    protected _quote(request: SwidgeRequest): Promise<QuoteDetails>;
    /**
     * Fetches the gas price used for network fee estimates: `medium.maxFeePerGas` on EIP-1559 chains, `standard` on legacy chains.
     *
     * @protected
     * @returns {Promise<bigint>} The gas price (in native-token base units per gas).
     * @throws {OneInchApiError} If the request fails or the response has neither field.
     */
    protected _getGasPrice(): Promise<bigint>;
    /**
     * Fetches the gas price like {@link _getGasPrice}, but returns undefined when the request fails or the response is
     * unreadable, so a quote can still be returned without its network fee estimate.
     *
     * @protected
     * @returns {Promise<bigint | undefined>} The gas price, or undefined if it is unavailable.
     */
    protected _getGasPriceOrUndefined(): Promise<bigint | undefined>;
    /**
     * Resolves the effective fee caps of a swidge call.
     *
     * @protected
     * @param {SwidgeProtocolConfig} [config] - The per-call configuration.
     * @returns {FeeCaps} The effective caps.
     * @throws {ValueError} If a cap is not a non-negative number.
     */
    protected _resolveCaps(config?: SwidgeProtocolConfig): FeeCaps;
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
    protected _checkFeeLimits(caps: FeeCaps, request: SwidgeRequest, quote: QuoteDetails): Promise<NativeConversion | undefined>;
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
    protected _toSellTokenUnits(request: SwidgeRequest, nativeAmount: bigint, conversion: NativeConversion | undefined, limitBps: number): Promise<{
        amount: bigint;
        conversion: NativeConversion | undefined;
    }>;
    /**
     * Checks that the account holds the sell amount, with `getTokenBalance` for an ERC-20 sale or `getBalance` for a native sale.
     * Skipped when the account has no such method.
     *
     * @protected
     * @param {SwidgeRequest} request - The normalized request.
     * @returns {Promise<void>}
     * @throws {SwidgeError} If the balance is below the sell amount (reason `INSUFFICIENT_TOKEN_BALANCE`).
     */
    protected _assertSufficientBalance(request: SwidgeRequest): Promise<void>;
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
    protected _ensureAllowance(request: SwidgeRequest, from: string, spender: string, transactions: SwidgeTransaction[]): Promise<{
        hash: string;
        fee: bigint | undefined;
    }[]>;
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
    protected _approve(token: string, spender: string, amount: bigint, transactions: SwidgeTransaction[]): Promise<{
        hash: string;
        fee: bigint | undefined;
    }>;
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
    protected _waitForConfirmation(hash: string, transactions: SwidgeTransaction[]): Promise<void>;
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
    protected _buildSwap(request: SwidgeRequest, from: string, approved: boolean): Promise<any>;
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
    protected _validateSwap(request: SwidgeRequest, swap: any, spender: string): {
        tx: {
            to: string;
            data: string;
            value: bigint;
            gas: bigint;
            gasPrice: bigint;
        };
        toTokenAmount: bigint;
    };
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
    protected _getExecutionFees(quotedFees: SwidgeFee[], swapNetworkFee: bigint, approvals: {
        hash: string;
        fee: bigint | undefined;
    }[]): SwidgeFee[];
    /**
     * Returns the 1inch router address, fetched once with `GET /swap/v6.1/{chainId}/approve/spender`.
     *
     * @protected
     * @returns {Promise<string>} The router address.
     * @throws {OneInchApiError} If the request fails or returns no valid address.
     */
    protected _getSpender(): Promise<string>;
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
    protected _getAllowance(token: string, owner: string, spender: string): Promise<bigint>;
    /**
     * Parses a swidge id (`<chainId>:<txHash>` or a bare hash) into its chain and hash.
     *
     * @protected
     * @param {string} id - The swidge id.
     * @param {SwidgeStatusOptions} options - The status options.
     * @returns {{ chainId: number, hash: string }} The chain and hash.
     * @throws {ValueError} If the id is malformed or targets a chain other than the configured one.
     */
    protected _parseSwidgeId(id: string, options: SwidgeStatusOptions): {
        chainId: number;
        hash: string;
    };
    /**
     * Returns the integrator fee as the percent string the 1inch API expects, or undefined when no fee is configured.
     *
     * @protected
     * @returns {string | undefined} The fee percent.
     */
    protected _getFeePercent(): string | undefined;
    /**
     * Returns the minimum output: the caller's `minAmountOut`, else the output reduced by the slippage tolerance.
     *
     * @protected
     * @param {SwidgeRequest} request - The normalized request.
     * @param {bigint} dstAmount - The expected output amount.
     * @returns {bigint} The minimum output amount.
     */
    protected _getMinAmountOut(request: SwidgeRequest, dstAmount: bigint): bigint;
    /**
     * Returns the configured chain's native token symbol.
     *
     * @protected
     * @returns {string} The symbol.
     */
    protected _getNativeSymbol(): string;
    /**
     * Returns whether a normalized token address is the native-token sentinel.
     *
     * @protected
     * @param {string} token - The normalized token address.
     * @returns {boolean} True for the native token.
     */
    protected _isNativeToken(token: string): boolean;
}
export type IWalletAccount = import("@tetherto/wdk-wallet").IWalletAccount;
export type IWalletAccountReadOnly = import("@tetherto/wdk-wallet").IWalletAccountReadOnly;
export type SwidgeOptions = import("@tetherto/wdk-wallet/protocols").SwidgeOptions;
export type SwidgeQuote = import("@tetherto/wdk-wallet/protocols").SwidgeQuote;
export type SwidgeResult = import("@tetherto/wdk-wallet/protocols").SwidgeResult;
export type SwidgeFee = import("@tetherto/wdk-wallet/protocols").SwidgeFee;
export type SwidgeTransaction = import("@tetherto/wdk-wallet/protocols").SwidgeTransaction;
export type SwidgeProtocolConfig = import("@tetherto/wdk-wallet/protocols").SwidgeProtocolConfig;
export type SwidgeStatusOptions = import("@tetherto/wdk-wallet/protocols").SwidgeStatusOptions;
export type SwidgeStatusResult = import("@tetherto/wdk-wallet/protocols").SwidgeStatusResult;
export type SwidgeSupportedChain = import("@tetherto/wdk-wallet/protocols").SwidgeSupportedChain;
export type SwidgeSupportedToken = import("@tetherto/wdk-wallet/protocols").SwidgeSupportedToken;
export type SwidgeSupportedTokensOptions = import("@tetherto/wdk-wallet/protocols").SwidgeSupportedTokensOptions;
export type OneInchProtocolConfig = {
    /**
     * - The EVM chain id of the bound account; must be one of the supported chains.
     */
    chainId: number | bigint | string;
    /**
     * - The 1inch Business Portal API key, sent as `Authorization: Bearer <apiKey>`. Required unless `baseUrl` points to a proxy that adds the key.
     */
    apiKey?: string;
    /**
     * - The API base URL (default: 'https://api.1inch.com'). A proxy must forward `/swap/v6.1/*`, `/gas-price/v1.6/*` and `/token/v1.7/*`. Must be https when `apiKey` is set, except for `http://localhost`, `http://127.0.0.1` and `http://[::1]` (any port).
     */
    baseUrl?: string;
    /**
     * - The integrator fee as a decimal fraction of the input amount (e.g. 0.01 for 1%), 0 < fee ≤ 0.03. Requires `referrer`.
     */
    fee?: number;
    /**
     * - The address that receives the integrator fee.
     */
    referrer?: string;
    /**
     * - The slippage tolerance as a decimal fraction used when a call sets none (default: 0.005, i.e. 0.5%), 0 < x ≤ 0.5.
     */
    defaultSlippage?: number;
    /**
     * - The maximum estimated network fee in basis points of the input amount (enforced fail-closed).
     */
    maxNetworkFeeBps?: number | bigint;
    /**
     * - The maximum 1inch fee in basis points of the input amount (enforced fail-closed).
     */
    maxProtocolFeeBps?: number | bigint;
    /**
     * - The time limit of each 1inch API request, in milliseconds (default: 30000); a request that
     * exceeds it fails with an {@link OneInchApiError} of code `TIMEOUT`.
     */
    timeoutMs?: number;
};
export type SwidgeRequest = {
    /**
     * - The normalized sell token address.
     */
    fromToken: string;
    /**
     * - The normalized buy token address.
     */
    toToken: string;
    /**
     * - The exact input amount (in base unit).
     */
    amount: bigint;
    /**
     * - The slippage tolerance as a decimal fraction (e.g. 0.005 for 0.5%).
     */
    slippage: number;
    /**
     * - The caller's minimum output amount (in base unit).
     */
    minAmountOut?: bigint;
    /**
     * - The address that receives the output tokens.
     */
    recipient?: string;
};
export type QuoteDetails = {
    /**
     * - The expected output amount, net of all fees.
     */
    dstAmount: bigint;
    /**
     * - The estimated network fee in native-token base units, if the API returned a gas estimate and a readable gas price.
     */
    networkFee: bigint | undefined;
    /**
     * - The 1inch fee (in base units of `feeToken`), if the quote reported one.
     */
    protocolFee: bigint | undefined;
    /**
     * - The token the 1inch fee is taken in.
     */
    feeToken: string;
    /**
     * - The itemised fees.
     */
    fees: SwidgeFee[];
};
export type FeeCaps = {
    /**
     * - The network fee cap in basis points.
     */
    maxNetworkFeeBps?: number;
    /**
     * - The protocol fee cap in basis points.
     */
    maxProtocolFeeBps?: number;
};
export type NativeConversion = {
    /**
     * - An amount of the native token (in base unit).
     */
    native: bigint;
    /**
     * - The equivalent amount of the sell token (in base unit).
     */
    sell: bigint;
};
import { SwidgeProtocol } from '@tetherto/wdk-wallet/protocols';
import OneInchApiClient from './api-client.js';
