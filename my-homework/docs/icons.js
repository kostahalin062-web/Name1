// Shared, offline SVG line icons.
function icon(key) {
  const paths = {
    plus: 'M5 12h14M12 5v14',
    left: 'm15 6-6 6 6 6',
    right: 'm9 6 6 6-6 6',
    down: 'm6 9 6 6 6-6',
    refresh: 'M20 5v5h-5M4 19v-5h5M20 10a8.3 8.3 0 0 0-15-3M4 14a8.3 8.3 0 0 0 15 3',
    settings:
      'M9.5 3.8 10.3 2h3.4l.8 1.8 2.2 1.3 2-.2 1.8 3-1.2 1.8v4.6l1.2 1.8-1.8 3-2-.2-2.2 1.3-.8 1.8h-3.4l-.8-1.8-2.2-1.3-2 .2-1.8-3 1.2-1.8V9.7L3.5 8l1.8-3 2 .2z M15.4 12a3.4 3.4 0 1 1-6.8 0 3.4 3.4 0 1 1 6.8 0',
    calendar:
      'M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM7 3v4m10-4v4M3 10h18M8 14h.1m4 0h.1m4 0h.1M8 17.5h.1m4 0h.1',
    tasks:
      'M8 5H6q-2 0-2 2v12q0 2 2 2h12q2 0 2-2V7q0-2-2-2h-2M9 3h6q1 0 1 1v2q0 1-1 1H9Q8 7 8 6V4Q8 3 9 3ZM8.5 14l2.4 2.4 4.8-5',
    pin: 'M20 10q0 5-8 12-8-7-8-12a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4.5 21v-1a7.5 5 0 0 1 15 0v1',
    check: 'm5 12 4 4L19 6',
    edit: 'm4 16 12-12q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4',
    bell: 'M9 20q3 4 6 0M12 2v2M5.5 11a6.5 7 0 1 1 13 0q0 3 2 5v1h-17v-1q2-2 2-5',
    mute: 'M3 3l18 18M9 20q3 4 6 0M6 7q-1 2-1 5 0 2-2 4v1h14M10 4a7 7 0 0 1 9 7v2',
    trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
    sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
    moon: 'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
    auto: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 3v18M15 7v10M18 10v4',
  };
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
}
document.querySelectorAll('[data-icon]').forEach((el) => {
  el.innerHTML = icon(el.dataset.icon);
});
