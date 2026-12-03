import { cn } from "@/lib/utils";

type SplitTextProps = {
  text: string;
  /** Split into words (headlines) or characters (short wordmarks). */
  by?: "words" | "chars";
  /** Applied to each mask (the clipping wrapper around a word/char). */
  maskClassName?: string;
};

/**
 * Server-rendered text split for GSAP masked reveals. Screen readers get the
 * plain sentence; the split pieces are presentational. Each piece sits in an
 * `overflow-hidden` mask, so animating `yPercent` never changes layout (no
 * CLS) and the text is fully readable without JavaScript.
 *
 * Splitting on the server (rather than with a client SplitText pass) keeps
 * the markup identical between server and client and costs no extra JS.
 */
export function SplitText({ text, by = "words", maskClassName }: SplitTextProps) {
  const pieces = by === "chars" ? Array.from(text) : text.split(/\s+/).filter(Boolean);
  const mask = cn("inline-block overflow-hidden pb-[0.08em] align-bottom", maskClassName);

  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {pieces.map((piece, index) => (
          <span key={`${piece}-${index}`}>
            {by === "chars" && piece === " " ? (
              " "
            ) : (
              <span className={mask}>
                <span data-split className="inline-block will-change-transform">
                  {piece}
                </span>
              </span>
            )}
            {/* The gap lives outside the mask: trailing spaces inside an
                inline-block collapse and the words would touch. */}
            {by === "words" && index < pieces.length - 1 ? " " : null}
          </span>
        ))}
      </span>
    </>
  );
}
