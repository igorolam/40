// THROWAWAY spike — Candidate B: @react-pdf/renderer (Yoga layout + textkit with built-in bidi-js).
import { createElement as h } from "react";
import { Document, Page, View, Text, StyleSheet, Font, pdf } from "@react-pdf/renderer";

let registered = false;
function register(fontUrls) {
  if (registered) return;
  registered = true;
  // Same-origin hashed asset URLs (fetched by react-pdf via fetch(); connect-src 'self' allows them).
  Font.register({
    family: "Heebo",
    fonts: [
      { src: fontUrls.regular, fontWeight: 400 },
      { src: fontUrls.bold, fontWeight: 700 },
    ],
  });
  Font.registerHyphenationCallback((w) => [w]); // never hyphenate Hebrew/mixed tokens
}

export async function renderB(report, fontUrls) {
  register(fontUrls);
  const rtl = report.lang === "he";
  const s = StyleSheet.create({
    page: { fontFamily: "Heebo", fontSize: 9.5, padding: 40, color: "#1a1a1a", direction: rtl ? "rtl" : "ltr" },
    p: { textAlign: rtl ? "right" : "left", lineHeight: 1.35 },
    h1: { fontSize: 15, fontWeight: 700, textAlign: rtl ? "right" : "left" },
    h2: { fontSize: 11, fontWeight: 700, marginTop: 6, textAlign: rtl ? "right" : "left" },
    muted: { color: "#555555" },
    row: { flexDirection: rtl ? "row-reverse" : "row", borderBottomWidth: 0.4, borderBottomColor: "#555555", paddingVertical: 2 },
    cell: { paddingHorizontal: 3, fontSize: 8.5, textAlign: rtl ? "right" : "left" },
    footer: { position: "absolute", bottom: 40, left: 40, right: 40, borderTopWidth: 0.6, borderTopColor: "#555555", paddingTop: 3 },
  });
  const table = (head, rows, fr) =>
    h(
      View,
      null,
      [head, ...rows].map((r, ri) =>
        h(
          View,
          { key: ri, style: s.row },
          r.map((c, ci) => h(Text, { key: ci, style: [s.cell, { flex: fr[ci], fontWeight: ri === 0 ? 700 : 400 }] }, String(c))),
        ),
      ),
    );
  const doc = h(
    Document,
    { title: report.title, language: rtl ? "he-IL" : "en" },
    h(
      Page,
      { size: "A4", style: s.page },
      h(Text, { style: s.h1 }, report.title),
      h(Text, { style: [s.p, s.muted, { fontSize: 9 }] }, report.period),
      h(Text, { style: [s.p, { marginTop: 4 }] }, report.intro),
      h(Text, { style: s.h2 }, report.symptomsTitle),
      table(report.symptomsHead, report.symptoms, [3, 2, 2, 1]),
      h(Text, { style: s.h2 }, report.regimenTitle),
      ...report.regimen.map((r, i) => h(Text, { key: `r${i}`, style: s.p }, `• ${r}`)),
      h(Text, { style: [s.p, s.muted] }, report.doseEventsLine),
      h(Text, { style: s.h2 }, report.bleedingTitle),
      table(report.bleedingHead, report.bleeding, [2, 1.3, 1.1, 5]),
      h(Text, { style: [s.p, { marginTop: 6 }] }, report.adherence),
      h(
        View,
        { style: s.footer, fixed: true },
        h(Text, { style: [s.p, s.muted, { fontSize: 8.5 }] }, report.disclaimer),
        h(Text, { style: [s.p, { fontSize: 8.5, fontWeight: 700 }] }, report.safetyFooter),
      ),
    ),
  );
  const blob = await pdf(doc).toBlob();
  return { bytes: new Uint8Array(await blob.arrayBuffer()) };
}
