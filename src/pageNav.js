const UI_OPEN_KEY = 'polyrig-ui-open';

const SCROLLABLE_UI =
  '.polyrig-pane-scroll, .polyrig-pane-host > .tp-rotv, .tp-txtv_i, .tp-coltxtv_t';

/** Kill document rubber-banding on mobile; keep vertical scroll inside the panel. */
export function lockPageScroll() {
  document.documentElement.classList.add('is-scroll-locked');
  document.addEventListener(
    'touchmove',
    (event) => {
      if (event.target instanceof Element && event.target.closest(SCROLLABLE_UI)) return;
      event.preventDefault();
    },
    { passive: false },
  );
}

/** Moves the page tabs into the panel; switching pages keeps the panel open on arrival. */
export function mountPageNav(container) {
  const nav = document.getElementById('page-nav');
  if (!nav) return;
  container.appendChild(nav);
  nav.addEventListener('click', (event) => {
    if (!event.target.closest('a')) return;
    try {
      sessionStorage.setItem(UI_OPEN_KEY, '1');
    } catch {
      // Storage can be blocked (e.g. sandboxed iframes); the panel just starts hidden.
    }
  });
}

export function consumeUiOpenFlag() {
  try {
    const open = sessionStorage.getItem(UI_OPEN_KEY) === '1';
    sessionStorage.removeItem(UI_OPEN_KEY);
    return open;
  } catch {
    return false;
  }
}
