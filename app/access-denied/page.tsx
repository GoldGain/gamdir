import type { Metadata } from "next";
import { ACCESS_DENIED } from "@/lib/access-control";

export const metadata: Metadata = {
  title: "Access Denied",
  description: "Gamdir is not available in this location or network.",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export default function AccessDeniedPage() {
  return (
    <main
      id="main-content"
      style={{
        minHeight: "100vh",
        margin: 0,
        background: "#ffffff",
        color: "#111111",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "32px 24px",
        colorScheme: "light",
      }}
    >
      <section
        aria-labelledby="access-denied-title"
        style={{ width: "100%", maxWidth: "640px", fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}
      >
        <p style={{ margin: 0, fontSize: "13px", fontWeight: 700, letterSpacing: "0.18em", textTransform: "uppercase", color: "#111111" }}>
          Gamdir
        </p>
        <div aria-hidden="true" style={{ height: "1px", background: "#d9d9d9", margin: "22px 0 34px" }} />
        <h1 id="access-denied-title" style={{ margin: 0, fontSize: "34px", lineHeight: 1.15, fontWeight: 650, letterSpacing: "-0.02em", color: "#111111" }}>
          {ACCESS_DENIED.title}
        </h1>
        <div style={{ marginTop: "28px", fontSize: "16px", lineHeight: 1.75, color: "#222222" }}>
          <p style={{ margin: "0 0 18px" }}>{ACCESS_DENIED.hello}</p>
          <p style={{ margin: "0 0 18px" }}>{ACCESS_DENIED.body}</p>
          <p style={{ margin: "0 0 26px" }}>{ACCESS_DENIED.detail}</p>
          <p style={{ margin: 0 }}>
            {ACCESS_DENIED.regards}
            <br />
            {ACCESS_DENIED.signature}
          </p>
        </div>
      </section>
    </main>
  );
}
