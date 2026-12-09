# Changelog

All notable changes to `@1inch/wdk-protocol-swidge-1inch` are recorded in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

Record every release. For each breaking change, add the steps callers need to migrate.

## [Unreleased]

## [1.0.0-beta.1]

### Added

- `OneInchProtocol`, a WDK `SwidgeProtocol` for exact-input swaps on one EVM chain through the 1inch Classic Swap API v6.1, on 17 chains.
- `quoteSwidge`, `swidge`, `getSwidgeStatus`, `getSupportedChains` and `getSupportedTokens`; `swap` / `quoteSwap` inherited from WDK.
- Exact-amount ERC-20 approvals confirmed before the swap is built, including the reset to 0 that Ethereum USD₮ requires.
- Fail-closed `maxNetworkFeeBps` and `maxProtocolFeeBps` caps, re-checked on the final swap transaction.
- Optional integrator fee (`fee` + `referrer`) and a `baseUrl` option for a key-holding proxy.
- Errors: `OneInchApiError`, `CrossChainNotSupportedError`, `ExactOutputNotSupportedError`, `OneInchFeeLimitExceededError`, `TransactionRevertedError`, `ApprovalTimeoutError`; WDK errors re-exported.
- Bare entry point (`bare.js`), generated type declarations, examples (USD₮0 → USDC on Arbitrum) and an env-guarded live e2e script.
