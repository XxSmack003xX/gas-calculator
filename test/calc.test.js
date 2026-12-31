import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, readNumber } from '../public/calc.js';

test('gives the same answers as the original program', () => {
  for (const [price, miles, tank, mpg] of [[3.15, 500, 12, 30], [4.099, 1234.5, 18.5, 22], [2.5, 60, 10, 40]]) {
    // Button1_Click in Form1.cs
    const totalmiles = tank * mpg;
    const amountOfStops = miles / totalmiles;
    const amountPerTank = price * tank;
    const totalMoney = amountOfStops * amountPerTank;

    const r = calculate({ price, miles, tank, mpg });
    assert.ok(Math.abs(r.tanks - amountOfStops) < 1e-9);
    assert.ok(Math.abs(r.perTank - amountPerTank) < 1e-9);
    assert.ok(Math.abs(r.total - totalMoney) < 1e-9);
  }
});

test('counts whole stops when starting with a full tank', () => {
  const stops = (miles) => calculate({ miles, tank: 10, mpg: 30 }).stops;
  assert.equal(stops(100), 0);
  assert.equal(stops(300), 0); // exactly one tank
  assert.equal(stops(301), 1);
  assert.equal(stops(900), 2);
  assert.equal(calculate({ miles: 0.3 * 3, tank: 0.1, mpg: 3 }).stops, 2); // rounding error
});

test('works out the cost without a tank size', () => {
  const r = calculate({ price: 3, miles: 300, mpg: 30, tank: null });
  assert.equal(r.total, 30);
  assert.equal(r.stops, null);
  assert.equal(r.perTank, null);
});

test('reads typed numbers', () => {
  assert.equal(readNumber('$3.15'), 3.15);
  assert.equal(readNumber(' 1,234.5 '), 1234.5);
  for (const bad of ['', 'abc', '0', '-5', '1,5', '1.2.3']) assert.equal(readNumber(bad), null, bad);
});
