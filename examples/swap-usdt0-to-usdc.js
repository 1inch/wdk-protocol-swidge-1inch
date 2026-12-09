// Swaps USD₮0 for USDC on Arbitrum through WDK Core and the EVM wallet.
//
//   cp .env.example .env   # fill ONEINCH_API_KEY (or ONEINCH_BASE_URL), SEED_PHRASE, RPC_URL
//   node --env-file=.env examples/swap-usdt0-to-usdc.js                     # quote only
//   CONFIRM_SWAP=yes node --env-file=.env examples/swap-usdt0-to-usdc.js    # quote, approve if needed, swap

import WDK from '@tetherto/wdk'
import WalletManagerEvm from '@tetherto/wdk-wallet-evm'

import OneInchProtocol from '@1inch/wdk-protocol-swidge-1inch'

const ARBITRUM = 42161
const USDT0 = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9'
const USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'

const { ONEINCH_API_KEY, ONEINCH_BASE_URL, SEED_PHRASE, RPC_URL, SELL_AMOUNT = '1000000', CONFIRM_SWAP } = process.env

if ((!ONEINCH_API_KEY && !ONEINCH_BASE_URL) || !SEED_PHRASE || !RPC_URL) {
  console.error('Set ONEINCH_API_KEY (or ONEINCH_BASE_URL), SEED_PHRASE and RPC_URL — see .env.example.')
  process.exit(1)
}

const wdk = new WDK(SEED_PHRASE)
  .registerWallet('arbitrum', WalletManagerEvm, { provider: RPC_URL, chainId: ARBITRUM })
  .registerProtocol('arbitrum', '1inch', OneInchProtocol, {
    chainId: ARBITRUM,
    apiKey: ONEINCH_API_KEY || undefined,
    baseUrl: ONEINCH_BASE_URL || undefined,
    maxNetworkFeeBps: 100,
    maxProtocolFeeBps: 50
  })

try {
  const account = await wdk.getAccount('arbitrum', 0)
  const oneInch = account.getSwidgeProtocol('1inch')

  const options = { fromToken: USDT0, toToken: USDC, fromTokenAmount: BigInt(SELL_AMOUNT), slippage: 0.005 }

  const quote = await oneInch.quoteSwidge(options)

  console.log(`Account:  ${await account.getAddress()}`)
  console.log(`Sell:     ${quote.fromTokenAmount} USD₮0 base units`)
  console.log(`Expected: ${quote.toTokenAmount} USDC base units (minimum ${quote.toTokenAmountMin})`)

  for (const fee of quote.fees) {
    console.log(`Fee:      ${fee.type} ${fee.amount} of ${fee.token} — ${fee.description}`)
  }

  if (CONFIRM_SWAP !== 'yes') {
    console.log('Quote only. Set CONFIRM_SWAP=yes to approve (if needed) and swap.')
  } else {
    const result = await oneInch.swidge(options)

    console.log(`Swap sent: ${result.id}`)

    for (const tx of result.transactions) {
      console.log(`  ${tx.type}: ${tx.hash}`)
    }
  }
} finally {
  wdk.dispose()
}
