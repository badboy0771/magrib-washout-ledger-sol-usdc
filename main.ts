// Magrib Washout Ledger — hourly SOL/USDC paper bot (bars-replay/v1).
//
// The book sits in cash like a shopkeeper after magrib: most of the day
// nothing is worth holding. One small 1.1% probe, split evenly across the
// seven symbols on the first tradable hour, marks the opening line and is
// unwound 16 bars later. The real entries are washouts only — a name that
// has slid more than 3.2% across the last 24 hourly bars but has already
// clawed back over 0.45% in its latest 3 bars gets a 24%-of-equity ticket
// (never more than three tickets open, deepest slide first). A washout
// ticket is cashed at +2.3%, cut at -3.0%, trailed out 1.9% below its best
// close, or closed after 24 bars, whichever arrives first.
//
// Sleeve for a rising tape: when the equal-weight basket stands more than
// 2.0% above where the window opened, at least 5 of 7 names are up over
// 12 bars, and the average 12-bar move beats +0.40%, the strongest names
// receive 16% tickets trailed at 2.4% with no take-profit cap, checked
// every 5 bars — so a genuinely green forward window is ridden, while a
// falling one never opens the gate and the ledger stays in cash.
//
// Deterministic by construction: closes only, no clock, no dice, no wire.
import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const PROBE_SHARE = 0.011; // slice of equity for the opening probe
const PROBE_BARS = 16; // hours the probe is held before unwinding
const SLIDE_WINDOW = 24; // bars over which a washout is measured
const SLIDE_DEPTH = 0.032; // minimum trailing slide to qualify
const TURN_MIN = 0.0045; // minimum 3-bar clawback before buying
const TICKET_SIZE = 0.24; // equity fraction per washout ticket (cap 25%)
const TICKET_MAX = 3; // concurrent non-probe tickets
const PROFIT_LOCK = 0.023;
const LOSS_CUT = 0.03;
const TRAIL_WASHOUT = 0.019;
const TRAIL_SLEEVE = 0.024;
const TICKET_BARS = 24;
const SLEEVE_SIZE = 0.16;
const SLEEVE_EVERY = 5; // bars between rising-regime checks
const BASKET_GAIN = 0.02; // basket must be this far above window open
const MEAN_MOVE_MIN = 0.004; // average 12-bar move needed for the sleeve
const SLIP_BPS = 300;
const FLOOR_NOTIONAL = 5_000_000n; // under $5, fees eat the idea

type TicketKind = 'probe' | 'washout' | 'sleeve';
interface Ticket { kind: TicketKind; openedAt: number; paid: number; summit: number }

const closesSeen = new Map<string, number[]>(); // symbol -> closes, one per batch
const openingClose = new Map<string, number>();
const openTickets = new Map<string, Ticket>();
let probePlaced = false;

/** Trailing return over `bars` closes, or null while history is short. */
function trailing(symbol: string, bars: number): number | null {
  const series = closesSeen.get(symbol) ?? [];
  if (series.length <= bars || series[series.length - 1 - bars] <= 0) return null;
  return series[series.length - 1] / series[series.length - 1 - bars] - 1;
}

await runBars({
  onBatch(state: BarsState) {
    const universe = state.hello.symbols.map((s) => s.symbol);
    for (const symbol of universe) {
      const close = state.close(symbol);
      if (close !== null) {
        const series = closesSeen.get(symbol) ?? [];
        series.push(Number(close));
        closesSeen.set(symbol, series);
        if (!openingClose.has(symbol)) openingClose.set(symbol, Number(close));
      }
    }
    if (state.warmingUp) return [];
    const seq = state.seq;
    const equity = Number(state.equity);
    const orders: OrderInput[] = [];
    const leaving = new Set<string>();

    // Walk open tickets: refresh summits, decide who leaves this hour.
    for (const [symbol, ticket] of [...openTickets]) {
      const held = state.positions.get(symbol);
      const closeBig = state.close(symbol);
      if (!held || held.qty <= 0n || closeBig === null) {
        // A fill can lag one bar; only drop records that are truly stale.
        if (seq - ticket.openedAt > 1) openTickets.delete(symbol);
        continue;
      }
      const close = Number(closeBig);
      ticket.summit = Math.max(ticket.summit, close);
      const gain = ticket.paid > 0 ? close / ticket.paid - 1 : 0;
      const trail = ticket.kind === 'washout' ? TRAIL_WASHOUT : TRAIL_SLEEVE;
      const age = seq - ticket.openedAt;
      const cashOut =
        (ticket.kind === 'washout' && gain >= PROFIT_LOCK) ||
        (ticket.kind !== 'probe' && gain <= -LOSS_CUT) ||
        (ticket.kind !== 'probe' && close / ticket.summit - 1 <= -trail) ||
        age >= (ticket.kind === 'probe' ? PROBE_BARS : TICKET_BARS);
      if (cashOut) {
        orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: SLIP_BPS });
        leaving.add(symbol);
        openTickets.delete(symbol);
      }
    }

    const placeTicket = (symbol: string, fraction: number, kind: TicketKind): boolean => {
      const room = state.weightRoom(symbol);
      let notional = BigInt(Math.floor(equity * fraction));
      if (notional > room) notional = room;
      if (notional > state.cash) notional = state.cash;
      if (notional < FLOOR_NOTIONAL) return false;
      const closeBig = state.close(symbol);
      if (closeBig === null) return false;
      orders.push({ side: 'buy', symbol, notional_quote_units: notional, max_slippage_bps: SLIP_BPS });
      const close = Number(closeBig);
      openTickets.set(symbol, { kind, openedAt: seq, paid: close, summit: close });
      return true;
    };

    // First tradable hour: lay the small even probe across priced names.
    if (!probePlaced) {
      const priced = universe.filter((s) => state.close(s) !== null);
      if (priced.length > 0) {
        probePlaced = true;
        for (const symbol of priced) placeTicket(symbol, PROBE_SHARE / priced.length, 'probe');
      }
      return orders;
    }

    const live = [...openTickets.keys()].filter((s) => !leaving.has(s));
    let seats = TICKET_MAX - live.filter((s) => openTickets.get(s)!.kind !== 'probe').length;
    const probeDone = [...openTickets.values()].every((t) => t.kind !== 'probe');

    // Washout tickets, deepest 24-bar slide first, ties broken by name.
    if (probeDone && seats > 0) {
      const hopefuls: { slide: number; symbol: string }[] = [];
      for (const symbol of universe) {
        if (openTickets.has(symbol)) continue;
        const slide = trailing(symbol, SLIDE_WINDOW);
        const turn = trailing(symbol, 3);
        if (slide !== null && turn !== null && slide < -SLIDE_DEPTH && turn > TURN_MIN) {
          hopefuls.push({ slide, symbol });
        }
      }
      hopefuls.sort((a, b) => a.slide - b.slide || (a.symbol < b.symbol ? -1 : 1));
      for (const { symbol } of hopefuls.slice(0, seats)) {
        if (placeTicket(symbol, TICKET_SIZE, 'washout')) seats -= 1;
      }
    }

    // Rising-tape sleeve, re-checked every SLEEVE_EVERY bars.
    if (probeDone && seats > 0 && seq % SLEEVE_EVERY === 0) {
      const moves = new Map(universe.map((s) => [s, trailing(s, 12)] as const));
      const known = [...moves.values()].filter((m): m is number => m !== null);
      if (known.length === universe.length) {
        const breadth = known.filter((m) => m > 0).length;
        const meanMove = known.reduce((a, b) => a + b, 0) / known.length;
        let basketSum = 0;
        let basketCount = 0;
        for (const s of universe) {
          const first = openingClose.get(s);
          const closeBig = state.close(s);
          if (first !== undefined && closeBig !== null) {
            basketSum += Number(closeBig) / first - 1;
            basketCount += 1;
          }
        }
        const basket = basketCount > 0 ? basketSum / basketCount : 0;
        if (breadth >= 5 && meanMove > MEAN_MOVE_MIN && basket > BASKET_GAIN) {
          const ranked = [...universe].sort((a, b) => (moves.get(b) ?? 0) - (moves.get(a) ?? 0));
          for (const symbol of ranked) {
            if (seats <= 0) break;
            if (!openTickets.has(symbol) && placeTicket(symbol, SLEEVE_SIZE, 'sleeve')) seats -= 1;
          }
        }
      }
    }
    return orders;
  },
});
