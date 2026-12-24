'use strict';
// Eigene gezeichnete Symbole statt der Emoji-Schrift von Windows: Reaktionen, Auswahl im Chat, Raum- und Statussymbole.
// Uebertragen wird weiter das Unicode-Zeichen (so verstehen es auch aeltere Fassungen und der Server); gezeichnet wird
// hier ein SVG im 36er Raster. Ein Zeichen ohne eigenes Symbol bleibt Text.
const SYMBOLS = (() => {
  const Y = '#ffcc4d', YS = '#ee9f24', D = '#5a3a12', R = '#e5484d', B = '#5dadec', W = '#ffffff', G = '#8a93a3', K = '#2b3038';
  const line = (d, w = 2.4, c = D) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const flip = s => `<g transform="matrix(-1 0 0 1 36 0)">${s}</g>`;
  const both = s => s + flip(s);
  // ---- Gesichter: Grundform und Bausteine ----
  const face = (parts, fill = Y, shade = YS) => `<circle cx="18" cy="18" r="16" fill="${fill}"/><path d="M34 18a16 16 0 0 1-32 0c1.5 7 8 11.5 16 11.5S32.5 25 34 18z" fill="${shade}" opacity=".45"/>` + parts;
  const eye = (x, y = 14.5) => `<ellipse cx="${x}" cy="${y}" rx="2.3" ry="3.1" fill="${D}"/>`;
  const eyes = eye(12) + eye(24);
  const arcUp = x => line(`M${x - 3.7} 16.2q3.7-5 7.4 0`), arcDown = x => line(`M${x - 3.7} 13.6q3.7 4.4 7.4 0`);
  const happy = arcUp(12) + arcUp(24), shut = arcDown(12) + arcDown(24);
  const smile = line('M10.5 21.5q7.5 7 15 0'), small = line('M12.5 23q5.5 4 11 0'), flat = line('M12 24.5h12'), frown = line('M11.5 26.5q6.5-6 13 0');
  const grin = `<path d="M8.5 19.5h19a9.5 9.5 0 0 1-19 0z" fill="${D}"/><path d="M11 19.5h14v2.8H11z" fill="${W}"/><path d="M13 26.6a6 6 0 0 1 10 0 9 9 0 0 1-10 0z" fill="#e8596e"/>`;
  const open = (ry = 5.2) => `<ellipse cx="18" cy="25" rx="4.2" ry="${ry}" fill="${D}"/>`;
  const joy = both(`<path d="M2.3 17.6c1.8-3.9 5.6-5.1 8.1-3.6-.5 3.9-4.1 6.6-8.1 3.6z" fill="${B}"/>`);
  const cheeks = both(`<ellipse cx="8.5" cy="21.5" rx="3" ry="2" fill="#ff7b7b" opacity=".55"/>`);
  const HEART = 'M18 31.5C7 23.5 3 17.5 3 12.2 3 8 6.2 5 10 5c3 0 5.6 1.7 8 5 2.4-3.3 5-5 8-5 3.8 0 7 3 7 7.2 0 5.3-4 11.3-15 19.3z';
  const heart = (c, t = '') => `<path d="${HEART}" fill="${c}"${t ? ` transform="${t}"` : ''}/>`;
  const mini = (x, y, s, c = R) => heart(c, `translate(${x} ${y}) scale(${s}) translate(-18 -18)`);
  const drop = (x, y, s = 1) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-4.5c2.2 3 3.3 4.8 3.3 6.3a3.3 3.3 0 0 1-6.6 0c0-1.5 1.1-3.3 3.3-6.3z" fill="${B}"/>`;
  const zzz = (x, y, c = B) => `<path d="M${x} ${y}h5l-5 6h5M${x + 7} ${y - 6}h3.6l-3.6 4.4h3.6" fill="none" stroke="${c}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  // ---- Haende ----
  const hand = t => `<g transform="${t}" fill="${Y}"><rect x="-6.6" y="-12" width="3" height="12" rx="1.5"/><rect x="-3.3" y="-14.2" width="3" height="14" rx="1.5"/><rect x="0" y="-13.7" width="3" height="14" rx="1.5"/><rect x="3.3" y="-11.5" width="3" height="12" rx="1.5"/><rect x="-6.6" y="-5.5" width="12.9" height="13.5" rx="5"/><rect x="5.2" y="-4.5" width="3.2" height="9.5" rx="1.6" transform="rotate(-32 6.8 3)"/><path d="M-3.5 2.5q3.5 2 7 0" fill="none" stroke="${YS}" stroke-width="1.2" stroke-linecap="round"/></g>`;
  const thumb = `<rect x="4" y="15" width="7.5" height="18" rx="2" fill="#4a90d9"/><path d="M13.5 16.2c2.8-2.2 5-5.8 5-9.8 0-2.1 1.3-3.2 2.9-3.2 2.1 0 3.3 1.7 3.3 4.3 0 2.6-.8 5.7-1.5 8.5h4.3a3 3 0 0 1 .7 5.9 3 3 0 0 1-.9 5.3 2.8 2.8 0 0 1-1.5 4.4c-.3 1.5-1.6 2.4-3.3 2.4h-9z" fill="${Y}"/>${line('M20.5 22.2h7.2M20.5 27.5h6.3', 1.5, YS)}`;
  const sparks = c => line('M18 2.5v3.5M8 6l2 2.8M28 6l-2 2.8', 1.8, c);
  const star4 = (x, y, r, c = Y) => `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}z" fill="${c}"/>`;

  const S = {
    // Gesichter
    '😀': face(eyes + grin), '😁': face(happy + grin), '😂': face(happy + grin + joy),
    '🤣': `<g transform="rotate(-24 18 18)">${face(happy + grin + joy)}</g>`,
    '😊': face(happy + smile + cheeks), '🙂': face(eyes + small), '🙃': `<g transform="rotate(180 18 18)">${face(eyes + small)}</g>`,
    '😉': face(eye(12) + arcUp(24) + smile),
    '😍': face(mini(11.5, 14.5, .36) + mini(24.5, 14.5, .36) + `<path d="M10 21h16a8 8 0 0 1-16 0z" fill="${D}"/>`),
    '😘': face(eye(12) + arcUp(24) + line('M16.5 21.5c2.8.6 2.8 2.8 0 3.3 2.8.5 2.8 2.8 0 3.3', 2) + mini(27.5, 25, .28)),
    '😎': face(`<path d="M3.5 11.5h29v2.5c0 3.3-2.1 5.5-5.2 5.5h-2.1c-2.6 0-4.4-1.6-5-4.3h-4.4c-.6 2.7-2.4 4.3-5 4.3H8.7c-3.1 0-5.2-2.2-5.2-5.5z" fill="${K}"/>` + smile),
    '🤔': face(eyes + line('M20.5 9.5q3.5-2.3 6.5-.5', 2) + line('M13 24.5q4.5-1.5 8.5.3', 2.2) + `<path d="M7 35c-1.5-4.5.5-7.5 3.8-8.2l6.5-1.5c2.1-.5 2.8 2.2 1 3l-3.3 1.5h5.5c2 0 2 4.2-1 4.2l-6 1.2z" fill="${YS}"/>`),
    '😐': face(eyes + flat), '😮': face(eyes + line('M9.5 8.5q2.5-1.8 5 0M21.5 8.5q2.5-1.8 5 0', 1.8) + open()),
    '😴': face(shut + open(3.6) + zzz(24, 3)),
    '😢': face(eyes + frown + drop(10.5, 22.5, 1.1)),
    '😭': face(shut + `<path d="M8.5 16h5v13.5a2.5 2.5 0 0 1-5 0zM22.5 16h5v13.5a2.5 2.5 0 0 1-5 0z" fill="${B}"/><ellipse cx="18" cy="26" rx="4.5" ry="5.5" fill="${D}"/>`),
    '😡': face(eye(12, 16) + eye(24, 16) + line('M7.5 10.5l7.5 3M28.5 10.5 21 13.5', 2.4, '#5c1418') + line('M11.5 27q6.5-5.5 13 0', 2.4, '#5c1418'), '#ec5b57', '#b5302f'),
    '🥳': face(happy + smile) + `<path d="M4 13.5 13.5 1l7 9.5z" fill="#aa8ed6"/><path d="M8.8 7.3l5.2 5.8M11.3 4l6.2 7" stroke="${Y}" stroke-width="1.6"/><circle cx="13.5" cy="1.5" r="1.8" fill="${R}"/><circle cx="30" cy="6" r="1.5" fill="${B}"/><circle cx="33" cy="12" r="1.2" fill="#78b159"/><path d="M27 2.5l1.5 2.5" stroke="${R}" stroke-width="1.6" stroke-linecap="round"/>`,
    '🤯': `<path d="M18 1l2.5 5 4.5-3.5-.5 5.5 5.5-1-2.8 4.8 5.3 1.2-13.5 3L4.5 13l5.3-1.2L7 7l5.5 1L12 2.5 16.5 6z" fill="#f4900c"/><path d="M2.5 20a15.5 15.5 0 0 0 31 0c0-2.5-.6-4.8-1.6-6.8H4.1c-1 2-1.6 4.3-1.6 6.8z" fill="${Y}"/><circle cx="12" cy="19" r="3.3" fill="${W}"/><circle cx="24" cy="19" r="3.3" fill="${W}"/><circle cx="12" cy="19" r="1.5" fill="${D}"/><circle cx="24" cy="19" r="1.5" fill="${D}"/><ellipse cx="18" cy="28.5" rx="3.8" ry="4.5" fill="${D}"/>`,
    '😇': face(happy + smile) + `<ellipse cx="18" cy="3.5" rx="9.5" ry="2.8" fill="none" stroke="${B}" stroke-width="2.2"/>`,
    '😅': face(happy + grin) + drop(29.5, 7.5, 1.3),
    '🫡': face(eyes + small) + `<path d="M15.5 10 30.5 3.2c2.3-1 4.2 2.1 2 3.5L19 14.2c-2.8 1.5-6-2.7-3.5-4.2z" fill="${YS}"/>`,
    '🫠': `<path d="M2 18a16 16 0 0 1 32 0c0 3.8-.9 6.8-1.9 9.3-.8 2-.3 3.3 1.4 4.2 1.3.7.8 2.5-.6 2.5H3.1c-1.5 0-1.9-1.8-.6-2.5 1.7-.9 2.2-2.2 1.4-4.2C2.9 24.8 2 21.8 2 18z" fill="${Y}"/><ellipse cx="11.5" cy="15" rx="2.2" ry="3" fill="${D}" transform="rotate(-10 11.5 15)"/><ellipse cx="23.5" cy="16.5" rx="2.2" ry="3" fill="${D}" transform="rotate(8 23.5 16.5)"/>${line('M10.5 23.5q3.5 4.5 7.5 2t7.5.5')}`,
    // Haende
    '👍': thumb, '👎': `<g transform="matrix(1 0 0 -1 0 36)">${thumb}</g>`,
    '👏': hand('translate(13.5 22) rotate(18)') + hand('translate(22.5 22) rotate(-18) scale(-1 1)') + sparks(YS),
    '🙌': hand('translate(10 23) rotate(-12)') + hand('translate(26 23) rotate(12) scale(-1 1)') + sparks(B),
    '🙏': `<path d="M17.3 3.5c-2.3 0-3.3 1.5-3.3 3.5v11l-5 6.5 5.5 7 3.5-4.5z" fill="${Y}"/><path d="M18.7 3.5c2.3 0 3.3 1.5 3.3 3.5v11l5 6.5-5.5 7-3.5-4.5z" fill="${YS}"/><path d="M3.5 27.5 9 24.5l5.5 7L10 35zM32.5 27.5 27 24.5l-5.5 7L26 35z" fill="#4a90d9"/>`,
    '💪': `<path d="M7.5 31c-2.5-6.5-.8-12.5 3.5-16.5L10 8c-.3-2.3 1.5-4 3.8-4h3.4c1.8 0 2.8 1.2 2.8 2.8v4.4c0 1.3-1 2.3-2.3 2.3h-1.9l.7 5c3.3-2.6 8-3 11.3-.2 4.2 3.5 3.7 10-1.2 12.7-5.5 3-14.3 2.7-19.1 0z" fill="${Y}"/>${line('M17.5 23.5c1.8-2.5 5-3.3 7.5-2', 1.6, YS)}`,
    '🤝': `<path d="M1 12h8v13H1zM27 12h8v13h-8z" fill="#4a90d9"/><path d="M9 13.5l6-1.5 5 2 2.5 2.5-3.5 3.5 6 4.5-2.5 3-3-1.5-1.5 2.5-3-1-2 2-4-3.5z" fill="${Y}"/><path d="M27 13.5 21 12l-5.5 4.5 2 2.5 4.5-2 6.5 6.5L27 25z" fill="${YS}"/>`,
    // Zeichen
    '🔥': `<path d="M18 34c-7 0-11-4.5-11-10.5 0-4 2-6.5 4-9 .5 2 1.5 3.2 3 4C14 12 15 6.5 20 2c0 4 2 6.5 4.5 9.5s4.5 6.5 4.5 11.5c0 6.5-4 11-11 11z" fill="#f4900c"/><path d="M18 34c-3.5 0-6-2.3-6-5.8 0-3 2-5 3.5-7.2.5 1.8 1.2 2.6 2.5 3 .2-2.5 1-4.5 2.5-6 .5 3 3.5 5.5 3.5 10.2 0 3.5-2.5 5.8-6 5.8z" fill="${Y}"/>`,
    '✨': star4(14, 16, 10) + star4(28, 9, 5.5) + star4(27, 28, 4.5, '#ffe08a'),
    '🎉': `<path d="M3 33 11 11l14 14z" fill="#f4900c"/><path d="M5.8 25.3l5 5M8.3 18.5l9.2 9.2" stroke="#ffe08a" stroke-width="1.8"/><ellipse cx="18" cy="18" rx="9.9" ry="2.6" transform="rotate(45 18 18)" fill="#c1694f"/>${line('M20 14c1-4 4-6 8-5M24 20c3-1.5 6-.5 8 2', 1.8, B)}<circle cx="16" cy="6" r="1.7" fill="${R}"/><circle cx="29" cy="15" r="1.7" fill="#78b159"/><circle cx="24" cy="4" r="1.4" fill="#aa8ed6"/><path d="M30 26l2 2M12 2.5l1 2.5" stroke="${Y}" stroke-width="1.8" stroke-linecap="round"/>`,
    '💯': `<g transform="skewX(-12) translate(5 0)">${line('M5 8.5l3.5-2.5v15.5', 3.2, R)}<ellipse cx="17" cy="14" rx="3.9" ry="7.6" fill="none" stroke="${R}" stroke-width="3"/><ellipse cx="28" cy="14" rx="3.9" ry="7.6" fill="none" stroke="${R}" stroke-width="3"/></g>` + line('M6 27.5h24M9 32h18', 2.2, R),
    '❤': heart(R), '🧡': heart('#f4900c'), '💛': heart('#fdcb58'), '💚': heart('#78b159'), '💙': heart(B), '💜': heart('#aa8ed6'), '🖤': heart('#6b7380'),
    '💔': heart(R) + line('M18 10l-3.5 6 5.5 3-4 5.5 2.5 4', 2, '#7a1f23'),
    '⭐': `<path d="M18 2.5l4.7 9.6 10.6 1.5-7.7 7.5 1.8 10.5L18 26.7l-9.4 4.9 1.8-10.5-7.7-7.5 10.6-1.5z" fill="${Y}"/>`,
    '⚡': `<path d="M21.5 2 7 20.5h8L11.5 34 28 15.5h-8.5z" fill="${Y}"/>`,
    '☕': `<path d="M5.5 14h21v8.5a9 9 0 0 1-9 9h-3a9 9 0 0 1-9-9z" fill="#e9ecf1"/><path d="M26.5 16.5h2a4 4 0 0 1 0 8h-2.5" fill="none" stroke="#e9ecf1" stroke-width="2.4"/><ellipse cx="16" cy="14.5" rx="9" ry="2" fill="#7a4a21"/>${line('M12 9c-1.5-2 1.5-3 0-5.5M18 9c-1.5-2 1.5-3 0-5.5', 1.8, G)}`,
    '🍕': `<path d="M3 9.5C12.5 4.8 23.5 4.8 33 9.5L18 34.5z" fill="#f6c453"/><path d="M3 9.5C12.5 4.8 23.5 4.8 33 9.5l-1.7 3C22.8 8.5 13.2 8.5 4.7 12.5z" fill="#c98b3a"/><circle cx="14" cy="15.5" r="2.6" fill="${R}"/><circle cx="21.5" cy="18" r="2.4" fill="${R}"/><circle cx="17.5" cy="25" r="2.2" fill="${R}"/><circle cx="24.5" cy="12.5" r="1.5" fill="#78b159"/>`,
    '🍺': `<path d="M7 12h17v17.5a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3z" fill="#ffb02e"/><path d="M24 15.5h3a4.5 4.5 0 0 1 0 9h-3" fill="none" stroke="#e9ecf1" stroke-width="2.6"/><path d="M5.5 10.5a3.5 3.5 0 0 1 4-4.5 4.5 4.5 0 0 1 8-1 4 4 0 0 1 7 2.5 3 3 0 0 1 0 6H9a3.5 3.5 0 0 1-3.5-3z" fill="${W}"/><path d="M11.5 17v11M15.5 17v11M19.5 17v11" stroke="#f08a1c" stroke-width="1.8" stroke-linecap="round"/>`,
    '🎮': `<path d="M9.5 9h17c4.5 0 7.5 4.5 8 11 .4 5-1 8.5-4 8.5-2.5 0-3.8-2-5.5-5.5h-14C9.3 26.5 8 28.5 5.5 28.5c-3 0-4.4-3.5-4-8.5C2 13.5 5 9 9.5 9z" fill="#4b5565"/><path d="M8.5 15.5h2.5V13h2.5v2.5H16V18h-2.5v2.5H11V18H8.5z" fill="#e9ecf1"/><circle cx="24" cy="18.5" r="1.8" fill="${B}"/><circle cx="28" cy="15" r="1.8" fill="${R}"/><circle cx="24" cy="12.5" r="1.8" fill="${Y}"/>`,
    '🕹': `<path d="M4 25h28v5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#4b5565"/><path d="M16.5 12h3v13h-3z" fill="${G}"/><circle cx="18" cy="8" r="5.5" fill="${R}"/><circle cx="16.2" cy="6.2" r="1.5" fill="#ff9c9c"/><rect x="24" y="21.5" width="5" height="3.5" rx="1" fill="${Y}"/>`,
    '🏆': `<path d="M10 3h16v9c0 5-3.5 9-8 9s-8-4-8-9z" fill="${Y}"/><path d="M10 6H4.5c0 5 2 8 6 8.5M26 6h5.5c0 5-2 8-6 8.5" fill="none" stroke="${YS}" stroke-width="2.4"/><path d="M15.5 20.5h5V26h-5z" fill="${YS}"/><path d="M10.5 26h15v3.5h-15z" fill="${Y}"/><path d="M8 29.5h20V33H8z" fill="#7a4a21"/><path d="M13.5 6v6" stroke="${W}" stroke-width="1.8" stroke-linecap="round" opacity=".7"/>`,
    '🎯': `<circle cx="18" cy="18" r="16" fill="${R}"/><circle cx="18" cy="18" r="11.5" fill="${W}"/><circle cx="18" cy="18" r="7" fill="${R}"/><circle cx="18" cy="18" r="2.8" fill="${W}"/>`,
    '🎧': `<path d="M5 22v-4a13 13 0 0 1 26 0v4" fill="none" stroke="#4b5565" stroke-width="3"/><rect x="2.5" y="19.5" width="8" height="12.5" rx="3.5" fill="${B}"/><rect x="25.5" y="19.5" width="8" height="12.5" rx="3.5" fill="${B}"/>`,
    '🎤': `<g transform="rotate(40 18 18)"><rect x="12.5" y="1.5" width="11" height="15.5" rx="5.5" fill="${G}"/><path d="M12.5 8h11M12.5 11.5h11" stroke="#5d6675" stroke-width="1.4"/><path d="M14.5 17h7l-1.5 17h-4z" fill="#5d6675"/></g>`,
    '🎬': `<path d="M3 15h30v15a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z" fill="#4b5565"/><path d="M2.5 10.2 31 3.5l1.2 4.8L3.7 15z" fill="#4b5565"/><path d="M7 9.2l3.5 4.2 4.3-1-3.5-4.2zM15.5 7.2l3.5 4.2 4.3-1-3.5-4.2zM24 5.2l3.5 4.2 4.3-1L30.6 3.6z" fill="#e9ecf1"/><path d="M7 21h22M7 26h14" stroke="#8a93a3" stroke-width="1.8" stroke-linecap="round"/>`,
    '📸': `<path d="M4 10h6l2.5-4h11L26 10h6a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V12a2 2 0 0 1 2-2z" fill="#4b5565"/><circle cx="18" cy="19.5" r="7.5" fill="#e9ecf1"/><circle cx="18" cy="19.5" r="5" fill="${K}"/><circle cx="16.2" cy="17.7" r="1.5" fill="${B}"/>${star4(29.5, 5.5, 4.5)}`,
    '🚀': `<g transform="rotate(45 18 18)"><path d="M18 1c5 4 7 9.5 7 15v9H11v-9c0-5.5 2-11 7-15z" fill="#e9ecf1"/><path d="M11 17l-5.5 6.5V28l5.5-3zM25 17l5.5 6.5V28L25 25z" fill="${R}"/><circle cx="18" cy="13" r="3.3" fill="${B}"/><path d="M14 25h8l-4 10z" fill="#f4900c"/><path d="M18 1c2.2 1.8 3.8 3.8 5 6H13c1.2-2.2 2.8-4.2 5-6z" fill="${R}"/></g>`,
    '🚗': `<path d="M3 20c0-2 1-3.5 3-4l3.5-6.5C10.3 8 11.5 7 13.5 7h9c2 0 3.2 1 4 2.5L30 16c2 .5 3 2 3 4v6a1.5 1.5 0 0 1-1.5 1.5h-27A1.5 1.5 0 0 1 3 26z" fill="${R}"/><path d="M10 15.5 12.5 10.5h11L26 15.5z" fill="#bfe3ff"/><circle cx="10" cy="27" r="3.8" fill="${K}"/><circle cx="26" cy="27" r="3.8" fill="${K}"/><circle cx="10" cy="27" r="1.5" fill="${G}"/><circle cx="26" cy="27" r="1.5" fill="${G}"/><rect x="4.5" y="19" width="4" height="2.5" rx="1" fill="${Y}"/><rect x="27.5" y="19" width="4" height="2.5" rx="1" fill="${Y}"/>`,
    '💀': `<path d="M18 2.5c8 0 14 5.5 14 13 0 4-1.8 7-4.5 9v5.5a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3v-5.5C5.8 22.5 4 19.5 4 15.5c0-7.5 6-13 14-13z" fill="#e9ecf1"/><ellipse cx="12" cy="17" rx="3.8" ry="4.5" fill="${K}"/><ellipse cx="24" cy="17" rx="3.8" ry="4.5" fill="${K}"/><path d="M18 21l2 4h-4z" fill="${K}"/><path d="M13.5 28v5M18 28v5M22.5 28v5" stroke="${G}" stroke-width="1.5"/>`,
    '👻': `<path d="M18 2.5c7 0 12 5 12 12.5v17.5l-4-3.5-4 3.5-4-3.5-4 3.5-4-3.5-4 3.5V15c0-7.5 5-12.5 12-12.5z" fill="#e9ecf1"/><ellipse cx="13" cy="14" rx="2.3" ry="3.3" fill="${K}"/><ellipse cx="23" cy="14" rx="2.3" ry="3.3" fill="${K}"/><ellipse cx="18" cy="21.5" rx="3" ry="3.8" fill="${K}"/>`,
    '🤖': `<path d="M17 2.5h2v5h-2z" fill="${G}"/><circle cx="18" cy="3" r="2.2" fill="${R}"/><rect x="5" y="7.5" width="26" height="23" rx="5" fill="#8fa3b8"/><rect x="1.5" y="15" width="3.5" height="8" rx="1.5" fill="#6b7d91"/><rect x="31" y="15" width="3.5" height="8" rx="1.5" fill="#6b7d91"/><circle cx="12.5" cy="16.5" r="3.8" fill="${W}"/><circle cx="23.5" cy="16.5" r="3.8" fill="${W}"/><circle cx="12.5" cy="16.5" r="1.8" fill="${B}"/><circle cx="23.5" cy="16.5" r="1.8" fill="${B}"/><rect x="11" y="23.5" width="14" height="3.8" rx="1.5" fill="${K}"/><path d="M14.5 23.5v3.8M18 23.5v3.8M21.5 23.5v3.8" stroke="#8fa3b8" stroke-width="1.2"/>`,
    '🐱': `<path d="M4 4l9.5 5.5h9L32 4l-1 13c1 9-5 15-13 15S4 26 5 17z" fill="#f6b04a"/><path d="M6.5 7.5l4.5 2.8-4 3.5zM29.5 7.5 25 10.3l4 3.5z" fill="#ff9c9c"/><ellipse cx="12.5" cy="18" rx="2" ry="3" fill="${K}"/><ellipse cx="23.5" cy="18" rx="2" ry="3" fill="${K}"/><path d="M16.3 22.5h3.4L18 24.5z" fill="#e8596e"/>${line('M18 24.5c-1 2-3 2.3-4.5 1.3M18 24.5c1 2 3 2.3 4.5 1.3', 1.5, K)}${line('M1.5 21l6.5 1M1.5 25.5l6.5-1M34.5 21 28 22M34.5 25.5 28 24.5', 1.1, K)}`,
    '🐶': `<path d="M18 4c8 0 13 5.5 13 13.5S26 32.5 18 32.5 5 25.5 5 17.5 10 4 18 4z" fill="#d99e64"/><path d="M8.5 5.5C4 5 1.5 9 2 14c.5 4.5 2.5 7 5 6.5 2-4.5 2.5-10 1.5-15zM27.5 5.5c4.5-.5 7 3.5 6.5 8.5-.5 4.5-2.5 7-5 6.5-2-4.5-2.5-10-1.5-15z" fill="#8a5a2b"/><ellipse cx="18" cy="24.5" rx="6.5" ry="5.5" fill="#f3dcc0"/><ellipse cx="12.5" cy="15.5" rx="2" ry="2.6" fill="${K}"/><ellipse cx="23.5" cy="15.5" rx="2" ry="2.6" fill="${K}"/><ellipse cx="18" cy="21.5" rx="2.6" ry="1.9" fill="${K}"/>${line('M18 23.5v2c-1 1.8-3 2-4.3.8M18 25.5c1 1.8 3 2 4.3.8', 1.4, K)}`,
    '🦊': `<path d="M3 3l11 6h8l11-6-2 14c-1 9-6 15.5-13 15.5S6 26 5 17z" fill="#f4900c"/><path d="M5.5 6.5 11 9.8 7 13zM30.5 6.5 25 9.8l4 3.2z" fill="${K}"/><path d="M5.3 19c4 0 7.7 3 12.7 9.5C23 22 26.7 19 30.7 19c-1.5 8-6 13.5-12.7 13.5S6.8 27 5.3 19z" fill="${W}"/><ellipse cx="12" cy="16.5" rx="1.8" ry="2.6" fill="${K}"/><ellipse cx="24" cy="16.5" rx="1.8" ry="2.6" fill="${K}"/><ellipse cx="18" cy="27.5" rx="2.4" ry="1.8" fill="${K}"/>`,
    '🌙': `<path d="M24.5 3.5a15 15 0 1 0 8.5 21.5A12.5 12.5 0 0 1 24.5 3.5z" fill="#ffd983"/>`,
    '☀': `<circle cx="18" cy="18" r="8" fill="${Y}"/>${line('M18 2v4.5M18 29.5V34M2 18h4.5M29.5 18H34M6.7 6.7l3.2 3.2M26.1 26.1l3.2 3.2M6.7 29.3l3.2-3.2M26.1 9.9l3.2-3.2', 2.6, '#ffac33')}`,
    '🌈': `<path d="M3 28a15 15 0 0 1 30 0" fill="none" stroke="${R}" stroke-width="3.2"/><path d="M6.2 28a11.8 11.8 0 0 1 23.6 0" fill="none" stroke="#f4900c" stroke-width="3.2"/><path d="M9.4 28a8.6 8.6 0 0 1 17.2 0" fill="none" stroke="${Y}" stroke-width="3.2"/><path d="M12.6 28a5.4 5.4 0 0 1 10.8 0" fill="none" stroke="#78b159" stroke-width="3.2"/><path d="M15.7 28a2.3 2.3 0 0 1 4.6 0" fill="none" stroke="${B}" stroke-width="3"/>`,
    '✅': `<rect x="2.5" y="2.5" width="31" height="31" rx="7" fill="#57a85a"/>${line('M10 18.5l5.5 5.5L26.5 12', 3.6, W)}`,
    '❌': line('M7 7l22 22M29 7 7 29', 5, R),
    '❓': line('M11.5 11.5c0-4.2 2.8-7 6.8-7s6.7 2.6 6.7 6.3c0 2.9-1.6 4.5-3.6 6-1.8 1.4-2.9 2.5-2.9 4.7v.5', 5, R) + `<circle cx="18.5" cy="31" r="3" fill="${R}"/>`, '❗': `<path d="M14.5 3h7l-1.5 20h-4z" fill="${R}"/><circle cx="18" cy="30" r="3.5" fill="${R}"/>`,
    '💤': line('M5 8h11L5 21h11', 3, B) + line('M20 16h8l-8 9.5h8', 2.5, B) + line('M27 27.5h5l-5 6h5', 1.8, B),
    '💬': `<path d="M6 4.5h24a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H16l-7.5 6.5V26.5H6a4 4 0 0 1-4-4v-14a4 4 0 0 1 4-4z" fill="#e9ecf1"/><circle cx="11" cy="15.5" r="2" fill="${G}"/><circle cx="18" cy="15.5" r="2" fill="${G}"/><circle cx="25" cy="15.5" r="2" fill="${G}"/>`,
  };
  // Augen-Symbol: die Hilfsfunktion oben spiegelt das ganze Auge samt Pupille; hier sollen beide in dieselbe Richtung sehen
  const oneEye = x => `<ellipse cx="${x}" cy="18" rx="6.5" ry="9" fill="${W}" stroke="${G}" stroke-width="1.2"/><circle cx="${x + 1.8}" cy="19.5" r="3.3" fill="${K}"/><circle cx="${x + 2.8}" cy="18.3" r="1" fill="${W}"/>`;
  S['👀'] = oneEye(10) + oneEye(26);

  const key = e => String(e || '').replace(/\uFE0F/g, '');
  const cache = new Map();
  // Symbol als SVG-Element; null, wenn es fuer dieses Zeichen keins gibt
  function el(e, cls) {
    const k = key(e), body = S[k];
    if (!body) return null;
    let t = cache.get(k);
    if (!t) { t = document.createElement('template'); t.innerHTML = `<svg class="sym" viewBox="0 0 36 36" role="img" aria-label="${k}">${body}</svg>`; cache.set(k, t); }
    const n = t.content.firstChild.cloneNode(true);
    if (cls) n.classList.add(cls);
    return n;
  }
  // Symbol oder, wenn es keins gibt, das Zeichen als Text
  const node = (e, cls) => el(e, cls) || Object.assign(document.createElement('span'), { className: 'symTxt', textContent: e });
  // Laengere Zeichen zuerst, damit etwa das Herz mit Zusatzzeichen vor dem blanken Herz passt
  const rx = new RegExp('(' + Object.keys(S).sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\uFE0F?', 'gu');
  // Text in Stuecke teilen: normale Schrift bleibt Text, bekannte Zeichen werden Symbole
  function rich(text) {
    const out = []; let last = 0;
    for (const m of String(text || '').matchAll(rx)) { if (m.index > last) out.push(text.slice(last, m.index)); out.push(el(m[1])); last = m.index + m[0].length; }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }
  return { el, node, rich, has: e => !!S[key(e)], list: Object.keys(S) };
})();
