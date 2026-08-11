"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import { useRef } from "react";

import styles from "./landing-options.module.css";

function motionIsReduced() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function MagneticCta() {
  const linkRef = useRef<HTMLAnchorElement>(null);

  function move(event: ReactPointerEvent<HTMLSpanElement>) {
    if (motionIsReduced() || !linkRef.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    linkRef.current.style.transform = `translate3d(${x * 18}px, ${y * 14}px, 0)`;
  }

  function reset() {
    if (linkRef.current) linkRef.current.style.transform = "translate3d(0, 0, 0)";
  }

  return (
    <span className={styles.magneticCtaWrap} onPointerMove={move} onPointerLeave={reset}>
      <a ref={linkRef} href="#build" className={styles.magneticCta} onBlur={reset}>
        Create a free invoice <b aria-hidden="true">↗</b>
      </a>
    </span>
  );
}

export function PaperLighting() {
  const paperRef = useRef<HTMLElement>(null);

  function move(event: ReactPointerEvent<HTMLElement>) {
    if (motionIsReduced() || !paperRef.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    paperRef.current.style.setProperty("--light-x", `${x * 100}%`);
    paperRef.current.style.setProperty("--light-y", `${y * 100}%`);
    paperRef.current.style.transform = `perspective(900px) rotateX(${(0.5 - y) * 7}deg) rotateY(${(x - 0.5) * 8}deg)`;
  }

  function reset() {
    if (!paperRef.current) return;
    paperRef.current.style.setProperty("--light-x", "24%");
    paperRef.current.style.setProperty("--light-y", "18%");
    paperRef.current.style.transform = "perspective(900px) rotateX(0deg) rotateY(0deg)";
  }

  return (
    <article
      ref={paperRef}
      className={styles.paperLighting}
      aria-label="Interactive finvoyce invoice preview"
      onPointerMove={move}
      onPointerLeave={reset}
    >
      <div className={styles.paperShine} aria-hidden="true" />
      <header className={styles.paperHeader}>
        <b>finvoyce</b>
        <span>INVOICE</span>
      </header>
      <div className={styles.paperMeta}>
        <p><span>Bill to</span><strong>Atlas Studio Ltd.</strong><small>London, United Kingdom</small></p>
        <p><span>Invoice no.</span><strong>FV-2048</strong><small>Due 28 Aug 2026</small></p>
      </div>
      <div className={styles.paperLines}>
        <p><span>Strategy &amp; design</span><b>$4,800</b></p>
        <p><span>Product direction</span><b>$2,200</b></p>
        <p><span>Tax · 20%</span><b>$1,400</b></p>
      </div>
      <footer className={styles.paperTotal}>
        <span>Amount due</span>
        <strong>$8,400</strong>
      </footer>
      <span className={styles.paperStatus}>READY TO SEND</span>
    </article>
  );
}
