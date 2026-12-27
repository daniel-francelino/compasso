import {
  type LegalDocument,
  type LegalPageKey,
  legalLinks,
  legalPages,
} from "@/components/site/legal/legal-content";

function LegalText({ id, lang, text }: { id: string; lang: string; text: LegalDocument }) {
  return (
    <article id={id} lang={lang} className="space-y-6">
      <header className="space-y-2">
        <h1 className="font-display text-3xl font-bold">{text.title}</h1>
        <p className="text-sm">{text.updated}</p>
        <p>{text.intro}</p>
      </header>
      {text.sections.map((section) => (
        <section key={section.title} className="space-y-2">
          <h2 className="font-display text-xl font-semibold">{section.title}</h2>
          {section.paragraphs?.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
          {section.items ? (
            <ul className="list-disc space-y-1 pl-5">
              {section.items.map((item) => (
                <li key={item} className="break-words">
                  {item}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
    </article>
  );
}

export function LegalPage({ page }: { page: LegalPageKey }) {
  const content = legalPages[page];
  return (
    <div className="min-h-screen bg-ivory text-ink">
      <main className="mx-auto max-w-3xl space-y-10 px-6 py-12 leading-relaxed">
        <nav aria-label="Páginas legais" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          <a href="/" className="underline underline-offset-4">
            Início
          </a>
          {legalLinks.map((link) => (
            <a key={link.to} href={link.to} className="underline underline-offset-4">
              {link.label}
            </a>
          ))}
          <a href="#english" lang="en" className="underline underline-offset-4">
            English version
          </a>
        </nav>
        <LegalText id="portugues" lang="pt-BR" text={content.pt} />
        <hr className="border-ink/20" />
        <LegalText id="english" lang="en" text={content.en} />
      </main>
    </div>
  );
}
