/**
 * Re-mounts on every storefront navigation, giving each page a short CSS
 * entrance (320ms rise). It never starts fully transparent, so it doesn't
 * delay LCP, and it's disabled under reduced motion.
 */
export default function StoreTemplate({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-1 flex-col motion-safe:animate-page-enter">{children}</div>;
}
