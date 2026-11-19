import Link from "next/link";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Renders CMS Markdown with brand typography. Raw HTML in the source is
 * ignored (react-markdown's default), so editor content can't inject markup.
 */
const components: Components = {
  h2: ({ children }) => <h2 className="display mt-12 mb-4 text-4xl first:mt-0">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-8 mb-3 text-lg font-semibold">{children}</h3>,
  p: ({ children }) => <p className="mb-5 leading-relaxed text-foreground/90">{children}</p>,
  ul: ({ children }) => <ul className="mb-5 list-disc space-y-2 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="mb-5 list-decimal space-y-2 pl-5">{children}</ol>,
  strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
  blockquote: ({ children }) => (
    <blockquote className="mb-8 border-l-2 border-highlight bg-muted/60 px-5 py-4 text-sm [&_p]:mb-0">
      {children}
    </blockquote>
  ),
  a: ({ href = "", children }) =>
    href.startsWith("/") ? (
      <Link href={href} className="underline decoration-1 underline-offset-4 hover:text-highlight">
        {children}
      </Link>
    ) : (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="underline decoration-1 underline-offset-4 hover:text-highlight"
      >
        {children}
      </a>
    ),
  table: ({ children }) => (
    <div className="mb-6 overflow-x-auto">
      <table className="w-full text-left text-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="eyebrow border-b border-border py-2 pr-4">{children}</th>,
  td: ({ children }) => <td className="border-b border-border/60 py-2 pr-4">{children}</td>,
};

export function Markdown({ children }: { children: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {children}
    </ReactMarkdown>
  );
}
