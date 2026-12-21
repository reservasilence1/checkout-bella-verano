import type { ComponentProps } from "react";
import { Ban } from "lucide-react";
import { cn } from "@/lib/utils";
import { PIX_RATE_LIMIT_MESSAGE, PIX_RATE_LIMIT_TITLE } from "@/lib/pix-rate-limit";

export type PixLimitNoticeProps = ComponentProps<"div">;

/** Shown in place of a new charge when the visitor used every Pix attempt. */
export function PixLimitNotice({ className, ...props }: PixLimitNoticeProps) {
  return (
    <div role="alert" className={cn("pix-limit-notice", className)} {...props}>
      <Ban size={20} aria-hidden="true" />
      <div>
        <strong>{PIX_RATE_LIMIT_TITLE}</strong>
        <p>{PIX_RATE_LIMIT_MESSAGE}</p>
      </div>
    </div>
  );
}
