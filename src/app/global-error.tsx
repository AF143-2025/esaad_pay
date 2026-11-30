"use client";

/** Last-resort boundary when the root layout itself fails. Bilingual because i18n context isn't available here. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#090B10", color: "#C5CAD3", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ textAlign: "center", padding: 24, maxWidth: 420 }}>
          <h1 style={{ color: "#fff", fontSize: 22 }}>حدث خطأ غير متوقع</h1>
          <p dir="ltr" style={{ fontSize: 14 }}>Something went wrong. Please try again.</p>
          <button
            type="button"
            onClick={reset}
            style={{ marginTop: 16, background: "#D6B15E", color: "#090B10", border: 0, borderRadius: 12, padding: "10px 18px", fontWeight: 600, cursor: "pointer" }}
          >
            إعادة المحاولة / Try again
          </button>
        </main>
      </body>
    </html>
  );
}
