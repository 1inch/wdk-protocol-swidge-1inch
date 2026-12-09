// Quotes USD₮0 → USDC on Arbitrum and lists the supported chains without any wallet: quotes need no account.
//
//   node --env-file=.env examples/quote-without-wallet.js

import OneInchProtocol from '@1inch/wdk-protocol-swidge-1inch'

const USDT0 = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9'
const USDC = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'

const { ONEINCH_API_KEY, ONEINCH_BASE_URL, SELL_AMOUNT = '1000000' } = process.env

if (!ONEINCH_API_KEY && !ONEINCH_BASE_URL) {
  console.error('Set ONEINCH_API_KEY (or ONEINCH_BASE_URL) — see .env.example.')
  process.exit(1)
}

const oneInch = new OneInchProtocol(undefined, {
  chainId: 42161,
  apiKey: ONEINCH_API_KEY || undefined,
  baseUrl: ONEINCH_BASE_URL || undefined
})

const chains = await oneInch.getSupportedChains()

console.log(`Supported chains: ${chains.map(chain => `${chain.name} (${chain.id})`).join(', ')}`)

const quote = await oneInch.quoteSwidge({ fromToken: USDT0, toToken: USDC, fromTokenAmount: BigInt(SELL_AMOUNT) })

console.log(`${quote.fromTokenAmount} USD₮0 → ${quote.toTokenAmount} USDC (minimum ${quote.toTokenAmountMin}), base units`)
