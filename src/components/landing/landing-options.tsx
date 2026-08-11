import Link from "next/link";

import { FluidWind } from "./fluid-wind";
import { MagneticCta, PaperLighting } from "./hero-effects";
import { InvoiceBuilder } from "./invoice-builder";
import { InteractiveWorld } from "./interactive-world";
import styles from "./landing-options.module.css";

const OPTIONS = ["event-horizon", "paper-trail", "soft-power", "signal-room"] as const;
export type LandingOptionKey = (typeof OPTIONS)[number];

export function isLandingOption(value: string): value is LandingOptionKey {
  return OPTIONS.includes(value as LandingOptionKey);
}

interface LandingOptionProps {
  option: LandingOptionKey;
  googleEnabled: boolean;
  todayIso: string;
  showSwitcher?: boolean;
}

const META: Record<LandingOptionKey, { number: string; label: string }> = {
  "event-horizon": { number: "01", label: "Aura Atlas" },
  "paper-trail": { number: "02", label: "Rosé Orbit" },
  "soft-power": { number: "03", label: "Bloom Ledger" },
  "signal-room": { number: "04", label: "Halo Grid" },
};

const BUILDER_COPY: Record<LandingOptionKey, { kicker: string; title: string; body: string }> = {
  "event-horizon": {
    kicker: "NO ACCOUNT NEEDED TO START",
    title: "Your next invoice is minutes away.",
    body: "Add your business and client details, choose a look, and preview the finished PDF as you type. Download when it is ready; save it to Finvoyce when you want to.",
  },
  "paper-trail": {
    kicker: "OPTION B · DOCUMENT DESK",
    title: "Make it where you can see it.",
    body: "A warm desk treatment makes the form feel tangible, while a simple three-step rail tells first-time visitors exactly where they are going.",
  },
  "soft-power": {
    kicker: "OPTION C · CONCIERGE FLOW",
    title: "The details, gently organised.",
    body: "A softer shell and clear stage labels reduce the apparent length of the form without hiding any of the controls people need.",
  },
  "signal-room": {
    kicker: "OPTION D · LIVE CANVAS",
    title: "Build with the numbers in view.",
    body: "The builder is presented as a live financial canvas, with proof points above and the document window capped so empty paper never owns the page.",
  },
};

function OptionSwitcher({ active }: { active: LandingOptionKey }) {
  return (
    <nav className={styles.switcher} aria-label="Landing page concepts">
      <Link href="/?demo=1" className={styles.homeLink} aria-label="Back to current landing page">finvoyce</Link>
      <div className={styles.optionLinks}>
        {OPTIONS.map((option) => (
          <Link key={option} href={`/?demo=1&design=${option}`} className={option === active ? styles.activeOption : undefined} aria-current={option === active ? "page" : undefined}>
            <span>{META[option].number}</span><b>{META[option].label}</b>
          </Link>
        ))}
      </div>
      <span className={styles.labTag}>Light study · 04</span>
    </nav>
  );
}

function ProductionNav() {
  return (
    <header className={styles.productionNav}>
      <Link href="/" className={styles.productionBrand}>finvoyce</Link>
      <nav className={styles.productionLinks} aria-label="Primary navigation">
        <a href="#why">Why Finvoyce</a>
        <Link href="/pricing">Pricing</Link>
      </nav>
      <div className={styles.productionActions}>
        <Link href="/login">Sign in</Link>
        <a href="#build" className={styles.productionCta}>Create free invoice</a>
      </div>
    </header>
  );
}

function ProductionFooter() {
  return (
    <footer className={styles.productionFooter}>
      <b>finvoyce</b>
      <nav aria-label="Legal and support">
        <Link href="/pricing">Pricing</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/refunds">Refunds</Link>
        <Link href="/support">Support</Link>
      </nav>
      <span>Professional invoices, clear cash flow, data you control.</span>
    </footer>
  );
}

function PinkSculpture({ variant }: { variant: LandingOptionKey }) {
  return <div className={`${styles.sculpture} ${styles[variant]}`}><FluidWind /></div>;
}

function BuildSection({ option, googleEnabled, todayIso }: LandingOptionProps) {
  const copy = BUILDER_COPY[option];
  return (
    <section id="build" className={`${styles.builderSection} ${styles[`builder-${option}`]}`}>
      <div className={styles.builderIntro}>
        <span>{copy.kicker}</span>
        <h2>{copy.title}</h2>
        <p>{copy.body}</p>
      </div>
      <ol className={styles.builderSteps} aria-label="Invoice creation steps">
        <li><b>01</b><span>Your business</span></li>
        <li><b>02</b><span>Invoice details</span></li>
        <li><b>03</b><span>Preview &amp; download</span></li>
      </ol>
      <div className={styles.builderSurface}>
        <div className={styles.liveChip}><i /> Live invoice</div>
        <InvoiceBuilder googleEnabled={googleEnabled} todayIso={todayIso} compactPreview />
      </div>
    </section>
  );
}

function AuraAtlas(props: LandingOptionProps) {
  return (
    <main className={`${styles.option} ${styles.aura}`}>
      {props.showSwitcher ? <OptionSwitcher active={props.option} /> : <ProductionNav />}
      <section className={styles.auraHero}>
        <PinkSculpture variant={props.option} />
        <div className={styles.auraCopy}><span>INVOICING FOR SMALL BUSINESS · FREE TO START</span><h1>Send invoices.<br /><em>See what is paid.</em></h1><p>Create a polished invoice in minutes. Then track every paid, unpaid and overdue balance while keeping control of your data.</p><MagneticCta /></div>
        <div className={styles.auraPaper}><PaperLighting /></div>
        <div className={styles.auraChart}><InteractiveWorld variant="aura" /></div>
        <p className={styles.dragHint}>MOVE OVER THE GLOBE<br />TO EXPLORE RECEIVABLES</p>
      </section>
      <section id="why" className={styles.auraStatement}><span>EVERY DOCUMENT · EVERY PAYMENT · ONE CLEAR VIEW</span><h2>Less time on admin.<br />More time for <em>the work.</em></h2></section>
      <BuildSection {...props} />
      {!props.showSwitcher && <ProductionFooter />}
    </main>
  );
}

function RoseOrbit(props: LandingOptionProps) {
  return (
    <main className={`${styles.option} ${styles.rose}`}>
      <OptionSwitcher active={props.option} />
      <section className={styles.roseHero}>
        <div className={styles.roseTopline}><b>FINVOYCE®</b><span>INVOICING FOR INDEPENDENT BUSINESS</span><span>FREE TO START</span></div>
        <PinkSculpture variant={props.option} />
        <div className={styles.roseCopy}><p>ADMIN IS NOT<br />THE MAIN EVENT.</p><h1>Make the work.<br /><em>Send the bill.</em></h1><a href="#build">MAKE ONE FREE →</a></div>
        <div className={styles.roseChart}><InteractiveWorld variant="rose" /></div>
      </section>
      <section className={styles.roseStrip}><span>INVOICES</span><span>CLIENTS</span><span>EXPENSES</span><span>REPORTS</span></section>
      <BuildSection {...props} />
    </main>
  );
}

function BloomLedger(props: LandingOptionProps) {
  return (
    <main className={`${styles.option} ${styles.bloom}`}>
      <OptionSwitcher active={props.option} />
      <section className={styles.bloomHero}>
        <header className={styles.bloomNav}><b>finvoyce</b><span>Less admin. Better business.</span><a href="#build">Start free</a></header>
        <PinkSculpture variant={props.option} />
        <div className={styles.bloomCopy}><span>YOUR FINANCIAL HOME</span><h1>Beautifully<br />on top of it.</h1><p>Invoices, expenses and reporting in one quiet place—designed to keep attention on your work.</p><a href="#build">Create your first invoice <b>→</b></a></div>
        <div className={styles.bloomChart}><InteractiveWorld variant="bloom" /></div>
        <div className={styles.bloomNote}><span>PAID THIS MONTH</span><strong>£28,640</strong><i>↗ 18.4%</i></div>
      </section>
      <section className={styles.bloomPromise}><span>CALM SOFTWARE. SERIOUS NUMBERS.</span><h2>Professional outside.<br /><em>Effortless inside.</em></h2><div><p>Know what is due without maintaining another spreadsheet.</p><p>Repeat the work, not the admin, with recurring billing.</p><p>Self-hosted, because ownership should include your data.</p></div></section>
      <BuildSection {...props} />
    </main>
  );
}

function HaloGrid(props: LandingOptionProps) {
  return (
    <main className={`${styles.option} ${styles.halo}`}>
      <OptionSwitcher active={props.option} />
      <section className={styles.haloHero}>
        <div className={styles.haloIndex}><b>FINVOYCE / 04</b><span>FINANCIAL CLARITY SYSTEM</span><span>STATUS: FLOWING</span></div>
        <PinkSculpture variant={props.option} />
        <div className={styles.haloCopy}><span>EVERY NUMBER / IN SIGNAL</span><h1>Issue.<br />Track.<br /><em>Paid.</em></h1><p>A precise operating layer for invoices, clients and cash flow.</p><a href="#build">[ START FREE ]</a></div>
        <div className={styles.haloChart}><InteractiveWorld variant="halo" /></div>
      </section>
      <section className={styles.haloMarquee}>YOUR BUSINESS · IN FULL SIGNAL · YOUR BUSINESS · IN FULL SIGNAL ·</section>
      <BuildSection {...props} />
    </main>
  );
}

export function LandingOption(props: LandingOptionProps) {
  if (props.option === "event-horizon") return <AuraAtlas {...props} />;
  if (props.option === "paper-trail") return <RoseOrbit {...props} />;
  if (props.option === "soft-power") return <BloomLedger {...props} />;
  return <HaloGrid {...props} />;
}
