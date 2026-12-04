import type { SVGProps } from 'react'

export function BalooMark({
  width = 24,
  height = 24,
  style,
  ...props
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      width={width}
      height={height}
      fill="currentColor"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0, ...style }}
      {...props}
    >
      <path d="M 23.72 4.77 L 20.44 9.03 L 20.95 9.61 L 20.95 12.26 L 19.63 13.58 L 14.62 13.58 L 12.54 18.25 L 19.63 18.36 L 20.95 19.69 L 20.95 22.34 L 19.63 23.66 L 14.16 23.66 L 12.08 28.44 L 22.45 28.44 L 26.37 24.47 L 26.37 18.53 L 23.83 16.0 L 26.37 13.35 L 26.37 7.47 Z M 22.45 3.5 L 5.57 3.5 L 5.57 8.28 L 8.22 8.34 L 5.57 11.05 L 5.57 28.44 L 10.64 28.44 L 12.72 23.72 L 10.99 23.6 L 10.99 18.53 L 13.18 13.64 L 10.99 13.52 L 10.99 8.34 L 19.34 8.28 L 22.74 3.9 Z" />
    </svg>
  )
}
