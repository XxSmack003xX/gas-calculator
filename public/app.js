import { calculate, readNumber } from './calc.js';
import { createMap } from './map.js';
import { placeInput } from './places.js';

const $ = (id) => document.getElementById(id);
const STORE = 'gas-calculator-car';

async function api(path, params, signal) {
  const query = params ? `?${new URLSearchParams(params)}` : '';
  let res;
  try {
    res = await fetch(`/api/${path}${query}`, { signal });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error || 'Something went wrong. Try again in a minute.');
  return data;
}

function note(id, message = '', isError = false) {
  $(id).textContent = message;
  $(id).classList.toggle('error', isError);
}

// ---- Totals ----

const number = (digits) => {
  const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (n) => (n === null ? '–' : format.format(n));
};
const whole = number(0);
const tenths = number(1);
const cents = number(2);
const dollars = (n) => `$${cents(n)}`;

function readForm() {
  const oneWay = readNumber($('miles').value);
  return {
    price: readNumber($('price').value),
    miles: oneWay && oneWay * ($('round-trip').checked ? 2 : 1),
    tank: readNumber($('tank').value),
    mpg: readNumber($('mpg').value),
  };
}

function update() {
  for (const id of ['miles', 'mpg', 'tank', 'price']) {
    const { value } = $(id);
    $(id).setAttribute('aria-invalid', String(value.trim() !== '' && readNumber(value) === null));
  }
  const input = readForm();
  const result = calculate(input);
  $('out-total').textContent = dollars(result.total);
  $('out-miles').textContent = tenths(input.miles);
  $('out-gallons').textContent = tenths(result.gallons);
  $('out-tanks').textContent = cents(result.tanks);
  $('out-stops').textContent = whole(result.stops);
  $('out-per-tank').textContent = result.perTank === null ? '–' : dollars(result.perTank);
}

// ---- Trip ----

const trip = { from: null, to: null, lookup: null };
let map = { show() {}, clear() {} };

function duration(seconds) {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  return h ? `${h} hr ${minutes % 60} min` : `${minutes} min`;
}

function clearRoute() {
  trip.lookup?.abort();
  map.clear();
  $('google').hidden = true;
  // Miles that came from the old route would be wrong for the new one.
  if ($('miles').dataset.fromMap) {
    $('miles').value = '';
    delete $('miles').dataset.fromMap;
  }
  note('trip-note');
  clearTripPrices();
}

async function findRoute() {
  const { from, to } = trip;
  if (!from || !to) return;
  clearRoute();
  trip.lookup = new AbortController();
  const { signal } = trip.lookup;
  const at = (p) => `${p.lat},${p.lon}`;
  note('trip-note', 'Finding the driving distance');
  $('google').href = `https://www.google.com/maps/dir/?${new URLSearchParams({
    api: '1', origin: at(from), destination: at(to), travelmode: 'driving',
  })}`;
  $('google').hidden = false;
  try {
    const route = await api('route', { from: at(from), to: at(to) }, signal);
    $('miles').value = route.miles.toFixed(1);
    $('miles').dataset.fromMap = 'true';
    note('trip-note', `${tenths(route.miles)} miles by road, about ${duration(route.seconds)} each way.`);
    update();
    map.show(from, to, route.path);
    loadTripPrices(route.states, signal);
  } catch (err) {
    if (!signal.aborted) note('trip-note', `${err.message} You can also type the miles.`, true);
  }
}

for (const end of ['from', 'to']) {
  placeInput($(end), $(`${end}-list`), {
    search: (q, signal) => api('places', { q }, signal),
    onPick(place) {
      trip[end] = place;
      note('trip-note');
      findRoute();
    },
    onClear() {
      trip[end] = null;
      clearRoute();
    },
    onError: (message) => note('trip-note', message, true),
  });
}

$('miles').addEventListener('input', () => delete $('miles').dataset.fromMap);

// ---- Gas price ----

const GRADES = { regular: 'regular gas', midgrade: 'midgrade gas', premium: 'premium gas', diesel: 'diesel' };
let usPrices = null; // US averages, used until there is a trip
let tripPrices = null; // AAA prices for the states on the route
let tripProblem = ''; // why there are no AAA prices for this trip
let grade = 'regular';
let priceTyped = false;

const tripMedian = () => tripPrices?.median[grade] ?? null;

function priceNote() {
  const median = tripMedian();
  if (priceTyped) {
    return median ? `You typed this price. Clear the box to use the median on your route, ${dollars(median)}.` : '';
  }
  if (median) {
    const { states } = tripPrices;
    return states.length === 1
      ? `Average for ${GRADES[grade]} in ${states[0].name}.`
      : `Median for ${GRADES[grade]} across the ${states.length} states on your route.`;
  }
  const average = usPrices?.[grade]
    ? `This is the US average for ${GRADES[grade]}. Change it to your local price.`
    : 'Enter your local price.';
  return tripProblem ? `${tripProblem} ${average}` : average;
}

function fillPrice() {
  if (!priceTyped) {
    const price = tripMedian() ?? usPrices?.[grade];
    $('price').value = price ? price.toFixed(2) : '';
  }
  note('price-note', priceNote());

  $('state-prices').hidden = !tripMedian();
  if (tripMedian()) {
    $('state-prices').querySelector('ul').replaceChildren(
      ...tripPrices.states.map((state) => {
        const row = document.createElement('li');
        const [name, price] = [document.createElement('span'), document.createElement('span')];
        name.textContent = state.name;
        price.textContent = state[grade] ? dollars(state[grade]) : '–';
        row.append(name, price);
        return row;
      }),
    );
    $('state-prices').querySelector('.note span').textContent = tripPrices.date ? `, ${tripPrices.date}` : '';
  }
  update();
}

$('price').addEventListener('input', () => {
  priceTyped = $('price').value.trim() !== '';
  note('price-note', priceNote());
});
// Leaving the box empty brings the looked-up price back.
$('price').addEventListener('change', () => { if (!priceTyped) fillPrice(); });

function clearTripPrices() {
  tripPrices = null;
  tripProblem = '';
  fillPrice();
}

async function loadTripPrices(states, signal) {
  if (!states.length) {
    tripProblem = 'AAA only has prices for the United States.';
    fillPrice();
    return;
  }
  try {
    const found = await api('state-prices', { states: states.map((s) => s.code).join() }, signal);
    if (signal.aborted) return;
    tripPrices = found;
  } catch (err) {
    if (signal.aborted) return;
    tripProblem = err.message;
  }
  fillPrice();
}

async function loadUsPrices() {
  try {
    usPrices = await api('gas-prices');
  } catch { /* the note then asks for a local price */ }
  fillPrice();
}

// ---- Car ----

const MENUS = [
  { id: 'year', path: 'cars/years', prompt: 'Year' },
  { id: 'make', path: 'cars/makes', prompt: 'Choose a make', waiting: 'Choose a year first' },
  { id: 'model', path: 'cars/models', prompt: 'Choose a model', waiting: 'Choose a make first' },
  { id: 'option', path: 'cars/options', prompt: 'Choose an engine', waiting: 'Choose a model first' },
];
let car = null;
let carStep = 0; // goes up on every change, so late answers can be ignored

const option = (text, value = '') => new Option(text, value);

function resetFrom(index) {
  for (const { id, waiting } of MENUS.slice(index)) {
    $(id).replaceChildren(option(waiting));
    $(id).disabled = true;
  }
  if (car?.mpg && !$('mpg').dataset.typed) $('mpg').value = '';
  car = null;
  $('rating').hidden = true;
  note('car-note');
  update();
}

async function loadMenu(index) {
  const step = carStep;
  const { id, path, prompt } = MENUS[index];
  const params = Object.fromEntries(MENUS.slice(0, index).map((m) => [m.id, $(m.id).value]));
  $(id).replaceChildren(option('Loading'));
  try {
    const items = await api(path, params);
    if (step !== carStep) return;
    $(id).replaceChildren(option(prompt), ...items.map((i) => option(i.text, i.value)));
    $(id).disabled = false;
    if (items.length === 1) {
      $(id).value = items[0].value;
      await menuChanged(index);
    }
  } catch (err) {
    if (step !== carStep) return;
    $(id).replaceChildren(option('Not available'));
    note('car-note', `${err.message} You can also type the MPG.`, true);
  }
}

async function menuChanged(index) {
  carStep += 1;
  resetFrom(index + 1);
  if (!$(MENUS[index].id).value) return;
  if (index + 1 < MENUS.length) await loadMenu(index + 1);
  else await loadCar($('option').value);
}

async function loadCar(id) {
  const step = carStep;
  try {
    const found = await api(`cars/${id}`);
    if (step !== carStep) return;
    car = found;
  } catch (err) {
    if (step === carStep) note('car-note', `${err.message} You can also type the MPG.`, true);
    return;
  }
  delete $('mpg').dataset.typed;
  if (!car.mpg) {
    $('mpg').value = '';
    note('car-note', `This car runs on ${car.fuel.toLowerCase()}, so there is no gas to buy.`);
    update();
    return;
  }
  for (const radio of document.getElementsByName('rating')) {
    const value = car.mpg[radio.value];
    radio.disabled = !value;
    radio.nextElementSibling.querySelector('b').textContent = value ?? '–';
  }
  $('rating').hidden = false;
  note(
    'car-note',
    car.plugInHybrid
      ? `EPA rating on ${car.fuel.toLowerCase()} only. Miles driven on battery power use no gas.`
      : `EPA rating. Takes ${car.fuel.toLowerCase()}.`,
  );
  grade = car.grade;
  fillPrice();
  fillMpg();
  saveCar();
}

function fillMpg() {
  const picked = document.querySelector('[name="rating"]:checked').value;
  $('mpg').value = car?.mpg?.[picked] ?? car?.mpg?.combined ?? '';
  delete $('mpg').dataset.typed;
  update();
}

MENUS.forEach(({ id }, index) => $(id).addEventListener('change', () => menuChanged(index)));
$('rating').addEventListener('change', fillMpg);
$('mpg').addEventListener('input', () => { $('mpg').dataset.typed = 'true'; });

// The last car is remembered in this browser only.
function saveCar() {
  if (!car) return;
  try {
    const picks = MENUS.map(({ id }) => $(id).value);
    localStorage.setItem(STORE, JSON.stringify({ picks, tank: $('tank').value }));
  } catch { /* private windows may refuse storage */ }
}
$('tank').addEventListener('change', saveCar);

async function restoreCar() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(STORE));
  } catch { /* nothing usable saved */ }
  await loadMenu(0);
  if (!Array.isArray(saved?.picks)) return;
  if (!$('tank').value) $('tank').value = saved.tank ?? '';
  for (let i = 0; i < MENUS.length; i += 1) {
    const select = $(MENUS[i].id);
    if (select.value === saved.picks[i]) continue; // filled in by itself, only one choice
    if (select.value || select.disabled) return; // the user got there first, or it failed
    select.value = saved.picks[i];
    if (!select.value) {
      select.value = '';
      return;
    }
    await menuChanged(i);
  }
}

// ---- Save and About ----

function saveText() {
  const input = readForm();
  const result = calculate(input);
  const lines = ['Gas Calculator', ''];
  const median = !priceTyped && tripMedian();
  if (trip.from && trip.to) lines.push(`From: ${trip.from.label}`, `To: ${trip.to.label}`);
  if (car) lines.push(`Car: ${car.name}`);
  lines.push(
    '', 'Amounts:', '',
    `Gas Price: ${dollars(input.price)}${median ? ` (median of AAA averages for ${tripPrices.states.map((s) => s.code).join(', ')}, ${tripPrices.date ?? 'today'})` : ''}`,
    `Miles To Travel: ${tenths(input.miles)}${$('round-trip').checked ? ' (round trip)' : ''}`,
    `Size of Gas Tank: ${input.tank ?? '–'}`,
    `Miles Per Gallon: ${input.mpg ?? '–'}`,
    '', 'Totals:', '',
    `Gallons: ${tenths(result.gallons)}`,
    `Tanks of Gas: ${cents(result.tanks)}`,
    `Stops, Starting Full: ${whole(result.stops)}`,
    `Amount Per Tank: ${dollars(result.perTank)}`,
    `Total Money: ${dollars(result.total)}`,
  );
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([`${lines.join('\r\n')}\r\n`], { type: 'text/plain' }));
  link.download = 'gas-trip.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

$('save').addEventListener('click', saveText);
$('about-open').addEventListener('click', () => $('about').showModal());
$('form').addEventListener('submit', (e) => e.preventDefault());
$('form').addEventListener('input', update);
$('form').addEventListener('change', update);

update();
loadUsPrices();
restoreCar();
api('config')
  .then((config) => { map = createMap($('map'), config); })
  .catch(() => {});
