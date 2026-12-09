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
    constructor(message: string, { status, code, reason, description, meta, requestId, cause }: OneInchApiErrorOptions);
    /**
     * The HTTP status code, or 0 when no response was received.
     *
     * @type {number}
     */
    status: number;
    /**
     * The 1inch error code, or a synthetic code when the API did not return one.
     *
     * @type {string}
     */
    code: string;
    /**
     * The human-readable description returned by the API.
     *
     * @type {string | undefined}
     */
    description: string | undefined;
    /**
     * The `meta` field of the API error body.
     *
     * @type {unknown}
     */
    meta: unknown;
    /**
     * The value of the `x-request-id` response header, to quote when contacting 1inch support.
     *
     * @type {string | undefined}
     */
    requestId: string | undefined;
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
    constructor(requestedChain: string | number | bigint, configuredChain: number);
    /**
     * The chain the caller asked for.
     *
     * @type {string | number | bigint}
     */
    requestedChain: string | number | bigint;
    /**
     * The chain the protocol is configured for.
     *
     * @type {number}
     */
    configuredChain: number;
}
/**
 * Thrown when the caller asks for an exact output amount (`toTokenAmount`): the 1inch Classic Swap API only quotes exact input.
 */
export class ExactOutputNotSupportedError extends WdkError {
    /**
     * Creates a new exact output not supported error.
     */
    constructor();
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
    constructor(feeType: "network" | "protocol", actualBps: number | null, limitBps: number, { transactions, cause }?: TransactionErrorDetails);
    /**
     * The capped fee.
     *
     * @type {'network' | 'protocol'}
     */
    feeType: "network" | "protocol";
    /**
     * The fee in basis points of the input amount, or null if it could not be evaluated.
     *
     * @type {number | null}
     */
    actualBps: number | null;
    /**
     * The configured cap in basis points.
     *
     * @type {number}
     */
    limitBps: number;
    /**
     * The transactions already broadcast (approvals) when the cap was hit.
     *
     * @type {SwidgeTransaction[] | undefined}
     */
    transactions: SwidgeTransaction[] | undefined;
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
    constructor(hash: string, { transactions, cause }?: TransactionErrorDetails);
    /**
     * The hash of the failed transaction.
     *
     * @type {string}
     */
    hash: string;
    /**
     * The transactions already broadcast, including the failed one.
     *
     * @type {SwidgeTransaction[] | undefined}
     */
    transactions: SwidgeTransaction[] | undefined;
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
    constructor(hash: string, { transactions, cause }?: TransactionErrorDetails);
    /**
     * The underlying error.
     *
     * @type {unknown}
     */
    cause: unknown;
    /**
     * The hash of the approval transaction.
     *
     * @type {string}
     */
    hash: string;
    /**
     * The transactions already broadcast, including the pending approval.
     *
     * @type {SwidgeTransaction[] | undefined}
     */
    transactions: SwidgeTransaction[] | undefined;
}
export type SwidgeTransaction = import("@tetherto/wdk-wallet/protocols").SwidgeTransaction;
export type OneInchApiErrorOptions = {
    /**
     * - The HTTP status code, or 0 when no response was received.
     */
    status: number;
    /**
     * - The 1inch error code (e.g. 'INSUFFICIENT_LIQUIDITY'), or a synthetic code ('HTTP_<status>', 'NETWORK_ERROR', 'INVALID_RESPONSE').
     */
    code: string;
    /**
     * - The WDK provider error reason (see `ProviderErrorReason`), if one applies.
     */
    reason?: string;
    /**
     * - The human-readable description returned by the API.
     */
    description?: string;
    /**
     * - The `meta` field of the API error body.
     */
    meta?: unknown;
    /**
     * - The value of the `x-request-id` response header.
     */
    requestId?: string;
    /**
     * - The underlying error.
     */
    cause?: unknown;
};
export type TransactionErrorDetails = {
    /**
     * - The transactions already broadcast when the error occurred.
     */
    transactions?: SwidgeTransaction[];
    /**
     * - The underlying error.
     */
    cause?: unknown;
};
import { ProviderError } from '@tetherto/wdk-wallet';
import { WdkError } from '@tetherto/wdk-wallet';
import { MaximumFeeExceededError } from '@tetherto/wdk-wallet';
import { TimeoutError } from '@tetherto/wdk-wallet';
