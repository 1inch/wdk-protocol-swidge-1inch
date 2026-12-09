# WDK module review request — `@1inch/wdk-protocol-swidge-1inch`

- Module type: `swidge` (same-chain EVM swaps through the 1inch Classic Swap API v6.1)
- Version: `1.0.0-beta.1`
- Repository: `1inch/wdk-protocol-swidge-1inch` on GitHub (still to be created)
- Commit to review (full SHA): `<FULL_COMMIT_SHA — fill in after the repository is pushed>`
- Submitted through: the WDK Tech Contributors form (not submitted yet)

A box is ticked only when the check was actually run on the commit above; every unticked item says why.

## Tether's checklist

### Rules

- [x] Runs on Bare through the generated `bare.js`. The packed tarball was installed next to `bare@1.40.0`. Bare resolved the package to `bare.js`, and `getSupportedChains` plus a quote with a stubbed `fetch` passed. The same run registered the module through `@tetherto/wdk` with `@tetherto/wdk-wallet-evm` under Bare, and checked under Bare that the API key is a private field (absent from `JSON.stringify` and own properties, still sent as the bearer header) and that `timeoutMs` ends a stalled request with `TIMEOUT`.
- [x] One copy of `@tetherto/wdk-wallet`, CLI version range kept (`^1.0.0-beta.26`). `npm ls @tetherto/wdk-wallet` shows a single `1.0.0-beta.28` in the repo, in a scratch consumer and in the Bare scratch project. `tests/wdk-core.test.js` proves the module passes Core's `instanceof` checks.
- [x] Failures stay distinct: WDK errors are reused first (`ValueError`, `InvalidTokenError`, `AccountRequiredError`, `ProviderRequiredError`, `ProviderError`, `MaximumFeeExceededError`, `TimeoutError`, `NoSuchElementError`, `SwidgeError` with `SwidgeErrorReason`), and the module's own errors extend WDK classes. `@throws` is documented on every public and protected method.
- [x] No transaction is lost. Approvals are recorded as soon as they are sent, and any later error carries `error.transactions`. Results list every approval and the swap.
- [x] No console output: `rg -n "console\." index.js bare.js src` returns nothing, and the unit tests assert that no `console` method is called.
- [x] No real credentials: tests use `test-key`, `.env.example` has empty values, and `.env` is git-ignored and excluded from the tarball by the `files` whitelist.
- [x] Provider requests are disclosed in the README section "Provider requests".
- [x] Status: an unrecognised transaction state maps to `pending`. Invalid ids throw `ValueError`; missing records and failed requests propagate from the account. An unknown hash is never reported as `pending`: without `getTransaction`, a `null` from `getTransactionByHash`, or a missing receipt on a receipt-only account, throws `NoSuchElementError` (README section "Swap status").
- [x] Fee caps throw `MaximumFeeExceededError`, through `OneInchFeeLimitExceededError`. The README section "Fee caps" says that both caps are enforced fail-closed, that the integrator fee is not capped, and that approval gas is not part of the cap.
- [ ] The name from `create-wdk-module` is unchanged — **not met.** The CLI (`1.0.0-beta.7`) rejects digit-leading names and scopes (`1inch`, `@1inch`). The module was therefore generated as `swidge oneinch --scope @oneinch` (commit 1, pristine) and renamed to `@1inch/wdk-protocol-swidge-1inch` / `OneInchProtocol` in commit 2. We ask Tether to accept the rename.

### Checks

- [x] Lint passes (`npm run lint`, standard).
- [x] `types/` match the code: `npm run build:types` was run twice and `git diff --exit-code types/` is clean. The build workflow repeats this check on every push and pull request.
- [x] No `test.todo` is left.
- [x] At least one test per public method and per thrown error: 263 tests, including the 13 review acceptance tests in `tests/review-proof.test.js`. They cover every constructor validation, every option rejection (asserted to happen before any approve, `sendTransaction` or `/swap` request), every `/swap` response check (asserted to happen before `sendTransaction`), request timeouts, and every error class. Coverage of `src/`: 99.54% statements, 97.47% branches, 100% functions, 99.76% lines.
- [ ] End-to-end through Core and the real wallet package on a fork or live — **partially.** `tests/wdk-core.test.js` runs the real `@tetherto/wdk` and `@tetherto/wdk-wallet-evm`, but with stubbed HTTP and an RPC stub that fails on any call, so no chain is involved. `tests/e2e/swap-live.js` (`npm run e2e`) is ready to run: it quotes, and swaps only with `CONFIRM_SWAP=yes`. Its quote path was exercised against a local stub of the 1inch API. A live run needs a 1inch API key and a funded wallet, neither of which was available, so no live or fork transaction is recorded yet.
- [x] Bare run (see "Rules"), so no waiver is needed.
- [x] The README has every required section: install, runnable example (Core + `wdk-wallet-evm`), configuration with units, chains and operations, errors with caller actions, fees and caps, provider requests, limitations, supported WDK versions, support contacts and security.
- [x] `CHANGELOG.md` has a `1.0.0-beta.1` entry.
- [x] `SECURITY.md` says to report privately to security@1inch.com and not in public issues.
- [x] `.env.example` lists every variable that the examples and the e2e script read.
- [x] Examples use Tether assets: USD₮0 → USDC on Arbitrum (`examples/swap-usdt0-to-usdc.js`, `examples/quote-without-wallet.js`). Both ran against a local stub of the 1inch API.
- [ ] Review request submitted through the WDK Tech Contributors form with the full commit SHA — **not yet.** The GitHub repository does not exist yet, so there is no SHA to cite.

## Open items for the reviewer

1. Accept the rename away from the CLI-generated `oneinch` name (see above).
2. A live swap (`CONFIRM_SWAP=yes npm run e2e`) will be recorded and linked here once a key and a funded wallet are assigned.
