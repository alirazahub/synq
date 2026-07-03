/**
 * The Synq brand mark: an orbit arc with a satellite dot — work in motion,
 * always in sync. Gradient tile keeps it recognizable at any size.
 */
export function LogoMark({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="synq-g" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#a5b4fc" />
          <stop offset="1" stopColor="#67e8f9" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#synq-g)" />
      <circle
        cx="16"
        cy="16"
        r="7"
        stroke="#101116"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeDasharray="33 11"
        transform="rotate(-45 16 16)"
      />
      <circle cx="23.2" cy="8.8" r="2.7" fill="#101116" />
    </svg>
  );
}

/** Mark + name, for headers: `synq` with the q in the accent color. */
export function Wordmark() {
  return (
    <>
      <LogoMark size={20} />
      <span className="wordmark-text">
        syn<span className="dot">q</span>
      </span>
    </>
  );
}
