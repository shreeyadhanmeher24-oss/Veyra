export default function VeyraLogo({ variant = 'full', size = 'md', className = '' }) {
  const iconSize = size === 'sm' ? 28 : size === 'lg' ? 48 : 36

  return (
    <span className={`veyra-logo veyra-logo--${variant} ${className}`.trim()}>
      <svg
        aria-hidden="true"
        className="veyra-logo__mark"
        width={iconSize}
        height={iconSize}
        viewBox="0 0 40 40"
        fill="none"
      >
        <path d="M5 20h5l4-9 6 18 6-18 4 9h5" />
        <path className="veyra-logo__echo" d="M9 27h5m12 0h5" />
        <circle cx="5" cy="20" r="1.5" />
        <circle cx="35" cy="20" r="1.5" />
      </svg>
      {variant === 'full' && (
        <span className="veyra-logo__word" aria-label="Veyra">
          VEYRA<span className="veyra-logo__period">.</span>
        </span>
      )}
    </span>
  )
}
