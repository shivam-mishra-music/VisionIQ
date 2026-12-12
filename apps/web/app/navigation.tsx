"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function Navigation() {
  const path = usePathname().replace(/\/$/, "") || "/";
  return <header className="masthead"><div className="mast-inner">
    <a className="skip" href="#content">Skip to content</a>
    <Link className="brand" href="/" aria-label="VisionIQ home"><span className="iris-logo" aria-hidden="true"><i /><i /><i /></span>VisionIQ</Link>
    <nav aria-label="Main navigation">{[["/", "Overview"], ["/technology", "Technology"], ["/benchmarks", "Benchmarks"]].map(([url, name]) =>
      <Link key={url} href={url} aria-current={path === url ? "page" : undefined}>{name}</Link>)}</nav>
    <Link className="studio-link" prefetch={false} href="/studio" aria-current={path === "/studio" ? "page" : undefined}>Launch Studio <span aria-hidden="true">↗</span></Link>
  </div></header>;
}
