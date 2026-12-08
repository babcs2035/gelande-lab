import { ExternalLinkComponent } from "@/shared/components/ExternalLink";

/** リンク集のボタンと同じ形の、配信元を開くリンク */
export function LiveCameraLinkChip({
  href,
  children,
}: {
  href: string;
  children: string;
}) {
  return (
    <ExternalLinkComponent
      href={href}
      className="inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-semibold leading-4 text-primary transition-colors duration-150 hover:bg-muted hover:no-underline"
    >
      <span className="truncate">{children}</span>
    </ExternalLinkComponent>
  );
}
