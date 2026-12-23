import type { ReactNode } from "react";

const P: Record<string, ReactNode> = {
  bell: <><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10.3 20a2 2 0 0 0 3.4 0" /></>,
  star: <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  share: <><circle cx="18" cy="5" r="2.6" /><circle cx="6" cy="12" r="2.6" /><circle cx="18" cy="19" r="2.6" /><path d="m8.3 10.7 7.4-4.3M8.3 13.3l7.4 4.3" /></>,
  out: <path d="M7 17 17 7M9 7h8v8" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4.5 4-6 8-6s7 1.5 8 6" /></>,
  logout: <><path d="M10 4H5v16h5" /><path d="M16 8l4 4-4 4M20 12H9" /></>,
  open: <><path d="M14 4h6v6" /><path d="M20 4 10 14" /><path d="M18 14v5H5V6h5" /></>,
  spark: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  heart: <path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.6 3.5 4.5 6.7 4.5c2 0 3.7 1.1 5.3 3.2 1.6-2.1 3.3-3.2 5.3-3.2 3.2 0 5.1 3.1 3.9 6.6-1.7 4.8-9.2 9.4-9.2 9.4z" />,
  pin: <><path d="M12 21s-7-6.2-7-11.2A7 7 0 0 1 19 9.8C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.8" r="2.6" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></>,
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4-4" /></>,
};

export default function Icon({ name, size = 18, fill = false }: { name: keyof typeof P | string; size?: number; fill?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {P[name]}
    </svg>
  );
}

/** Circular icon-only button (accessible name via label, shown as a tooltip). */
export function IconButton({ icon, label, onClick, active, href, size = 40, fill, badge, primary, className, ...rest }:
  { icon: string; label: string; onClick?: () => void; active?: boolean; href?: string; size?: number; fill?: boolean; badge?: number; primary?: boolean } & Record<string, unknown>) {
  const cls = `ibtn${className ? ` ${className}` : ""}${active ? " on" : ""}${primary ? " primary" : ""}`;
  const style = { width: size, height: size };
  const inner = (<><Icon name={icon} size={Math.round(size * 0.46)} fill={fill ?? active} />{!!badge && <span className="badge-dot">{badge > 99 ? "99+" : badge}</span>}</>);
  return href
    ? <a className={cls} style={style} href={href} aria-label={label} title={label} {...rest}>{inner}</a>
    : <button type="button" className={cls} style={style} onClick={onClick} aria-label={label} aria-pressed={active} title={label} {...rest}>{inner}</button>;
}
