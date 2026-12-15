/*
 * Previous / next icons, traced from Tunevera's own artwork: a bar and a soft-cornered
 * triangle. They take the text colour, so they work in both themes.
 */

interface IconProps {
  size?: number;
  className?: string;
}

const shape = (
  <>
    <rect x="8" y="7.52" width="1" height="9.02" rx="0.5" />
    <path d="M8.99 11.28 L15.3 7.63 C15.8 7.36 16.5 7.7 16.5 8.32 L16.5 15.74 C16.5 16.36 15.8 16.7 15.3 16.43 L8.99 12.78 Z" />
  </>
);

export function PrevIcon({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="4.75 4.53 15 15" fill="currentColor" className={className} aria-hidden="true">
      {shape}
    </svg>
  );
}

export function NextIcon({ size = 24, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="4.75 4.53 15 15" fill="currentColor" className={className} aria-hidden="true">
      <g transform="matrix(-1 0 0 1 24.5 0)">{shape}</g>
    </svg>
  );
}
