"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import Logo from "./Logo";
import Icon from "./Icons";
import { BrandMark } from "./SiteHeader";

// [display name, favicon domain (fallback), angle° clockwise from top, radius as % of the scope radius]
const BLIPS: [string, string, number, number][] = [
  ["Google", "google.com", 12, 62], ["Meta", "meta.com", 48, 82], ["Apple", "apple.com", 84, 55], ["Amazon", "amazon.com", 118, 80], ["Netflix", "netflix.com", 150, 48],
  ["Microsoft", "microsoft.com", 182, 78], ["Nvidia", "nvidia.com", 214, 60], ["Stripe", "stripe.com", 244, 84], ["Anthropic", "anthropic.com", 272, 50], ["Uber", "uber.com", 300, 76],
  ["Jane Street", "janestreet.com", 330, 58], ["Spotify", "spotify.com", 28, 36], ["Airbnb", "airbnb.com", 100, 30], ["Cisco", "cisco.com", 198, 34], ["Zoho", "zoho.com", 262, 28],
  ["Coinbase", "coinbase.com", 346, 88], ["Tesla", "tesla.com", 66, 92], ["Intel", "intel.com", 228, 90],
];
const PERIOD = 8; // seconds per sweep
const STRIP = ["google", "meta", "apple", "netflix", "nvidia", "stripe", "anthropic", "uber", "airbnb", "spotify", "intel", "amd", "cisco", "paypal", "shopify", "atlassian", "databricks", "cloudflare", "coinbase", "razorpay", "phonepe", "swiggy", "zoho", "goldmansachs"];
const pretty = (s: string) => s === "goldmansachs" ? "Goldman Sachs" : s === "phonepe" ? "PhonePe" : s[0].toUpperCase() + s.slice(1);

/** Small illustrated mock-ups (pure CSS/SVG, built from real logos) for the feature section. */
function MockCards() {
  return (
    <div className="mock mock-cards" aria-hidden>
      {[["pc1", "Google", "google.com", "Software Engineer, Cloud", "Bengaluru · Hybrid"], ["pc2", "NVIDIA", "nvidia.com", "ASIC Design Intern", "Hyderabad · On-site"], ["pc0", "Jane Street", "janestreet.com", "Quantitative Trader", "London · On-site"]].map(([c, n, d, t, l], i) => (
        <div key={n} className={`mc ${c}`} style={{ ["--i" as string]: i }}>
          <Logo name={n} src={`https://www.google.com/s2/favicons?sz=128&domain=${d}`} size={44} />
          <div><b>{t}</b><span>{n} · {l}</span></div>
        </div>))}
    </div>
  );
}
function MockDeadline() {
  return (
    <div className="mock mock-deadline" aria-hidden>
      <div className="cal"><div className="calhead">JAN</div><div className="caldate">18</div></div>
      <div className="dltext"><b>Closes in 3 days</b><span>Published by the company</span><div className="dlbar"><i /></div></div>
      <div className="nochip">No guessed dates. If a job has no deadline, it says so.</div>
    </div>
  );
}
function MockSalary() {
  const rows = [["Netflix", 88, 52], ["Stripe", 74, 40], ["Datadog", 66, 38], ["Cloudflare", 58, 30]];
  return (
    <div className="mock mock-salary" aria-hidden>
      {rows.map(([n, hi, lo]) => <div key={n} className="sr"><span>{n}</span><div className="sbar"><i style={{ left: `${lo}%`, width: `${Number(hi) - Number(lo)}%` }} /></div></div>)}
      <div className="snote">Only salaries stated in real postings</div>
    </div>
  );
}
function MockBell() {
  return (
    <div className="mock mock-bell" aria-hidden>
      <div className="nt"><span className="nd w"><Icon name="bell" size={16} /></span><div><b>Stripe posted a new job</b><span>Backend Engineer · Dublin</span></div></div>
      <div className="nt"><span className="nd d"><Icon name="clock" size={16} /></span><div><b>Closes tomorrow</b><span>Software Engineer Intern · Meta</span></div></div>
      <div className="nt"><span className="nd w"><Icon name="heart" size={16} /></span><div><b>92% match for you</b><span>Uses Python, SQL · in Bengaluru</span></div></div>
    </div>
  );
}

const FEATURES: [string, string, React.ReactNode][] = [
  ["One feed for every career site", "We read the official career pages and APIs of thousands of companies, from big tech and chip makers to HFT firms and Indian startups, and keep one clean, de-duplicated list.", <MockCards key="a" />],
  ["Real closing dates, never guessed", "A deadline appears only when the company publishes it. Get reminders 7, 3 and 1 day before the ones you saved.", <MockDeadline key="b" />],
  ["Salaries from real postings", "Compare pay ranges by company, role, city and level. Only disclosed numbers are used; nothing is estimated.", <MockSalary key="c" />],
  ["Follow companies, get matched", "Follow the companies you care about and set your roles and skills. We tell you when something new fits, and why.", <MockBell key="d" />],
];

export default function RadarLanding() {
  const [act, setAct] = useState(0), [auto, setAuto] = useState(true);
  useEffect(() => { if (!auto) return; const t = setInterval(() => setAct((a) => (a + 1) % FEATURES.length), 5500); return () => clearInterval(t); }, [auto]);
  return (
    <div className="landing">
      <section className="radar">
        <header className="rtop">
          <span className="brand"><BrandMark size={30} /><span>Job Radar</span></span>
          <nav><Link href="/login" className="rbtn ghost">Log in</Link><Link href="/signup" className="rbtn solid">Sign up</Link></nav>
        </header>

        <div className="rtitle"><h1>Every job. One radar.</h1><p>Watching thousands of company career sites around the clock.</p></div>

        <div className="scope" aria-hidden>
          <div className="ring r1" /><div className="ring r2" /><div className="ring r3" /><div className="ring r4" />
          <div className="cross h" /><div className="cross v" />
          <div className="sweep" style={{ animationDuration: `${PERIOD}s` }} />
          {BLIPS.map(([name, domain, a, r]) => (
            <div key={name} className="blip" style={{ ["--a" as string]: `${a}deg`, ["--r" as string]: `${r}` }}>
              <div className="blip-in" style={{ animationDuration: `${PERIOD}s`, animationDelay: `${(a / 360) * PERIOD}s` }}>
                <div className="blip-ico"><Logo name={name} src={`https://www.google.com/s2/favicons?sz=128&domain=${domain}`} size={44} /></div>
                <div className="blip-label">{name}</div>
              </div>
            </div>
          ))}
          <div className="core" /><div className="coretext">Job Radar</div>
        </div>

        <div className="rcta">
          <Link href="/signup" className="rbtn solid big">Get started — it’s free <span className="circ"><Icon name="arrow" size={16} /></span></Link>
          <Link href="/login" className="rbtn ghost big">Log in</Link>
          <Link href="/jobs" className="rlink">Browse as guest →</Link>
        </div>
        <a className="scrollhint" href="#features" aria-label="See features"><Icon name="arrow" size={18} /></a>
      </section>

      <section className="lfeat" id="features">
        <div className="strip" aria-label="Companies we track">
          <div className="strip-in">{[...STRIP, ...STRIP].map((b, i) => <span key={i} className="sbrand"><img src={`/brands/${b}.svg`} alt="" width={22} height={22} loading="lazy" />{pretty(b)}</span>)}</div>
        </div>
        <div className="fsel">
          <div className="fopts" role="tablist" aria-label="Features">
            {FEATURES.map(([title, text], i) => (
              <button key={title} role="tab" aria-selected={act === i} className={`fopt ${act === i ? "on" : ""}`} onClick={() => { setAct(i); setAuto(false); }}>
                <span className="fnum">{i + 1}</span><span className="fbody"><b>{title}</b><span className="ftxt">{text}</span></span>
                {act === i && auto && <i className="fprog" />}
              </button>))}
          </div>
          <div className="fstage" key={act}>{FEATURES[act][2]}</div>
        </div>
        <div className="fcta"><h2>Find your next role before everyone else.</h2>
          <Link href="/signup" className="rbtn solid big">Create free account <span className="circ"><Icon name="arrow" size={16} /></span></Link></div>
        <p className="lfoot">Job Radar links to the original posting on each company’s site. <Link href="/docs">Open API</Link> · <Link href="/status">Status</Link></p>
      </section>
    </div>
  );
}
