import { useId } from 'react';

const STRIPES = ['#5fb95e', '#fdd03a', '#f08a3c', '#e8423b', '#a93a92', '#3a7cd9'];

export default function RainbowApple({ width, height }: { width: number; height: number }) {
  const id = useId();
  return (
    <svg viewBox="0 0 14 17" width={width} height={height} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          {STRIPES.flatMap((c, i) => [
            <stop key={`${i}a`} offset={`${(i * 100) / 6}%`} stopColor={c} />,
            <stop key={`${i}b`} offset={`${((i + 1) * 100) / 6}%`} stopColor={c} />,
          ])}
        </linearGradient>
      </defs>
      <path
        fill={`url(#${id})`}
        d="M11.624 8.964c-.02-2.155 1.76-3.187 1.84-3.238-1.001-1.464-2.56-1.664-3.115-1.687-1.327-.134-2.59.781-3.265.781-.674 0-1.715-.761-2.82-.74-1.45.021-2.788.842-3.534 2.139-1.506 2.61-.385 6.474 1.084 8.595.717 1.038 1.572 2.205 2.694 2.163 1.08-.044 1.488-.7 2.795-.7 1.305 0 1.674.7 2.819.677 1.164-.02 1.901-1.06 2.61-2.103.823-1.207 1.163-2.376 1.183-2.436-.026-.011-2.27-.872-2.291-3.45zM9.5 2.667c.598-.724 1-1.728.89-2.732-.86.035-1.901.572-2.518 1.293-.553.641-1.038 1.665-.91 2.65.96.074 1.939-.488 2.538-1.211z"
      />
    </svg>
  );
}
