export function Campus() {
  return (
    <svg
      viewBox="0 0 620 460"
      className="campus"
      aria-hidden="true"
      fill="#fffbee"
      stroke="#201e27"
      strokeWidth="2.5"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <defs>
        <g id="tree">
          <path fill="currentColor" d="M-10 -12Q-49 -13 -31 -75C-16 -142 17 -146 32 -73Q49 -10 0 -10Z" />
          <path fill="none" d="M0 0V-86M0 -34l-19 -19M0 -51l14 -16" />
        </g>
        <g id="window">
          <path fill="#24212c" d="M0 0h22v37H0z" />
          <path fill="#d9ceff" d="M4 5h18v32H4z" />
          <path d="M5 16h17M13 5v32M-3 38h29" />
        </g>
        <g id="wing">
          <path d="M0 0h171v153H0z" />
          <path fill="#ff593e" d="M-9 1l23 -37h157V1z" />
          <path fill="#24212c" d="M0 1h171v7H0z" />
          <path d="M-5 74h175v7H-5zM-3 144h174v10H-3z" />
          {[14, 53, 92, 131].map((x) => (
            <g key={x}>
              <use href="#window" x={x} y="23" />
              <use href="#window" x={x} y="94" />
            </g>
          ))}
        </g>
        <path id="cloud" d="M0 0q2 -19 22 -15c1 -36 57 -39 59 0Q104 -20 106 0Z" />
      </defs>
      <circle cx="440" cy="111" r="62" fill="#ff593e" />
      <use href="#cloud" x="442" y="135" />
      <use href="#cloud" x="76" y="125" />
      <path
        fill="none"
        d="M189 62q12 0 16 10q4 -11 16 -10M152 82q8 0 12 7q3 -7 11 -7M554 168q9 0 13 9q2 -9 13 -9"
      />
      <path fill="#c1f642" d="M21 370C30 315 566 311 602 366C632 439 -7 449 21 370Z" />
      <path fill="#fffbee" d="M274 354l-70 66q92 8 193 0l-52 -66" />
      <use href="#wing" x="75" y="197" />
      <use href="#wing" transform="translate(545 197) scale(-1 1)" />
      <path d="M264 206V102h92v104Z" />
      <path d="M310 50V6" />
      <path fill="#c1f642" d="M310 7q22 -9 43 3v24q-22 -12 -43 -3z" />
      <path fill="#24212c" d="M252 100l58 -55 58 55z" />
      <path d="M254 102h112v7H254z" />
      <circle cx="310" cy="140" r="24" fill="#d8caff" />
      <path strokeWidth="4" d="M310 125v15l11 5" />
      <path d="M226 222h168v137H226z" />
      <path fill="#25212c" d="M234 224h152v122H234z" />
      <path d="M282 347v-58a28 28 0 0 1 56 0v58" fill="#b9a5fc" />
      <path d="M282 290h56m-28 0v56" />
      {[229, 259, 344, 374].map((x) => (
        <g key={x} transform={"translate(" + x + " 232)"}>
          <rect width="17" height="113" />
          <path d="M-4 0h25v9H-4zM-4 106h25v9H-4z" />
        </g>
      ))}
      <path d="M210 223l100 -54 100 54v9H210Z" />
      <path fill="#b89dfa" d="M240 216l70 -37 70 37Z" />
      <circle cx="310" cy="201" r="7" fill="#fffbee" />
      {[0, 1, 2].map((i) => (
        <rect key={i} x={217 - i * 8} y={347 + i * 8} width={186 + i * 16} height="8" />
      ))}
      <use href="#tree" transform="translate(70 367) scale(1.21)" color="#bef535" />
      <use href="#tree" x="125" y="380" color="#a38ae8" />
      <use href="#tree" transform="translate(536 359) scale(1.43)" color="#bef535" />
      <use href="#tree" x="574" y="374" color="#a38ae8" />
      <path
        fill="#201e27"
        d="M137 366q1 -31 25 -20q20 -37 43 20zM408 364q7 -29 28 -18q14 -31 31 -5q26 -7 29 23z"
      />
      <path d="M83 387h21m63 7h13m283 -4h32m-86 10h10M17 399h37m467 13h53M269 390h24m45 14h23" />
    </svg>
  );
}
