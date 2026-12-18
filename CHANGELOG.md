# Changelog

All notable changes to `@1inch/wdk-protocol-swidge-1inch` are recorded in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

Record every release. For each breaking change, add the steps callers need to migrate.

## [Unreleased]

### Added

- `timeoutMs` option (default 30000): a 1inch request (including reading its reply) that takes longer fails with `OneInchApiError` code `TIMEOUT`, status 0 and reason `REQUEST_TIMEOUT`. Where the runtime has `AbortController` the request is also aborted; otherwise the module only stops waiting.
- `swidge` refuses, before any approval or transaction, a quote whose output is below `minAmountOut` (`SwidgeError`, reason `COULD_NOT_MET_THRESHOLD`) and a sell amount above the account's `getTokenBalance` / `getBalance` (`SwidgeError`, reason `INSUFFICIENT_TOKEN_BALANCE`). The inherited `swap` wraps these in `SwapError`. `SwidgeError` and `SwidgeErrorReason` are re-exported.
- `swidge` checks the whole `/swap` response before sending: `tx.to` must be the router from `/approve/spender` (`OneInchApiError` code `UNEXPECTED_SWAP_TARGET`), and `tx.value` must be 0 for an ERC-20 sale and the exact sell amount for a native sale (code `UNEXPECTED_SWAP_VALUE`). The spender is now fetched for native sales too.
- `getSwidgeStatus` uses `getTransactionByHash` when the account has no `getTransaction`.
- CI fails when the committed `types/` differ from a fresh `npm run build:types`.
- The README carries the "Built with WDK" badge, as the WDK module review requires.

### Changed

- `jest` moves from 29 to 30, which is what lets `glob` be pinned to a patched release without breaking coverage collection.
- Releases follow 1inch's SDK setup: a manual **Release new version** workflow bumps the version, tags it and creates a GitHub release, and **Publish package** publishes to npm (trusted publishing, no token) and GitHub Packages. `-rc` versions are published under the `next` tag.
- `getSupportedTokens` reads the whitelist straight from the Tokens API (`GET /token/v1.7/{chain}`, which covers all 17 chains) instead of the Swap API's `/tokens`, which only proxies it. Tokens flagged `tradingRestricted` are left out. A proxy `baseUrl` must now also forward `/token/v1.7/*`.
- A 1inch gateway `baseUrl` (`api.1inch.com`, `api-staging.1inch.com`, `api.1inch.dev`) without `apiKey` is refused at construction with `ValueError`, instead of failing every request with 401.
- The swap is sent with `gasLimit` and `gasPrice` from the `/swap` response (a legacy-priced transaction at 1inch's quoted gas price and limit), so the wallet no longer re-estimates it.
- A quote without `feeAmount` has no `protocol` fee line; with `maxProtocolFeeBps` set, `swidge` refuses it (`OneInchFeeLimitExceededError` with `actualBps: null`) before any approval.
- A failing or unreadable Gas Price API reply no longer fails `quoteSwidge`: the `network` fee line is left out, and `maxNetworkFeeBps` still refuses the swap.
- **Breaking:** `''` is no longer a native-token alias and throws `InvalidTokenError`. Migration: pass `'native'` for the native token.
- **Breaking:** with `apiKey` set, `baseUrl` must be `https://` (plain `http://` only for `localhost`, `127.0.0.1` and `[::1]`). Migration: use an https URL, or drop `apiKey` and let the proxy add the key.
- **Breaking:** on an account that only has `getTransactionReceipt`, `getSwidgeStatus` throws `NoSuchElementError` when there is no receipt instead of returning `pending`, since such an account cannot tell a pending transaction from an unknown one. Migration: use an account with `getTransaction()` (every WDK EVM account), or treat `NoSuchElementError` as "not mined yet or unknown".

### Security

- The API key is kept in a private field of the API client and is no longer part of the protocol's stored configuration, so `JSON.stringify` and `util.inspect` do not show it.
- `npm audit` reports no known vulnerabilities, including in development dependencies: `glob`, `ws` and the `minimatch` under `test-exclude` are pinned to patched releases through `overrides`. `jest` moves to 30 because jest 29's coverage stack cannot load `glob` 14. Integrators were already unaffected at runtime, since the package itself depends only on `@tetherto/wdk-wallet` and `bare-wdk-runtime`.

## [1.0.0-rc.0]

### Added

- `OneInchProtocol`, a WDK `SwidgeProtocol` for exact-input swaps on one EVM chain through the 1inch Classic Swap API v6.1, on 17 chains.
- `quoteSwidge`, `swidge`, `getSwidgeStatus`, `getSupportedChains` and `getSupportedTokens`; `swap` / `quoteSwap` inherited from WDK.
- Exact-amount ERC-20 approvals confirmed before the swap is built, including the reset to 0 that Ethereum USD₮ requires.
- Fail-closed `maxNetworkFeeBps` and `maxProtocolFeeBps` caps, re-checked on the final swap transaction.
- Optional integrator fee (`fee` + `referrer`) and a `baseUrl` option for a key-holding proxy.
- Errors: `OneInchApiError`, `CrossChainNotSupportedError`, `ExactOutputNotSupportedError`, `OneInchFeeLimitExceededError`, `TransactionRevertedError`, `ApprovalTimeoutError`; WDK errors re-exported.
- Bare entry point (`bare.js`), generated type declarations, examples (USD₮0 → USDC on Arbitrum) and an env-guarded live e2e script.
