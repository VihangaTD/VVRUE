"use client";

import { useReducedMotion } from "motion/react";
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cloudinaryVideoPoster, cloudinaryVideoUrl } from "@/lib/cloudinary/url";
import { cn } from "@/lib/utils";

/**
 * Muted, looping ambient video. It starts only after hydration and never
 * under reduced motion (the poster frame shows instead), and it always has a
 * visible pause control (WCAG 2.2.2).
 */
export function BackgroundVideo({
  src,
  poster,
  label,
  className,
}: {
  src: string;
  poster?: string | null;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const reduced = useReducedMotion();
  const [playing, setPlaying] = useState(false);
  const posterUrl = poster ?? cloudinaryVideoPoster(src) ?? undefined;

  useEffect(() => {
    const video = ref.current;
    if (!video || reduced) return;
    video.play().then(
      () => setPlaying(true),
      () => setPlaying(false),
    );
  }, [reduced]);

  const toggle = () => {
    const video = ref.current;
    if (!video) return;
    if (video.paused) void video.play().then(() => setPlaying(true));
    else {
      video.pause();
      setPlaying(false);
    }
  };

  return (
    <>
      <video
        ref={ref}
        className={cn("size-full object-cover", className)}
        src={cloudinaryVideoUrl(src)}
        poster={posterUrl}
        muted
        loop
        playsInline
        preload="metadata"
        aria-label={label}
      />
      <button
        type="button"
        onClick={toggle}
        className="dark absolute right-4 bottom-4 z-10 grid size-11 place-items-center bg-background/60 text-foreground backdrop-blur-sm transition-colors hover:bg-background/80"
        aria-label={playing ? "Pause background video" : "Play background video"}
      >
        {playing ? (
          <Pause aria-hidden="true" className="size-4" />
        ) : (
          <Play aria-hidden="true" className="size-4" />
        )}
      </button>
    </>
  );
}
