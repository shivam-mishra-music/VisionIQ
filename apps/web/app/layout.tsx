import type { Metadata } from "next";
import "./style.css";

export const metadata: Metadata = {
  title: "VisionIQ",
  description: "Search a local video with on-device CLIP inference.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
