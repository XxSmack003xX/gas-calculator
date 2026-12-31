// The sums from the original Gas Calculator:
//   tanks used    = miles / (tank size * mpg)     ("Amount of Stops")
//   cost per tank = gas price * tank size         ("Amount Per Tank")
//   total         = tanks used * cost per tank    ("Total Money")
// The tank size cancels out of the total, so the cost works without it.

/** Reads a number the user typed. Returns null for anything that is not above zero. */
export function readNumber(value) {
  const text = String(value).trim().replace(/^\$/, '').replace(/,(?=\d{3}(\D|$))/g, '');
  const n = text === '' ? NaN : Number(text);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function calculate({ price, miles, tank, mpg }) {
  const gallons = miles && mpg ? miles / mpg : null;
  const tanks = gallons && tank ? gallons / tank : null;
  return {
    gallons,
    total: gallons && price ? gallons * price : null,
    perTank: price && tank ? price * tank : null,
    tanks,
    // Stops on the way if you leave with a full tank. The small allowance stops
    // a rounding error from adding a stop to a trip that uses exactly one tank.
    stops: tanks ? Math.max(0, Math.ceil(tanks - 1e-9) - 1) : null,
  };
}
