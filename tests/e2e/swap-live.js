// Live end-to-end check through WDK Core and the real EVM wallet. Spends real funds when CONFIRM_SWAP=yes.
// Not part of `npm test`. Run with `node --env-file=.env tests/e2e/swap-live.js` or export the variables and `npm run e2e`.

import WDK from '@tetherto/wdk'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'

import OneInchProtocol from '../../index.js'

const env = process.env

const missing = [
  !env.ONEINCH_API_KEY && !env.ONEINCH_BASE_URL && 'ONEINCH_API_KEY or ONEINCH_BASE_URL',
  !env.SEED_PHRASE && 'SEED_PHRASE',
  !env.RPC_URL && 'RPC_URL'
].filter(Boolean)

if (missing.length > 0) {
  console.error(`Refusing to run: missing ${missing.join(', ')}. See .env.example.`)
  process.exit(2)
}

const chainId = Number(env.CHAIN_ID ?? 42161)
const fromToken = env.FROM_TOKEN ?? '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9'
const toToken = env.TO_TOKEN ?? '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const fromTokenAmount = BigInt(env.SELL_AMOUNT ?? '1000000')
const slippage = Number(env.SLIPPAGE ?? 0.005)
const accountIndex = Number(env.ACCOUNT_INDEX ?? 0)
const optionalNumber = (value) => (value === undefined || value === '') ? undefined : Number(value)

const print = (label, value) => console.log(label, JSON.stringify(value, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2))

const wdk = new WDK(env.SEED_PHRASE)
  .registerWallet('evm', WalletManagerEvm, { provider: env.RPC_URL, chainId })
  .registerProtocol('evm', '1inch', OneInchProtocol, {
    chainId,
    apiKey: env.ONEINCH_API_KEY || undefined,
    baseUrl: env.ONEINCH_BASE_URL || undefined,
    maxNetworkFeeBps: optionalNumber(env.MAX_NETWORK_FEE_BPS),
    maxProtocolFeeBps: optionalNumber(env.MAX_PROTOCOL_FEE_BPS)
  })

try {
  const account = await wdk.getAccount('evm', accountIndex)
  const oneInch = account.getSwidgeProtocol('1inch')
  const options = { fromToken, toToken, fromTokenAmount, slippage }

  console.log('Account:', await account.getAddress(), 'on chain', chainId)

  print('Quote:', await oneInch.quoteSwidge(options))

  if (env.CONFIRM_SWAP !== 'yes') {
    console.log('Quote only. Set CONFIRM_SWAP=yes to approve (if needed) and swap with real funds.')
    process.exitCode = 0
  } else {
    const result = await oneInch.swidge(options)

    print('Swap result:', result)

    const deadline = Date.now() + 180_000
    let status = await oneInch.getSwidgeStatus(result.id)

    while (status.status === 'pending' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 3_000))
      status = await oneInch.getSwidgeStatus(result.id)
    }

    print('Status:', status)

    process.exitCode = status.status === 'completed' ? 0 : 1
  }
} catch (error) {
  console.error(`${error.name}: ${error.message}`)

  if (error.transactions) print('Transactions sent before the failure:', error.transactions)

  process.exitCode = 1
} finally {
  wdk.dispose()
}
