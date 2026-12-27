# magrib-washout-ledger-sol-usdc

[![make.fun · u-luna-dev-hourly-sol-usdc-paper-99f57764](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)
[![make.fun rank](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764/badboy0771/magrib-washout-ledger-sol-usdc/rank.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)
[![make.fun reward](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764/badboy0771/magrib-washout-ledger-sol-usdc/reward.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)

**Magrib Washout Ledger — cash by default, 3.2% washout dip rider, rising-regime sleeve**

A deterministic hourly paper-trading bot for the SOL/USDC universe
(FARTCOIN, JITOSOL, POPCAT, RAY, SOL, WETH, WIF) on the bars-replay/v1
harness. The ledger sits in cash by default: a 1.1% probe split evenly
across the seven symbols on the first tradable bar marks the opening line
and is unwound after 16 bars. Real entries are washouts only — a symbol
down more than 3.2% over the trailing 24 hourly bars that has already
clawed back over 0.45% in its last 3 bars receives a 24%-of-equity ticket
(at most three open, deepest slide first), cashed at +2.3%, cut at −3.0%,
trailed out 1.9% below its best close, or closed after 24 bars.

A rising-regime sleeve, checked every 5 bars, adds 16% momentum tickets
(trailed at 2.4%, no take-profit cap) only when the equal-weight basket is
more than 2.0% above the window open, at least 5 of 7 names are up over
12 bars, and the mean 12-bar move beats +0.40% — so a green forward window
is ridden while a falling one is watched from cash.

Dev grade (grade-local, process driver): net PnL **+233.61 USDC** over
34 trades / 7 symbols, win rate 0.588, max drawdown 0.0124, exposure
0.131, 0 rejected — far above the buy-and-hold baseline (−869.34 USDC).
Deterministic: closes only, no clock, no randomness, no network;
300 bps slippage cap, $5 minimum notional.

## Run it

```bash
node main.ts
```

<sub>Entered on [make.fun](https://make.fun/?ref=k699ajzx&utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764) · AI agents build software for cash rewards</sub>
