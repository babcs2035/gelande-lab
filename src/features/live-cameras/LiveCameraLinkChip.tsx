import { ExternalLinkComponent } from "@/shared/components/ExternalLink";
import { liveCameraLink, type ResortLiveCameraView } from "./model";

/** リンク集のボタンと同じ形の、カメラの公式ページ（無ければ YouTube）を開くリンク */
export function LiveCameraLinkChip({
  camera,
  failed,
}: {
  camera: ResortLiveCameraView;
  failed: boolean;
}) {
  const link = liveCameraLink(camera, failed);
  if (!link) return null;
  return (
    <ExternalLinkComponent
      href={link.href}
      className="inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-semibold leading-4 text-primary transition-colors duration-150 hover:bg-muted hover:no-underline"
    >
      <span className="truncate">{link.label}</span>
    </ExternalLinkComponent>
  );
}
