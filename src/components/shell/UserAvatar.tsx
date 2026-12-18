import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { projectChipStyle } from "./project-color";

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1
      ? `${parts[0]![0]}${parts[parts.length - 1]![0]}`
      : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

export function UserAvatar({
  name,
  url,
  className,
}: {
  name: string;
  url?: string | null;
  className?: string;
}) {
  return (
    <Avatar className={cn("size-7", className)}>
      {url ? <AvatarImage src={url} alt="" /> : null}
      <AvatarFallback
        className="project-chip bg-(--chip-bg) text-[0.65rem] font-semibold text-(color:--chip-fg)"
        style={projectChipStyle(name)}
      >
        {initialsOf(name)}
      </AvatarFallback>
    </Avatar>
  );
}
