import type { Metadata } from "next";
import { Navigation } from "./navigation";
import "./style.css";
import "./product.css";

export const metadata: Metadata = {
  title: "VisionIQ — Search beyond the frame",
  description: "Search video in natural language and jump to matching moments with on-device AI.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" data-scroll-behavior="smooth"><body><Navigation />{children}</body></html>;
}
