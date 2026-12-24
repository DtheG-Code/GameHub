'use strict';
// Gezeichnete Grafiken fuer die Kopfbereiche der Einstellungen. Reines SVG, bewegt ueber Klassen im Stylesheet.
const ART = {
  allgemein: `<svg class="art" viewBox="0 0 320 170" aria-hidden="true">
    <rect class="a-soft" x="34" y="18" width="252" height="124" rx="12"/>
    <rect class="a-line" x="34" y="18" width="252" height="124" rx="12"/>
    <path class="a-line" d="M130 142v14M190 142v14M112 157h96"/>
    <g class="a-float"><rect class="a-card" x="58" y="40" width="118" height="76" rx="8"/><path class="a-line dim" d="M58 56h118"/><circle class="a-dot" cx="68" cy="48" r="2.5"/><circle class="a-dot" cx="77" cy="48" r="2.5"/><rect class="a-fill" x="70" y="68" width="52" height="7" rx="3.5"/><rect class="a-dim" x="70" y="82" width="86" height="6" rx="3"/><rect class="a-dim" x="70" y="94" width="64" height="6" rx="3"/></g>
    <g class="a-float d2"><rect class="a-card" x="150" y="62" width="112" height="66" rx="8"/><path class="a-line dim" d="M150 78h112"/><path class="a-accent" d="M196 92v22l19-11z"/></g>
    <rect class="a-pulse" x="262" y="124" width="12" height="12" rx="3"/>
  </svg>`,
  bibliothek: `<svg class="art" viewBox="0 0 320 170" aria-hidden="true">
    <g transform="rotate(-10 96 92)"><rect class="a-card" x="62" y="38" width="68" height="100" rx="8"/><rect class="a-dim" x="72" y="112" width="40" height="6" rx="3"/></g>
    <g><rect class="a-card" x="126" y="30" width="72" height="108" rx="8"/><path class="a-accent" d="M152 68v32l28-16z"/><rect class="a-dim" x="138" y="116" width="46" height="6" rx="3"/></g>
    <g transform="rotate(10 228 92)"><rect class="a-card" x="194" y="38" width="68" height="100" rx="8"/><rect class="a-dim" x="204" y="112" width="34" height="6" rx="3"/></g>
    <g class="a-scan"><circle class="a-line hot" cx="214" cy="66" r="21"/><path class="a-line hot" d="M229 81l15 15"/></g>
    <path class="a-dash" d="M30 152h260"/>
  </svg>`,
  bild: `<svg class="art" viewBox="0 0 320 170" aria-hidden="true">
    <rect class="a-card" x="30" y="46" width="78" height="78" rx="9"/><circle class="a-fill" cx="56" cy="98" r="11"/>
    <rect class="a-card ghost" x="121" y="46" width="78" height="78" rx="9"/><circle class="a-fill ghost a-blink" cx="160" cy="86" r="11"/>
    <rect class="a-card" x="212" y="46" width="78" height="78" rx="9"/><circle class="a-fill" cx="264" cy="72" r="11"/>
    <path class="a-dash hot" d="M56 98C96 98 122 86 160 86s66-14 104-14"/>
    <path class="a-line dim" d="M30 140h260"/><path class="a-tick" d="M30 136v8M69 136v8M108 136v8M147 136v8M186 136v8M225 136v8M264 136v8"/>
    <text class="a-text" x="160" y="34" text-anchor="middle">30 → 120 FPS</text>
  </svg>`,
  maus: `<svg class="art" viewBox="0 0 320 170" aria-hidden="true">
    <rect class="a-card" x="52" y="34" width="62" height="102" rx="31"/><path class="a-line dim" d="M52 78h62M83 34v44"/><rect class="a-accent a-blink" x="78" y="46" width="10" height="20" rx="5"/>
    <path class="a-dash hot" d="M126 86h58"/><path class="a-line hot" d="M176 78l9 8-9 8"/>
    <circle class="a-card" cx="236" cy="86" r="46"/><circle class="a-line dim" cx="236" cy="86" r="22"/>
    <g class="a-orbit"><circle class="a-fill" cx="236" cy="64" r="9"/></g>
    <path class="a-tick" d="M236 34v10M236 128v10M184 86h10M278 86h10"/>
  </svg>`,
  tasten: `<svg class="art" viewBox="0 0 320 170" aria-hidden="true">
    <g class="a-key"><rect class="a-card" x="122" y="26" width="52" height="50" rx="9"/><text class="a-cap" x="148" y="59" text-anchor="middle">W</text></g>
    <g class="a-key k2"><rect class="a-card" x="64" y="84" width="52" height="50" rx="9"/><text class="a-cap" x="90" y="117" text-anchor="middle">A</text></g>
    <g class="a-key k3"><rect class="a-card" x="122" y="84" width="52" height="50" rx="9"/><text class="a-cap" x="148" y="117" text-anchor="middle">S</text></g>
    <g class="a-key k4"><rect class="a-card" x="180" y="84" width="52" height="50" rx="9"/><text class="a-cap" x="206" y="117" text-anchor="middle">D</text></g>
    <path class="a-dash hot" d="M240 60h20"/><circle class="a-line hot" cx="278" cy="60" r="15"/><text class="a-cap small hot" x="278" y="66" text-anchor="middle">A</text>
  </svg>`,
  freunde: `<svg class="art" viewBox="0 0 320 170" aria-hidden="true">
    <path class="a-dash hot" d="M82 60 160 86M238 60 160 86M110 136 160 86M214 136 160 86"/>
    <circle class="a-card" cx="160" cy="86" r="30"/><rect class="a-fill" x="147" y="84" width="26" height="19" rx="4"/><path class="a-line hot" d="M152 84v-6a8 8 0 0 1 16 0v6"/>
    <g class="a-float"><circle class="a-card" cx="82" cy="60" r="20"/><circle class="a-dim" cx="82" cy="54" r="6"/><path class="a-dim" d="M70 70a12 9 0 0 1 24 0z"/></g>
    <g class="a-float d2"><circle class="a-card" cx="238" cy="60" r="20"/><circle class="a-dim" cx="238" cy="54" r="6"/><path class="a-dim" d="M226 70a12 9 0 0 1 24 0z"/></g>
    <g class="a-float d2"><circle class="a-card" cx="110" cy="136" r="16"/><circle class="a-dim" cx="110" cy="131" r="5"/><path class="a-dim" d="M101 144a9 7 0 0 1 18 0z"/></g>
    <g class="a-float"><circle class="a-card" cx="214" cy="136" r="16"/><circle class="a-dim" cx="214" cy="131" r="5"/><path class="a-dim" d="M205 144a9 7 0 0 1 18 0z"/></g>
    <circle class="a-pulse" cx="97" cy="46" r="4"/><circle class="a-pulse" cx="253" cy="46" r="4"/>
  </svg>`,
  xbox: `<svg class="art" viewBox="0 0 320 170" aria-hidden="true">
    <rect class="a-card" x="16" y="30" width="122" height="80" rx="9"/><path class="a-line" d="M58 128h38M77 110v18"/><path class="a-fill" d="M66 56l24 14-24 14z"/>
    <path class="a-dash hot" d="M144 70h62"/>
    <rect class="a-card" x="212" y="18" width="66" height="122" rx="10"/><circle class="a-dim" cx="245" cy="48" r="14"/><path class="a-line" d="M228 98h34M228 108h22"/><circle class="a-pulse" cx="264" cy="124" r="3.5"/>
    <g class="a-float"><path class="a-card" d="M130 130c4-13 15-17 30-17s26 4 30 17c3 9 2 23-7 23-7 0-9-9-23-9s-16 9-23 9c-9 0-10-14-7-23z"/><circle class="a-dim" cx="147" cy="130" r="4.5"/><circle class="a-fill" cx="172" cy="127" r="2.6"/><circle class="a-fill" cx="180" cy="134" r="2.6"/></g>
  </svg>`,
  xremote: `<svg class="art" viewBox="0 0 320 170" aria-hidden="true">
    <path class="a-card" d="M40 84l52-42 52 42v52H40z"/><rect class="a-dim" x="76" y="96" width="32" height="40" rx="4"/><circle class="a-pulse" cx="92" cy="70" r="4"/>
    <path class="a-dash hot" d="M150 100h44"/>
    <rect class="a-card" x="200" y="56" width="100" height="66" rx="8"/><path class="a-line" d="M234 138h32M250 122v16"/><path class="a-fill" d="M240 78l22 12-22 12z"/>
  </svg>`,
  xcloud: `<svg class="art" viewBox="0 0 320 170" aria-hidden="true">
    <g class="a-float"><path class="a-card" d="M92 84a26 26 0 0 1 5-51 36 36 0 0 1 68-6 29 29 0 0 1 4 57z"/><circle class="a-pulse" cx="112" cy="58" r="3.5"/><circle class="a-pulse" cx="134" cy="58" r="3.5"/><circle class="a-pulse" cx="156" cy="58" r="3.5"/></g>
    <path class="a-dash hot" d="M132 92v24M178 78c30 6 44 18 52 34"/>
    <rect class="a-card" x="196" y="96" width="96" height="60" rx="8"/><path class="a-fill" d="M234 114l20 12-20 12z"/>
    <path class="a-card" d="M96 132c3-9 10-12 20-12s17 3 20 12c2 7 1 16-5 16-5 0-6-6-15-6s-10 6-15 6c-6 0-7-9-5-16z"/>
  </svg>`,
  info: `<svg class="art" viewBox="0 0 320 170" aria-hidden="true">
    <defs><linearGradient id="artMark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffbe5c"/><stop offset="1" stop-color="#ff7054"/></linearGradient></defs>
    <circle class="a-line dim" cx="160" cy="85" r="66"/><g class="a-orbit slow"><circle class="a-fill" cx="160" cy="19" r="6"/></g>
    <circle class="a-line dim" cx="160" cy="85" r="46"/>
    <rect x="124" y="49" width="72" height="72" rx="18" fill="url(#artMark)"/><path d="M151 68v34l28-17z" fill="#0c0e13"/>
  </svg>`,
};
function illu(name) {
  const t = document.createElement('template');
  t.innerHTML = ART[name] || ART.info;
  return t.content.firstElementChild;
}
