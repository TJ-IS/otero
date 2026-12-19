import { memo, useId } from 'react';

function Gradient({ id, colors, ...direction }) {
  return (
    <linearGradient id={id} {...direction}>
      {colors.map((color, index) => (
        <stop key={index} offset={index / (colors.length - 1)} stopColor={color} />
      ))}
    </linearGradient>
  );
}

function Rings({ id }) {
  return (
    <>
      <Gradient id={id} colors={['#9ee7ff', '#348dff', '#002bc9', '#070d58']} x2=".9" y2=".6" />
      <g transform="rotate(-32 174 253)">
        {Array.from({ length: 8 }, (_, index) => (
          <circle
            key={index}
            cx={174 + index * 3}
            cy="253"
            r={167 - index * 21}
            fill={`url(#${id})`}
            stroke="#91ccff"
            strokeOpacity=".36"
          />
        ))}
        <path d="M174 86V253H7A167 167 0 0 1 174 86" fill="#021d99" opacity=".38" />
        <path d="M174 86V253H7" stroke="#b6f4ff" strokeOpacity=".64" fill="none" />
      </g>
    </>
  );
}

function Waves({ id }) {
  return (
    <>
      <Gradient id={id} colors={['#e2ffff', '#4be2fa', '#008dd9', '#022c9d']} x2=".15" y2=".55" />
      {Array.from({ length: 8 }, (_, index) => (
        <path
          key={index}
          transform={`translate(0 ${index * 29})`}
          d={`M-5 ${150 - index * 7} C80 ${-3 + index * 17} 136 ${260 - index * 17} 245 ${72 + index * 5} V380H-5Z`}
          fill={`url(#${id})`}
          opacity={0.52 + index * 0.06}
          stroke="#dcfdff"
          strokeWidth=".8"
        />
      ))}
    </>
  );
}

function Planes({ id }) {
  return (
    <>
      <Gradient id={id} colors={['#fbddff', '#ae7fff', '#5145ff', '#29067c']} x2=".4" y2=".9" />
      <Gradient id={`${id}-edge`} colors={['#321593', '#8565ff', '#e8beff']} x2=".95" y2=".4" />
      <path d="M0 172 240 72V320H0Z" fill={`url(#${id})`} />
      <path d="M0 107 240 220V320H0Z" fill={`url(#${id}-edge)`} />
      <path d="M0 245 240 130V320H0Z" fill={`url(#${id})`} />
      <path d="M0 177 240 293V320H0Z" fill={`url(#${id}-edge)`} />
      <path d="M0 320 240 202V320Z" fill={`url(#${id})`} />
      <path d="M0 106 240 220 0 175Z" fill="#f9cdff" opacity=".3" />
    </>
  );
}

function Sunburst({ id }) {
  return (
    <>
      <Gradient id={id} colors={['#ffcf84', '#ff6a37', '#ec1d45', '#9c0035']} x2=".95" y2=".38" />
      <g transform="translate(166 246)">
        {Array.from({ length: 26 }, (_, index) => (
          <path
            key={index}
            transform={`rotate(${index * 13.85})`}
            d="M0 0Q-79 -87 -8 -171Q-42 -89 0 0"
            fill={`url(#${id})`}
          />
        ))}
        <circle r="32" fill="#a3002d" />
        <circle r="30" fill={`url(#${id})`} transform="rotate(80)" />
      </g>
    </>
  );
}

function Steps({ id }) {
  return (
    <>
      <Gradient id={id} colors={['#ffcf39', '#ff9716', '#d44109']} x2=".88" y2=".34" />
      {Array.from({ length: 7 }, (_, index) => (
        <g key={index} transform={`translate(${index * 35 - 24} ${index * 24 + 104})`}>
          <path d="M0 39 100 -14 156 -14 56 39Z" fill="#fff5ab" />
          <path d="M56 39 156 -14V230L56 265Z" fill={`url(#${id})`} />
          <path d="M0 39H56V265H0Z" fill="#ffb30b" />
        </g>
      ))}
    </>
  );
}

function Weave({ id }) {
  return (
    <>
      <Gradient id={id} colors={['#6af3ba', '#daffab', '#12d7ac', '#009285']} x2=".88" y2=".46" />
      <g stroke={`url(#${id})`} strokeWidth="2" fill="none">
        {Array.from({ length: 36 }, (_, index) => (
          <path
            key={index}
            d={`M-12 ${202 + index * 4} C77 ${-118 + index * 10} 139 ${535 - index * 6} 254 ${130 - index * 2}`}
          />
        ))}
      </g>
      <path d="M0 208Q101 22 156 320H0Z" fill="#45ffb6" fillOpacity=".1" />
    </>
  );
}

function Structure({ id }) {
  return (
    <>
      <Gradient id={id} colors={['#ffffff', '#c6c8cd', '#303440']} x2=".76" y2=".55" />
      <g transform="translate(128 226) rotate(-32)">
        {Array.from({ length: 6 }, (_, index) => (
          <g key={index} transform={`scale(${1 - 0.17 * index}) rotate(${index * 11})`}>
            <rect x="-128" y="-128" width="256" height="256" rx="21" fill="#161923" />
            <path d="M-128 -128H128L86 -86H-86V86L-128 128Z" fill={`url(#${id})`} />
            <path d="M-128 128 0 0 128 128Z" fill="#8b909d" />
          </g>
        ))}
      </g>
    </>
  );
}

function Network({ id }) {
  return (
    <>
      <pattern id={id} width="14" height="14" patternUnits="userSpaceOnUse">
        <circle cx="7" cy="7" r="1.6" fill="#8ddbff" opacity=".68" />
      </pattern>
      <rect y="84" width="240" height="236" fill={`url(#${id})`} />
      <g fill="none" stroke="#58daff">
        <path d="M-7 245 63 175H147L245 77M7 329 91 245H147L245 147" strokeWidth="4" />
        <path d="M-7 189 49 133H133L203 63M-7 287 77 203H161L245 119M105 329 245 189" />
        {[
          [49, 133],
          [63, 175],
          [147, 175],
          [91, 245],
          [147, 245],
          [189, 245],
        ].map(([left, top]) => (
          <g key={`${left}-${top}`} transform={`translate(${left} ${top})`}>
            <circle r="14" fill="#005cff" />
            <circle r="6" fill="white" />
          </g>
        ))}
      </g>
    </>
  );
}

function Slices({ id }) {
  return (
    <>
      <Gradient id={id} colors={['#ffce52', '#ff7711', '#fa3719', '#b50828']} x2=".85" y2=".12" />
      <g transform="rotate(34 120 206)">
        {Array.from({ length: 8 }, (_, index) => (
          <rect
            key={index}
            x={48 * index - 62}
            y={188 - index * 30}
            width="75"
            height="340"
            rx="37.5"
            fill={`url(#${id})`}
          />
        ))}
      </g>
    </>
  );
}

function Orbits({ id }) {
  return (
    <>
      <radialGradient id={id} cx=".7" cy=".22" r=".86">
        <stop stopColor="#ffbdff" />
        <stop offset=".38" stopColor="#ef4df8" />
        <stop offset=".74" stopColor="#7611db" />
        <stop offset="1" stopColor="#28064a" />
      </radialGradient>
      <circle cx="122" cy="205" r="80" fill={`url(#${id})`} />
      <g fill="none" stroke="#f2afff">
        {Array.from({ length: 9 }, (_, index) => (
          <ellipse
            key={index}
            transform={`rotate(${index * 10 - 68} 122 205)`}
            cx="122"
            cy="205"
            rx="158"
            ry="51"
            opacity={0.95 - index * 0.07}
          />
        ))}
      </g>
    </>
  );
}

function Contours({ id }) {
  return (
    <>
      <Gradient id={id} colors={['#86ffee', '#1dd6c2', '#00879f', '#04285e']} x2=".84" y2=".55" />
      {Array.from({ length: 9 }, (_, index) => (
        <path
          key={index}
          d="M280 70C108 70 212 231 41 231Q-18 231 -42 183V406H280Z"
          transform={`translate(${index * 16 - 62} ${index * 14})`}
          stroke="#d4fff7"
          strokeWidth=".65"
          fill={`url(#${id})`}
        />
      ))}
    </>
  );
}

const covers = {
  MISQ: [Rings, '#042476', '#0063ff'],
  ISR: [Waves, '#0655ac', '#04ccec'],
  JMIS: [Planes, '#f0ddff', '#8556ff', '#2c135d'],
  JAIS: [Sunburst, '#b0063d', '#ff6231'],
  EJIS: [Steps, '#fff095', '#ff9f16', '#532107'],
  ISJ: [Weave, '#003d40', '#007f68'],
  'I&O': [Structure, '#fafafa', '#adaebd', '#181922'],
  DSS: [Network, '#023bda', '#09075b'],
  JIT: [Slices, '#cf1912', '#ff922e'],
  JSIS: [Orbits, '#200443', '#7612ae'],
  'I&M': [Contours, '#b8fff2', '#04bab4', '#033c50'],
};

function genericCover(abbr) {
  const seed = [...abbr].reduce((value, letter) => (value * 31 + letter.codePointAt(0)) % 360, 0);
  const Artwork = [
    Rings,
    Waves,
    Planes,
    Steps,
    Structure,
    Weave,
    Network,
    Slices,
    Orbits,
    Contours,
  ][seed % 10];
  return [Artwork, `hsl(${seed} 64% 27%)`, `hsl(${(seed + 55) % 360} 78% 49%)`];
}

export const JournalCover = memo(function JournalCover({ abbr }) {
  const id = useId();
  const [Artwork, start, end, ink = 'white'] = Object.hasOwn(covers, abbr)
    ? covers[abbr]
    : genericCover(abbr);
  return (
    <span className="journal-cover" aria-hidden="true">
      <svg viewBox="0 0 240 320" focusable="false">
        <defs>
          <Gradient id={`${id}-paper`} colors={[start, end]} x2=".28" y2="1" />
        </defs>
        <rect width="240" height="320" fill={`url(#${id}-paper)`} />
        <Artwork id={id} />
        <text
          x="20"
          y="66"
          fill={ink}
          fontSize={Math.min(58, 245 / abbr.length)}
          fontWeight="750"
          letterSpacing="-.045em"
        >
          {abbr}
        </text>
      </svg>
    </span>
  );
});
