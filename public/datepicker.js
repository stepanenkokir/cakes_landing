const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const WEEKDAYS_LONG = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
const WEEKDAYS_TITLE = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_IN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];

const parse = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
};

const isoOf = ({ y, m, d }) =>
  `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

const mondayIndex = (y, m, d) => (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;

const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

function addMonth({ y, m }, delta) {
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: 1 };
}

function addDays(value, n) {
  const { y, m, d } = parse(value);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function title(value) {
  const { y, m, d } = parse(value);
  const wd = WEEKDAYS_TITLE[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd}, ${d} ${MONTHS_IN[m - 1]}`;
}

export function mountDatepicker({ button, input, min, max, today, onChange }) {
  const label = button.querySelector('span');
  const backdrop = document.createElement('div');
  backdrop.className = 'cal-backdrop';
  backdrop.hidden = true;
  const pop = document.createElement('div');
  pop.id = 'calendar';
  pop.className = 'cal';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-modal', 'true');
  pop.setAttribute('aria-label', 'Дата доставки');
  button.after(backdrop, pop);

  let view = parse(input.value || min);
  let focusIso = input.value || min;

  const paint = () => {
    label.textContent = input.value ? title(input.value) : 'Выберите дату';
  };

  const close = (focusBack = true) => {
    pop.hidden = true;
    backdrop.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (focusBack) button.focus();
  };

  const open = () => {
    const current = input.value >= min && input.value <= max ? input.value : min;
    view = parse(current);
    focusIso = current;
    pop.hidden = false;
    backdrop.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    render();
    pop.querySelector(`[data-date="${focusIso}"]`)?.focus();
  };

  const choose = (value) => {
    input.value = value;
    paint();
    onChange?.();
    close();
  };

  const navBtn = (className, text, disabled, onClick) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cal-nav ${className}`;
    btn.textContent = text;
    btn.setAttribute('aria-label', className === 'cal-prev' ? 'Предыдущий месяц' : 'Следующий месяц');
    btn.disabled = disabled;
    btn.addEventListener('click', onClick);
    return btn;
  };

  const render = () => {
    const { y, m } = view;
    const first = mondayIndex(y, m, 1);
    const count = daysIn(y, m);
    const cells = [];
    for (let i = 0; i < first; i++) cells.push('');
    for (let d = 1; d <= count; d++) cells.push(isoOf({ y, m, d }));
    while (cells.length % 7) cells.push('');

    const monthStart = isoOf({ y, m, d: 1 });
    const monthEnd = isoOf({ y, m, d: count });
    pop.replaceChildren();

    const head = document.createElement('div');
    head.className = 'cal-head';
    const titleEl = document.createElement('div');
    titleEl.className = 'cal-title';
    titleEl.id = 'cal-title';
    titleEl.textContent = `${MONTHS[m - 1]} ${y}`;
    const shift = (delta) => {
      view = addMonth(view, delta);
      render();
      pop.querySelector(delta < 0 ? '.cal-prev' : '.cal-next')?.focus();
    };
    head.append(
      navBtn('cal-prev', '‹', monthStart <= min, () => shift(-1)),
      titleEl,
      navBtn('cal-next', '›', monthEnd >= max, () => shift(1)),
    );

    const grid = document.createElement('div');
    grid.className = 'cal-grid';
    grid.setAttribute('role', 'grid');
    grid.setAttribute('aria-labelledby', 'cal-title');

    const week = document.createElement('div');
    week.className = 'cal-week';
    week.setAttribute('role', 'row');
    for (const name of WEEKDAYS) {
      const cell = document.createElement('span');
      cell.setAttribute('role', 'columnheader');
      cell.textContent = name;
      week.append(cell);
    }
    grid.append(week);

    for (let i = 0; i < cells.length; i += 7) {
      const row = document.createElement('div');
      row.className = 'cal-row';
      row.setAttribute('role', 'row');
      for (const date of cells.slice(i, i + 7)) {
        const cell = document.createElement('span');
        cell.setAttribute('role', 'gridcell');
        if (date) {
          const enabled = date >= min && date <= max;
          const day = document.createElement('button');
          day.type = 'button';
          day.className = 'cal-day';
          day.dataset.date = date;
          day.textContent = String(Number(date.slice(8)));
          day.disabled = !enabled;
          day.tabIndex = date === focusIso ? 0 : -1;
          if (date === input.value) day.setAttribute('aria-selected', 'true');
          if (date === today) day.classList.add('is-today');
          const parts = parse(date);
          day.setAttribute('aria-label', `${parts.d} ${MONTHS_IN[parts.m - 1]}, ${WEEKDAYS_LONG[mondayIndex(parts.y, parts.m, parts.d)]}`);
          day.addEventListener('click', () => choose(date));
          day.addEventListener('keydown', onDayKey);
          cell.append(day);
        }
        row.append(cell);
      }
      grid.append(row);
    }
    pop.append(head, grid);
  };

  const moveFocus = (next) => {
    focusIso = next;
    view = parse(next);
    render();
    pop.querySelector(`[data-date="${next}"]`)?.focus();
  };

  function onDayKey(e) {
    const shift = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!shift) {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
      return;
    }
    e.preventDefault();
    let next = addDays(e.currentTarget.dataset.date, shift);
    if (next < min) next = min;
    if (next > max) next = max;
    if (next !== e.currentTarget.dataset.date) moveFocus(next);
  }

  pop.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const items = [...pop.querySelectorAll('button:not(:disabled)')];
    if (!items.length) return;
    const first = items[0];
    const last = items.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  button.addEventListener('click', () => (pop.hidden ? open() : close(false)));
  button.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && pop.hidden) {
      e.preventDefault();
      open();
    }
  });
  backdrop.addEventListener('click', () => close(false));
  document.addEventListener('pointerdown', (e) => {
    if (pop.hidden || pop.contains(e.target) || button.contains(e.target)) return;
    close(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !pop.hidden) {
      e.preventDefault();
      close();
    }
  });

  paint();
  return { paint };
}
