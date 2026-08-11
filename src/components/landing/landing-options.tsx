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

const BUILDER_COPY: Record<LandingOptionKey, { title: string; body: string }> = {
  "event-horizon": {
    title: "Your next invoice is minutes away.",
    body: "Fill in your business and client details. The invoice builds as you type. Create a free account to download the PDF.",
  },
  "paper-trail": {
    title: "Make it where you can see it.",
    body: "A warm desk treatment makes the form feel tangible, while a simple three-step rail tells first-time visitors exactly where they are going.",
  },
  "soft-power": {
    title: "The details, gently organised.",
    body: "A softer shell and clear stage labels reduce the apparent length of the form without hiding any of the controls people need.",
  },
  "signal-room": {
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

/**
 * Shared by `/` and `/pricing`, so the in-page anchors are root-relative (`/#why`)
 * rather than bare fragments — a bare `#why` on `/pricing` targets nothing.
 */
export function ProductionNav() {
  return (
    <header className={styles.productionNav}>
      <Link href="/" className={styles.productionBrand}>finvoyce</Link>
      <nav className={styles.productionLinks} aria-label="Primary navigation">
        <Link href="/#why">Why finvoyce</Link>
        <Link href="/pricing">Pricing</Link>
      </nav>
      <div className={styles.productionActions}>
        <Link href="/login">Sign in</Link>
        <Link href="/#build" className={styles.productionCta}>Create free invoice</Link>
      </div>
    </header>
  );
}

export function ProductionFooter() {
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
      <span>Invoicing software for small businesses.</span>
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
        <h2>{copy.title}</h2>
        <p>{copy.body}</p>
      </div>
      <div className={styles.builderSurface}>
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
        <div className={styles.auraCopy}><span>Free for one invoice a month.</span><h1>Send invoices.<br /><em>See what is paid.</em></h1><p>Create a polished invoice in minutes. Then track every paid, unpaid and overdue balance while keeping control of your data.</p><MagneticCta /></div>
        {/* One flow-based rail, not two absolutely-positioned cards racing for the same right edge. */}
        <div className={styles.auraRail}>
          <div className={styles.auraPaper}><PaperLighting /></div>
          <div className={styles.auraChart}><InteractiveWorld variant="aura" /></div>
        </div>
      </section>
      <section id="why" className={styles.auraStatement}><h2>Less time on admin.<br />More time for <em>the work.</em></h2></section>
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
