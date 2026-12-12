# open-opstra

Strata is a single-user MERN simulator for historical Indian index options. Express and React share one local port. MongoDB stores named sessions. The app uses Upstox and NSE data for replay and backtesting. It cannot place orders.

## Start on Windows

Use Node.js 24 and npm. For a fresh clone, copy `.env.example` to `.env` and set `UPSTOX_ACCESS_TOKEN` before starting. Run these commands from the repository root. You can skip `npm run history` if you only need the simulator.

```powershell
npm ci
npm run history
npm run dev
```

Open [Strata](http://localhost:5173). The server binds to the loopback interface. Use one instance per database directory. Run `npm test` for the offline tests. For a compiled client, stop the dev server and run `npm run build` followed by `npm start`.

## Data and storage

- The server checks `UPSTOX_ACCESS_TOKEN` first, then reads `../.upstox_token` on each uncached request. Store just the raw token. Refresh the file when it expires. If using an environment variable, restart the server after changing it. Keep credentials out of client code and Git.
- To configure environment variables, copy `.env.example` to `.env` and fill in only the overrides you need.
- MongoDB 5.0 and later need a CPU with AVX. If the local database crashes with an illegal instruction error (0xC000001D), as it does on many Celeron and Pentium Silver chips, set `MONGODB_VERSION=4.4.32` in `.env`. That release keeps its data in `.data/mongo-4.4`. Stop the server with Ctrl+C so MongoDB can shut down cleanly.
- The first run without `MONGODB_URI` downloads the MongoDB server binary using mongodb-memory-server-core. It runs a local mongod with WiredTiger in `.data/mongo`. The database persists across restarts. To use an existing database, set `MONGODB_URI` including the database name. Saving requires a database connection.
- The server caches replay data under `.data/market`. The initial example uses NIFTY on December 4, 2026, with December 8 expiry. A fresh checkout needs an Upstox token and access to expired instruments.
- Expired contracts require [Upstox Plus](https://upstox.com/developer/api-documentation/expired-instruments/). Available dates depend on [expiry discovery](https://upstox.com/developer/api-documentation/get-expiries/) and recorded trades. The app also requests current contracts via [option contracts](https://upstox.com/developer/api-documentation/get-option-contracts/). Upstox supplies [expired candles](https://upstox.com/developer/api-documentation/get-expired-historical-candle-data/) and [V3 candles](https://upstox.com/developer/api-documentation/v3/get-historical-candle-data/).
- This local app has no user accounts or network access controls for multiple users. Keep it on loopback.

## Monthly backtest

Open [Backtest](http://localhost:5173/backtest) to test NIFTY or BANKNIFTY from January 2016 through the most recent completed monthly expiry in the imported data. Results recalculate as you change the inputs. Expand a trade's ATM value to inspect entry prices and expiry payoffs. The CSV includes skipped months.

Run `npm run history` with a valid Upstox token to refresh the snapshot or populate a new checkout. For production, run it before `npm run build`. The importer uses [Upstox daily candles](https://upstox.com/developer/api-documentation/v3/get-historical-candle-data/) and [NSE derivatives reports](https://www.nseindia.com/all-reports-derivatives). It caches the extracted reports in `.data/history` and publishes the generated data to `src/public/monthly.json` only after checking coverage. Keep the generated market data local.

- A monthly position opens at the close of the first trading day, five sessions before expiry, or one session before expiry. The futures expiry identifies the monthly series. The importer accounts for [June 2023's holiday change](https://archives.nseindia.com/content/circulars/CMPT57291.pdf) and the [January 2025 BANKNIFTY change](https://nsearchives.nseindia.com/content/circulars/FAOP65336.pdf).
- ATM uses the prior session's index close rounded to 50 NIFTY points or 100 BANKNIFTY points. Each leg uses the same lot count and its historical contract size. Legacy files use a dated lot schedule. Newer reports provide the lot directly. If any leg lacks a traded close, the entire month is excluded.
- Payoff uses the expiry-day index close as a settlement proxy. The cost setting is the total assumed round-trip cost per leg per lot, initially zero. There are no automatic taxes, slippage, intraday exits or margin constraints. Drawdown is measured at realized monthly exits from a starting P&L of zero. Intermediate losses can be larger.

## Replay

1. Use **Reset** for an empty book or explore the opening iron condor. Choose NIFTY 50, BANKNIFTY, SENSEX or FINNIFTY, a completed trading day and one expiry. A change of day or index selects the nearest available expiry. Each replay covers a single regular session.
2. The first bar opens at 09:15 IST. Its close becomes available at 09:16. Drag to any minute or click the clock. Play advances by the selected interval each second. Prices and OI come from completed one-minute candles. The index percentage compares spot to the session open.
3. **B** and **S** open a simulated long or short for one lot. Strategies append multiple legs. Use the buttons at either end of the chain to widen the initial window of 25 strikes. A dimmed quote carries the last price forward for valuation. Entries and exits require a current bar.
4. Lot changes apply from entry. The exit icon locks the price at the current minute. Trash removes the leg from the whole replay. Rewind keeps later trades pending until their recorded times. Save creates a named snapshot that can be opened from **Saved Sessions**.
5. The calendar buttons at the end of the transport bar load the previous or next completed session of the same expiry and keep every leg. Going forward, open legs keep their entry price and are valued at the new day's one-minute closes; until a contract trades, it shows the last price from the session before. Exited legs stay realized. Going back, trades and exits recorded on later days wait as pending, just like rewinding within a day. Playing past 15:30 with open positions moves to the next session automatically, and choosing any date on or before expiry keeps positions the same way. The expiry session is the last one.
6. P&L is gross in rupees. It uses the contract lot size and excludes brokerage, taxes, slippage, margin and liquidity constraints. The final intraday price is a candle close, not the exchange's official settlement price.

The solid payoff line uses intrinsic value at expiry plus realized P&L. Breakevens are rounded to index points. The dashed T+0 curve estimates present value at other spot prices with an undiscounted Black model, a forward inferred from ATM put-call parity and constant strike IV. It is anchored to observed P&L at the current spot. IV is annualized over calendar time. Where IV cannot be inferred, that leg uses intrinsic value in the scenario model. OI is shown in lakh units.
