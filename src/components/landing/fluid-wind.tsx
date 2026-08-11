"use client";

import * as React from "react";

import styles from "./landing-options.module.css";

/** The reference's GPU fluid, recoloured with finvoyce's Action Blue palette. */
export function FluidWind() {
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let disposed = false;
    let active = false;
    let fluid: InstanceType<typeof import("webgl-fluid-enhanced").default> | null = null;

    const start = async () => {
      if (disposed || fluid || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const { default: WebGLFluid } = await import("webgl-fluid-enhanced");
      if (disposed) return;

      fluid = new WebGLFluid(container);
      fluid.setConfig({
        simResolution: 128,
        dyeResolution: 1024,
        densityDissipation: 3.5,
        velocityDissipation: 2,
        pressure: 0.1,
        pressureIterations: 20,
        curl: 3,
        splatRadius: 0.2,
        splatForce: 6000,
        shading: true,
        colorful: false,
        colorPalette: ["#0066cc", "#0071e3", "#2997ff"],
        hover: true,
        backgroundColor: "#ffffff",
        transparent: true,
        brightness: 0.34,
        bloom: false,
        sunrays: false,
      });
      fluid.start();
      active = true;
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          if (fluid && !active) {
            fluid.start();
            active = true;
          } else {
            void start();
          }
        } else if (fluid && active) {
          fluid.stop();
          active = false;
        }
      },
      { rootMargin: "300px", threshold: 0.01 },
    );

    observer.observe(container);
    return () => {
      disposed = true;
      observer.disconnect();
      fluid?.stop();
    };
  }, []);

  return <div ref={containerRef} className={styles.fluidWind} aria-hidden="true" />;
}
