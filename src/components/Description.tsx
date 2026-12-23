import { Fragment } from "react";

// Renders our normalized job text (## headings, - bullets, **bold**, blank-line paragraphs) as structured, safe React elements.
const BULLET = /^\s*(?:[-*•–·▪●◦‣]|\d{1,2}[.)])\s+/;

function inline(text: string, key: string) {
  const out: React.ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|(https?:\/\/[^\s)<>]+)/g;
  let last = 0, i = 0;
  for (let m; (m = re.exec(text)); ) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<strong key={`${key}b${i++}`}>{m[1]}</strong>);
    else out.push(<a key={`${key}a${i++}`} href={m[2]} target="_blank" rel="noopener noreferrer nofollow">{m[2].replace(/^https?:\/\/(www\.)?/, "").slice(0, 48)}</a>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export default function Description({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: React.ReactNode[] = [];
  let list: string[] = [], para: string[] = [];
  const flushList = () => { if (list.length) { const k = blocks.length; blocks.push(<ul key={`u${k}`}>{list.map((l, i) => <li key={i}>{inline(l, `u${k}-${i}`)}</li>)}</ul>); list = []; } };
  const flushPara = () => { if (para.length) { const k = blocks.length; blocks.push(<p key={`p${k}`}>{para.map((l, i) => <Fragment key={i}>{i > 0 && <br />}{inline(l, `p${k}-${i}`)}</Fragment>)}</p>); para = []; } };
  const isHeading = (l: string, next?: string) => /^##\s+/.test(l) || /^\*\*[^*]{2,80}\*\*:?$/.test(l) || (l.length <= 70 && /:$/.test(l) && !BULLET.test(l) && !!next && BULLET.test(next));
  lines.forEach((raw, idx) => {
    const l = raw.trim();
    if (!l) { flushList(); flushPara(); return; }
    if (isHeading(l, lines[idx + 1]?.trim())) { flushList(); flushPara(); blocks.push(<h4 key={`h${blocks.length}`}>{l.replace(/^##\s+/, "").replace(/^\*\*|\*\*:?$/g, "").replace(/:$/, "")}</h4>); return; }
    if (BULLET.test(l)) { flushPara(); list.push(l.replace(BULLET, "")); return; }
    flushList(); para.push(l);
  });
  flushList(); flushPara();
  return <div className="desc">{blocks}</div>;
}
