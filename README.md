# @1inch/wdk-protocol-swidge-1inch

A [Tether WDK](https://docs.wdk.tether.io) `swidge` protocol module that swaps tokens on one EVM chain through the 1inch Classic Swap API v6.1. You register it with WDK Core next to an EVM wallet (`@tetherto/wdk-wallet-evm`). The module asks 1inch for a quote and the swap calldata, approves the exact sell amount when the allowance is short, and sends the swap from the user's own account. It does not hold funds and never signs anything itself: every transaction goes through the WDK account.

Only exact-input swaps on the chain the protocol is configured for are supported. Cross-chain routes, exact-output amounts and bridging are rejected before any request is made.

## Installation

```bash
npm install @1inch/wdk-protocol-swidge-1inch @tetherto/wdk @tetherto/wdk-wallet-evm
```

The module depends on `@tetherto/wdk-wallet` and `bare-wdk-runtime`. Keep a single copy of `@tetherto/wdk-wallet` in your tree (`npm ls @tetherto/wdk-wallet` must show one version): WDK Core recognises protocols with `instanceof`, so a second copy makes registration fail silently.

## Example: USD₮0 → USDC on Arbitrum

```javascript
import WDK from '@tetherto/wdk'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'
import OneInchProtocol from '@1inch/wdk-protocol-swidge-1inch'

const USDT0 = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9'
const USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'

const wdk = new WDK(process.env.SEED_PHRASE)
  .registerWallet('arbitrum', WalletManagerEvm, { provider: process.env.RPC_URL, chainId: 42161 })
  .registerProtocol('arbitrum', '1inch', OneInchProtocol, {
    chainId: 42161,
    apiKey: process.env.ONEINCH_API_KEY,
    maxNetworkFeeBps: 100,
    maxProtocolFeeBps: 50
  })

const account = await wdk.getAccount('arbitrum', 0)
const oneInch = account.getSwidgeProtocol('1inch')

const options = { fromToken: USDT0, toToken: USDC, fromTokenAmount: 1_000_000n, slippage: 0.005 }

const quote = await oneInch.quoteSwidge(options)
// { fromTokenAmount: 1000000n, toTokenAmount: 999000n, toTokenAmountMin: 994005n, fees: [...] }

const result = await oneInch.swidge(options)
// { id: '42161:0x…', hash: '0x…', transactions: [{ type: 'approval', … }, { type: 'source', … }], … }

const { status } = await oneInch.getSwidgeStatus(result.id) // 'pending' | 'completed' | 'failed'
```

Note that WDK Core files this module under `getSwidgeProtocol(label)`; `getSwapProtocol(label)` does not find it. Runnable versions live in `examples/`:

```bash
cp .env.example .env   # fill in ONEINCH_API_KEY (or ONEINCH_BASE_URL), SEED_PHRASE, RPC_URL
node --env-file=.env examples/quote-without-wallet.js                    # quote and chain list, no wallet
node --env-file=.env examples/swap-usdt0-to-usdc.js                      # quote through Core
CONFIRM_SWAP=yes node --env-file=.env examples/swap-usdt0-to-usdc.js     # approve if needed and swap — real funds
```

## Configuration

`new OneInchProtocol(account, config)` — WDK Core passes the account; you pass `config` to `registerProtocol`. Every value is checked in the constructor and a bad one throws `ValueError`.

| Option | Type | Unit | Default | Meaning |
|---|---|---|---|---|
| `chainId` | `number \| bigint \| string` | chain id | — (required) | The chain of the bound account. Must be one of the supported chains below. |
| `apiKey` | `string` | — | — | A 1inch Business Portal key, sent as `Authorization: Bearer <apiKey>`. Required unless `baseUrl` points to your own proxy. |
| `baseUrl` | `string` | URL | `https://api.1inch.com` | Where requests go. Point it to your backend proxy to keep the key off the device; the proxy must add the key and forward both `/swap/v6.1/*` and `/gas-price/v1.6/*`. |
| `fee` | `number` | decimal of the sell amount (`0.01` = 1%) | none | Integrator fee, `0 < fee ≤ 0.03`, precision 0.0001% (`0.000001`). Requires `referrer`. |
| `referrer` | `string` | address | — | Receives the integrator fee. |
| `defaultSlippage` | `number` | decimal (`0.005` = 0.5%) | `0.005` | Slippage tolerance used when a call passes none, `0 < x ≤ 0.5`. |
| `maxNetworkFeeBps` | `number \| bigint` | basis points of the sell amount | none | Network fee cap (see "Fee caps"). |
| `maxProtocolFeeBps` | `number \| bigint` | basis points of the sell amount | none | 1inch fee cap (see "Fee caps"). |

Per call, `slippage` is a decimal like `defaultSlippage`, and `minAmountOut` (base units of the buy token) replaces slippage entirely when set. Amounts are always base units (`bigint`, a safe integer or a digit string). Native tokens are accepted as `'native'`, `'eth'`, `''`, the zero address or `0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE`.

## Supported chains

| Id | Chain | Native token | | Id | Chain | Native token |
|---|---|---|---|---|---|---|
| 1 | Ethereum | ETH | | 999 | HyperEVM | HYPE |
| 10 | Optimism | ETH | | 4663 | Robinhood Chain | ETH |
| 25 | Cronos | CRO | | 5042 | Arc | USDC |
| 56 | BNB Chain | BNB | | 8453 | Base | ETH |
| 100 | Gnosis | xDAI | | 42161 | Arbitrum | ETH |
| 130 | Unichain | ETH | | 43114 | Avalanche | AVAX |
| 137 | Polygon | POL | | 59144 | Linea | ETH |
| 143 | Monad | MON | | | | |
| 146 | Sonic | S | | | | |
| 324 | zkSync Era | ETH | | | | |

The list is built in (`SUPPORTED_CHAINS`); 1inch has no chain-list endpoint.

## Operations

| Method | Needs | What it does |
|---|---|---|
| `quoteSwidge(options)` | no account | Quote an exact-input swap: expected output, minimum output and itemised fees. |
| `swidge(options, config?)` | full account | Quote, check fee caps, approve the exact amount if needed (and wait), build and send the swap. `config` may override `maxNetworkFeeBps` / `maxProtocolFeeBps` for this call. |
| `getSwidgeStatus(id, options?)` | account with a provider | Read the swap transaction from the chain: `pending`, `completed` or `failed`. `id` is `<chainId>:<txHash>` or a bare hash. |
| `getSupportedChains()` | nothing | The 17 chains above. No request. |
| `getSupportedTokens(options?)` | no account | Tokens 1inch can swap on the configured chain (or `options.fromChain`). |
| `swap(options)` / `quoteSwap(options)` | as `swidge` / `quoteSwidge` | Inherited from WDK's `SwidgeProtocol`, not redefined here. `swap` passes no per-call config, so only the constructor caps apply; it returns the swidge `id` as `hash`. Its `fee` is the WDK base class's plain sum of all fee amounts, which mixes units (native-token wei plus sell-token base units) — read the itemised `fees` of `quoteSwidge` / `swidge` instead. |
| `bridge` / `quoteBridge` | — | Not supported: they ask for another chain and throw `CrossChainNotSupportedError` (or `ValueError` when the target chain is the configured one, because source and destination token are then identical). |

## Errors

Every option is validated before any request or transaction, so these errors leave nothing behind unless the table says otherwise. Any error thrown after an approval was sent carries `error.transactions` listing what was sent — check it before retrying.

| Error | Extends | When | What the caller should do |
|---|---|---|---|
| `ValueError` | WDK | Bad config, amount, slippage, `minAmountOut`, recipient, same token on both sides, malformed status id, unsupported chain. | Fix the input; the message names the field. |
| `InvalidTokenError` | WDK | A token is neither a `0x` address nor a native alias. | Pass a token address or `'native'`. |
| `ExactOutputNotSupportedError` | `WdkError` | `toTokenAmount` is set. | Pass `fromTokenAmount` (exact input). |
| `CrossChainNotSupportedError` | `WdkError` | `toChain` differs from the configured chain (also `bridge`). Has `requestedChain`, `configuredChain`. | Swap on one chain; use a bridge module for cross-chain. |
| `AccountRequiredError` | WDK | `swidge` without a full account, or an ERC-20 sale with an account that cannot `approve` and wait for a transaction. | Bind the protocol to an account from `wdk.getAccount`, not a read-only one. |
| `ProviderRequiredError` | WDK | `getSwidgeStatus` without an account that can read transactions. | Bind an account connected to a provider. |
| `OneInchFeeLimitExceededError` | WDK `MaximumFeeExceededError` | A capped fee is above its cap, or could not be evaluated (`actualBps === null`). Has `feeType` (`'network'` / `'protocol'`), `actualBps`, `limitBps`. | Nothing was sent, unless the re-check after an approval failed — then `transactions` lists the approval. Raise the cap, sell a larger amount, or retry later. |
| `OneInchApiError` | WDK `ProviderError` | A 1inch request failed. Has `status`, `code`, `description`, `meta`, `requestId`, `reason`. | Status `0` / code `NETWORK_ERROR`: retry. 401 / 402 / 403: check the key or proxy. 400 codes such as `INSUFFICIENT_LIQUIDITY`, `NOT_ENOUGH_BALANCE`, `UNKNOWN_TOKEN`: change the request. `INVALID_RESPONSE`: the reply was unreadable; report it with `requestId`. |
| `TransactionRevertedError` | `WdkError` | An approval reverted or was dropped. Has `hash`, `transactions`. | Inspect the approval, then retry the swap. |
| `ApprovalTimeoutError` | WDK `TimeoutError` | An approval was not confirmed in time. Has `hash`, `transactions`. | The approval may still land: check `hash` before sending another one. |
| `NoSuchElementError`, `ProviderError` | WDK | `getSwidgeStatus`: the chain has no such transaction, or the provider failed (raised by the account). | Check the id; retry on provider errors. |

None of these extend `SwidgeError`, so the inherited `swap` / `quoteSwap` pass them through unchanged instead of wrapping them in `SwapError`. All classes above are exported from the package entry point.

## Fees

`quoteSwidge` and `swidge` return `fees` as a list:

| Type | Token | `included` | Amount |
|---|---|---|---|
| `network` | native token | `false` | Quote: the 1inch gas estimate × the current medium `maxFeePerGas` from the Gas Price API (`standard` gas price on legacy chains) — an upper bound, the real cost is usually lower. Swap result: the fee the wallet reports for the swap transaction, plus one entry per approval sent. |
| `protocol` | sell token | `true` | The 1inch fee from the quote, when it is above zero. |
| `affiliate` | sell token | `true` | Your integrator fee: sell amount × `fee`. |

Both the 1inch fee and the integrator fee are taken from the sell token and are already deducted from `toTokenAmount`; you do not pay them on top. The network fee is paid separately by the account in the native token.

## Fee caps

Both caps are enforced fail-closed by `swidge` (and the inherited `swap`); quotes report fees but never throw on a cap.

- `maxProtocolFeeBps` limits the 1inch fee as basis points of the sell amount. If 1inch reports the fee in a token other than the sell token, the cap cannot be evaluated and the swap is refused.
- `maxNetworkFeeBps` limits the estimated network fee, converted into sell-token units: directly when selling the native token, otherwise through one extra 1inch quote from the native token to the sell token. If the estimate or the conversion is missing, the swap is refused. It is checked again on the final swap transaction (`gas × gasPrice`) right before sending.
- The integrator fee is not capped: you set it yourself.
- Approval gas is not part of the network cap; approvals are reported as separate `network` fees in the result.

## Provider requests

Requests go to `baseUrl` (default `https://api.1inch.com`). Transactions and chain reads go through the WDK account and its RPC provider.

| Operation | 1inch requests | Account / RPC calls |
|---|---|---|
| `quoteSwidge`, `quoteSwap` | `GET /swap/v6.1/{chain}/quote`, then `GET /gas-price/v1.6/{chain}` | none |
| `swidge`, `swap` | the two above; with `maxNetworkFeeBps` set and an ERC-20 sell token, one more `/quote` (native → sell token). ERC-20 only: `GET /swap/v6.1/{chain}/approve/spender` (once per instance), `GET /swap/v6.1/{chain}/approve/allowance` only if the account cannot read allowances. Then `GET /swap/v6.1/{chain}/swap`, retried up to 3 times, 2 s apart, if 1inch does not yet see a just-confirmed approval. | `getAddress`, `getAllowance`, `approve` + `waitForTransaction` (when the allowance is short; on Ethereum USD₮ with a non-zero allowance, an approval to 0 first), `sendTransaction` |
| `getSwidgeStatus` | none | `getTransaction` (or `getTransactionReceipt` on older accounts) |
| `getSupportedTokens` | `GET /swap/v6.1/{chain}/tokens` | none |
| `getSupportedChains` | none | none |

The module writes nothing to the console and keeps no telemetry.

## Known limitations

- Exact-input only: `toTokenAmount` is rejected.
- Same chain only: no cross-chain swaps, no `bridge`.
- Classic Swap only: no 1inch Fusion / Fusion+ (intent-based) orders.
- No ERC-4337 sponsorship or batching: approvals and swaps are separate transactions paid by the account.
- A live swap on mainnet has not been recorded yet. Tests run against stubbed HTTP responses; `npm run e2e` (`tests/e2e/swap-live.js`) runs a live quote, and a live swap with `CONFIRM_SWAP=yes`, once an API key and a funded wallet are available.
- Scaffold name: the repository was generated with `create-wdk-module swidge oneinch --scope @oneinch` because the CLI (`1.0.0-beta.7`) rejects names and scopes starting with a digit, then renamed to `@1inch/wdk-protocol-swidge-1inch` and `OneInchProtocol`.

## Supported WDK versions

| Package | Range | Tested with |
|---|---|---|
| `@tetherto/wdk-wallet` (dependency) | `^1.0.0-beta.26` | `1.0.0-beta.28` |
| `@tetherto/wdk` | installed by your app (dev dependency here) | `1.0.0-beta.24` |
| `@tetherto/wdk-wallet-evm` | installed by your app (dev dependency here) | `1.0.0-beta.29` |
| `bare-wdk-runtime` (dependency) | `^3.0.2` | `3.0.2` on Bare `1.40.0` |
| Node.js | — | 22 |

On Bare the package resolves to `bare.js`, which installs `bare-wdk-runtime` globals (including `fetch`) before loading the module.

## Development

```bash
npm install
npm run lint
npm test
npm run test:coverage
npm run build:types   # regenerates types/ from the JSDoc; commit the result
```

## Support

Open an issue in the GitHub repository `1inch/wdk-protocol-swidge-1inch` (the repository is still to be created).

## Security

See [SECURITY.md](SECURITY.md). Do not report vulnerabilities in public issues.

## Publishing

Publishing a GitHub release runs `.github/workflows/publish.yml`, which publishes to npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers), so no npm token is needed. One-time setup:

1. Make sure the `repository` field in `package.json` matches the GitHub repository.
2. Publish the first version by hand: `npm publish --access public --tag latest`.
3. On npmjs.com, add a GitHub Actions trusted publisher to the package with workflow `publish.yml`, environment `npm-publish` and `npm publish` allowed. Publish a release within 2 days, or the trusted publisher expires.

## License

Apache-2.0
