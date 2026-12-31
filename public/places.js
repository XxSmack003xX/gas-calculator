// A text box that suggests places while you type.
const DELAY = 400;
const MIN_LENGTH = 3;

export function placeInput(input, list, { search, onPick, onClear, onError }) {
  let places = [];
  let active = -1;
  let timer;
  let lookup; // AbortController of the running search
  let picked = null;

  function close() {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function highlight(index) {
    active = index;
    [...list.children].forEach((item, i) => item.setAttribute('aria-selected', String(i === active)));
    const item = list.children[active];
    if (item) {
      input.setAttribute('aria-activedescendant', item.id);
      item.scrollIntoView({ block: 'nearest' });
    }
  }

  function pick(place) {
    clearTimeout(timer);
    lookup?.abort();
    picked = place;
    input.value = place.label;
    close();
    onPick(place);
  }

  function show(results) {
    places = results;
    if (!places.length) {
      close();
      onError(`No place found for "${input.value.trim()}". Check the spelling or add a state.`);
      return;
    }
    list.replaceChildren(
      ...places.map((place, i) => {
        const item = document.createElement('li');
        item.id = `${list.id}-${i}`;
        item.setAttribute('role', 'option');
        item.textContent = place.label;
        // mousedown would blur the box before the click arrives
        item.addEventListener('mousedown', (e) => e.preventDefault());
        item.addEventListener('click', () => pick(place));
        return item;
      }),
    );
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    highlight(0);
  }

  async function run() {
    const query = input.value.trim();
    if (query.length < MIN_LENGTH) return;
    lookup = new AbortController();
    const { signal } = lookup;
    try {
      const results = await search(query, signal);
      if (!signal.aborted && document.activeElement === input) show(results);
    } catch (err) {
      if (!signal.aborted) onError(err.message);
    }
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    lookup?.abort();
    close();
    places = [];
    picked = null;
    onClear();
    timer = setTimeout(run, DELAY);
  });
  input.addEventListener('focus', () => {
    if (!picked && places.length) show(places);
    else if (!picked && input.value.trim()) run();
  });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') highlight((active + 1) % places.length);
    else if (e.key === 'ArrowUp') highlight((active - 1 + places.length) % places.length);
    else if (e.key === 'Enter') pick(places[active]);
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
  });
}
