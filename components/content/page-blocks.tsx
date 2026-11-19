import { ChevronDown, Mail } from "lucide-react";

import { ContactForm } from "@/components/content/contact-form";
import { Markdown } from "@/components/shared/markdown";
import { SizeGuideTable } from "@/components/product/size-guide";
import type { ResolvedPageBlock } from "@/lib/storefront/pages";

function BlockHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="display mt-12 mb-4 text-4xl first:mt-0">{children}</h2>;
}

/** Renders a content page's typed blocks with the brand's typography. */
export function PageBlocks({ blocks }: { blocks: ResolvedPageBlock[] }) {
  return (
    <div className="space-y-10">
      {blocks.map((block, index) => {
        switch (block.type) {
          case "markdown":
            return <Markdown key={index}>{block.body}</Markdown>;
          case "faq":
            return (
              <section key={index} aria-label={block.heading ?? "Frequently asked questions"}>
                {block.heading ? <BlockHeading>{block.heading}</BlockHeading> : null}
                <div className="divide-y divide-border border-y border-border">
                  {block.items.map((item) => (
                    // Native disclosure: keyboard and screen-reader friendly without JS.
                    <details key={item.question} className="group py-1">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium [&::-webkit-details-marker]:hidden">
                        {item.question}
                        <ChevronDown
                          aria-hidden="true"
                          className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                        />
                      </summary>
                      <div className="pb-4 [&_p:last-child]:mb-0">
                        <Markdown>{item.answer}</Markdown>
                      </div>
                    </details>
                  ))}
                </div>
              </section>
            );
          case "contact":
            return (
              <section key={index} aria-label={block.heading ?? "Contact"} className="space-y-4">
                {block.heading ? <BlockHeading>{block.heading}</BlockHeading> : null}
                {block.note ? <Markdown>{block.note}</Markdown> : null}
                <dl className="grid gap-4 border border-border p-5 sm:grid-cols-2">
                  <div>
                    <dt className="eyebrow text-muted-foreground">Email</dt>
                    <dd className="mt-1">
                      <a
                        href={`mailto:${block.email}`}
                        className="inline-flex items-center gap-2 underline decoration-1 underline-offset-4 hover:text-highlight"
                      >
                        <Mail aria-hidden="true" className="size-4" />
                        {block.email}
                      </a>
                    </dd>
                  </div>
                  {block.social.length > 0 ? (
                    <div>
                      <dt className="eyebrow text-muted-foreground">Follow</dt>
                      <dd className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                        {block.social.map((link) => (
                          <a
                            key={link.href}
                            href={link.href}
                            target="_blank"
                            rel="noreferrer"
                            className="underline decoration-1 underline-offset-4 hover:text-highlight"
                          >
                            {link.label}
                          </a>
                        ))}
                      </dd>
                    </div>
                  ) : null}
                </dl>
                <ContactForm />
              </section>
            );
          case "sizeGuides":
            return (
              <section
                key={index}
                aria-label={block.heading ?? "Size guides"}
                className="space-y-8"
              >
                {block.heading ? <BlockHeading>{block.heading}</BlockHeading> : null}
                {block.guides.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No size guides yet.</p>
                ) : (
                  block.guides.map((guide) => (
                    <div key={guide.name} className="space-y-3">
                      <h3 className="text-lg font-semibold">{guide.name}</h3>
                      {guide.description ? (
                        <p className="text-sm text-muted-foreground">{guide.description}</p>
                      ) : null}
                      <SizeGuideTable guide={guide} />
                      {guide.fitNotes ? (
                        <p className="text-sm text-muted-foreground">{guide.fitNotes}</p>
                      ) : null}
                    </div>
                  ))
                )}
              </section>
            );
        }
      })}
    </div>
  );
}
