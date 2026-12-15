// Прямоугольник вокруг Ранчо Кордовы, Фолсома и Сакраменто.
const AREA = { south: 38.42, west: -121.58, north: 38.73, east: -121.10 };
const ADDRESS_TYPES = new Set(['street_address', 'premise', 'subpremise', 'route']);

const textOf = (part) => (part && (part.text || String(part))) || '';
const partText = (component) => component?.longText || component?.long_name || '';

function readComponents(list = []) {
  const get = (type) => list.find((c) => c.types?.includes(type));
  const street = [partText(get('street_number')), partText(get('route'))].filter(Boolean).join(' ');
  return {
    street,
    apt: partText(get('subpremise')),
    city: partText(get('locality')) || partText(get('postal_town')),
    zip: partText(get('postal_code')),
  };
}

function loadMaps(key) {
  if (window.google?.maps?.importLibrary) return Promise.resolve(window.google);
  return new Promise((resolve, reject) => {
    const cb = `__maps_${Date.now()}`;
    window[cb] = () => {
      delete window[cb];
      resolve(window.google);
    };
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&loading=async&callback=${cb}`;
    script.async = true;
    script.onerror = () => {
      delete window[cb];
      reject(new Error('maps'));
    };
    document.head.append(script);
  });
}

/** Подсказки улицы. Без ключа или если Google недоступен, поле остаётся обычным. */
export function mountAddress({ input, mapsKey, onPlace }) {
  if (!mapsKey) return;

  const list = document.createElement('ul');
  list.id = 'suggest';
  list.className = 'suggest';
  list.hidden = true;
  list.setAttribute('role', 'listbox');
  input.after(list);
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', list.id);

  let places = null;
  let token = null;
  let bounds = null;
  let items = [];
  let active = -1;
  let seq = 0;
  let timer = 0;

  const hide = () => {
    list.hidden = true;
    list.replaceChildren();
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  };

  const mark = () => {
    [...list.querySelectorAll('[role="option"]')].forEach((btn, i) => {
      const on = i === active;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) input.setAttribute('aria-activedescendant', btn.id);
    });
  };

  const render = () => {
    list.replaceChildren();
    if (!items.length) return hide();
    items.forEach((prediction, i) => {
      const item = document.createElement('li');
      item.setAttribute('role', 'presentation');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `suggest-${i}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', 'false');
      const main = document.createElement('strong');
      main.textContent = textOf(prediction.mainText) || textOf(prediction.text);
      const sub = document.createElement('span');
      sub.textContent = textOf(prediction.secondaryText);
      btn.append(main, sub);
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', () => choose(i));
      item.append(btn);
      list.append(item);
    });
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };

  async function suggest(query) {
    if (!places || query.length < 3) return hide();
    const id = ++seq;
    try {
      const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: query,
        sessionToken: token,
        includedRegionCodes: ['us'],
        locationRestriction: bounds,
        language: 'en',
        region: 'us',
      });
      if (id !== seq) return;
      items = (suggestions || [])
        .map((s) => s.placePrediction)
        .filter((p) => p && (!p.types?.length || p.types.some((t) => ADDRESS_TYPES.has(t))))
        .slice(0, 5);
      active = -1;
      render();
    } catch (e) {
      if (id === seq) hide();
      console.error(e);
    }
  }

  async function choose(i) {
    const prediction = items[i];
    hide();
    if (!prediction) return;
    try {
      const place = prediction.toPlace();
      await place.fetchFields({ fields: ['addressComponents'] });
      token = new places.AutocompleteSessionToken();
      onPlace(readComponents(place.addressComponents || []));
    } catch (e) {
      console.error(e);
    }
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => suggest(input.value.trim()), 250);
  });
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      active = (active + step + items.length) % items.length;
      mark();
    } else if (e.key === 'Enter' && active >= 0) {
      e.preventDefault();
      choose(active);
    } else if (e.key === 'Escape') {
      hide();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (e.target === input || list.contains(e.target)) return;
    hide();
  });

  loadMaps(mapsKey).then(async (google) => {
    places = await google.maps.importLibrary('places');
    const { LatLngBounds } = await google.maps.importLibrary('core');
    bounds = new LatLngBounds(
      { lat: AREA.south, lng: AREA.west },
      { lat: AREA.north, lng: AREA.east },
    );
    token = new places.AutocompleteSessionToken();
    input.autocomplete = 'off';
  }).catch(() => {});
}
