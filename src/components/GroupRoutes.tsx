import type { ArtistSet } from '@/data/mockLineup';
const paths = [
  'M128 297 L128 250 Q128 230 152 217 L330 119',
  'M548 297 L548 250 Q548 230 524 217 L346 119',
];
const tones = ['#ff732f', '#988cff', '#fafbfc'];

function Platform({
  x,
  y,
  index,
  label,
  detail,
}: {
  x: number;
  y: number;
  index: number;
  label: string;
  detail: string;
}) {
  const tint = tones[index];
  const radius = index === 2 ? 78 : 60;
  const height = index === 2 ? 40 : 25;
  return (
    <g transform={'translate(' + x + ' ' + y + ')'}>
      <ellipse rx={radius + 45} ry={(radius + 45) * 0.55} fill="none" stroke={tint} opacity=".26" />
      <ellipse
        rx={radius + 24}
        ry={(radius + 24) * 0.55}
        fill="none"
        stroke={tint}
        strokeDasharray="1 6"
        strokeWidth="5"
        opacity=".6"
      />
      <ellipse rx={radius} ry={radius * 0.52} fill="#090a0d" stroke="#11141a" strokeWidth="9" />
      {[0, 1, 2, 3].map((i) => (
        <g key={i} transform={'translate(0 ' + (-i * height) / 4 + ')'}>
          <path
            d={
              'M-' +
              radius +
              ' 0 a ' +
              radius +
              ' ' +
              radius * 0.52 +
              ' 0 0 0 ' +
              2 * radius +
              ' 0 v -11 H -' +
              radius +
              ' Z'
            }
            fill="url(#chrome-wall)"
            stroke={i === 1 ? tint : '#666'}
            strokeWidth={i === 1 ? 3 : 1}
          />
        </g>
      ))}
      <g transform={'translate(0 ' + -height + ')'}>
        <ellipse
          rx={radius}
          ry={radius * 0.52}
          fill="#292a31"
          stroke="url(#chrome-wall)"
          strokeWidth="4"
        />
        <ellipse
          rx={radius - 10}
          ry={(radius - 10) * 0.52}
          fill="#090a0c"
          stroke={tint}
          strokeWidth="2"
        />
        <ellipse rx={radius * 0.43} ry={radius * 0.22} fill={tint} opacity=".5" filter="url(#diffuse)" />
        <ellipse rx="11" ry="6" fill={tint} />
        <path d="M-14 -64H14L9 0H-9Z" fill={'url(#shaft' + index + ')'} />
        <circle cy="-40" r="13" fill={tint} className="station-beacon" />
        <circle cy="-40" r="5" fill="#141414" />
      </g>
      <text y={radius * 0.55 + 42} fontSize="22" fontWeight="680" fill="#fafafa">
        {label}
      </text>
      {detail && (
        <text y={radius * 0.55 + 68} fontSize="18" fill={tint}>
          {detail}
        </text>
      )}
    </g>
  );
}
export function GroupRoutes({
  meet,
  code,
  english,
}: {
  meet: ArtistSet[];
  code: string;
  english: boolean;
}) {
  return (
    <div className="route-schematic" aria-hidden="true">
      <svg viewBox="0 0 680 445" textAnchor="middle">
        <defs>
          <pattern id="diag-grid" width="82" height="46" patternUnits="userSpaceOnUse">
            <path d="M0 0L82 46 M0 46L82 0" fill="none" stroke="#393c43" strokeWidth=".95" />
          </pattern>
          <linearGradient id="chrome-wall">
            {[
              '#545865',
              '#f7f5f2',
              '#676b77',
              '#131417',
              '#090909',
              '#484c54',
              '#f4f3fa',
              '#83868e',
              '#19191d',
            ].map((stopColor, i) => (
              <stop key={i} offset={i / 8} stopColor={stopColor} />
            ))}
          </linearGradient>
          {tones.map((color, i) => (
            <linearGradient key={i} x1="0" x2="0" y1="0" y2="1" id={'shaft' + i}>
              <stop stopColor={color} stopOpacity="0" />
              <stop offset="1" stopColor={color} stopOpacity=".65" />
            </linearGradient>
          ))}
          <filter id="diffuse" x="-150%" y="-150%" width="400%" height="400%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
        </defs>
        <rect width="100%" height="100%" fill="url(#diag-grid)" className="field-grid" />
        {paths.map((d, i) => (
          <g key={d} fill="none" stroke={tones[i]}>
            <path d={d} strokeWidth="18" opacity=".33" filter="url(#diffuse)" />
            <path d={d} strokeWidth="4" />
            <path d={d} stroke="#fff" strokeWidth="5" strokeDasharray="16 66" className="route-flow" />
          </g>
        ))}
        <Platform
          x={128}
          y={297}
          index={0}
          label={meet[0]?.stage ?? (english ? 'Your group' : 'Grupul tău')}
          detail={meet[0]?.startHHMM ?? ''}
        />
        <Platform
          x={548}
          y={297}
          index={1}
          label={meet[1]?.stage ?? (english ? 'Friends' : 'Prietenii tăi')}
          detail={meet[1]?.startHHMM ?? ''}
        />
        {
          <Platform
            x={338}
            y={119}
            index={2}
            label={code}
            detail={english ? 'Shared schedule' : 'Program comun'}
          />
        }
      </svg>
    </div>
  );
}
