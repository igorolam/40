/**
 * Landing pages as static markup (M5-D3, agent call 9): React renders at BUILD time only (prerender.tsx); the client
 * ships one tiny progressive-enhancement script (client.ts) for the sample-language toggle. No inline styles or
 * scripts (CSP style-src/script-src 'self'), logical CSS only, 48px targets, semantic landmarks.
 */
import { Fragment, type ReactNode } from "react";
import { brandConfig, hasPlaceholderBrand, type ReportBlock, type ReportModel, type RichText } from "@app/core";
import { copyFor, LOCALES, pageMeta, routeFor, type Locale, type PageId } from "./content.ts";

export interface Assets {
  readonly js: string;
  readonly css: readonly string[];
  /** WOFF2 files to preload per locale (the first-paint weights). */
  readonly preloadFonts: Readonly<Record<Locale, readonly string[]>>;
}

const dirOf = (l: Locale) => (l === "he" ? "rtl" : "ltr");
const other = (l: Locale): Locale => (l === "he" ? "en" : "he");

const btnPrimary = "inline-flex min-h-12 min-w-12 items-center justify-center rounded-2xl bg-sage-strong px-6 py-3 text-center text-lg font-bold text-on-sage";
const btnSecondary = "inline-flex min-h-12 min-w-12 items-center justify-center rounded-2xl border border-field bg-surface px-5 py-2 text-center text-base text-ink";
const link = "text-sage underline underline-offset-4";
const section = "mx-auto flex w-full max-w-3xl flex-col gap-4 px-5 py-10";
const h2 = "text-2xl font-bold text-ink";

/* ---------- sample report preview (same ReportModel as the app's PDF; ADR-004 §6) ---------- */

function Rich({ rt }: { rt: RichText }) {
  return (
    <>
      {rt.map((s, i) =>
        s.iso === "ltr" ? (
          <bdi key={i} dir="ltr">
            {s.text}
          </bdi>
        ) : s.iso === "auto" ? (
          <bdi key={i}>{s.text}</bdi>
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        ),
      )}
    </>
  );
}

function Block({ b }: { b: ReportBlock }) {
  switch (b.kind) {
    case "para":
      return (
        <p dir={b.auto ? "auto" : undefined} className={`whitespace-pre-line break-words ${b.tone === "muted" ? "text-muted" : "text-ink"} ${b.tone === "strong" ? "font-bold" : ""}`}>
          <Rich rt={b.text} />
        </p>
      );
    case "subheading":
      return (
        <h4 className="mt-1 font-bold text-ink">
          <Rich rt={b.text} />
        </h4>
      );
    case "fields":
      return (
        <dl className="flex flex-col gap-1 text-ink">
          {b.rows.map((r) => (
            <div key={r.label} className="flex flex-wrap gap-x-2">
              <dt className="font-bold">{r.label}:</dt>
              <dd>
                <Rich rt={r.value} />
              </dd>
            </div>
          ))}
        </dl>
      );
    case "list": {
      const items = b.items.map((it, i) => (
        <li key={i} dir={b.auto ? "auto" : undefined} className="break-words">
          <Rich rt={it} />
        </li>
      ));
      return b.ordered ? <ol className="list-decimal ps-5 text-ink">{items}</ol> : <ul className="list-disc ps-5 text-ink">{items}</ul>;
    }
    case "grid":
      return (
        <ul className="grid grid-cols-1 gap-x-4 gap-y-1 text-ink sm:grid-cols-2">
          {b.items.map((it, i) => (
            <li key={i}>
              <Rich rt={it} />
            </li>
          ))}
        </ul>
      );
    case "table":
      return (
        <table className="w-full table-fixed border-collapse text-ink">
          <caption className="text-start font-bold">{b.caption}</caption>
          <thead>
            <tr className="border-b border-field">
              {b.head.map((h, i) => (
                <th key={i} scope="col" className="break-words px-1 py-1 text-start align-bottom font-bold">
                  <Rich rt={h} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r, i) => (
              <tr key={i} className="border-b border-decor">
                {r.map((c, j) => (
                  <td key={j} className="whitespace-pre-line break-words px-1 py-1 align-top">
                    <Rich rt={c} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
  }
}

function SamplePreview({ model, label, visible }: { model: ReportModel; label: string; visible: boolean }) {
  return (
    <div data-sample-preview="" lang={model.locale} dir={model.dir} hidden={!visible} aria-label={label} role="group">
      <div className="flex flex-col gap-3 rounded-lg border border-decor bg-surface p-4 text-sm shadow-sm">
        {model.sections.map((s) => (
          <div key={s.id} className="flex flex-col gap-1">
            <h3 className={s.id === "header" ? "text-lg font-bold text-ink" : "border-b border-field pb-1 text-base font-bold text-ink"}>
              <Rich rt={s.title} />
            </h3>
            {s.blocks.map((b, i) => (
              <Block key={i} b={b} />
            ))}
          </div>
        ))}
        <p className="border-t border-field pt-2 font-bold text-ink">
          <Rich rt={model.safetyFooter} />
        </p>
      </div>
    </div>
  );
}

/* ---------- shared chrome ---------- */

function Header({ l, page }: { l: Locale; page: PageId }) {
  const c = copyFor(l);
  const o = other(l);
  return (
    <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-5 pt-4">
      <a href={routeFor(l, "home")} className="inline-flex min-h-12 items-center text-lg font-bold text-ink" aria-label={c.nav.home}>
        {brandConfig.displayName[l]}
      </a>
      <a href={routeFor(o, page)} hrefLang={o} lang={o} className={`${btnSecondary} text-sm`} aria-label={c.nav.langSwitchLabel}>
        {c.nav.langSwitch}
      </a>
    </header>
  );
}

function Footer({ l }: { l: Locale }) {
  const c = copyFor(l);
  return (
    <footer className="border-t border-decor bg-raised">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-5 py-8 text-base text-muted">
        <p>{c.footer.disclaimer}</p>
        <p>{c.footer.noTracking}</p>
        <nav aria-label={c.footer.legalNav}>
          <ul className="flex flex-wrap gap-x-4">
            {(["privacy", "terms", "refund"] as const).map((p) => (
              <li key={p}>
                <a href={routeFor(l, p)} className={`inline-flex min-h-12 items-center ${link}`}>
                  {c.footer[p]}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <p>
          <EmailText text={c.footer.support} />
        </p>
      </div>
    </footer>
  );
}

/** Renders the support address inside a string as a mailto link (no requests; no tracking parameters). */
function EmailText({ text }: { text: string }) {
  const at = text.indexOf(brandConfig.supportEmail);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <a href={`mailto:${brandConfig.supportEmail}`} className={link}>
        <bdi dir="ltr">{brandConfig.supportEmail}</bdi>
      </a>
      {text.slice(at + brandConfig.supportEmail.length)}
    </>
  );
}

export function Document({ l, page, assets, children, meta: override }: { l: Locale; page: PageId; assets: Assets; children: ReactNode; meta?: { title: string; description: string } }) {
  const meta = override ?? pageMeta(l, page);
  const c = copyFor(l);
  const placeholder = hasPlaceholderBrand();
  return (
    <html lang={l} dir={dirOf(l)}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{meta.title}</title>
        <meta name="description" content={meta.description} />
        <meta name="color-scheme" content="light dark" />
        <meta name="referrer" content="no-referrer" />
        {LOCALES.map((x) => (
          <link key={x} rel="alternate" hrefLang={x} href={`${brandConfig.landingOrigin}${routeFor(x, page)}`} />
        ))}
        <link rel="alternate" hrefLang="x-default" href={`${brandConfig.landingOrigin}${routeFor("he", page)}`} />
        {/* canonical only once the real domain is set (a placeholder canonical would point to another host) */}
        {placeholder ? null : <link rel="canonical" href={`${brandConfig.landingOrigin}${routeFor(l, page)}`} />}
        {assets.preloadFonts[l].map((f) => (
          <link key={f} rel="preload" href={f} as="font" type="font/woff2" crossOrigin="anonymous" />
        ))}
        {assets.css.map((href) => (
          <link key={href} rel="stylesheet" href={href} />
        ))}
        <link rel="icon" href="/icons/icon-192.png" type="image/png" />
        <script type="module" src={assets.js} />
      </head>
      <body className="bg-surface text-ink">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-10 focus:rounded-xl focus:bg-surface focus:p-3 focus:text-ink">
          {c.nav.skip}
        </a>
        <Header l={l} page={page} />
        <main id="main" tabIndex={-1} className="outline-none">
          {children}
        </main>
        <Footer l={l} />
      </body>
    </html>
  );
}

/* ---------- pages ---------- */

export function HomePage({ l, samples }: { l: Locale; samples: Readonly<Record<Locale, ReportModel>> }) {
  const c = copyFor(l);
  const app = `${brandConfig.appOrigin}/`;
  return (
    <>
      <section className={`${section} pt-6`} aria-labelledby="hero-title">
        <p className="text-base text-muted">{c.hero.eyebrow}</p>
        <h1 id="hero-title" className="text-4xl font-bold leading-tight text-ink">
          {c.hero.title}
        </h1>
        <p className="text-lg text-ink">{c.hero.lead}</p>
        <div className="flex flex-col items-start gap-2">
          <a href={app} data-cta="primary" className={btnPrimary}>
            {c.hero.cta}
          </a>
          <p className="text-base text-muted">{c.hero.ctaNote}</p>
        </div>
      </section>

      <section className={section} aria-labelledby="sample-title" data-sample="">
        <h2 id="sample-title" className={h2}>
          {c.sample.title}
        </h2>
        <p className="text-lg text-ink">{c.sample.lead}</p>
        <ul className="list-disc ps-5 text-base text-ink">
          {c.sample.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="rounded-full border border-field px-3 py-1 text-sm font-bold text-muted">{c.sample.badge}</p>
          <div role="group" aria-label={c.sample.toggleLabel} data-sample-toggle="" className="inline-flex gap-2">
            {(["he", "en"] as const).map((x) => (
              <button key={x} type="button" data-lang={x} lang={x} aria-pressed={x === l} className={`${btnSecondary} aria-pressed:border-sage-strong aria-pressed:bg-sage-strong aria-pressed:font-bold aria-pressed:text-on-sage`}>
                {x === "he" ? c.sample.toggleHe : c.sample.toggleEn}
              </button>
            ))}
          </div>
        </div>
        {(["he", "en"] as const).map((x) => (
          <SamplePreview key={x} model={samples[x]} label={c.sample.previewLabel} visible={x === l} />
        ))}
        <p className="text-base text-muted">{c.sample.note}</p>
        <div className="flex flex-wrap gap-3">
          <a href="/sample/sample-report-he.pdf" download="sample-report-he.pdf" data-cta="secondary" className={btnSecondary}>
            {c.sample.downloadHe}
          </a>
          <a href="/sample/sample-report-en.pdf" download="sample-report-en.pdf" data-cta="secondary" className={btnSecondary}>
            {c.sample.downloadEn}
          </a>
        </div>
      </section>

      <section className={section} aria-labelledby="privacy-title">
        <h2 id="privacy-title" className={h2}>
          {c.privacy.title}
        </h2>
        <p className="text-lg text-ink">{c.privacy.lead}</p>
        <table className="w-full table-fixed border-collapse text-base text-ink">
          <caption className="pb-2 text-start font-bold">{c.privacy.caption}</caption>
          <thead>
            <tr className="border-b border-field">
              <th scope="col" className="px-1 py-2 text-start align-bottom">
                {c.privacy.colFeature}
              </th>
              <th scope="col" className="px-1 py-2 text-start align-bottom">
                {c.privacy.colTypical}
              </th>
              <th scope="col" className="px-1 py-2 text-start align-bottom">
                {c.privacy.colOurs}
              </th>
            </tr>
          </thead>
          <tbody>
            {c.privacy.rows.map((r) => (
              <tr key={r.feature} className="border-b border-decor">
                <th scope="row" className="break-words px-1 py-2 text-start align-top font-bold">
                  {r.feature}
                </th>
                <td className="break-words px-1 py-2 align-top text-muted">{r.typical}</td>
                <td className="break-words px-1 py-2 align-top">{r.ours}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3 className="text-xl font-bold text-ink">{c.privacy.proofTitle}</h3>
        <ol className="list-decimal ps-5 text-base text-ink">
          {c.privacy.proof.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ol>
      </section>

      <section className={section} aria-labelledby="story-title">
        <h2 id="story-title" className={h2}>
          {c.story.title}
        </h2>
        {c.story.body.map((p) => (
          <p key={p} className="text-lg text-ink">
            {p}
          </p>
        ))}
      </section>

      <section className={section} aria-labelledby="pricing-title">
        <h2 id="pricing-title" className={h2}>
          {c.pricing.title}
        </h2>
        <div className="flex flex-col gap-3 rounded-2xl border border-decor bg-raised p-5">
          <p className="text-3xl font-bold text-ink">{c.pricing.price}</p>
          <p className="text-base text-muted">{c.pricing.priceAlt}</p>
          <ul className="list-disc ps-5 text-base text-ink">
            {c.pricing.points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          {brandConfig.pricing.isPlaceholder ? <p className="text-sm text-muted">{c.pricing.placeholderNote}</p> : null}
          <a href={app} data-cta="secondary" className={`${btnSecondary} self-start`}>
            {c.pricing.cta}
          </a>
        </div>
      </section>

      <section className={section} aria-labelledby="open-door-title">
        <h2 id="open-door-title" className={h2}>
          {c.openDoor.title}
        </h2>
        <p className="text-lg text-ink">
          <EmailText text={c.openDoor.body} />
        </p>
      </section>

      <section className={section} aria-labelledby="faq-title">
        <h2 id="faq-title" className={h2}>
          {c.faq.title}
        </h2>
        <div className="flex flex-col gap-2">
          {c.faq.items.map((it) => (
            <details key={it.q} className="rounded-2xl border border-decor bg-raised px-4">
              <summary className="flex min-h-12 cursor-pointer items-center py-2 text-base font-bold text-ink">{it.q}</summary>
              <p className="pb-4 text-base text-ink">{it.a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}

export function LegalPage({ l, page }: { l: Locale; page: Exclude<PageId, "home"> }) {
  const c = copyFor(l);
  const doc = c.legal[page];
  return (
    <article className={`${section} pt-6`}>
      <h1 className="text-3xl font-bold text-ink">{doc.title}</h1>
      <p className="rounded-xl border border-field px-3 py-2 text-base font-bold text-ink">{c.legal.draft}</p>
      {doc.sections.map((s) => (
        <section key={s.h} className="flex flex-col gap-2">
          <h2 className="text-xl font-bold text-ink">{s.h}</h2>
          {s.p.map((p) => (
            <p key={p} className="text-base text-ink">
              <EmailText text={p} />
            </p>
          ))}
        </section>
      ))}
      <p>
        <a href={routeFor(l, "home")} className={`inline-flex min-h-12 items-center ${link}`}>
          {c.legal.back}
        </a>
      </p>
    </article>
  );
}

export function NotFoundPage() {
  return (
    <article className={`${section} pt-6`}>
      <h1 className="text-3xl font-bold text-ink">הדף לא נמצא</h1>
      <p lang="en" dir="ltr" className="text-base text-muted">
        Page not found
      </p>
      <p>
        <a href="/" className={`inline-flex min-h-12 items-center ${link}`}>
          {copyFor("he").legal.back}
        </a>
      </p>
    </article>
  );
}
