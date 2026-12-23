/** Loading animation: a runner sprints along the street to a company building; the door opens when he arrives, then it repeats. */
export default function RunLoader({ label = "Heading to the office…", compact = false }: { label?: string; compact?: boolean }) {
  return (
    <div className={`runloader ${compact ? "compact" : ""}`} role="status" aria-live="polite">
      <svg viewBox="0 0 400 140" aria-hidden>
        <g className="rl-clouds"><ellipse cx="70" cy="26" rx="22" ry="7" /><ellipse cx="82" cy="22" rx="14" ry="6" /><ellipse cx="250" cy="38" rx="26" ry="7" /></g>
        <g className="rl-bldg">
          <rect x="316" y="30" width="62" height="86" rx="4" className="rl-wall" />
          <rect x="316" y="30" width="62" height="8" rx="3" className="rl-roof" />
          {[0, 1, 2].map((r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={324 + c * 18} y={46 + r * 16} width="10" height="9" rx="1.5" className="rl-win" style={{ animationDelay: `${(r * 3 + c) * 0.12}s` }} />))}
          <g className="rl-door"><rect x="338" y="92" width="18" height="24" rx="2" className="rl-doorin" /><rect x="338" y="92" width="18" height="24" rx="2" className="rl-doorleaf" /></g>
          <rect x="332" y="14" width="30" height="12" rx="3" className="rl-sign" /><text x="347" y="23.5" textAnchor="middle" className="rl-signtxt">JOBS</text>
        </g>
        <line x1="0" y1="116" x2="400" y2="116" className="rl-road" />
        <g className="rl-dash"><line x1="0" y1="124" x2="400" y2="124" /></g>
        <g className="rl-runner">
          <g className="rl-bob">
            <circle cx="0" cy="-34" r="6" className="rl-head" />
            <line x1="0" y1="-28" x2="0" y2="-12" className="rl-limb body" />
            <line x1="0" y1="-25" x2="9" y2="-18" className="rl-limb arm a1" />
            <line x1="0" y1="-25" x2="-9" y2="-18" className="rl-limb arm a2" />
            <g className="rl-leg l1"><line x1="0" y1="-12" x2="8" y2="0" className="rl-limb" /></g>
            <g className="rl-leg l2"><line x1="0" y1="-12" x2="-8" y2="0" className="rl-limb" /></g>
          </g>
          <ellipse cx="0" cy="1" rx="9" ry="2" className="rl-shadow" />
        </g>
      </svg>
      <div className="rl-label">{label}</div>
      <div className="rl-bar"><i /></div>
    </div>
  );
}
